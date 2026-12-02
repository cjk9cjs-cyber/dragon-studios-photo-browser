import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isNetworkPath, isTransientFsError } from './paths.js';

const CACHE_MS = 8000;
const cache = new Map();
const inflight = new Map();

const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$OutputEncoding = [Console]::OutputEncoding
while ($null -ne ($dir = [Console]::In.ReadLine())) {
  if ($dir -eq '') { continue }
  try {
    $info = New-Object System.IO.DirectoryInfo $dir
    foreach ($item in $info.EnumerateFileSystemInfos()) {
      $isDir = ($item.Attributes -band [System.IO.FileAttributes]::Directory) -ne 0
      if ($isDir) {
        [Console]::Out.WriteLine('D' + [char]9 + $item.Name)
      } else {
        $ms = [math]::Round(($item.LastWriteTimeUtc.Ticks - 621355968000000000) / 10000)
        [Console]::Out.WriteLine('F' + [char]9 + $item.Length + [char]9 + $ms + [char]9 + $item.Name)
      }
    }
    [Console]::Out.WriteLine('.')
  } catch {
    $message = ($_.Exception.Message -replace '\\r|\\n', ' ')
    [Console]::Out.WriteLine('ERR' + [char]9 + $message)
    [Console]::Out.WriteLine('.')
  }
  [Console]::Out.Flush()
}
`;

let worker = null;
let stdout = '';
let pending = null;
let chain = Promise.resolve();

function killWorker() {
  const current = worker;
  worker = null;
  if (!current) return;
  current.stdout.off('data', onData);
  current.kill();
}

function onData(chunk) {
  stdout += chunk.toString('utf8');
  let split = stdout.indexOf('\n');
  while (split !== -1) {
    const line = stdout.slice(0, split).replace(/\r$/, '');
    stdout = stdout.slice(split + 1);
    if (pending) pending(line);
    split = stdout.indexOf('\n');
  }
}

function ensureWorker() {
  if (worker && !worker.killed) return worker;
  stdout = '';
  worker = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], {
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  });
  worker.stdout.on('data', onData);
  worker.on('exit', () => {
    worker = null;
    if (pending) pending(null);
  });
  return worker;
}

function askOnce(dir) {
  const timeoutMs = isNetworkPath(dir) ? 45000 : 20000;
  return new Promise((resolve, reject) => {
    const child = ensureWorker();
    const entries = [];
    let settled = false;
    const timer = setTimeout(() => {
      finish(Object.assign(new Error('The folder took too long to answer. If it is on the network, the share may be busy.'), { code: 'ETIMEDOUT' }));
      killWorker();
    }, timeoutMs);
    function finish(error, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      pending = null;
      if (error) reject(error);
      else resolve(value);
    }
    pending = (line) => {
      if (line == null) {
        finish(Object.assign(new Error('The folder listing stopped.'), { code: 'EIO' }));
        return;
      }
      if (line === '.') {
        finish(null, entries);
        return;
      }
      if (line.startsWith('ERR\t')) {
        finish(new Error(line.slice(4) || 'Could not open that folder'));
        return;
      }
      const parts = line.split('\t');
      if (parts[0] === 'D' && parts[1]) {
        entries.push({ name: parts.slice(1).join('\t'), directory: true, size: 0, mtimeMs: 0 });
      } else if (parts[0] === 'F' && parts.length >= 4) {
        entries.push({
          name: parts.slice(3).join('\t'),
          directory: false,
          size: Number(parts[1]) || 0,
          mtimeMs: Number(parts[2]) || 0,
        });
      }
    };
    child.stdin.write(`${dir}\n`, (error) => {
      if (error) finish(error);
    });
  });
}

async function listWithNode(dir) {
  const dirents = await fs.readdir(dir, { withFileTypes: true });
  const width = isNetworkPath(dir) ? 4 : 12;
  const entries = new Array(dirents.length);
  let cursor = 0;
  async function workerRun() {
    while (cursor < dirents.length) {
      const index = cursor;
      cursor += 1;
      const entry = dirents[index];
      const full = path.win32.join(dir, entry.name);
      let size = 0;
      let mtimeMs = 0;
      if (entry.isFile()) {
        try {
          const stat = await fs.stat(full);
          size = stat.size;
          mtimeMs = Math.round(stat.mtimeMs);
        } catch {
          entries[index] = null;
          continue;
        }
      }
      entries[index] = { name: entry.name, directory: entry.isDirectory(), size, mtimeMs };
    }
  }
  await Promise.all(Array.from({ length: Math.min(width, Math.max(dirents.length, 1)) }, workerRun));
  return entries.filter(Boolean);
}

async function readDirectory(dir) {
  try {
    const listed = await askOnce(dir);
    return listed;
  } catch (error) {
    if (isTransientFsError(error)) {
      try {
        return await askOnce(dir);
      } catch {
        // The share blipped. Fall through to the normal file API.
      }
    }
    return listWithNode(dir);
  }
}

export function listDirectory(dir, { fresh = false } = {}) {
  if (!fresh) {
    const cached = cache.get(dir);
    if (cached && Date.now() - cached.at < CACHE_MS) return Promise.resolve(cached.entries);
  } else {
    cache.delete(dir);
  }
  const pendingRead = inflight.get(dir);
  if (pendingRead) return pendingRead;
  const run = chain.then(() => readDirectory(dir)).then((entries) => {
    cache.set(dir, { at: Date.now(), entries });
    return entries;
  });
  chain = run.then(() => {}, () => {});
  inflight.set(dir, run);
  run.finally(() => inflight.delete(dir));
  return run;
}

export function closeListing() {
  killWorker();
}
