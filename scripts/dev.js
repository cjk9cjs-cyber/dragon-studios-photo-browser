import { spawn } from 'node:child_process';
import fs from 'node:fs';
import process from 'node:process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const children = [];
let shuttingDown = false;

function run(args) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, PORT: process.env.PORT || '47321' },
    windowsHide: false,
  });
  children.push(child);
  child.on('exit', (code) => {
    if (!shuttingDown) shutdown(code ?? 0);
  });
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill();
  }
  setTimeout(() => process.exit(code), 250);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

run(['server/index.js']);
run(['node_modules/vite/bin/vite.js']);

const electronCli = path.join(root, 'node_modules', 'electron', 'cli.js');
if (fs.existsSync(electronCli)) {
  const child = spawn(process.execPath, [electronCli, '.'], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      DRAGON_URL: 'http://127.0.0.1:5173',
      PORT: process.env.PORT || '47321',
    },
    windowsHide: false,
  });
  children.push(child);
  child.on('exit', (code) => {
    if (!shuttingDown) shutdown(code ?? 0);
  });
}
