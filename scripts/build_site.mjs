#!/usr/bin/env node
// Builds the website copy of the reader into site/public/read/, served at /read.
// It is the same app/ the desktop shell loads, with window.TABULA_STATIC set so it reads
// the example atlases from plain JSON files (a static host cannot answer /api/atlas?id=).
// Atlases a visitor imports stay in that browser's storage. The output is not committed.
//
//   node scripts/build_site.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.join(root, 'app');
const out = path.join(root, 'site', 'public', 'read');

const FILES = ['library.html', 'index.html', 'library.js', 'library.css', 'app.js', 'graph.js', 'storage.js', 'styles.css', 'make-atlas.js', 'favicon.svg'];
const FLAG = '<script>window.TABULA_STATIC = true;</script>\n  <script src="storage.js"></script>';

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'examples'), { recursive: true });

for (const f of FILES) {
  let text = fs.readFileSync(path.join(app, f), 'utf8');
  if (f.endsWith('.html')) {
    const tag = '<script src="storage.js"></script>';
    if (text.split(tag).length !== 2) throw new Error(`${f}: expected one ${tag}`);
    text = text.replace(tag, FLAG);
  }
  fs.writeFileSync(path.join(out, f), text);
}

// Examples: one JSON file each, an index, and their portraits (atlases refer to portraits/<file>).
const index = [];
const portraits = new Map();
for (const id of fs.readdirSync(path.join(root, 'examples')).sort()) {
  const dir = path.join(root, 'examples', id);
  const file = path.join(dir, 'atlas.json');
  if (!fs.existsSync(file)) continue;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  index.push({ id, title: data.meta?.title || id, mode: data.meta?.mode || 'source' });
  fs.copyFileSync(file, path.join(out, 'examples', `${id}.json`));
  const pdir = path.join(dir, 'portraits');
  if (!fs.existsSync(pdir)) continue;
  fs.mkdirSync(path.join(out, 'portraits'), { recursive: true });
  for (const p of fs.readdirSync(pdir)) {
    if (portraits.has(p)) throw new Error(`portrait ${p} is in both ${portraits.get(p)} and ${id}`);
    portraits.set(p, id);
    fs.copyFileSync(path.join(pdir, p), path.join(out, 'portraits', p));
  }
}
fs.writeFileSync(path.join(out, 'examples', 'index.json'), JSON.stringify({ atlases: index }));
console.log(`site/public/read: ${FILES.length} app files, ${index.length} examples, ${portraits.size} portraits`);
