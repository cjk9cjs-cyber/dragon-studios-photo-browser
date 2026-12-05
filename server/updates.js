import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir, ensureDataDir } from './paths.js';

export const APP_VERSION = '0.5.4';
const REPO = 'cjk9cjs-cyber/dragon-studios-photo-browser';
const LATEST_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_URL = `https://github.com/${REPO}/releases`;

const state = {
  phase: 'idle',
  progress: 0,
  message: `Current version ${APP_VERSION}`,
  updateAvailable: false,
  release: null,
  installerPath: '',
  error: '',
};

let checkPromise = null;
let downloadAbort = null;

function parseVersion(raw) {
  if (!raw) return null;
  let text = String(raw).trim();
  if (text[0] === 'v' || text[0] === 'V') text = text.slice(1);
  const cut = text.search(/[-+]/);
  if (cut >= 0) text = text.slice(0, cut);
  const parts = text.split('.').map((part) => Number.parseInt(part, 10));
  if (!parts.length || parts.some((part) => !Number.isInteger(part) || part < 0)) return null;
  while (parts.length < 3) parts.push(0);
  return parts.slice(0, 3);
}

function compareVersions(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

function formatVersion(parts) {
  return `${parts[0]}.${parts[1]}.${parts[2]}`;
}

function shaFromDigest(digest) {
  if (!digest || typeof digest !== 'string') return '';
  const match = digest.trim().match(/^sha256:([a-f0-9]{64})$/i);
  return match ? match[1] : '';
}

function pickInstaller(assets) {
  const exes = (assets || []).filter((asset) => String(asset.name || '').toLowerCase().endsWith('.exe'));
  return exes.find((asset) => /setup/i.test(asset.name)) || exes[0] || null;
}

function publicRelease(release) {
  if (!release) return null;
  return {
    version: release.version,
    tag: release.tag,
    name: release.name,
    notes: release.notes,
    htmlUrl: release.htmlUrl,
    installerName: release.installerName,
    installerSize: release.installerSize,
    hasInstaller: Boolean(release.installerUrl),
  };
}

export function updateStatus() {
  return {
    phase: state.phase,
    progress: state.progress,
    message: state.message,
    updateAvailable: state.updateAvailable,
    current: APP_VERSION,
    release: publicRelease(state.release),
    error: state.error,
  };
}

async function readLatest() {
  const response = await fetch(LATEST_URL, {
    signal: AbortSignal.timeout(12000),
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': `DragonStudiosPhotoBrowser/${APP_VERSION}`,
    },
  });
  if (response.status === 404) {
    throw new Error('No published update was found.');
  }
  if (!response.ok) {
    throw new Error(`Update check failed (HTTP ${response.status}).`);
  }
  return response.json();
}

async function runCheck() {
  if (state.phase === 'downloading') return updateStatus();
  state.phase = 'checking';
  state.error = '';
  try {
    const json = await readLatest();
    const current = parseVersion(APP_VERSION);
    const latest = parseVersion(json.tag_name);
    if (json.draft || !latest || !current) {
      state.updateAvailable = false;
      state.release = null;
      state.phase = 'idle';
      state.message = latest
        ? `You are up to date (${APP_VERSION}).`
        : `Could not read version from latest release tag '${json.tag_name || ''}'.`;
      if (!latest) state.phase = 'error';
      return updateStatus();
    }
    const asset = pickInstaller(json.assets);
    const newer = compareVersions(latest, current) > 0;
    state.release = {
      version: formatVersion(latest),
      tag: json.tag_name || '',
      name: json.name || `Dragon Studios Photo Browser ${formatVersion(latest)}`,
      notes: String(json.body || '').trim(),
      htmlUrl: json.html_url || RELEASES_URL,
      installerUrl: asset?.browser_download_url || '',
      installerName: asset?.name || '',
      installerSize: Number(asset?.size) || 0,
      installerSha256: shaFromDigest(asset?.digest),
    };
    state.updateAvailable = newer;
    if (newer) state.installerPath = '';
    state.message = newer
      ? `Update ${formatVersion(latest)} is available (you have ${APP_VERSION}).`
      : `You are up to date (${APP_VERSION}).`;
    state.phase = newer ? 'available' : 'idle';
    return updateStatus();
  } catch (error) {
    state.phase = 'error';
    state.error = error.name === 'TimeoutError' ? 'Update check timed out.' : (error.message || 'Update check failed.');
    state.message = state.error;
    return updateStatus();
  }
}

export function checkForUpdate() {
  if (state.phase === 'downloading') return Promise.resolve(updateStatus());
  if (!checkPromise) {
    checkPromise = runCheck().finally(() => {
      checkPromise = null;
    });
  }
  return checkPromise;
}

