import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyKeywordAssets, fillEmptyKeywords } from './db.js';

const classFile = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'oid-classes.csv');

function catalogDir() {
  const root = path.join(process.env.LOCALAPPDATA || '', 'ACD Systems', 'Catalogs');
  if (!fs.existsSync(root)) return null;
  let best = null;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name, 'Default');
    const joinFile = path.join(dir, 'JoinKEKeywordAsset1.dbf');
    if (!fs.existsSync(joinFile)) continue;
    const stamp = fs.statSync(joinFile).mtimeMs;
    if (!best || stamp > best.stamp) best = { dir, stamp };
  }
  return best?.dir || null;
}

function openTable(file) {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(32);
  fs.readSync(fd, head, 0, 32, 0);
  const records = head.readUInt32LE(4);
  const headerSize = head.readUInt16LE(8);
  const recordSize = head.readUInt16LE(10);
  const header = Buffer.alloc(headerSize);
  fs.readSync(fd, header, 0, headerSize, 0);
  const fields = [];
  let offset = 32;
  while (offset + 32 <= headerSize && header[offset] !== 0x0d) {
    fields.push({
      name: header.subarray(offset, offset + 11).toString('latin1').replace(/\0.*/, ''),
      type: String.fromCharCode(header[offset + 11]),
      length: header.readUInt16LE(offset + 16),
    });
    offset += 32;
  }
  return { fd, records, headerSize, recordSize, fields };
}

function eachRecord(table, visit) {
  const { fd, records, headerSize, recordSize, fields } = table;
  const recordsPerChunk = Math.max(1, Math.floor((8 * 1024 * 1024) / recordSize));
  const chunk = Buffer.alloc(recordsPerChunk * recordSize);
  let index = 0;
  while (index < records) {
    const count = Math.min(recordsPerChunk, records - index);
    fs.readSync(fd, chunk, 0, count * recordSize, headerSize + index * recordSize);
    for (let row = 0; row < count; row += 1) {
      const start = row * recordSize;
      if (chunk[start] === 0x2a) continue;
      const record = {};
      let at = start + 1;
      for (const field of fields) {
        const slice = chunk.subarray(at, at + field.length);
        if (field.type === 'C') record[field.name] = slice.toString('latin1').replace(/\0/g, '').trim();
        else if (field.type === 'B') record[field.name] = slice.readDoubleLE(0);
        else if (field.type === 'I') record[field.name] = slice.readInt32LE(0);
        at += field.length;
      }
      visit(record);
    }
    index += count;
  }
  fs.closeSync(fd);
}

function loadClasses() {
  const classes = new Map();
  if (!fs.existsSync(classFile)) return classes;
  for (const line of fs.readFileSync(classFile, 'utf8').split(/\r?\n/)) {
    const comma = line.indexOf(',');
    if (comma <= 0) continue;
    classes.set(line.slice(0, comma).trim(), line.slice(comma + 1).trim());
  }
  return classes;
}

function labelFor(name, classes) {
  const cleaned = String(name || '').trim();
  if (!cleaned || /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(cleaned)) return null;
  if (cleaned.startsWith('/m/') || cleaned.startsWith('/g/')) return classes.get(cleaned) || null;
  return cleaned;
}

function driveRoots() {
  const roots = new Map();
  try {
    const output = execFileSync('net', ['use'], { encoding: 'utf8', windowsHide: true });
    for (const match of output.matchAll(/\s([A-Z]):\s+(\\\\[^\s]+)/gi)) {
      roots.set(match[1].toLowerCase(), match[2].replace(/[\\/]+$/, '').toLowerCase());
    }
  } catch {
    // Local catalogs still match when no network drives are connected.
  }
  return roots;
}

function norm(value) {
  const slash = String(value || '').replace(/\//g, '\\');
  const unc = slash.startsWith('\\\\');
  const collapsed = slash.replace(/\\+/g, '\\').replace(/\\$/, '');
  return (unc ? `\\${collapsed}` : collapsed).toLowerCase();
}

function wantedKeys(assetPath, roots) {
  const keys = [norm(assetPath)];
  const match = /^([a-z]):\\(.*)$/i.exec(assetPath);
  const root = match && roots.get(match[1].toLowerCase());
  if (root) keys.push(norm(`${root}\\${match[2]}`));
  return keys;
}

function folderPaths(dir) {
  const roots = new Map();
  eachRecord(openTable(path.join(dir, 'FolderRoot.dbf')), (row) => {
    roots.set(row.FOLD_RT_ID, row.SYS_PATH || '');
  });
  const folders = [];
  eachRecord(openTable(path.join(dir, 'Folder.dbf')), (row) => folders.push(row));
  const byId = new Map(folders.map((folder) => [folder.FOLDER_ID, folder]));
  const paths = new Map();
  for (const folder of folders) {
    const names = [];
    let current = folder;
    const seen = new Set();
    while (current && !seen.has(current.FOLDER_ID)) {
      seen.add(current.FOLDER_ID);
      if (current.NAME) names.push(current.NAME);
      current = byId.get(current.PRNT_ID);
    }
    names.reverse();
    const root = roots.get(folder.FOLD_RT_ID) || '';
    const body = names.join('\\').replace(/^\\+/, '');
    let full = body;
    if (root.startsWith('\\\\')) full = `\\\\${root.replace(/^\\+/, '')}\\${body}`;
    else if (root) full = `${root.replace(/[\\]+$/, '')}\\${body}`;
    paths.set(folder.FOLDER_ID, full);
  }
  return paths;
}

export function importAcdseeKeywords({ write = true } = {}) {
  const dir = catalogDir();
  if (!dir) return { updated: 0, matched: 0 };
  const classes = loadClasses();
  const roots = driveRoots();
  const wanted = new Map();
  for (const asset of emptyKeywordAssets()) {
    for (const key of wantedKeys(asset.path, roots)) wanted.set(key, asset.id);
  }
  const folders = folderPaths(dir);
  const names = new Map();
  eachRecord(openTable(path.join(dir, 'KEKeyword1.dbf')), (row) => {
    const label = labelFor(row.NAME, classes);
    if (label) names.set(row.KEKW_ID, label);
  });
  const assetIds = new Map();
  eachRecord(openTable(path.join(dir, 'Asset.dbf')), (row) => {
    const folder = folders.get(row.FOLDER_ID);
    if (!folder || !row.NAME) return;
    const key = norm(`${folder}\\${row.NAME}`);
    const id = wanted.get(key);
    if (id) assetIds.set(row.ASSET_ID, id);
  });
  const grouped = new Map();
  eachRecord(openTable(path.join(dir, 'JoinKEKeywordAsset1.dbf')), (row) => {
    const id = assetIds.get(row.ASSET_ID);
    const label = names.get(row.KEKW_ID);
    if (!id || !label) return;
    const list = grouped.get(id);
    if (list) list.push(label);
    else grouped.set(id, [label]);
  });
  const updates = [...grouped.entries()].map(([id, keywords]) => ({ id, keywords }));
  const updated = write ? fillEmptyKeywords(updates) : 0;
  return { updated, matched: updates.length };
}
