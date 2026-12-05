import path from 'node:path';
import { importAcdseeKeywords } from './acdsee.js';
import { emptyKeywordAssets, fillEmptyKeywords, assetsNeedingWork, invalidateFolder, markMissing, upsertPhotos } from './db.js';
import { tagPhoto } from './tagger.js';
import { extension, isPhoto } from './formats.js';
import { enrich } from './images.js';
import { listDirectory } from './listing.js';
import { canon, friendlyFsError, isNetworkPath } from './paths.js';

const SKIP_DIRS = new Set(['$recycle.bin', 'system volume information', 'node_modules']);

let token = 0;
let job = null;
const queue = [];
const queued = new Set();
let active = 0;
const LIMIT = 3;

function pump() {
  const limit = job && isNetworkPath(job.path) ? 2 : LIMIT;
  while (active < limit && queue.length) {
    const asset = queue.shift();
    active += 1;
    enrich(asset)
      .catch(() => {})
      .finally(() => {
        queued.delete(asset.id);
        active -= 1;
        pump();
      });
  }
}

export function enqueue(asset, front = false) {
  if (!asset?.id) return;
  if (queued.has(asset.id)) {
    if (front) {
      const index = queue.findIndex((item) => item.id === asset.id);
      if (index > 0) queue.unshift(queue.splice(index, 1)[0]);
    }
    return;
  }
  queued.add(asset.id);
  if (front) queue.unshift(asset);
  else queue.push(asset);
  pump();
}

export function clearQueue() {
  queue.length = 0;
  queued.clear();
}

export function queueSize() {
  return queue.length + active;
}

export function getJob() {
  return job;
}

export function cancelScan() {
  token += 1;
  clearQueue();
  if (job?.status === 'running') job = { ...job, status: 'cancelled', finished: Date.now() };
}

function skipDir(name) {
  const lower = name.toLowerCase();
  return lower.startsWith('.') || SKIP_DIRS.has(lower);
}

function foldersFrom(dir, entries) {
  const folders = [];
  for (const entry of entries) {
    if (!entry.directory || skipDir(entry.name)) continue;
    folders.push({ name: entry.name, path: canon(path.join(dir, entry.name)) });
  }
  folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  return folders;
}

export async function listFolders(folderPath) {
  const dir = canon(folderPath);
  try {
    const entries = await listDirectory(dir);
    return { path: dir, folders: foldersFrom(dir, entries) };
  } catch (error) {
    throw new Error(friendlyFsError(error));
  }
}

async function listPhotos(dir, fresh) {
  const entries = await listDirectory(dir, { fresh });
  const folders = foldersFrom(dir, entries);
  const photos = [];
  for (const entry of entries) {
    if (entry.directory) continue;
    const ext = extension(entry.name);
    if (!isPhoto(ext)) continue;
    photos.push({
      path: canon(path.join(dir, entry.name)),
      name: entry.name,
      ext,
      size: entry.size,
      mtimeMs: Math.round(entry.mtimeMs),
    });
  }
  photos.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  return { photos, folders };
}

async function walk(dir, recursive, force, my) {
  if (my !== token) return;
  const listed = await listPhotos(dir, force);
  if (my !== token) return;
  if (force) invalidateFolder(dir);
  upsertPhotos(dir, listed.photos);
  markMissing(dir, listed.photos.map((photo) => photo.path));
  for (const asset of assetsNeedingWork(dir)) enqueue(asset);
  if (job && my === token) {
    job = { ...job, seen: job.seen + listed.photos.length, folders: job.folders + 1 };
  }
  if (!recursive) return;
  for (const folder of listed.folders) {
    if (my !== token) return;
    try {
      await walk(folder.path, true, force, my);
    } catch (error) {
      console.error(`[dragon] ${folder.path}: ${error.message}`);
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
}

async function tagRemaining(root, recursive, my) {
  const folder = root.toLowerCase();
  const prefix = folder.endsWith('\\') ? folder : `${folder}\\`;
  const targets = emptyKeywordAssets().filter((asset) => {
    const parent = path.dirname(asset.path).toLowerCase();
    if (!recursive) return parent === folder;
    const full = asset.path.toLowerCase();
    return full === folder || full.startsWith(prefix);
  });
  job = { ...job, phase: 'tagging', tagged: 0, tagTotal: targets.length };
  for (const asset of targets) {
    if (my !== token) return;
    try {
      const words = await tagPhoto(asset);
      if (words.length) fillEmptyKeywords([{ id: asset.id, keywords: words }]);
    } catch (error) {
      console.error(`[dragon] keywords ${asset.path}: ${error.message}`);
    }
    if (my !== token) return;
    job = { ...job, tagged: (job.tagged || 0) + 1 };
  }
}

export function startScan(folderPath, { recursive = false, force = false, purpose = 'index' } = {}) {
  const root = canon(folderPath);
  const my = ++token;
  clearQueue();
  job = {
    path: root,
    recursive: !!recursive,
    purpose: purpose === 'keywords' ? 'keywords' : 'index',
    status: 'running',
    seen: 0,
    folders: 0,
    error: null,
    started: Date.now(),
  };
  walk(root, !!recursive, !!force, my)
    .then(async () => {
      if (my !== token) return;
      if (job?.purpose === 'keywords') {
        try {
          const imported = importAcdseeKeywords();
          if (imported.updated) console.log(`[dragon] Copied ACDSee keywords onto ${imported.updated} photos`);
        } catch (error) {
          console.error(`[dragon] ACDSee keywords: ${error.message}`);
        }
      }
      if (my !== token) return;
      if (job?.purpose === 'keywords') await tagRemaining(root, !!recursive, my);
      if (my !== token) return;
      job = { ...job, status: 'done', finished: Date.now() };
    })
    .catch((error) => {
      if (my !== token) return;
      job = { ...job, status: 'error', error: friendlyFsError(error), finished: Date.now() };
    });
  return job;
}
