// Runs after `vite build`: writes a Brotli and a gzip copy next to every text asset, at maximum quality. server.mjs sends
// them as they are, so a new container answers its first visitor with the smallest files and spends no CPU on it.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const DIST = path.join(import.meta.dirname, 'dist');
const TEXT = /\.(html|m?js|css|json|svg|txt)$/;
let before = 0;
let after = 0;
for (const entry of readdirSync(DIST, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !TEXT.test(entry.name)) continue;
  const file = path.join(entry.parentPath, entry.name);
  const raw = readFileSync(file);
  if (raw.length < 1024) continue;
  const br = brotliCompressSync(raw, {
    params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY },
  });
  writeFileSync(`${file}.br`, br);
  writeFileSync(`${file}.gz`, gzipSync(raw, { level: 9 }));
  before += raw.length;
  after += br.length;
}
console.log(`precompressed ${Math.round(before / 1024)} KB to ${Math.round(after / 1024)} KB (Brotli)`);
