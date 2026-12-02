import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const nodeExe = process.execPath;

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: false });
  if (result.status !== 0) process.exit(result.status || 1);
}

fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.copyFileSync(nodeExe, path.join(root, 'build', 'node.exe'));
run(nodeExe, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build']);
run(nodeExe, [path.join(root, 'node_modules', 'electron-builder', 'cli.js'), '--win', 'nsis']);
console.log('Installer is in the release folder.');
