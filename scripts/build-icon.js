import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const svg = fs.readFileSync(path.join(root, 'electron', 'icon.svg'));
const sizes = [16, 24, 32, 48, 64, 128, 256];

function dibFromRgba(size, rgba) {
  const header = Buffer.alloc(40);
  const xorSize = size * size * 4;
  const maskStride = Math.ceil(size / 32) * 4;
  const andSize = maskStride * size;
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(xorSize + andSize, 20);
  const xor = Buffer.alloc(xorSize);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const src = ((size - 1 - y) * size + x) * 4;
      const dst = (y * size + x) * 4;
      xor[dst] = rgba[src + 2];
      xor[dst + 1] = rgba[src + 1];
      xor[dst + 2] = rgba[src];
      xor[dst + 3] = rgba[src + 3];
    }
  }
  return Buffer.concat([header, xor, Buffer.alloc(andSize)]);
}

const images = [];
for (const size of sizes) {
  const { data, info } = await sharp(svg, { density: 384 })
    .resize(size, size)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const dib = dibFromRgba(info.width, data);
  images.push({ size, dib });
  if (size === 256) {
    const png = await sharp(svg, { density: 384 }).resize(256, 256).png().toBuffer();
    fs.writeFileSync(path.join(root, 'electron', 'icon.png'), png);
    fs.mkdirSync(path.join(root, 'client', 'public'), { recursive: true });
    fs.writeFileSync(path.join(root, 'client', 'public', 'logo.png'), png);
  }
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
  entries.writeUInt32LE(image.dib.length, at + 8);
  entries.writeUInt32LE(offset, at + 12);
  offset += image.dib.length;
});

const ico = Buffer.concat([header, entries, ...images.map((image) => image.dib)]);
const dest = path.join(root, 'electron', 'icon.ico');
fs.writeFileSync(dest, ico);
console.log(`${dest} (${ico.length} bytes, ${images.length} sizes)`);
