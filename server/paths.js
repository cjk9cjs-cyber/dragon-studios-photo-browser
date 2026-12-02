import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const networkLetters = new Set();

export function rememberDrives(drives) {
  networkLetters.clear();
  for (const drive of drives || []) {
    if (drive?.type === 'network' && typeof drive.path === 'string') {
      networkLetters.add(drive.path.slice(0, 2).toUpperCase());
    }
  }
}

export function isNetworkPath(value) {
  if (!value || typeof value !== 'string') return false;
  if (value.startsWith('\\\\')) return true;
  return networkLetters.has(value.slice(0, 2).toUpperCase());
}

export function isTransientFsError(error) {
  const code = error?.code;
  return code === 'EBUSY' || code === 'EIO' || code === 'EAGAIN' || code === 'UNKNOWN'
    || code === 'ETIMEDOUT' || code === 'ENETUNREACH' || code === 'ECONNRESET'
    || code === 'ENOBUFS' || code === 'ECONNABORTED';
}

export const dataDir = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'DragonStudios',
  'PhotoBrowser',
);

export function ensureDataDir() {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'images'), { recursive: true });
}

export function canon(input) {
  if (!input || typeof input !== 'string') {
    throw new Error('A folder path is required');
  }
  let value = input.trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1).trim();
  }
  if (value.startsWith('\\\\?\\')) value = value.slice(4);
  value = path.win32.normalize(value);
  if (/^[a-zA-Z]:/.test(value)) value = value[0].toUpperCase() + value.slice(1);
  if (/^[a-zA-Z]:$/.test(value)) value += '\\';
  if (value.length > 3 && (value.endsWith('\\') || value.endsWith('/'))) value = value.slice(0, -1);
  if (!path.win32.isAbsolute(value)) {
    throw new Error('Use a full path, such as D:\\Photos or \\\\server\\share');
  }
  return value;
}

export function friendlyFsError(error) {
  const code = error?.code;
  if (code === 'ENOENT') return 'That folder was not found. For a network folder, check the path and that the share is online.';
  if (code === 'EPERM' || code === 'EACCES') return 'Windows denied access to that folder.';
  if (code === 'ENOTDIR') return 'That path is a file, not a folder.';
  if (code === 'UNKNOWN' || code === 'ETIMEDOUT' || code === 'ENETUNREACH') {
    return 'The folder could not be reached. If it is on the network, check the connection and the share name.';
  }
  return error?.message || 'Could not open that folder';
}
