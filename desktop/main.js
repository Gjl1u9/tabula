const { app, BrowserWindow, Menu, ipcMain, nativeTheme, protocol, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const APP_DIR = path.join(__dirname, '..', 'app');
const EXAMPLES_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'examples')
  : path.join(__dirname, '..', 'examples');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
};

// Must be called before app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'tabula',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

let mainWindow = null;
let archiveWatcher = null;
let watchDebounce = null;

function getArchiveDir() {
  const dir = process.env.TABULA_ARCHIVE_DIR || path.join(app.getPath('documents'), 'Tabula', 'atlases');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function safeId(raw) {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'untitled-atlas';
}

function readLocalAtlasFiles() {
  const archiveDir = getArchiveDir();
  const map = new Map();
  if (!fs.existsSync(archiveDir)) return map;

  for (const entry of fs.readdirSync(archiveDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
    const filePath = path.join(archiveDir, entry.name);
    try {
      const stat = fs.statSync(filePath);
      const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      const meta = data && data.meta;
      if (!meta || !meta.id) continue;
      map.set(meta.id, {
        id: meta.id,
        title: meta.title || meta.id,
        mode: meta.mode || 'source',
        origin: 'imported',
        filePath,
        updatedAt: Math.round(stat.mtimeMs),
      });
    } catch (_) {
      // Ignore malformed/in-progress JSON files in watched folder
    }
  }
  return map;
}

function readBuiltinAtlasFiles() {
  const map = new Map();
  if (!fs.existsSync(EXAMPLES_DIR)) return map;

  for (const entry of fs.readdirSync(EXAMPLES_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const filePath = path.join(EXAMPLES_DIR, entry.name, 'atlas.json');
    if (!fs.existsSync(filePath)) continue;
    try {
      const stat = fs.statSync(filePath);
      const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      const meta = data && data.meta;
      const id = (meta && meta.id) || entry.name;
      map.set(id, {
        id,
        title: (meta && meta.title) || entry.name,
        mode: (meta && meta.mode) || 'source',
        origin: 'builtin',
        filePath,
        updatedAt: Math.round(stat.mtimeMs),
      });
    } catch (_) {}
  }
  return map;
}

function listAllAtlases() {
  const combined = new Map();
  for (const [id, rec] of readBuiltinAtlasFiles()) combined.set(id, rec);
  for (const [id, rec] of readLocalAtlasFiles()) combined.set(id, rec);
  return [...combined.values()].sort((a, b) => {
    if (a.origin !== b.origin) return a.origin === 'imported' ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}

function resolveAtlasFile(atlasId) {
  const local = readLocalAtlasFiles();
  const builtins = readBuiltinAtlasFiles();
  if (!atlasId) {
    const def = builtins.get('what-is-real') || [...local.values(), ...builtins.values()][0];
    return def ? def.filePath : null;
  }
  if (local.has(atlasId)) return local.get(atlasId).filePath;
  if (builtins.has(atlasId)) return builtins.get(atlasId).filePath;
  return null;
}

function resolvePortraitFile(relPath) {
  const parts = relPath.split('/').filter(Boolean).map((p) => path.basename(decodeURIComponent(p)));
  const archiveDir = getArchiveDir();
  if (parts.length === 2) {
    const [atlasId, fname] = parts;
    const localCandidate = path.join(archiveDir, atlasId, 'portraits', fname);
    if (fs.existsSync(localCandidate)) return localCandidate;
    const exCandidate = path.join(EXAMPLES_DIR, atlasId, 'portraits', fname);
    if (fs.existsSync(exCandidate)) return exCandidate;
  } else if (parts.length === 1) {
    const defCandidate = path.join(EXAMPLES_DIR, 'what-is-real', 'portraits', parts[0]);
    if (fs.existsSync(defCandidate)) return defCandidate;
  }
  return null;
}

function makeResponse(body, contentType, status = 200) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
    },
  });
}

function registerProtocol() {
  protocol.handle('tabula', (request) => {
    const url = new URL(request.url);
    const pathname = url.pathname || '/';

    if (pathname === '/api/atlases') {
      const payload = JSON.stringify({
        atlases: listAllAtlases().map(({ id, title, mode, origin, updatedAt }) => ({
          id, title, mode, origin, updatedAt,
        })),
        archiveDir: getArchiveDir(),
      });
      return makeResponse(payload, 'application/json; charset=utf-8');
    }

    if (pathname === '/api/atlas') {
      const id = url.searchParams.get('id');
      const filePath = resolveAtlasFile(id);
      if (!filePath || !fs.existsSync(filePath)) {
        return makeResponse('Not Found', 'text/plain; charset=utf-8', 404);
      }
      return makeResponse(fs.readFileSync(filePath), 'application/json; charset=utf-8');
    }

    if (pathname.startsWith('/portraits/')) {
      const filePath = resolvePortraitFile(pathname.slice('/portraits/'.length));
      if (!filePath) return makeResponse('Not Found', 'text/plain; charset=utf-8', 404);
      const ext = path.extname(filePath).toLowerCase();
      return makeResponse(fs.readFileSync(filePath), MIME_TYPES[ext] || 'application/octet-stream');
    }

    // Serve static app/ files
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const resolved = path.resolve(APP_DIR, rel);
    if (!resolved.startsWith(path.resolve(APP_DIR)) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
      return makeResponse('Not Found', 'text/plain; charset=utf-8', 404);
    }
    const ext = path.extname(resolved).toLowerCase();
    return makeResponse(fs.readFileSync(resolved), MIME_TYPES[ext] || 'application/octet-stream');
  });
}

function registerIpc() {
  ipcMain.handle('tabula:get-archive-dir', () => getArchiveDir());

  ipcMain.handle('tabula:open-archive-folder', async () => {
    const dir = getArchiveDir();
    await shell.openPath(dir);
    return dir;
  });

  ipcMain.handle('tabula:save-atlas', (_event, atlasData) => {
    if (!atlasData || !atlasData.meta || !atlasData.meta.id) {
      throw new Error('Missing meta.id in atlas JSON');
    }
    const id = safeId(atlasData.meta.id);
    const filePath = path.join(getArchiveDir(), `${id}.atlas.json`);
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(atlasData, null, 2) + '\n', 'utf-8');
    fs.renameSync(tmpPath, filePath);
    return { id: atlasData.meta.id, origin: 'imported', updatedAt: Date.now(), data: atlasData };
  });

  ipcMain.handle('tabula:delete-atlas', (_event, id) => {
    const local = readLocalAtlasFiles();
    const rec = local.get(id);
    if (rec && fs.existsSync(rec.filePath)) {
      fs.unlinkSync(rec.filePath);
      return true;
    }
    return false;
  });
}

