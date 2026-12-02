import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const svg = fs.readFileSync(path.join(root, 'electron', 'icon.svg'));
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = [];

for (const size of sizes) {
  const buf = await sharp(svg, { density: 384 }).resize(size, size).png().toBuffer();
  images.push({ size, buf });
  if (size === 256) fs.writeFileSync(path.join(root, 'electron', 'icon.png'), buf);
}

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);

const entries = Buffer.alloc(16 * images.length);
let offset = header.length + entries.length;
images.forEach((image, index) => {
  const at = index * 16;
  const dim = image.size >= 256 ? 0 : image.size;
  entries.writeUInt8(dim, at);
  entries.writeUInt8(dim, at + 1);
  entries.writeUInt16LE(1, at + 4);
  entries.writeUInt16LE(32, at + 6);
  entries.writeUInt32LE(image.buf.length, at + 8);
  entries.writeUInt32LE(offset, at + 12);
  offset += image.buf.length;
});

const ico = Buffer.concat([header, entries, ...images.map((image) => image.buf)]);
const dest = path.join(root, 'electron', 'icon.ico');
fs.writeFileSync(dest, ico);
console.log(`${dest} (${ico.length} bytes, ${images.length} sizes)`);
