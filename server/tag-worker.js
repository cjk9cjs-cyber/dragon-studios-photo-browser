import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { env, pipeline } from '@huggingface/transformers';
import { dataDir } from './paths.js';

const labelFile = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'photo-labels.json');
const skip = new Set(['canon', 'model', 'black', 'white', 'blue', 'red', 'ink']);
const candidateLabels = JSON.parse(fs.readFileSync(labelFile, 'utf8'))
  .filter((label) => !skip.has(String(label).toLowerCase()));

env.cacheDir = path.join(dataDir, 'models');

const model = await pipeline('zero-shot-image-classification', 'Xenova/clip-vit-base-patch32');
const lines = readline.createInterface({ input: process.stdin });

lines.on('line', async (file) => {
  try {
    const ranked = await model(file, candidateLabels);
    let words = [];
    if (ranked.length && ranked[0].score >= (1 / ranked.length) * 4) {
      const floor = ranked[0].score * 0.22;
      words = ranked.filter((item) => item.score >= floor).slice(0, 5).map((item) => item.label);
    }
    process.stdout.write(`${JSON.stringify(words)}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ error: error.message })}\n`);
  }
});