function updatesDir() {
  ensureDataDir();
  const dir = path.join(dataDir, 'updates');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export async function downloadUpdate() {
  if (!state.updateAvailable || !state.release?.installerUrl) {
    throw new Error('There is no update to download.');
  }
  if (state.phase === 'downloading') return updateStatus();
  const release = state.release;
  const safeName = path.basename(release.installerName || `DragonStudiosPhotoBrowser-Setup-${release.version}.exe`).replace(/[<>:"/\\|?*]/g, '_');
  const finalPath = path.join(updatesDir(), safeName);
  const partPath = `${finalPath}.part`;

  if (release.installerSha256 && fs.existsSync(finalPath)) {
    const actual = await sha256File(finalPath);
    if (actual.toLowerCase() === release.installerSha256.toLowerCase()) {
      state.installerPath = finalPath;
      state.progress = 100;
      state.phase = 'ready';
      state.message = `Verified ${safeName}.`;
      return updateStatus();
    }
  }

  state.phase = 'downloading';
  state.progress = 0;
  state.error = '';
  state.message = `Downloading ${release.version}…`;
  const controller = new AbortController();
  downloadAbort = controller;
  try {
    const response = await fetch(release.installerUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'application/octet-stream',
        'User-Agent': `DragonStudiosPhotoBrowser/${APP_VERSION}`,
      },
    });
    if (!response.ok || !response.body) throw new Error(`Download failed (HTTP ${response.status}).`);
    const total = Number(response.headers.get('content-length')) || release.installerSize || 0;
    const file = fs.createWriteStream(partPath);
    const reader = response.body.getReader();
    let downloaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      downloaded += value.byteLength;
      if (!file.write(Buffer.from(value))) {
        await new Promise((resolve) => file.once('drain', resolve));
      }
      if (total > 0) {
        state.progress = Math.min(100, Math.round((downloaded / total) * 100));
        state.message = `Downloading ${release.version}… ${state.progress}%`;
      }
    }
    await new Promise((resolve, reject) => {
      file.on('error', reject);
      file.end(resolve);
    });
    if (release.installerSha256) {
      const actual = await sha256File(partPath);
      if (actual.toLowerCase() !== release.installerSha256.toLowerCase()) {
        fs.rmSync(partPath, { force: true });
        throw new Error('Downloaded installer failed SHA-256 verification and was deleted.');
      }
    }
    fs.renameSync(partPath, finalPath);
    state.installerPath = finalPath;
    state.progress = 100;
    state.phase = 'ready';
    state.message = release.installerSha256 ? `Verified ${safeName}.` : `Downloaded ${safeName}.`;
    return updateStatus();
  } catch (error) {
    fs.rmSync(partPath, { force: true });
    if (error.name === 'AbortError') {
      state.phase = 'available';
      state.progress = 0;
      state.message = 'Update download canceled.';
      return updateStatus();
    }
    state.phase = 'error';
    state.error = error.message || 'Update download failed.';
    state.message = state.error;
    throw error;
  } finally {
    downloadAbort = null;
  }
}

export function cancelDownload() {
  downloadAbort?.abort();
}

function quoteCmd(value) {
  return `"${String(value).replace(/"/g, '')}"`;
}

// A .cmd file keeps the quotes intact. Passing them through cmd /c makes Windows look for "\\".
export function openWindowsTarget(file, { delay = false } = {}) {
  const script = path.join(updatesDir(), delay ? 'launch-setup.cmd' : `open-${Date.now()}.cmd`);
  const lines = ['@echo off'];
  if (delay) lines.push('ping 127.0.0.1 -n 4 >nul');
  lines.push(`start "" ${quoteCmd(file)}`);
  if (!delay) lines.push('del "%~f0"');
  fs.writeFileSync(script, `${lines.join('\r\n')}\r\n`, 'utf8');
  const child = spawn('cmd.exe', ['/d', '/c', script], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
}

export function launchInstaller() {
  if (!state.installerPath || !fs.existsSync(state.installerPath)) {
    throw new Error('Download the update before installing it.');
  }
  // Give this app time to quit before setup checks whether it is still running.
  openWindowsTarget(state.installerPath, { delay: true });
  return { ok: true, path: state.installerPath };
}

export function openReleasePage(url) {
  const target = url || state.release?.htmlUrl || RELEASES_URL;
  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    throw new Error('That release page could not be opened.');
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com' || !parsed.pathname.startsWith(`/${REPO}`)) {
    throw new Error('That release page could not be opened.');
  }
  openWindowsTarget(parsed.href);
  return { ok: true };
}
