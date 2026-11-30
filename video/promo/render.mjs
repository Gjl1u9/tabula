#!/usr/bin/env node
// Renders video/promo/index.html frame by frame into an MP4 (H.264, 1920×1080, 30 fps).
// Each frame seeks the page's timeline to an exact time, so the output does not depend on how fast
// the machine renders.
//
//   node video/promo/render.mjs                    -> video/out/tabula-promo.mp4
//   node video/promo/render.mjs --sheet 1,5,9 out.png  contact sheet of those times (seconds)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const FPS = 30;
const args = process.argv.slice(2);

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(pathToFileURL(path.join(here, 'index.html')).href + '?render', { waitUntil: 'networkidle' });
await page.evaluate(() => window.__ready);
const D = await page.evaluate(() => window.__D);
const frame = async (t) => { await page.evaluate((x) => window.__seek(x), t); return page.screenshot({ type: 'png' }); };

if (args[0] === '--sheet') {
  const times = args[1].split(',').map(Number);
  const outFile = args[2];
  const tmp = fs.mkdtempSync(path.join(path.dirname(outFile), 'sheet-'));
  for (const [i, t] of times.entries()) fs.writeFileSync(path.join(tmp, `${String(i).padStart(3, '0')}.png`), await frame(t));
  const cols = Math.min(4, times.length);
  await run('ffmpeg', ['-v', 'error', '-y', '-framerate', '1', '-i', path.join(tmp, '%03d.png'), '-vf', `scale=640:-1,tile=${cols}x${Math.ceil(times.length / cols)}:padding=6:color=white`, '-frames:v', '1', outFile]);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('sheet', outFile);
} else {
  const outDir = path.join(root, 'video', 'out');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'tabula-promo.mp4');
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outFile], { stdio: ['pipe', 'inherit', 'inherit'] });
  const n = Math.round(D * FPS);
  for (let i = 0; i < n; i++) {
    const buf = await frame(i / FPS);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (i % 60 === 0) process.stdout.write(`\r${i}/${n}`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  console.log(`\nwrote ${path.relative(root, outFile)} (${n} frames)`);
}
await browser.close();
if (errors.length) { console.error(errors); process.exit(1); }

function run(cmd, a) { return new Promise((res, rej) => { const p = spawn(cmd, a, { stdio: 'inherit' }); p.on('close', (c) => (c ? rej(new Error(cmd + ' ' + c)) : res())); }); }
