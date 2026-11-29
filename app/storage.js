(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.TabulaStorage = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  'use strict';

  const DB_NAME = 'tabula_db_v1';
  const DB_VERSION = 1;
  const STORE_ATLASES = 'atlases';
  const KEY_SAVED_READINGS = 'tabula_saved_readings_v1';
  const KEY_DONE_READINGS = 'tabula_done_readings_v1';
  const KEY_LIB_THEME = 'tabula_library_theme_v1';

  // ---- Pure Validation & Export Helpers (Testable in Node & Browser) ----
  function validateAtlasClient(data) {
    const errors = [];
    if (!data || typeof data !== 'object') return ['Invalid JSON object'];
    if (data.schema_version !== '1.0') {
      errors.push(`Unsupported schema_version: ${String(data.schema_version)} (expected "1.0")`);
    }
    if (!data.meta || !data.meta.id || !data.meta.title) {
      errors.push('Missing meta.id or meta.title');
    }
    if (!Array.isArray(data.regions) || data.regions.length < 2 || data.regions.length > 6) {
      errors.push('regions must contain 2..6 entries');
    }
    if (!Array.isArray(data.nodes) || data.nodes.length < 1) {
      errors.push('nodes must contain at least 1 entry');
    }
    if (!Array.isArray(data.edges)) {
      errors.push('edges must be an array');
    } else {
      for (const e of data.edges) {
        if (e.strength !== 'strong' && e.strength !== 'weak') {
          errors.push(`Invalid edge strength: ${String(e.strength)}`);
          break;
        }
      }
    }
    const mode = (data.meta && data.meta.mode) || 'source';
    if (mode === 'domain') {
      if (!Array.isArray(data.readings) && !Array.isArray(data.chapters)) {
        errors.push('Domain atlas requires readings[]');
      }
      if (!data.timeline || !Array.isArray(data.timeline.eras) || data.timeline.eras.length < 2) {
        errors.push('Domain atlas requires timeline.eras (2..6 eras)');
      }
    } else if (!Array.isArray(data.chapters)) {
      errors.push('Source atlas requires chapters[]');
    }
    return errors;
  }

  function csvCell(val) {
    const s = String(val == null ? '' : val).replace(/\r?\n/g, ' ');
    return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function atlasToCsv(atlas, readIds = new Set()) {
    const regionMap = new Map((atlas.regions || []).map((r) => [r.id, r.title]));
    const figMap = new Map((atlas.figures || []).map((f) => [f.id, f.name]));
    const nodeMap = new Map((atlas.nodes || []).map((n) => [n.id, n.title]));
    const upMap = new Map();
    const downMap = new Map();
    for (const e of atlas.edges || []) {
      if (!upMap.has(e.to)) upMap.set(e.to, []);
      upMap.get(e.to).push(nodeMap.get(e.from) || e.from);
      if (!downMap.has(e.from)) downMap.set(e.from, []);
      downMap.get(e.from).push(nodeMap.get(e.to) || e.to);
    }

    const header = ['Order', 'Title', 'Region', 'Location / Year', 'Status', 'Figures', 'Upstream', 'Downstream', 'Summary'];
    const rows = [header.map(csvCell).join(',')];
    const sortedNodes = [...(atlas.nodes || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
    for (const n of sortedNodes) {
      const figs = (n.figure_ids || []).map((id) => figMap.get(id) || id).join('; ');
      const ups = (upMap.get(n.id) || []).join('; ');
      const downs = (downMap.get(n.id) || []).join('; ');
      const status = readIds.has(n.id) ? 'Read' : 'Unread';
      rows.push([
        n.order || '',
        n.title || '',
        regionMap.get(n.region_id) || n.region_id || '',
        n.location_tag || (n.year ? String(n.year) : ''),
        status,
        figs,
        ups,
        downs,
        (n.content_md || '').replace(/\*\*/g, ''),
      ].map(csvCell).join(','));
    }
    return '\uFEFF' + rows.join('\n') + '\n';
  }

  function makeReadingKey(atlasId, readingId) {
    return `${atlasId}::${readingId}`;
  }

  // ---- LocalStorage Helpers ----
  function readJsonSet(key) {
    try {
      const arr = JSON.parse(localStorage.getItem(key) || '[]');
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (_) {
      return new Set();
    }
  }

  function writeJsonSet(key, set) {
    try {
      localStorage.setItem(key, JSON.stringify([...set]));
    } catch (_) {}
  }

  function getReadNodeIds(atlasId) {
    return readJsonSet(`tabula_read_${atlasId}_v1`);
  }

  function getSavedReadings() {
    return readJsonSet(KEY_SAVED_READINGS);
  }

  function toggleSavedReading(atlasId, readingId) {
    const key = makeReadingKey(atlasId, readingId);
    const set = getSavedReadings();
    const next = !set.has(key);
    if (next) set.add(key);
    else set.delete(key);
    writeJsonSet(KEY_SAVED_READINGS, set);
    return next;
  }

  function isReadingSaved(atlasId, readingId) {
    return getSavedReadings().has(makeReadingKey(atlasId, readingId));
  }

  function getFinishedReadings() {
    return readJsonSet(KEY_DONE_READINGS);
  }

  function toggleFinishedReading(atlasId, readingId) {
    const key = makeReadingKey(atlasId, readingId);
    const set = getFinishedReadings();
    const next = !set.has(key);
    if (next) set.add(key);
    else set.delete(key);
    writeJsonSet(KEY_DONE_READINGS, set);
    return next;
  }

  function getLibraryTheme() {
    try {
      const t = localStorage.getItem(KEY_LIB_THEME);
      return t === 'dark' ? 'dark' : 'light';
    } catch (_) {
      return 'light';
    }
  }

  function setLibraryTheme(theme) {
    try {
      localStorage.setItem(KEY_LIB_THEME, theme === 'dark' ? 'dark' : 'light');
    } catch (_) {}
  }

  // ---- Where atlases come from ----
  // The desktop app and the dev server answer /api/atlases and /api/atlas?id=. The website build
  // (scripts/build_site.mjs) sets window.TABULA_STATIC and ships the examples as plain JSON
  // files beside the page, since a static host cannot answer a query string.
  const isStatic = typeof window !== 'undefined' && !!window.TABULA_STATIC;
  const atlasIndexUrl = isStatic ? 'examples/index.json' : '/api/atlases';
  function atlasUrl(id) {
    if (isStatic) return `examples/${encodeURIComponent(id)}.json`;
    return id ? `/api/atlas?id=${encodeURIComponent(id)}` : '/api/atlas';
  }

  // ---- Desktop Bridge Detection (Electron local-folder archive) ----
  function desktopBridge() {
    return typeof window !== 'undefined' && window.tabulaDesktop && window.tabulaDesktop.isDesktop
      ? window.tabulaDesktop
      : null;
  }

  // ---- IndexedDB Multi-Atlas Store (Web) / Local Folder Archive (Desktop) ----
  function openDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_ATLASES)) {
          db.createObjectStore(STORE_ATLASES, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function listStoredAtlases() {
    if (desktopBridge()) return [];
    const db = await openDb();
    if (!db) return [];
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ATLASES, 'readonly');
      const req = tx.objectStore(STORE_ATLASES).getAll();
      req.onsuccess = () => {
        const rows = (req.result || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function getStoredAtlas(id) {
    if (desktopBridge()) return null;
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ATLASES, 'readonly');
      const req = tx.objectStore(STORE_ATLASES).get(id);
      req.onsuccess = () => resolve(req.result ? req.result.data : null);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveStoredAtlas(atlasData, origin = 'imported') {
    const errs = validateAtlasClient(atlasData);
    if (errs.length) throw new Error(errs.join('; '));
    const bridge = desktopBridge();
    if (bridge) {
      return bridge.saveAtlasFile(atlasData);
    }
    const db = await openDb();
    if (!db) return;
    const record = {
      id: atlasData.meta.id,
      origin,
      updatedAt: Date.now(),
      data: atlasData,
    };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ATLASES, 'readwrite');
      tx.objectStore(STORE_ATLASES).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function deleteStoredAtlas(id) {
    const bridge = desktopBridge();
    if (bridge) {
      await bridge.deleteAtlasFile(id);
      return;
    }
    const db = await openDb();
    if (!db) return;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ATLASES, 'readwrite');
      tx.objectStore(STORE_ATLASES).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function loadAllAtlasesWithBuiltinSync() {
    const bridge = desktopBridge();
    if (bridge) {
      const idxRes = await fetch(atlasIndexUrl, { cache: 'no-store' });
      if (!idxRes.ok) return [];
      const { atlases } = await idxRes.json();
      const loaded = await Promise.all((atlases || []).map(async (item) => {
        const aRes = await fetch(atlasUrl(item.id), { cache: 'no-store' });
        if (!aRes.ok) return null;
        const data = await aRes.json();
        return {
          id: item.id,
          origin: item.origin || 'builtin',
          updatedAt: item.updatedAt || Date.now(),
          data,
        };
      }));
      return loaded.filter(Boolean).sort((a, b) => {
        if (a.origin !== b.origin) return a.origin === 'imported' ? -1 : 1;
        return (a.data.meta.title || '').localeCompare(b.data.meta.title || '');
      });
    }

    const storedRows = await listStoredAtlases();
    const byId = new Map(storedRows.map((r) => [r.id, r]));

    // Sync built-in server examples into IndexedDB (updating builtin copies, preserving user imports)
    try {
      const idxRes = await fetch(atlasIndexUrl, { cache: 'no-store' });
      if (idxRes.ok) {
        const { atlases } = await idxRes.json();
        await Promise.all((atlases || []).map(async (item) => {
          const existing = byId.get(item.id);
          if (!existing || existing.origin === 'builtin') {
            const aRes = await fetch(atlasUrl(item.id), { cache: 'no-store' });
            if (aRes.ok) {
              const data = await aRes.json();
              const rec = await saveStoredAtlas(data, 'builtin');
              if (rec) byId.set(item.id, rec);
            }
          }
        }));
      }
    } catch (_) {
      // Offline / static mode: rely purely on IndexedDB contents
    }

    return [...byId.values()].sort((a, b) => {
      if (a.origin !== b.origin) return a.origin === 'imported' ? -1 : 1;
      return (a.data.meta.title || '').localeCompare(b.data.meta.title || '');
    });
  }

  return {
    isStatic,
    atlasUrl,
    validateAtlasClient,
    atlasToCsv,
    makeReadingKey,
    getReadNodeIds,
    getSavedReadings,
    toggleSavedReading,
    isReadingSaved,
    getFinishedReadings,
    toggleFinishedReading,
    getLibraryTheme,
    setLibraryTheme,
    listStoredAtlases,
    getStoredAtlas,
    saveStoredAtlas,
    deleteStoredAtlas,
    loadAllAtlasesWithBuiltinSync,
  };
});
