import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { getAsset } from './db.js';
import { ensureThumb } from './images.js';

const workerFile = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tag-worker.js');

let worker;
let pending = Promise.resolve();

function outputLines(child) {
  const lines = readline.createInterface({ input: child.stdout });
  const queue = [];
  let waiting = null;
  lines.on('line', (line) => {
    if (waiting) {
      const resolve = waiting;
      waiting = null;
      resolve(line);
    } else {
      queue.push(line);
    }
  });
  return () => new Promise((resolve) => {
    if (queue.length) resolve(queue.shift());
    else waiting = resolve;
  });
}

function startWorker() {
  const child = spawn(process.execPath, [workerFile], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
  const nextLine = outputLines(child);
  child.on('exit', () => {
    if (worker?.child === child) worker = null;
  });
  return { child, nextLine };
}

function getWorker() {
  if (!worker) worker = startWorker();
  return worker;
}

export function keywordsForImage(file) {
  const run = pending.then(async () => {
    const current = getWorker();
    current.child.stdin.write(`${file}\n`);
    const line = await current.nextLine();
    const parsed = JSON.parse(line);
    if (parsed?.error) throw new Error(parsed.error);
    return parsed;
  });
  pending = run.then(() => {}, () => {});
  return run;
}

export async function tagPhoto(asset) {
  const full = getAsset(asset.id) || asset;
  const thumb = await ensureThumb(full);
  return keywordsForImage(thumb);
}
