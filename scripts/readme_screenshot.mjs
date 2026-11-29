#!/usr/bin/env node
// Captures the README screenshot from the web reader build (site/public/read/). A fresh browser
// profile has no imported atlases, so only the bundled examples can appear.
//
// The example is served from scripts/fixtures/what-is-real.en.atlas.json, an English copy of
// examples/what-is-real (same structure and verbatim excerpts), so the README shows English content.
// The page gets the macOS desktop layout (html.is-desktop-mac) plus traffic lights where the
// Electron window draws them (titleBarStyle hiddenInset, trafficLightPosition 14,15), and the
// result is framed as a window with rounded corners and a shadow on a transparent background.
//
//   node scripts/build_site.mjs && node scripts/readme_screenshot.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const site = path.join(root, 'site', 'public');
const ORIGIN = 'http://tabula.localhost';
const OVERRIDES = { '/read/examples/what-is-real.json': path.join(root, 'scripts', 'fixtures', 'what-is-real.en.atlas.json') };
const SHOTS = [
  { file: 'docs/assets/atlas-chart.png', url: '/read/?atlas=what-is-real&edition=chart&node=bohm-pilot-wave' },
];
const W = 1440, H = 900, MARGIN = 56;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png' };

if (!fs.existsSync(path.join(site, 'read', 'index.html'))) throw new Error('run node scripts/build_site.mjs first');

const TRAFFIC_LIGHTS = `
  const add = () => {
    document.documentElement.classList.add('is-desktop-mac');
    if (document.getElementById('shot-lights')) return;
    const box = document.createElement('div');
    box.id = 'shot-lights';
    box.style.cssText = 'position:fixed;left:14px;top:15px;display:flex;gap:8px;z-index:99999;pointer-events:none';
    for (const [fill, edge] of [['#ff5f57', '#e0443e'], ['#febc2e', '#dea123'], ['#28c840', '#1aab29']]) {
      const dot = document.createElement('span');
      dot.style.cssText = 'width:12px;height:12px;border-radius:50%;background:' + fill + ';box-shadow:inset 0 0 0 0.5px ' + edge;
      box.appendChild(dot);
    }
    document.body.appendChild(box);
  };
  document.addEventListener('DOMContentLoaded', add);
`;

const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, colorScheme: 'light' });
// Serve site/public from disk; nothing leaves the machine.
await context.route(`${ORIGIN}/**`, (route) => {
  let p = decodeURIComponent(new URL(route.request().url()).pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = OVERRIDES[p] || path.join(site, p);
  if (!file.startsWith(root) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
  route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
});
const errors = [];
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(TRAFFIC_LIGHTS);

const frame = await context.newPage();
for (const shot of SHOTS) {
  await page.goto(ORIGIN + shot.url, { waitUntil: 'networkidle' });
  await page.waitForSelector('.city-node');
  await page.waitForTimeout(1200); // folio transition
  await page.click('#zoom-reset'); // whole atlas in frame, selection kept
  await page.waitForTimeout(1200); // camera glide
  const png = (await page.screenshot()).toString('base64');

  // Window frame: rounded corners, hairline edge, and a soft shadow, on a transparent page.
  await frame.setViewportSize({ width: W + MARGIN * 2, height: H + MARGIN * 2 });
  await frame.setContent(`<style>html,body{margin:0;background:transparent}
    .win{position:absolute;left:${MARGIN}px;top:${MARGIN}px;width:${W}px;height:${H}px;border-radius:10px;overflow:hidden;
      box-shadow:0 0 0 0.5px rgba(0,0,0,.55),0 22px 48px rgba(0,0,0,.32),0 6px 14px rgba(0,0,0,.18)}
    .win img{display:block;width:100%;height:100%}
    .win::after{content:"";position:absolute;inset:0;border-radius:10px;box-shadow:inset 0 0 0 0.5px rgba(255,255,255,.16);pointer-events:none}
  </style><div class="win"><img src="data:image/png;base64,${png}"></div>`);
  await frame.waitForFunction(() => document.querySelector('img').complete);
  await frame.screenshot({ path: path.join(root, shot.file), omitBackground: true });
  console.log('wrote', shot.file);
}
await browser.close();
if (errors.length) { console.error(errors); process.exit(1); }