function startArchiveWatcher() {
  const dir = getArchiveDir();
  if (archiveWatcher) {
    try { archiveWatcher.close(); } catch (_) {}
  }
  try {
    archiveWatcher = fs.watch(dir, (_eventType, filename) => {
      if (filename && !String(filename).toLowerCase().endsWith('.json')) return;
      clearTimeout(watchDebounce);
      watchDebounce = setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('tabula:archive-changed');
        }
      }, 260);
    });
  } catch (_) {
    // Graceful fallback if OS watcher limit is hit
  }
}

function buildAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    }] : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Library Workspace',
          accelerator: 'CmdOrCtrl+L',
          click: () => { if (mainWindow) mainWindow.loadURL('tabula://app/library.html'); },
        },
        {
          label: 'Open Local Atlas Folder…',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => { shell.openPath(getArchiveDir()); },
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac ? [{ type: 'separator' }, { role: 'front' }] : [{ role: 'close' }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --make-smoke: drives Make Atlas end to end (run with TABULA_MAKE_MOCK=1 and throwaway TABULA_* dirs).
const IS_MAKE_SMOKE = process.argv.includes('--make-smoke');
const IS_SMOKE = process.argv.includes('--smoke-test') || IS_MAKE_SMOKE;
// Atlas opened in the viewer step of the smoke test; any id from the examples or the archive folder.
const SMOKE_ATLAS = process.env.TABULA_SMOKE_ATLAS || 'six-math-essentials';

function createWindow() {
  const isMac = process.platform === 'darwin';
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    show: !IS_SMOKE,
    paintWhenInitiallyHidden: true,
    title: 'Tabula',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#131518' : '#fafaf7',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 14, y: 15 } : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Open external links in default system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  if (!IS_SMOKE) {
    mainWindow.loadURL('tabula://app/library.html');
  }
  mainWindow.on('closed', () => { mainWindow = null; });
}

async function runSmokeTest() {
  const watchdog = setTimeout(() => {
    console.error('Smoke test timed out after 20s');
    app.exit(1);
  }, 20000);

  const errors = [];
  mainWindow.webContents.on('console-message', (event) => {
    const level = typeof event.level === 'string' ? event.level : String(event.level);
    if (level === 'error' || level === '3') {
      errors.push(`console[err]: ${event.message}`);
    }
  });
  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    errors.push(`load-fail ${code} ${desc} ${url}`);
  });

  const loadAndWait = async (url) => {
    const done = new Promise((resolve) => mainWindow.webContents.once('did-finish-load', resolve));
    await mainWindow.loadURL(url);
    await done;
    await new Promise((r) => setTimeout(r, 450));
  };

  await loadAndWait('tabula://app/library.html');

  const libInfo = await mainWindow.webContents.executeJavaScript(`(async () => {
    const bridge = window.tabulaDesktop;
    const rows = document.querySelectorAll('.c-plate-row').length;
    const macClass = document.documentElement.classList.contains('is-desktop-mac');
    const folderVisible = !document.getElementById('btn-open-folder').classList.contains('hidden');
    const singleThemeBtn = Boolean(document.getElementById('btn-theme-toggle'));
    const searchIconOnly = Boolean(document.getElementById('ws-search-open')) && !document.getElementById('ws-search-overlay').classList.contains('open');
    const noTechMeta = !document.querySelector('.ws-ver') && !document.querySelector('.list-colophon');
    const hasOverflowMenu = Boolean(document.getElementById('ins-more-btn'));
    // Test saving + deleting a local atlas file through IPC
    const sample = await (await fetch('/api/atlas?id=economics')).json();
    const copy = JSON.parse(JSON.stringify(sample));
    copy.meta.id = 'smoke-test-copy';
    copy.meta.title = 'Smoke Test Copy';
    await bridge.saveAtlasFile(copy);
    const afterSave = await (await fetch('/api/atlases')).json();
    const savedFound = afterSave.atlases.some((a) => a.id === 'smoke-test-copy' && a.origin === 'imported');
    await bridge.deleteAtlasFile('smoke-test-copy');
    const afterDel = await (await fetch('/api/atlases')).json();
    const deletedClean = !afterDel.atlases.some((a) => a.id === 'smoke-test-copy');
    return { isDesktop: Boolean(bridge && bridge.isDesktop), rows, macClass, folderVisible, singleThemeBtn, searchIconOnly, noTechMeta, hasOverflowMenu, savedFound, deletedClean };
  })()`);

  const shotDir = process.env.TABULA_SMOKE_SHOT_DIR;
  if (shotDir) {
    fs.mkdirSync(shotDir, { recursive: true });
    mainWindow.showInactive();
    await new Promise((r) => setTimeout(r, 200));
    const img1 = await mainWindow.webContents.capturePage();
    fs.writeFileSync(path.join(shotDir, 'desktop-library.png'), img1.toPNG());
  }

  await loadAndWait(`tabula://app/?atlas=${encodeURIComponent(SMOKE_ATLAS)}`);

  const viewerInfo = await mainWindow.webContents.executeJavaScript(`(async () => {
    const res = await fetch('/api/atlas?id=' + encodeURIComponent(${JSON.stringify(SMOKE_ATLAS)}));
    const data = res.ok ? await res.json() : null;
    return {
      atlas: ${JSON.stringify(SMOKE_ATLAS)},
      title: document.getElementById('atlas-title').textContent,
      nodes: document.querySelectorAll('.city-node').length,
      regions: document.querySelectorAll('.realm-group').length,
      edges: document.querySelectorAll('.route-line').length,
      expected: data && { title: data.meta.title, nodes: data.nodes.length, regions: data.regions.length, edges: data.edges.length },
      macClass: document.documentElement.classList.contains('is-desktop-mac'),
      ready: document.getElementById('viewport').classList.contains('is-ready'),
      // First-load hover must highlight lineage (regression: state.mode clobbered by the atlas kind).
      hoverHighlights: (() => {
        const node = document.querySelector('.city-node');
        if (!node) return false;
        node.dispatchEvent(new MouseEvent('mouseenter'));
        const lit = [...document.querySelectorAll('.route-line')].some((p) => Number(p.getAttribute('stroke-opacity')) >= 0.8);
        node.dispatchEvent(new MouseEvent('mouseleave'));
        return lit;
      })(),
    };
  })()`);

  if (shotDir) {
    await new Promise((r) => setTimeout(r, 200));
    const img2 = await mainWindow.webContents.capturePage();
    fs.writeFileSync(path.join(shotDir, 'desktop-viewer.png'), img2.toPNG());
  }

  clearTimeout(watchdog);
  const ok =
    errors.length === 0 &&
    libInfo.isDesktop &&
    libInfo.rows >= 3 &&
    libInfo.folderVisible &&
    libInfo.singleThemeBtn &&
    libInfo.searchIconOnly &&
    libInfo.noTechMeta &&
    libInfo.hasOverflowMenu &&
    libInfo.savedFound &&
    libInfo.deletedClean &&
    Boolean(viewerInfo.expected) &&
    viewerInfo.title === viewerInfo.expected.title &&
    viewerInfo.nodes === viewerInfo.expected.nodes &&
    viewerInfo.regions === viewerInfo.expected.regions &&
    viewerInfo.edges === viewerInfo.expected.edges &&
    viewerInfo.hoverHighlights &&
    viewerInfo.ready;

  console.log(JSON.stringify({ ok, libInfo, viewerInfo, errors }, null, 2));
  app.exit(ok ? 0 : 1);
}

