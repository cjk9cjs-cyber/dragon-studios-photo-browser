import fs from 'node:fs';
import path from 'node:path';
import { db, getSetting, setSetting } from './db.js';
import { RAW_EXTS } from './formats.js';
import { resetImageMemory } from './images.js';
import { dataDir, ensureDataDir } from './paths.js';

const imagesDir = path.join(dataDir, 'images');
const defaultBackupDir = path.join(dataDir, 'backups');

export function backupLocation() {
  const chosen = getSetting('backupDir') || '';
  return {
    folder: chosen || defaultBackupDir,
    custom: !!chosen,
    available: !chosen || fs.existsSync(chosen),
  };
}

function requireBackupFolder() {
  const location = backupLocation();
  if (location.custom && !location.available) {
    throw new Error('The backup folder is not available. Choose it again from the Database menu.');
  }
  return location.folder;
}
let busy = false;

function number(value) {
  if (typeof value === 'bigint') return Number(value);
  return Number(value) || 0;
}

function fileSize(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

function dirSize(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else total += fileSize(full);
    }
  }
  return total;
}

function insideImages(file) {
  if (!file) return false;
  const resolved = path.resolve(file);
  const root = path.resolve(imagesDir).toLowerCase();
  return resolved.toLowerCase().startsWith(`${root}${path.sep}`);
}

function removeCachedFile(file) {
  if (!insideImages(file)) return;
  fs.rmSync(file, { force: true });
}

async function exclusive(work) {
  if (busy) throw new Error('The catalog is already busy with another database task.');
  busy = true;
  try {
    return await work();
  } finally {
    busy = false;
  }
}

export function catalogInfo() {
  const raw = [...RAW_EXTS];
  const counts = db.prepare(`
    SELECT
      SUM(CASE WHEN missing = 0 THEN 1 ELSE 0 END) AS photos,
      SUM(CASE WHEN missing = 1 THEN 1 ELSE 0 END) AS missing,
      SUM(CASE WHEN missing = 0 AND rating > 0 THEN 1 ELSE 0 END) AS rated,
      SUM(CASE WHEN missing = 0 AND ext IN (${raw.map(() => '?').join(',')}) THEN 1 ELSE 0 END) AS raw
    FROM assets
  `).get(...raw);
  const databaseBytes = ['catalog.db', 'catalog.db-wal', 'catalog.db-shm']
    .reduce((sum, name) => sum + fileSize(path.join(dataDir, name)), 0);
  const backups = backupLocation();
  let backupCount = 0;
  if (fs.existsSync(backups.folder)) {
    backupCount = fs.readdirSync(backups.folder).filter((name) => name.toLowerCase().endsWith('.db')).length;
  }
  return {
    path: path.join(dataDir, 'catalog.db'),
    folder: dataDir,
    photos: number(counts.photos),
    missing: number(counts.missing),
    rated: number(counts.rated),
    raw: number(counts.raw),
    databaseBytes,
    cacheBytes: dirSize(imagesDir),
    backupCount,
    backupBytes: dirSize(backups.folder),
    backupFolder: backups.folder,
    backupCustom: backups.custom,
    cacheEpoch: Number(getSetting('cacheEpoch') || 0) || 0,
  };
}

export function cacheEpoch() {
  return Number(getSetting('cacheEpoch') || 0) || 0;
}

export function compactCatalog() {
  return exclusive(async () => {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    db.exec('VACUUM');
    const info = catalogInfo();
    return { ...info, message: 'Catalog compacted.' };
  });
}

export function backupCatalog() {
  return exclusive(async () => {
    ensureDataDir();
    const folder = requireBackupFolder();
    fs.mkdirSync(folder, { recursive: true });
    const stamp = new Date();
    const pad = (part) => String(part).padStart(2, '0');
    const name = `catalog-${stamp.getFullYear()}-${pad(stamp.getMonth() + 1)}-${pad(stamp.getDate())}-${pad(stamp.getHours())}${pad(stamp.getMinutes())}${pad(stamp.getSeconds())}.db`;
    const dest = path.join(folder, name);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    db.exec(`VACUUM INTO '${dest.replaceAll("'", "''")}'`);
    return { file: dest, bytes: fileSize(dest), message: `Backup saved to ${dest}` };
  });
}

export function clearThumbnailCache() {
  return exclusive(async () => {
    const rows = db.prepare('SELECT thumb_path, preview_path FROM assets').all();
    db.exec('UPDATE assets SET thumb_path = NULL, preview_path = NULL');
    for (const row of rows) {
      removeCachedFile(row.thumb_path);
      removeCachedFile(row.preview_path);
    }
    if (fs.existsSync(imagesDir)) {
      for (const entry of fs.readdirSync(imagesDir)) {
        fs.rmSync(path.join(imagesDir, entry), { recursive: true, force: true });
      }
    }
    ensureDataDir();
    resetImageMemory();
    const next = (Number(getSetting('cacheEpoch') || 0) || 0) + 1;
    setSetting('cacheEpoch', String(next));
    return { removed: rows.length, cacheEpoch: next, message: 'Thumbnail cache cleared. Images rebuild as you browse. Ratings and captions stay in the catalog.' };
  });
}

export function removeMissingPhotos() {
  return exclusive(async () => {
    const rows = db.prepare('SELECT thumb_path, preview_path FROM assets WHERE missing = 1').all();
    const result = db.prepare('DELETE FROM assets WHERE missing = 1').run();
    for (const row of rows) {
      removeCachedFile(row.thumb_path);
      removeCachedFile(row.preview_path);
    }
    const removed = number(result.changes);
    return { removed, message: removed ? `Removed ${removed.toLocaleString()} missing photo${removed === 1 ? '' : 's'} from the catalog.` : 'No missing photos were in the catalog.' };
  });
}
