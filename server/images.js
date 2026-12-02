import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ExifTool } from 'exiftool-vendored';
import sharp from 'sharp';
import { getAsset, markMetadataFailed, readExif, saveDerivative, saveMetadata, writeExif } from './db.js';
import { isRaw } from './formats.js';
import { dataDir, isNetworkPath } from './paths.js';

const et = new ExifTool({ maxProcs: 3, taskTimeoutMillis: 0 });
const inflight = new Map();
const failed = new Set();

function once(key, fn) {
  const existing = inflight.get(key);
  if (existing) return existing;
  const promise = Promise.resolve().then(fn).finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

function text(value) {
  if (value == null) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string') return value.trim() || null;
  if (Array.isArray(value)) {
    const joined = value.map((item) => text(item)).filter(Boolean);
    return joined.length ? joined.join(', ') : null;
  }
  if (typeof value === 'object' && typeof value.rawValue === 'string' && !value.rawValue.startsWith('(Binary')) {
    return value.rawValue.trim() || null;
  }
  return null;
}

function takenAt(value) {
  if (!value || typeof value !== 'object' || !value.year || !value.month || !value.day) return text(value);
  const pad = (part) => String(part ?? 0).padStart(2, '0');
  return `${value.year}-${pad(value.month)}-${pad(value.day)}T${pad(value.hour)}:${pad(value.minute)}:${pad(value.second)}`;
}

function keywordsFrom(tags) {
  const words = [];
  for (const value of [tags.Keywords, tags.Subject, tags.HierarchicalSubject]) {
    if (Array.isArray(value)) words.push(...value.map((item) => text(item)).filter(Boolean));
    else if (text(value)) words.push(...text(value).split(',').map((item) => item.trim()).filter(Boolean));
  }
  return [...new Set(words)].slice(0, 50);
}

function mapTags(tags) {
  const make = text(tags.Make);
  const model = text(tags.Model);
  let camera = model || make;
  if (make && model) {
    const token = make.toLowerCase().split(/\s+/)[0];
    camera = model.toLowerCase().includes(token) ? model : `${make} ${model}`;
  }
  const apertureValue = tags.FNumber ?? tags.Aperture;
  let aperture = null;
  if (typeof apertureValue === 'number' && apertureValue > 0) aperture = `f/${String(apertureValue).replace(/\.0$/, '')}`;
  else if (text(apertureValue) && !/^f?\/?0+(\.0+)?$/i.test(text(apertureValue))) {
    const raw = text(apertureValue);
    aperture = /^f\/?/i.test(raw) ? raw.replace(/^f(?!\/)/i, 'f/') : `f/${raw}`;
  }
  const focal = text(tags.FocalLength);
  const bytes = (field) => (field && typeof field.bytes === 'number' ? field.bytes : 0);
  return {
    width: Number(tags.ImageWidth ?? tags.ExifImageWidth) || null,
    height: Number(tags.ImageHeight ?? tags.ExifImageHeight) || null,
    takenAt: takenAt(tags.DateTimeOriginal) || takenAt(tags.CreateDate) || takenAt(tags.ModifyDate),
    camera,
    lens: text(tags.LensModel) || text(tags.Lens) || text(tags.LensID),
    iso: text(tags.ISO),
    shutter: text(tags.ExposureTime) || text(tags.ShutterSpeed),
    aperture,
    focalLength: focal ? focal.replace(/\.0(?=\s|$)/, '') : null,
    fileKeywords: keywordsFrom(tags),
    fileCaption: text(tags.Description) || text(tags.ImageDescription) || text(tags.CaptionAbstract) || text(tags['Caption-Abstract']) || text(tags.Title),
    fileRating: Number(tags.Rating) || null,
    exif: exifRows(tags),
    binary: {
      JpgFromRaw: bytes(tags.JpgFromRaw),
      PreviewImage: bytes(tags.PreviewImage),
      OtherImage: bytes(tags.OtherImage),
      ThumbnailImage: bytes(tags.ThumbnailImage),
    },
  };
}

function pickTag(binary, kind) {
  const items = Object.entries(binary).filter(([, size]) => size > 400);
  if (!items.length) return null;
  if (kind === 'preview') {
    items.sort((a, b) => b[1] - a[1]);
    return items[0][0];
  }
  const decent = items.filter(([, size]) => size >= 40000);
  const pool = decent.length ? decent : items;
  pool.sort((a, b) => a[1] - b[1]);
  return pool[0][0];
}

function cacheFile(asset, kind) {
  const hash = crypto.createHash('sha1').update(`${asset.path}|${asset.mtimeMs}|${asset.size}|${kind}|v2`).digest('hex');
  const dir = path.join(dataDir, 'images', hash.slice(0, 2));
  return { dir, file: path.join(dir, `${hash}.jpg`) };
}

function shown(value) {
  if (value && typeof value === 'object' && typeof value.description === 'string') return value.description.trim() || null;
  const raw = text(value);
  if (!raw || /binary data/i.test(raw) || raw.length > 180) return null;
  return raw;
}

function isoStamp(value) {
  if (value && typeof value === 'object' && value.year && value.month && value.day) return takenAt(value);
  const raw = shown(value);
  if (!raw) return null;
  const match = raw.match(/^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!match) return raw;
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}`;
}

function apertureOf(tags) {
  const apertureValue = tags.FNumber ?? tags.Aperture;
  if (typeof apertureValue === 'number' && apertureValue > 0) return `f/${String(apertureValue).replace(/\.0$/, '')}`;
  const raw = shown(apertureValue);
  if (!raw || /^f?\/?0+(\.0+)?$/i.test(raw)) return null;
  return /^f\/?/i.test(raw) ? raw.replace(/^f(?!\/)/i, 'f/') : `f/${raw}`;
}

function exifRows(tags) {
  const width = Number(tags.ExifImageWidth ?? tags.ImageWidth) || null;
  const height = Number(tags.ExifImageHeight ?? tags.ImageHeight) || null;
  const focal = shown(tags.FocalLength);
  const bias = shown(tags.ExposureCompensation);
  const rows = [
    ['Taken', isoStamp(tags.DateTimeOriginal) || isoStamp(tags.CreateDate)],
    ['Camera', mapCamera(tags)],
    ['Lens', shown(tags.LensModel) || shown(tags.Lens) || shown(tags.LensID)],
    ['Focal length', focal ? focal.replace(/\.0(?=\s|$)/, '') : null],
    ['35mm equivalent', (() => {
      const equiv = shown(tags.FocalLengthIn35mmFormat);
      if (!equiv) return null;
      return /mm/i.test(equiv) ? equiv : `${equiv.replace(/\.0$/, '')} mm`;
    })()],
    ['Aperture', apertureOf(tags)],
    ['Shutter', shown(tags.ExposureTime) || shown(tags.ShutterSpeed)],
    ['ISO', shown(tags.ISO) ? `ISO ${shown(tags.ISO)}` : null],
    ['Exposure bias', bias && !/^0+(\.0+)?$/.test(bias) ? bias : null],
    ['Program', shown(tags.ExposureProgram)],
    ['Metering', shown(tags.MeteringMode)],
    ['Flash', shown(tags.Flash)],
    ['White balance', shown(tags.WhiteBalance)],
    ['Dimensions', width && height ? `${width} × ${height}` : null],
    ['Color space', shown(tags.ColorSpace)],
    ['Artist', shown(tags.Artist) || shown(tags.Creator)],
    ['Copyright', shown(tags.Copyright) || shown(tags.CopyrightNotice)],
    ['GPS', shown(tags.GPSPosition)],
    ['Altitude', shown(tags.GPSAltitude)],
    ['Software', shown(tags.Software)],
  ];
  return rows
    .filter(([, value]) => value)
    .map(([label, value]) => ({ label, value: String(value) }));
}

function mapCamera(tags) {
  const make = shown(tags.Make);
  const model = shown(tags.Model);
  if (make && model) {
    const token = make.toLowerCase().split(/\s+/)[0];
    return model.toLowerCase().includes(token) ? model : `${make} ${model}`;
  }
  return model || make;
}

async function readTags(asset) {
  return once(`tags:${asset.path}:${asset.mtimeMs}`, async () => {
    try {
      return await et.read(asset.path);
    } catch (error) {
      if (!isNetworkPath(asset.path)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 400));
      return et.read(asset.path);
    }
  });
}

async function extractTag(source, tag) {
  const dest = path.join(os.tmpdir(), `dragon-${process.pid}-${crypto.randomBytes(6).toString('hex')}.bin`);
  await et.extractBinaryTag(tag, source, dest);
  return dest;
}

async function renderJpeg(input, output, maxEdge) {
  let source = input;
  if (typeof input === 'string' && isNetworkPath(input)) {
    try {
      const stat = await fs.promises.stat(input);
      if (stat.size > 0 && stat.size <= 40 * 1024 * 1024) source = await fs.promises.readFile(input);
    } catch {
      source = input;
    }
  }
  await sharp(source, { failOn: 'none', limitInputPixels: false, pages: 1, animated: false })
    .rotate()
    .resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: maxEdge > 600 ? 86 : 80 })
    .toFile(output);
}

async function writeDerivative(asset, kind) {
  const target = cacheFile(asset, kind);
  const current = kind === 'thumb' ? asset.thumbPath : asset.previewPath;
  if (current && current === target.file && fs.existsSync(target.file)) return target.file;
  if (fs.existsSync(target.file)) {
    saveDerivative(asset.id, kind, target.file, current);
    return target.file;
  }
  await fs.promises.mkdir(target.dir, { recursive: true });
  const maxEdge = kind === 'thumb' ? 480 : 2560;
  if (!isRaw(asset.ext)) {
    try {
      await renderJpeg(asset.path, target.file, maxEdge);
      saveDerivative(asset.id, kind, target.file, current);
      return target.file;
    } catch {
      // Some TIFFs, PSDs, and HEIC files need the embedded preview instead.
    }
  }
  const tags = mapTags(await readTags(asset));
  const tag = pickTag(tags.binary, kind);
  if (!tag) throw new Error(`No preview available for ${asset.name}`);
  const temp = await extractTag(asset.path, tag);
  try {
    await renderJpeg(temp, target.file, maxEdge);
  } finally {
    fs.promises.unlink(temp).catch(() => {});
  }
  saveDerivative(asset.id, kind, target.file, current);
  return target.file;
}

export function ensureThumb(asset) {
  const key = `${asset.id}:${asset.mtimeMs}:thumb`;
  if (failed.has(key)) return Promise.reject(new Error('No thumbnail'));
  return once(`thumb:${key}`, async () => {
    try {
      return await writeDerivative(asset, 'thumb');
    } catch (error) {
      failed.add(key);
      throw error;
    }
  });
}

export function ensurePreview(asset) {
  const key = `${asset.id}:${asset.mtimeMs}:preview`;
  if (failed.has(key)) return Promise.reject(new Error('No preview'));
  return once(`preview:${key}`, async () => {
    try {
      return await writeDerivative(asset, 'preview');
    } catch (error) {
      failed.add(key);
      throw error;
    }
  });
}

export function enrich(asset) {
  return once(`enrich:${asset.id}:${asset.mtimeMs}`, async () => {
    const fresh = getAsset(asset.id) || asset;
    if (fresh.metaMtimeMs === fresh.mtimeMs && fresh.thumbPath && fs.existsSync(fresh.thumbPath)) return;
    try {
      const tags = mapTags(await readTags(fresh));
      if (fresh.metaMtimeMs !== fresh.mtimeMs) saveMetadata(fresh, tags);
      await ensureThumb(fresh);
    } catch (error) {
      markMetadataFailed(fresh.id, fresh.mtimeMs);
      console.error(`[dragon] ${fresh.path}: ${error.message}`);
    }
  });
}

export async function exifFor(asset) {
  const cached = asset.metaMtimeMs === asset.mtimeMs ? readExif(asset.id) : null;
  if (cached) return cached;
  if (!fs.existsSync(asset.path)) return readExif(asset.id) || [];
  try {
    const rows = exifRows(await readTags(asset));
    writeExif(asset.id, rows);
    return rows;
  } catch {
    return readExif(asset.id) || [];
  }
}

export function resetImageMemory() {
  failed.clear();
}

export async function shutdownImages() {
  await et.end();
}
