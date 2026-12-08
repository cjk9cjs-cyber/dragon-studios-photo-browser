import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function privateKeyCandidates() {
  const candidates = [path.join(root, 'license-private.pem')];
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'DragonStudios', 'KeyMaker', 'license-private.pem'));
  }
  return candidates;
}

function privateKeyPath() {
  return privateKeyCandidates().find((candidate) => fs.existsSync(candidate)) || '';
}

export function backupPrivateKey(destination) {
  const privatePath = privateKeyPath();
  if (!privatePath) {
    throw new Error('The private license key is missing. Keep license-private.pem in the project folder.');
  }
  const dest = path.resolve(String(destination || ''));
  if (!dest || dest === path.parse(dest).root) throw new Error('Choose a place to save the backup.');
  if (path.resolve(privatePath) === dest) throw new Error('Choose a different place from the original signing key.');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(privatePath, dest);
  return dest;
}

export function issueLicense({ user, name }) {
  const privatePath = privateKeyPath();
  if (!privatePath) {
    throw new Error('The private license key is missing. Keep license-private.pem in the project folder.');
  }
  const sid = String(user || '').trim();
  if (!/^S-\d+(?:-\d+)+$/.test(sid)) {
    throw new Error('The license id should look like S-1-5-21-…');
  }
  const licensee = String(name || '').trim();
  const payload = Buffer.from(JSON.stringify({
    v: 1,
    product: 'dspb',
    kind: 'perpetual',
    user: sid,
    name: licensee,
  }));
  const privateKey = crypto.createPrivateKey(fs.readFileSync(privatePath));
  const signature = crypto.sign(null, payload, privateKey);
  return `DS1.${payload.toString('base64url')}.${signature.toString('base64url')}`;
}
