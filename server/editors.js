import { spawn } from 'node:child_process';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  addUserEditor,
  editorRows,
  getAsset,
  getEditor,
  getSetting,
  markBuiltinsMissing,
  removeEditor,
  setEditorAvailable,
  setSetting,
  upsertEditor,
} from './db.js';
import { canon } from './paths.js';

const RULES = [
  { re: /^ACDSeeUltimate.*\.exe$/i, name: 'ACDSee Photo Studio Ultimate', order: 10 },
  { re: /^Photoshop\.exe$/i, name: 'Adobe Photoshop', order: 20 },
  { re: /^Lightroom\.exe$/i, name: 'Adobe Lightroom Classic', order: 30 },
  { re: /^Luminar Neo\.exe$/i, name: 'Luminar Neo', order: 40 },
  { re: /^photocraft\.exe$/i, name: 'PhotoCraft', order: 45 },
  { re: /^FlyPhotos\.exe$/i, name: 'FlyPhotos', order: 55 },
  { re: /^Capture One.*\.exe$/i, name: 'Capture One', order: 50 },
  { re: /^i_view64\.exe$/i, name: 'IrfanView', order: 60 },
  { re: /^ON1 Photo RAW.*\.exe$/i, name: (file) => file.replace(/\.exe$/i, ''), order: 70 },
  { re: /^ON1 Effects .*\.exe$/i, name: (file) => file.replace(/\.exe$/i, ''), order: 80 },
  { re: /^ON1 NoNoise.*\.exe$/i, name: (file) => file.replace(/\.exe$/i, ''), order: 90 },
  { re: /^DxO\.PhotoLab.*\.exe$/i, name: 'DxO PhotoLab', order: 100 },
  { re: /^gimp-.*\.exe$/i, name: 'GIMP', order: 110 },
  { re: /^PaintDotNet\.exe$/i, name: 'Paint.NET', order: 120 },
  { re: /^darktable\.exe$/i, name: 'darktable', order: 130 },
  { re: /^rawtherapee\.exe$/i, name: 'RawTherapee', order: 140 },
  { re: /^Photo\.exe$/i, pathRe: /affinity/i, name: 'Affinity Photo', order: 150 },
  { re: /^Nik \d+ .+\.exe$/i, name: (file) => file.replace(/\.exe$/i, ''), order: 300 },
  { re: /^mspaint\.exe$/i, name: 'Paint', order: 400 },
];

const ROOTS = [
  'C:\\Program Files\\ACD Systems',
  'C:\\Program Files\\Adobe',
  'C:\\Program Files\\IrfanView',
  'C:\\Program Files\\Skylum',
  'C:\\Program Files\\ON1',
  'C:\\Program Files\\DxO',
  'C:\\Program Files\\Capture One',
  'C:\\Program Files\\Phase One',
  'C:\\Program Files\\GIMP 2',
  'C:\\Program Files\\GIMP 3',
  'C:\\Program Files\\paint.net',
  'C:\\Program Files\\darktable',
  'C:\\Program Files\\RawTherapee',
  'C:\\Program Files\\Affinity',
  'C:\\Program Files\\ArtCraft',
  'C:\\Program Files\\RYFTools',
  'C:\\Program Files (x86)\\Adobe',
  'C:\\Program Files (x86)\\IrfanView',
];

const DIRECT = [
  'C:\\Windows\\System32\\mspaint.exe',
  'C:\\Windows\\Sysnative\\mspaint.exe',
];

const SKIP_WALK = /plug-ins?|node_modules|exiftool_files|redist|resources|locales/i;

export function suggestEditorName(exePath) {
  const file = path.basename(exePath);
  for (const rule of RULES) {
    if (!rule.re.test(file)) continue;
    if (rule.pathRe && !rule.pathRe.test(exePath)) continue;
    return typeof rule.name === 'function' ? rule.name(file) : rule.name;
  }
  return file.replace(/\.exe$/i, '');
}

function matchRule(exePath) {
  const file = path.basename(exePath);
  if (/qtwebengine|crashpad|createdump|exiftool|exiv2|vcredist|vc_redist|maintenance|unins|setup|installer|systeminfo|mlmodels|opencl|nondestructive|iavwindow|nikappcommon|palette/i.test(file)) {
    return null;
  }
  for (const rule of RULES) {
    if (!rule.re.test(file)) continue;
    if (rule.pathRe && !rule.pathRe.test(exePath)) continue;
    const name = typeof rule.name === 'function' ? rule.name(file) : rule.name;
    return { name, order: rule.order };
  }
  return null;
}

async function walk(dir, depth, found) {
  if (depth < 0 || !fs.existsSync(dir)) return;
  let entries;
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_WALK.test(entry.name)) continue;
      await walk(full, depth - 1, found);
      continue;
    }
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.exe')) continue;
    const rule = matchRule(full);
    if (!rule) continue;
    found.set(full.toLowerCase(), { exePath: full, ...rule });
  }
}

