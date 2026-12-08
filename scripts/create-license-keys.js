import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const privatePath = path.join(root, 'license-private.pem');
const publicPath = path.join(root, 'server', 'data', 'license-public.pem');

if (fs.existsSync(privatePath) && fs.existsSync(publicPath)) {
  console.log('License keys already exist.');
  process.exit(0);
}

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
fs.mkdirSync(path.dirname(publicPath), { recursive: true });
fs.writeFileSync(privatePath, privateKey.export({ type: 'pkcs8', format: 'pem' }));
fs.writeFileSync(publicPath, publicKey.export({ type: 'spki', format: 'pem' }));
console.log('Created the license signing keys.');