/**
 * Make Atlas smoke test: setup sheet -> source -> review -> generating row -> ready atlas -> settings.
 * Needs TABULA_SMOKE_MAKE_SOURCE (an EPUB or PDF); screenshots go to TABULA_SMOKE_SHOT_DIR.
 */
async function runMakeSmoke() {
  const watchdog = setTimeout(() => { console.error('Make smoke test timed out after 90s'); app.exit(1); }, 90000);
  const source = process.env.TABULA_SMOKE_MAKE_SOURCE;
  const shotDir = process.env.TABULA_SMOKE_SHOT_DIR;
  const errors = [];
  mainWindow.webContents.on('console-message', (event) => {
    const level = typeof event.level === 'string' ? event.level : String(event.level);
    if (level === 'error' || level === '3') errors.push(`console[err]: ${event.message}`);
  });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => mainWindow.webContents.executeJavaScript(code);
  const shot = async (name) => {
    if (!shotDir) return;
    await sleep(250);
    fs.mkdirSync(shotDir, { recursive: true });
    fs.writeFileSync(path.join(shotDir, `${name}.png`), (await mainWindow.webContents.capturePage()).toPNG());
  };
  const waitFor = async (code, ms = 20000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await js(code)) return true; await sleep(150); }
    return false;
  };

  const loaded = new Promise((resolve) => mainWindow.webContents.once('did-finish-load', resolve));
  await mainWindow.loadURL('tabula://app/library.html');
  await loaded;
  mainWindow.showInactive();
  await sleep(500);
  const steps = {};

  steps.button = await js(`!document.getElementById('btn-make-atlas').classList.contains('hidden')`);
  await js(`document.getElementById('btn-make-atlas').click()`);
  steps.setup = await waitFor(`!!document.querySelector('.make-backdrop .mk-h1') && document.querySelector('.make-backdrop .mk-h1').textContent.includes('first atlas')`);
  await shot('make-1-setup');
  await js(`document.querySelector('#mk-lang .mk-popup').click()`);
  await shot('make-1b-language-picker');
  await js(`document.querySelector('#mk-lang .mk-popup').click()`);
  await js(`document.querySelector('#mk-save').click()`);
  steps.source = await waitFor(`!!document.querySelector('#mk-choose')`);
  await js(`window.TabulaMake.openSourcePath(${JSON.stringify(source)})`);
  steps.inspected = await waitFor(`!!document.querySelector('.mk-checks')`, 60000);
  await shot('make-2-source');
  await js(`document.querySelector('#mk-next').click()`);
  steps.review = await waitFor(`!!document.querySelector('#mk-est .mk-group')`);
  await js(`document.querySelector('#mk-model .mk-popup').click()`);
  await shot('make-3-review');
  await js(`document.querySelector('#mk-model .mk-popup').click(); document.querySelector('#mk-start').click()`);
  steps.generating = await waitFor(`!!document.querySelector('.c-plate-row .kind-tag') && [...document.querySelectorAll('.kind-tag')].some((t) => t.textContent === 'Making')`);
  await sleep(600);
  await shot('make-4-generating');
  steps.ready = await waitFor(`[...document.querySelectorAll('.kind-tag')].some((t) => t.textContent === 'New')`, 60000);
  await shot('make-5-ready');
  await js(`window.TabulaMake.openSettings('keys')`);
  await sleep(300);
  await shot('make-6-settings');

  // A field of knowledge: source sheet -> domain review -> background job -> new atlas.
  await js(`document.querySelector('.make-backdrop [data-close]').click()`);
  await js(`window.TabulaMake.open()`);
  steps.domainSource = await waitFor(`!!document.querySelector('[data-seg="kind"][data-val="field"]')`);
  await js(`document.querySelector('[data-seg="kind"][data-val="field"]').click()`);
  await js(`(() => { const el = document.querySelector('#mk-topic'); el.value = 'Behavioral economics'; el.dispatchEvent(new Event('input')); })()`);
  // Years belong to a timeline only: hidden for Auto and Concepts, shown for Timeline.
  steps.yearsOnlyForTimeline = await js(`(() => {
    const pick = (v) => document.querySelector('[data-seg="axis"][data-val="' + v + '"]').click();
    const hiddenAuto = !document.querySelector('#mk-from');
    pick('history'); const shownTimeline = Boolean(document.querySelector('#mk-from'));
    pick('concepts'); const hiddenConcepts = !document.querySelector('#mk-from');
    pick('history');
    return hiddenAuto && shownTimeline && hiddenConcepts && document.querySelector('#mk-topic').value === 'Behavioral economics';
  })()`);
  await shot('make-7-field');
  await js(`document.querySelector('#mk-next').click()`);
  steps.domainReview = await waitFor(`!!document.querySelector('.mk-steps') && !!document.querySelector('#mk-est .mk-group')`);
  await shot('make-8-domain-review');
  await js(`document.querySelector('#mk-start').click()`);
  steps.domainGenerating = await waitFor(`[...document.querySelectorAll('.kind-tag')].some((t) => t.textContent === 'Making') && [...document.querySelectorAll('.kind-tag')].some((t) => t.textContent === 'Domain')`);
  await sleep(600);
  await shot('make-9-domain-generating');
  steps.domainReady = await waitFor(`[...document.querySelectorAll('.kind-tag')].filter((t) => t.textContent === 'New').length >= 2`, 60000);
  await shot('make-10-domain-ready');

  const archive = getArchiveDir();
  const made = fs.readdirSync(archive).filter((f) => f.endsWith('.atlas.json'));
  let validAtlas = false;
  try { validAtlas = made.length > 0 && Boolean(JSON.parse(fs.readFileSync(path.join(archive, made[0]), 'utf-8')).nodes.length); } catch (_) {}
  clearTimeout(watchdog);
  const ok = errors.length === 0 && Object.values(steps).every(Boolean) && validAtlas;
  console.log(JSON.stringify({ ok, steps, made, validAtlas, errors }, null, 2));
  app.exit(ok ? 0 : 1);
}

app.setName('Tabula');
// Tests run against a throwaway profile (keys, jobs, caches) instead of the real one.
if (process.env.TABULA_USER_DATA) app.setPath('userData', process.env.TABULA_USER_DATA);

app.whenReady().then(() => {
  getArchiveDir();
  registerProtocol();
  registerIpc();
  require('./make').register({ getArchiveDir, getWindow: () => mainWindow });
  buildAppMenu();
  createWindow();
  startArchiveWatcher();

  if (IS_SMOKE) {
    (IS_MAKE_SMOKE ? runMakeSmoke() : runSmokeTest()).catch((err) => {
      console.error(err);
      app.exit(1);
    });
    return;
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (archiveWatcher) {
    try { archiveWatcher.close(); } catch (_) {}
  }
});