export async function discoverEditors() {
  const found = new Map();
  for (const root of ROOTS) await walk(root, 4, found);
  for (const file of DIRECT) {
    if (!fs.existsSync(file)) continue;
    const rule = matchRule(file);
    if (rule) found.set(file.toLowerCase(), { exePath: file, ...rule });
  }
  markBuiltinsMissing();
  const usedNames = new Set();
  for (const item of found.values()) {
    let name = item.name;
    if (usedNames.has(name.toLowerCase())) name = `${name} (${path.basename(path.dirname(item.exePath))})`;
    usedNames.add(name.toLowerCase());
    upsertEditor({ name, exePath: item.exePath, args: '"{file}"', sortOrder: item.order, builtin: true });
  }
  for (const editor of editorRows()) {
    if (editor.builtin) continue;
    setEditorAvailable(editor.exePath, fs.existsSync(editor.exePath));
  }
  return listEditors();
}

export function listEditors() {
  const lastEditorId = Number(getSetting('lastEditorId') || 0) || null;
  const editors = editorRows()
    .filter((editor) => editor.available && fs.existsSync(editor.exePath))
    .map(({ id, name, exePath, args, builtin, sortOrder }) => ({ id, name, exePath, args, builtin, sortOrder }));
  editors.sort((a, b) => (b.id === lastEditorId) - (a.id === lastEditorId) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  return { editors, lastEditorId };
}

function splitArgs(input) {
  const args = [];
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match = pattern.exec(input);
  while (match) {
    args.push(match[1] ?? match[2] ?? match[3]);
    match = pattern.exec(input);
  }
  return args.filter((arg) => arg.length);
}

function buildArgs(template, file) {
  const raw = template && template.trim() ? template : '"{file}"';
  if (!raw.includes('{file}')) return [...splitArgs(raw), file];
  return splitArgs(raw.replaceAll('{file}', file));
}

function spawnEditor(exe, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, {
      detached: true,
      stdio: 'ignore',
      cwd: path.dirname(exe),
      windowsHide: false,
    });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve(child.pid ?? null);
    });
  });
}

export async function openInEditor(editorId, assetId) {
  const editor = getEditor(Number(editorId));
  const asset = getAsset(Number(assetId));
  if (!editor || !editor.available) throw new Error('That editor is not available.');
  if (!asset || asset.missing) throw new Error('That photo is not in the catalog.');
  if (!fs.existsSync(asset.path)) throw new Error('The photo file is not available. If it is on a network drive, check the connection.');
  if (!fs.existsSync(editor.exePath)) throw new Error(`${editor.name} was not found at ${editor.exePath}`);
  const pid = await spawnEditor(editor.exePath, buildArgs(editor.args, asset.path));
  setSetting('lastEditorId', String(editor.id));
  return { pid, editor: editor.name, file: asset.path };
}

export function rememberEditor({ name, exePath, args }) {
  const exe = canon(exePath);
  if (!exe.toLowerCase().endsWith('.exe')) throw new Error('Choose an application (.exe).');
  if (!fs.existsSync(exe) || !fs.statSync(exe).isFile()) throw new Error('That program was not found.');
  const display = (name || suggestEditorName(exe)).trim().slice(0, 80);
  if (!display) throw new Error('The editor needs a name.');
  const id = addUserEditor({ name: display, exePath: exe, args: args || '"{file}"' });
  return { id, ...listEditors() };
}

export function deleteEditor(id) {
  removeEditor(Number(id));
  if (Number(getSetting('lastEditorId')) === Number(id)) setSetting('lastEditorId', '');
  return listEditors();
}

function psQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

export function openWithDefault(assetId) {
  const asset = getAsset(Number(assetId));
  if (!asset || !fs.existsSync(asset.path)) throw new Error('The photo file is not available.');
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', `Start-Process -FilePath ${psQuote(asset.path)}`],
      { windowsHide: true },
      (error) => (error ? reject(new Error('Windows could not open this photo with the default app.')) : resolve({ file: asset.path })),
    );
  });
}

export function revealInExplorer(assetId) {
  const asset = getAsset(Number(assetId));
  if (!asset || !fs.existsSync(asset.path)) throw new Error('The photo file is not available.');
  const child = spawn('explorer.exe', [`/select,${asset.path}`], { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  return { file: asset.path };
}

export function revealFolder(folderPath) {
  const folder = canon(folderPath);
  if (!fs.existsSync(folder)) throw new Error('That folder is not available.');
  const child = spawn('explorer.exe', [folder], { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  return { folder };
}

export function pickExecutable() {
  const script = `
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Title = 'Add a photo editor'
$dialog.Filter = 'Applications (*.exe)|*.exe'
$dialog.CheckFileExists = $true
$dialog.Multiselect = $false
$dialog.InitialDirectory = $env:ProgramFiles
$result = $dialog.ShowDialog()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  Write-Output $dialog.FileName
}
`;
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', script],
      { windowsHide: false, timeout: 180000 },
      (error, stdout) => {
        if (error?.killed) return reject(new Error('The editor picker was closed.'));
        if (error && !stdout) return reject(error);
        const exePath = String(stdout || '').trim();
        if (!exePath) return resolve({ cancelled: true });
        resolve({ cancelled: false, exePath, suggestedName: suggestEditorName(exePath) });
      },
    );
  });
}
