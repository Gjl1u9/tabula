#!/usr/bin/env node
// Records the raw footage for the promo video, scenes 1–3, from the web reader build:
//   1. Library with the three open-licensed atlases; open The Origin of Species.
//   2. Select Natural Selection: its links light up and the Folio opens.
//   3. Fit the map, then switch through the print editions.
// Writes video/out/raw-scenes-1-3.webm and a cue sheet (scene start times in ms) next to it,
// for the edit that adds camera moves and captions.
//
//   node scripts/build_site.mjs && node video/record.mjs
import fs from 'node:fs';
import path from 'node:path';
import { openStage, glide, clickAt, center, ORIGIN, root } from './stage.mjs';

const out = path.join(root, 'video', 'out');
const tmp = path.join(out, '.rec');
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

const { browser, context, page, errors } = await openStage({ video: tmp });
const t0 = Date.now();
const cues = [];
const cue = (name) => cues.push({ name, ms: Date.now() - t0 });
const hold = (ms) => page.waitForTimeout(ms);

// Scene 1: Library
cue('library');
await page.goto(ORIGIN + '/read/library.html', { waitUntil: 'networkidle' });
await hold(900);
const rows = page.locator('.c-plate-row');
const rowCenter = async (title) => {
  const box = await rows.filter({ hasText: title }).first().boundingBox();
  return { x: box.x + box.width * 0.42, y: box.y + box.height / 2 };
};
let p = await rowCenter('Flatland');
await glide(page, p.x, p.y, 650);
p = await rowCenter('On Liberty');
await glide(page, p.x, p.y, 420);
p = await rowCenter('The Origin of Species');
await clickAt(page, p.x, p.y, 420);
await hold(900);
p = await center(page, 'a.btn-primary:visible:has-text("Open Atlas")');
await clickAt(page, p.x, p.y, 800);
cue('open-atlas');
await page.waitForSelector('.city-node');
await hold(1600);

// Scene 2: select a landmark
cue('select-node');
const node = page.locator('.city-node').filter({ has: page.locator('text.city-label', { hasText: /^Natural Selection$/ }) }).locator('.node-core');
const nb = await node.boundingBox();
await clickAt(page, nb.x + nb.width / 2, nb.y + nb.height / 2, 900);
await hold(2600);

// Scene 3: editions
cue('editions');
p = await center(page, '#zoom-reset');
await clickAt(page, p.x, p.y, 700);
await hold(1100);
for (const ed of ['plate', 'blueprint', 'folio', 'chart']) {
  p = await center(page, `.ed-btn[data-edition="${ed}"]`);
  await clickAt(page, p.x, p.y, 480);
  await hold(1300);
}
await hold(700);
cue('end');

const video = page.video();
await context.close();
await browser.close();
const raw = path.join(out, 'raw-scenes-1-3.webm');
fs.renameSync(await video.path(), raw);
fs.rmSync(tmp, { recursive: true, force: true });
fs.writeFileSync(path.join(out, 'raw-scenes-1-3.cues.json'), JSON.stringify(cues, null, 2) + '\n');
console.log('wrote', path.relative(root, raw), cues.map((c) => `${c.name}@${(c.ms / 1000).toFixed(1)}s`).join(' '));
if (errors.length) { console.error(errors); process.exit(1); }
