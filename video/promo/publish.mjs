#!/usr/bin/env node
// Copies the demo animation into the product page at site/public/demo/, with the map stills it
// uses as 1.5x JPEGs (the PNG stills are ~2 MB each). The product page embeds demo/index.html.
//
//   node video/stills.mjs && node video/promo/publish.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const out = path.join(root, 'site', 'public', 'demo');
const STILLS = ['antique', 'antique-natural-selection', 'antique-struggle-for-existence', 'antique-homology-embryology'];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'stills'), { recursive: true });
const html = fs.readFileSync(path.join(here, 'index.html'), 'utf8');
const tag = '<script src="data.js"></script>';
if (!html.includes(tag)) throw new Error('index.html: data.js script tag not found');
fs.writeFileSync(path.join(out, 'index.html'), html.replace(tag, `<script>window.STILL_EXT = 'jpg';</script>\n${tag}`));
for (const f of ['promo.js', 'data.js']) fs.copyFileSync(path.join(here, f), path.join(out, f));
for (const s of STILLS) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(here, 'stills', `${s}.png`), '-vf', 'scale=2160:-1', '-q:v', '3', path.join(out, 'stills', `${s}.jpg`)]);
}
const size = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
console.log(`site/public/demo: ${(size(out) / 1024).toFixed(0)} KB`);
