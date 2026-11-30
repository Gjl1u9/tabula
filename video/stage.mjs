// Shared stage for the video scripts: the web reader build (site/public/read/) served from disk,
// with its examples replaced by the open-licensed English atlases in video/atlases/, the macOS
// desktop layout and traffic lights, and a drawn cursor (Playwright's own pointer is invisible).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const site = path.join(root, 'site', 'public');
const atlases = path.join(root, 'video', 'atlases');
export const ORIGIN = 'http://tabula.localhost';
export const W = 1440, H = 900;
export const ATLAS_IDS = ['the-origin-of-species', 'flatland', 'on-liberty'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png' };

function overrides() {
  const map = {};
  const index = [];
  for (const id of ATLAS_IDS) {
    const file = path.join(atlases, `${id}.atlas.json`);
    const meta = JSON.parse(fs.readFileSync(file, 'utf8')).meta;
    index.push({ id, title: meta.title, mode: meta.mode });
    map[`/read/examples/${id}.json`] = { file };
  }
  map['/read/examples/index.json'] = { body: JSON.stringify({ atlases: index }) };
  return map;
}

const CHROME = `
  const install = () => {
    document.documentElement.classList.add('is-desktop-mac');
    if (document.getElementById('stage-lights')) return;
    const lights = document.createElement('div');
    lights.id = 'stage-lights';
    lights.style.cssText = 'position:fixed;left:14px;top:15px;display:flex;gap:8px;z-index:2147483646;pointer-events:none';
    for (const [fill, edge] of [['#ff5f57', '#e0443e'], ['#febc2e', '#dea123'], ['#28c840', '#1aab29']]) {
      const dot = document.createElement('span');
      dot.style.cssText = 'width:12px;height:12px;border-radius:50%;background:' + fill + ';box-shadow:inset 0 0 0 0.5px ' + edge;
      lights.appendChild(dot);
    }
    document.body.appendChild(lights);
    const cur = document.createElement('div');
    cur.id = 'stage-cursor';
    cur.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l14 8.2-6.3 1.5-3 6.1z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    const saved = (() => { try { return JSON.parse(sessionStorage.getItem('stage-cursor') || 'null'); } catch (_) { return null; } })();
    const x0 = saved ? saved[0] : ${W / 2}, y0 = saved ? saved[1] : ${H / 2};
    cur.style.cssText = 'position:fixed;left:0;top:0;width:22px;height:22px;z-index:2147483647;pointer-events:none;transform:translate(' + x0 + 'px,' + y0 + 'px);filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.35))';
    document.body.appendChild(cur);
    const ring = document.createElement('div');
    ring.id = 'stage-ring';
    ring.style.cssText = 'position:fixed;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:2px solid rgba(255,255,255,.9);box-shadow:0 0 0 1px rgba(0,0,0,.25);z-index:2147483646;pointer-events:none;opacity:0';
    document.body.appendChild(ring);
    addEventListener('mousemove', (e) => {
      cur.style.transform = 'translate(' + (e.clientX - 3) + 'px,' + (e.clientY - 2) + 'px)';
      try { sessionStorage.setItem('stage-cursor', JSON.stringify([e.clientX - 3, e.clientY - 2])); } catch (_) {}
    }, true);
    addEventListener('mousedown', (e) => {
      ring.style.left = e.clientX + 'px'; ring.style.top = e.clientY + 'px';
      ring.animate([{ opacity: 0.9, transform: 'scale(.4)' }, { opacity: 0, transform: 'scale(1.6)' }], { duration: 520, easing: 'cubic-bezier(.2,.7,.3,1)' });
    }, true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
`;

export async function openStage({ video } = {}) {
  if (!fs.existsSync(path.join(site, 'read', 'index.html'))) throw new Error('run node scripts/build_site.mjs first');
  const browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: video ? 1 : 2,
    colorScheme: 'dark',
    ...(video ? { recordVideo: { dir: video, size: { width: W, height: H } } } : {}),
  });
  const map = overrides();
  await context.route(`${ORIGIN}/**`, (route) => {
    let p = decodeURIComponent(new URL(route.request().url()).pathname);
    if (p.endsWith('/')) p += 'index.html';
    const o = map[p];
    if (o && o.body) return route.fulfill({ body: o.body, contentType: 'application/json' });
    const file = o ? o.file : path.join(site, p);
    if (!file.startsWith(root) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
  });
  await context.addInitScript(CHROME);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { browser, context, page, errors };
}

// Moves the drawn cursor along an eased path, so motion reads as a hand rather than a jump.
let pos = { x: W / 2, y: H / 2 };
export async function glide(page, x, y, ms = 700) {
  const steps = Math.max(8, Math.round(ms / 16));
  const from = { ...pos };
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    await page.mouse.move(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
    await page.waitForTimeout(ms / steps);
  }
  pos = { x, y };
}

export async function clickAt(page, x, y, ms) {
  await glide(page, x, y, ms);
  await page.waitForTimeout(140);
  await page.mouse.down();
  await page.waitForTimeout(90);
  await page.mouse.up();
}

export async function center(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`no box for ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
