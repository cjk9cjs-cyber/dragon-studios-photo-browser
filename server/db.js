import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isRaw, LABELS, RAW_EXTS } from './formats.js';
import { dataDir, ensureDataDir } from './paths.js';

ensureDataDir();

const db = new DatabaseSync(path.join(dataDir, 'catalog.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA synchronous = NORMAL');
db.exec('PRAGMA busy_timeout = 4000');
db.exec(`
CREATE TABLE IF NOT EXISTS assets (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  folder_path TEXT NOT NULL,
  name TEXT NOT NULL,
  ext TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  mtime_ms INTEGER NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  taken_at TEXT,
  camera TEXT,
  lens TEXT,
  iso TEXT,
  shutter TEXT,
  aperture TEXT,
  focal_length TEXT,
  rating INTEGER NOT NULL DEFAULT 0,
  color_label TEXT,
  caption TEXT,
  keywords TEXT NOT NULL DEFAULT '[]',
  thumb_path TEXT,
  preview_path TEXT,
  meta_mtime_ms INTEGER,
  missing INTEGER NOT NULL DEFAULT 0,
  indexed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_assets_folder ON assets(folder_path);
CREATE INDEX IF NOT EXISTS idx_assets_rating ON assets(rating);
CREATE INDEX IF NOT EXISTS idx_assets_taken ON assets(taken_at);
CREATE INDEX IF NOT EXISTS idx_assets_missing ON assets(missing);

CREATE TABLE IF NOT EXISTS bookmarks (
  path TEXT PRIMARY KEY,
  label TEXT,
  added_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS editors (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  exe_path TEXT NOT NULL UNIQUE COLLATE NOCASE,
  args TEXT NOT NULL DEFAULT '"{file}"',
  sort_order INTEGER NOT NULL DEFAULT 100,
  builtin INTEGER NOT NULL DEFAULT 0,
  available INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
`);

const assetColumns = new Set(db.prepare('PRAGMA table_info(assets)').all().map((row) => row.name));
if (!assetColumns.has('exif_json')) db.exec('ALTER TABLE assets ADD COLUMN exif_json TEXT');

function num(value) {
  if (typeof value === 'bigint') return Number(value);
  return value;
}

function parseKeywords(value) {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function presentAsset(row) {
  if (!row) return null;
  return {
    id: num(row.id),
    path: row.path,
    folderPath: row.folder_path,
    name: row.name,
    ext: row.ext,
    size: num(row.size) || 0,
    mtimeMs: num(row.mtime_ms) || 0,
    width: row.width == null ? null : num(row.width),
    height: row.height == null ? null : num(row.height),
    takenAt: row.taken_at || null,
    camera: row.camera || null,
    lens: row.lens || null,
    iso: row.iso || null,
    shutter: row.shutter || null,
    aperture: row.aperture || null,
    focalLength: row.focal_length || null,
    rating: num(row.rating) || 0,
    colorLabel: row.color_label || null,
    caption: row.caption || '',
    keywords: parseKeywords(row.keywords),
    raw: isRaw(row.ext),
    missing: !!row.missing,
    thumbPath: row.thumb_path || null,
    previewPath: row.preview_path || null,
    metaMtimeMs: row.meta_mtime_ms == null ? null : num(row.meta_mtime_ms),
  };
}

const assetSelect = `
  id, path, folder_path, name, ext, size, mtime_ms, width, height, taken_at,
  camera, lens, iso, shutter, aperture, focal_length, rating, color_label,
  caption, keywords, thumb_path, preview_path, meta_mtime_ms, missing, indexed_at
`;

export function getAsset(id) {
  const row = db.prepare(`SELECT ${assetSelect} FROM assets WHERE id = ?`).get(id);
  return presentAsset(row);
}

export function getAssetRow(id) {
  return db.prepare(`SELECT ${assetSelect} FROM assets WHERE id = ?`).get(id);
}

const upsertAsset = db.prepare(`
  INSERT INTO assets (path, folder_path, name, ext, size, mtime_ms, missing, indexed_at)
  VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  ON CONFLICT(path) DO UPDATE SET
    folder_path = excluded.folder_path,
    name = excluded.name,
    ext = excluded.ext,
    size = excluded.size,
    mtime_ms = excluded.mtime_ms,
    missing = 0,
    indexed_at = excluded.indexed_at,
    thumb_path = CASE
      WHEN assets.mtime_ms = excluded.mtime_ms AND assets.size = excluded.size THEN assets.thumb_path
      ELSE NULL END,
    preview_path = CASE
      WHEN assets.mtime_ms = excluded.mtime_ms AND assets.size = excluded.size THEN assets.preview_path
      ELSE NULL END,
    meta_mtime_ms = CASE
      WHEN assets.mtime_ms = excluded.mtime_ms AND assets.size = excluded.size THEN assets.meta_mtime_ms
      ELSE NULL END,
    exif_json = CASE
      WHEN assets.mtime_ms = excluded.mtime_ms AND assets.size = excluded.size THEN assets.exif_json
      ELSE NULL END
`);

export function upsertPhotos(folder, photos) {
  const now = Date.now();
  db.exec('BEGIN');
  try {
    for (const photo of photos) {
      upsertAsset.run(photo.path, folder, photo.name, photo.ext, photo.size, photo.mtimeMs, now);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function markMissing(folder, seenPaths) {
  db.exec('BEGIN');
  try {
    db.exec('DROP TABLE IF EXISTS temp.seen_paths');
    db.exec('CREATE TEMP TABLE seen_paths (path TEXT PRIMARY KEY)');
    const insert = db.prepare('INSERT INTO seen_paths(path) VALUES (?)');
    for (const seen of seenPaths) insert.run(seen);
    db.prepare('UPDATE assets SET missing = 1 WHERE folder_path = ? AND path NOT IN (SELECT path FROM seen_paths)').run(folder);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function assetsNeedingWork(folder) {
  const rows = db.prepare(`
    SELECT ${assetSelect} FROM assets
    WHERE folder_path = ? AND missing = 0 AND (meta_mtime_ms IS NULL OR meta_mtime_ms != mtime_ms)
  `).all(folder);
  return rows.map(presentAsset);
}

export function invalidateFolder(folder) {
  db.prepare('UPDATE assets SET meta_mtime_ms = NULL WHERE folder_path = ?').run(folder);
}

export function saveMetadata(asset, meta) {
  const current = db.prepare('SELECT keywords, caption, rating, meta_mtime_ms FROM assets WHERE id = ?').get(asset.id);
  if (!current) return;
  const firstRead = current.meta_mtime_ms == null;
  let keywords = current.keywords || '[]';
  let caption = current.caption;
  let rating = num(current.rating) || 0;
  if ((keywords === '[]' || keywords === '') && meta.fileKeywords.length) keywords = JSON.stringify(meta.fileKeywords);
  if (firstRead) {
    if (!caption && meta.fileCaption) caption = meta.fileCaption;
    if (!rating && meta.fileRating) rating = Math.max(0, Math.min(5, meta.fileRating));
  }
  db.prepare(`
    UPDATE assets SET
      width = ?, height = ?, taken_at = ?, camera = ?, lens = ?, iso = ?,
      shutter = ?, aperture = ?, focal_length = ?, keywords = ?, caption = ?,
      rating = ?, meta_mtime_ms = ?, indexed_at = ?, exif_json = COALESCE(?, exif_json)
    WHERE id = ?
  `).run(
    meta.width,
    meta.height,
    meta.takenAt,
    meta.camera,
    meta.lens,
    meta.iso,
    meta.shutter,
    meta.aperture,
    meta.focalLength,
    keywords,
    caption,
    rating,
    asset.mtimeMs,
    Date.now(),
    meta.exif ? JSON.stringify(meta.exif) : null,
    asset.id,
  );
}

export function readExif(id) {
  const row = db.prepare('SELECT exif_json FROM assets WHERE id = ?').get(id);
  if (!row?.exif_json) return null;
  try {
    const parsed = JSON.parse(row.exif_json);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeExif(id, rows) {
  db.prepare('UPDATE assets SET exif_json = ? WHERE id = ?').run(JSON.stringify(rows), id);
}

export function markMetadataFailed(assetId, mtimeMs) {
  db.prepare('UPDATE assets SET meta_mtime_ms = ? WHERE id = ? AND (meta_mtime_ms IS NULL OR meta_mtime_ms != mtime_ms)').run(mtimeMs, assetId);
}

export function saveDerivative(assetId, kind, file, previous) {
  if (kind === 'thumb') {
    db.prepare('UPDATE assets SET thumb_path = ? WHERE id = ?').run(file, assetId);
  } else {
    db.prepare('UPDATE assets SET preview_path = ? WHERE id = ?').run(file, assetId);
  }
  if (previous && previous !== file) fs.unlink(previous, () => {});
}

const SORTS = {
  name: { expr: 'name COLLATE NOCASE', nulls: null },
  taken: { expr: 'taken_at', nulls: 'taken_at' },
  modified: { expr: 'mtime_ms', nulls: 'mtime_ms' },
  size: { expr: 'size', nulls: 'size' },
  rating: { expr: 'rating', nulls: null },
  type: { expr: 'ext COLLATE NOCASE', nulls: null },
  camera: { expr: 'camera COLLATE NOCASE', nulls: 'camera' },
};

export function queryAssets(options) {
  const where = ['missing = 0'];
  const params = [];
  if (options.folder) {
    where.push('folder_path = ?');
    params.push(options.folder);
  }
  if (options.catalog === 'rated') where.push('rating > 0');
  if (options.catalog === 'needs-keywords') where.push(`meta_mtime_ms IS NOT NULL AND (keywords = '[]' OR keywords = '')`);
  if (options.label) {
    where.push('color_label = ?');
    params.push(options.label);
  }
  if (options.rating) {
    where.push('rating >= ?');
    params.push(options.rating);
  }
  if (options.kind === 'raw' || options.kind === 'standard') {
    const raw = [...RAW_EXTS];
    where.push(`ext ${options.kind === 'raw' ? 'IN' : 'NOT IN'} (${raw.map(() => '?').join(',')})`);
    params.push(...raw);
  }
  if (options.q) {
    const like = `%${options.q.replace(/[%_]/g, '')}%`;
    where.push(`(
      name LIKE ? COLLATE NOCASE
      OR caption LIKE ? COLLATE NOCASE
      OR camera LIKE ? COLLATE NOCASE
      OR lens LIKE ? COLLATE NOCASE
      OR EXISTS (
        SELECT 1 FROM json_each(assets.keywords) AS keyword
        WHERE keyword.value LIKE ? COLLATE NOCASE
      )
    )`);
    params.push(like, like, like, like, like);
  }
  const sort = SORTS[options.sort] || SORTS.name;
  const direction = options.dir === 'asc' ? 'ASC' : 'DESC';
  const order = sort.nulls ? `(${sort.nulls} IS NULL), ${sort.expr} ${direction}` : `${sort.expr} ${direction}`;
  const whereSql = where.join(' AND ');
  const total = num(db.prepare(`SELECT COUNT(*) AS n FROM assets WHERE ${whereSql}`).get(...params).n);
  const limit = Math.max(1, Math.min(options.limit || 20000, 20000));
  const rows = db.prepare(`SELECT ${assetSelect} FROM assets WHERE ${whereSql} ORDER BY ${order} LIMIT ?`).all(...params, limit);
  return {
    assets: rows.map(presentAsset),
    total,
    truncated: total > rows.length,
  };
}

export function updateAssets(ids, patch) {
  const cleanIds = [...new Set(ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
  if (!cleanIds.length) return [];
  const sets = [];
  const params = [];
  if (patch.rating != null) {
    sets.push('rating = ?');
    params.push(Math.max(0, Math.min(5, Number(patch.rating) || 0)));
  }
  if ('colorLabel' in patch) {
    const label = patch.colorLabel || null;
    if (label && !LABELS.includes(label)) throw new Error('Unknown color label');
    sets.push('color_label = ?');
    params.push(label);
  }
  if ('caption' in patch) {
    sets.push('caption = ?');
    params.push(String(patch.caption ?? '').slice(0, 4000));
  }
  if ('keywords' in patch) {
    const words = Array.isArray(patch.keywords)
      ? patch.keywords.map((word) => String(word).trim()).filter(Boolean).slice(0, 50)
      : [];
    sets.push('keywords = ?');
    params.push(JSON.stringify(words));
  }
  if (!sets.length) return cleanIds.map(getAsset).filter(Boolean);
  db.prepare(`UPDATE assets SET ${sets.join(', ')} WHERE id IN (${cleanIds.map(() => '?').join(',')})`).run(...params, ...cleanIds);
  return cleanIds.map(getAsset).filter(Boolean);
}

export function catalogCount() {
  return num(db.prepare('SELECT COUNT(*) AS n FROM assets WHERE missing = 0').get().n);
}

export function listBookmarks() {
  return db.prepare('SELECT path, label, added_at FROM bookmarks ORDER BY label COLLATE NOCASE, path COLLATE NOCASE').all()
    .map((row) => ({ path: row.path, label: row.label, addedAt: num(row.added_at) }));
}

export function saveBookmark(bookmarkPath, label) {
  db.prepare(`
    INSERT INTO bookmarks (path, label, added_at) VALUES (?, ?, ?)
    ON CONFLICT(path) DO UPDATE SET label = excluded.label
  `).run(bookmarkPath, label, Date.now());
}

export function deleteBookmark(bookmarkPath) {
  db.prepare('DELETE FROM bookmarks WHERE path = ?').run(bookmarkPath);
}

export function emptyKeywordAssets() {
  return db.prepare(`
    SELECT id, path FROM assets
    WHERE missing = 0 AND (keywords = '[]' OR keywords = '')
  `).all();
}

export function fillEmptyKeywords(updates) {
  const stmt = db.prepare(`UPDATE assets SET keywords = ? WHERE id = ? AND (keywords = '[]' OR keywords = '')`);
  let updated = 0;
  const batch = 1000;
  for (let start = 0; start < updates.length; start += batch) {
    const slice = updates.slice(start, start + batch);
    db.exec('BEGIN');
    try {
      for (const update of slice) {
        const seen = new Set();
        const words = [];
        for (const word of update.keywords) {
          const cleaned = String(word || '').trim();
          const key = cleaned.toLowerCase();
          if (!cleaned || seen.has(key)) continue;
          seen.add(key);
          words.push(cleaned);
          if (words.length === 50) break;
        }
        if (!words.length) continue;
        updated += stmt.run(JSON.stringify(words), update.id).changes || 0;
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return updated;
}

export function countNeedingKeywords() {
  return num(db.prepare(`
    SELECT COUNT(*) AS n FROM assets
    WHERE missing = 0 AND meta_mtime_ms IS NOT NULL AND (keywords = '[]' OR keywords = '')
  `).get().n);
}

export function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row?.value ?? null;
}

export function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

export function editorRows() {
  return db.prepare('SELECT id, name, exe_path, args, sort_order, builtin, available FROM editors ORDER BY sort_order, name COLLATE NOCASE').all()
    .map((row) => ({
      id: num(row.id),
      name: row.name,
      exePath: row.exe_path,
      args: row.args,
      sortOrder: num(row.sort_order) || 0,
      builtin: !!row.builtin,
      available: !!row.available,
    }));
}

export function getEditor(id) {
  return editorRows().find((editor) => editor.id === Number(id)) || null;
}

export function upsertEditor({ name, exePath, args, sortOrder, builtin }) {
  db.prepare(`
    INSERT INTO editors (name, exe_path, args, sort_order, builtin, available)
    VALUES (?, ?, ?, ?, ?, 1)
    ON CONFLICT(exe_path) DO UPDATE SET
      available = 1,
      sort_order = CASE WHEN editors.builtin = 1 THEN excluded.sort_order ELSE editors.sort_order END,
      name = CASE WHEN editors.builtin = 1 THEN excluded.name ELSE editors.name END
  `).run(name, exePath, args || '"{file}"', sortOrder ?? 100, builtin ? 1 : 0);
}

export function addUserEditor({ name, exePath, args }) {
  db.prepare(`
    INSERT INTO editors (name, exe_path, args, sort_order, builtin, available)
    VALUES (?, ?, ?, 40, 0, 1)
    ON CONFLICT(exe_path) DO UPDATE SET
      name = excluded.name,
      args = excluded.args,
      available = 1
  `).run(name, exePath, args || '"{file}"');
  const row = db.prepare('SELECT id FROM editors WHERE exe_path = ? COLLATE NOCASE').get(exePath);
  return num(row.id);
}

export function removeEditor(id) {
  db.prepare('DELETE FROM editors WHERE id = ?').run(id);
}

export function markBuiltinsMissing() {
  db.prepare('UPDATE editors SET available = 0 WHERE builtin = 1').run();
}

export function setEditorAvailable(exePath, available) {
  db.prepare('UPDATE editors SET available = ? WHERE exe_path = ? COLLATE NOCASE').run(available ? 1 : 0, exePath);
}

export { db };
