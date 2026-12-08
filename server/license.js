import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataDir, ensureDataDir } from './paths.js';

const TRIAL_MS = 30 * 24 * 60 * 60 * 1000;
const REG_KEY = 'HKCU\\Software\\SchmitForge\\DragonStudiosPhotoBrowser';
const publicKey = crypto.createPublicKey(
  fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'license-public.pem')),
);

let sidCache;

export function currentUserSid() {
  if (sidCache) return sidCache;
  const output = execFileSync('whoami', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });
  const match = output.match(/"(S-\d+(?:-\d+)+)"/);
  if (!match) throw new Error('Could not read the Windows user id.');
  sidCache = match[1];
  return sidCache;
}

function statePath() {
  ensureDataDir();
  return path.join(dataDir, 'license.json');
}

function readReg(name) {
  try {
    const output = execFileSync('reg', ['query', REG_KEY, '/v', name], {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const match = output.match(/REG_SZ\s+(\S.*?)\s*$/m);
    return match ? match[1].trim() : '';
  } catch {
    return '';
  }
}

function writeReg(name, value) {
  try {
    execFileSync('reg', ['add', REG_KEY, '/v', name, '/t', 'REG_SZ', '/d', value, '/f'], { windowsHide: true, stdio: 'ignore' });
  } catch {
    // The file copy still records the trial if the registry cannot be written.
  }
}

function parseTime(value) {
  const time = Date.parse(value || '');
  return Number.isFinite(time) ? time : 0;
}

function readState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath(), 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeState(state) {
  fs.writeFileSync(statePath(), JSON.stringify(state));
}

export function readLicenseToken(token, sid = currentUserSid()) {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'DS1') throw new Error('That license key is not valid.');
  let payload;
  let body;
  let signature;
  try {
    body = Buffer.from(parts[1], 'base64url');
    signature = Buffer.from(parts[2], 'base64url');
    payload = JSON.parse(body.toString('utf8'));
  } catch {
    throw new Error('That license key is not valid.');
  }
  const signed = crypto.verify(null, body, publicKey, signature);
  if (!signed || payload?.product !== 'dspb' || payload?.kind !== 'perpetual' || !payload?.user) {
    throw new Error('That license key is not valid.');
  }
  if (payload.user !== sid) throw new Error('That license is for a different Windows user.');
  return { name: String(payload.name || '').trim(), user: payload.user };
}

const HOUR = 60 * 60 * 1000;
let cachedStatus = null;
let cachedAt = 0;

function rememberTrial(state) {
  const now = Date.now();
  const fileStart = parseTime(state.trialStart);
  const fileSeen = parseTime(state.lastSeen);
  const consultRegistry = !fileStart || !fileSeen || now - fileSeen > HOUR || fileSeen - now > HOUR;
  const regStart = consultRegistry ? parseTime(readReg('TrialStart')) : 0;
  const regSeen = consultRegistry ? parseTime(readReg('LastSeen')) : 0;
  const storedStarts = [fileStart, regStart].filter(Boolean);
  const trialStart = storedStarts.length ? Math.min(...storedStarts) : now;
  const lastSeen = Math.max(now, fileSeen, regSeen);
  const storedSeen = Math.max(fileSeen, regSeen);
  const startChanged = trialStart !== fileStart;
  const seenMoved = !storedSeen || lastSeen - storedSeen > HOUR;
  if (startChanged || seenMoved) {
    const next = {
      ...state,
      trialStart: new Date(trialStart).toISOString(),
      lastSeen: new Date(lastSeen).toISOString(),
    };
    writeState(next);
    writeReg('TrialStart', next.trialStart);
    writeReg('LastSeen', next.lastSeen);
  }
  return { trialStart, lastSeen };
}

export function licenseStatus() {
  const now = Date.now();
  if (cachedStatus && now - cachedAt < 15000) return cachedStatus;
  const sid = currentUserSid();
  const state = readState();
  const clock = rememberTrial(state);
  const saved = String(state.license || '').trim();
  if (saved) {
    try {
      const license = readLicenseToken(saved, sid);
      cachedStatus = {
        state: 'licensed',
        daysLeft: null,
        trialEnds: '',
        licensee: license.name,
        licenseId: sid,
        perpetual: true,
      };
      cachedAt = now;
      return cachedStatus;
    } catch {
      // A stored key that no longer verifies falls through to the trial.
    }
  }
  const { trialStart, lastSeen } = clock;
  const ends = trialStart + TRIAL_MS;
  const left = ends - lastSeen;
  if (left <= 0) {
    cachedStatus = {
      state: 'expired',
      daysLeft: 0,
      trialEnds: new Date(ends).toISOString(),
      licensee: '',
      licenseId: sid,
      perpetual: false,
    };
  } else {
    cachedStatus = {
      state: 'trial',
      daysLeft: Math.ceil(left / (24 * 60 * 60 * 1000)),
      trialEnds: new Date(ends).toISOString(),
      licensee: '',
      licenseId: sid,
      perpetual: false,
    };
  }
  cachedAt = Date.now();
  return cachedStatus;
}

export function activateLicense(token) {
  const key = String(token || '').trim();
  if (!key) throw new Error('Enter a license key.');
  readLicenseToken(key);
  const state = readState();
  state.license = key;
  writeState(state);
  cachedStatus = null;
  return licenseStatus();
}
