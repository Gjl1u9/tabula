(() => {
  const S = window.TabulaStorage;

  const state = {
    nav: 'atlases:all',
    query: '',
    atlasFilter: 'all',
    kindFilter: 'all',
    records: [], // { id, origin, updatedAt, data }
    readings: [],
    selected: null,
  };

  function atlasHref(id, extra = {}) {
    const params = new URLSearchParams();
    if (id !== 'what-is-real') params.set('atlas', id);
    if (extra.node) params.set('node', extra.node);
    if (extra.reading) params.set('reading', extra.reading);
    const qs = params.toString();
    return qs ? `/?${qs}` : '/';
  }

  function showToast(msg, isErr = false) {
    const el = document.getElementById('ws-status');
    el.textContent = msg;
    el.classList.toggle('is-err', isErr);
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 4200);
  }

  const CACHE_KEY = 'tabula_lib_cache_v1';

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    document.body.dataset.theme = theme;
    document.querySelectorAll('[data-theme-set]').forEach((b) => {
      b.classList.toggle('active', b.dataset.themeSet === theme);
    });
    S.setLibraryTheme(theme);
  }

  function recordsFingerprint(recs) {
    return recs.map((r) => `${r.id}:${r.origin}:${r.data.meta.title}:${(r.data.nodes || []).length}:${(r.data.edges || []).length}:${(r.data.readings || r.data.chapters || []).length}`).join('|');
  }

  function saveRecordsCache(recs) {
    try {
      const compact = recs.map((r) => ({
        id: r.id,
        origin: r.origin,
        updatedAt: r.updatedAt,
        data: {
          schema_version: r.data.schema_version,
          meta: r.data.meta,
          timeline: r.data.timeline,
          regions: r.data.regions,
          nodes: (r.data.nodes || []).map((n) => ({ id: n.id, title: n.title, location_tag: n.location_tag, coords: n.coords })),
          edges: (r.data.edges || []).map((e) => ({ from: e.from, to: e.to, strength: e.strength })),
          chapters: (r.data.chapters || []).map((c) => ({ id: c.id })),
          readings: (r.data.readings || []).map((rd) => ({
            id: rd.id, kind: rd.kind, title: rd.title, subtitle: rd.subtitle, year: rd.year,
            source: rd.source, url: rd.url, summary: rd.summary,
            primary_node_ids: rd.primary_node_ids, referenced_node_ids: rd.referenced_node_ids,
          })),
          figures: (r.data.figures || []).map((f) => ({ id: f.id })),
        },
      }));
      sessionStorage.setItem(CACHE_KEY, JSON.stringify(compact));
    } catch (_) {}
  }

  function loadRecordsCache() {
    try {
      const raw = sessionStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function buildReadingsIndex() {
    const out = [];
    for (const rec of state.records) {
      const a = rec.data;
      const aId = a.meta.id;
      const aTitle = a.meta.title;
      const nodeMap = new Map((a.nodes || []).map((n) => [n.id, n]));

      if (a.meta.mode === 'source') {
        out.push({
          atlasId: aId,
          id: aId,
          key: S.makeReadingKey(aId, aId),
          kind: a.meta.source_type === 'paper' ? 'paper' : 'book',
          title: aTitle,
          subtitle: a.meta.author || '',
          year: '',
          source: 'Source Atlas',
          url: '',
          summary: a.meta.subtitle || '',
          atlasTitle: aTitle,
          atlasHref: atlasHref(aId),
          primaryNodes: (a.nodes || []).slice(0, 5),
          referencedNodes: [],
          nodeCount: (a.nodes || []).length,
        });
      } else {
        for (const r of a.readings || []) {
          const primaryNodes = (r.primary_node_ids || []).map((nid) => nodeMap.get(nid)).filter(Boolean);
          const referencedNodes = (r.referenced_node_ids || []).map((nid) => nodeMap.get(nid)).filter(Boolean);
          out.push({
            atlasId: aId,
            id: r.id,
            key: S.makeReadingKey(aId, r.id),
            kind: r.kind || 'book',
            title: r.title,
            subtitle: r.subtitle || '',
            year: r.year || '',
            source: r.source || '',
            url: r.url || '',
            summary: r.summary || '',
            atlasTitle: aTitle,
            atlasHref: atlasHref(aId, { reading: r.id }),
            primaryNodes,
            referencedNodes,
            nodeCount: primaryNodes.length + referencedNodes.length,
          });
        }
      }
    }
    state.readings = out;

    const sel = document.getElementById('ws-atlas-filter');
    const prev = sel.value;
    sel.innerHTML = '<option value="all">All Atlases</option>' +
      state.records.map((r) => `<option value="${r.id}">${r.data.meta.title}</option>`).join('');
    if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
    else state.atlasFilter = 'all';
  }

  function updateCounts() {
    const saved = S.getSavedReadings();
    document.getElementById('cnt-atlases-all').textContent = String(state.records.length);
    document.getElementById('cnt-atlases-source').textContent = String(state.records.filter((r) => r.data.meta.mode === 'source').length);
    document.getElementById('cnt-atlases-domain').textContent = String(state.records.filter((r) => r.data.meta.mode === 'domain').length);
    document.getElementById('cnt-saved').textContent = String(state.readings.filter((r) => saved.has(r.key)).length);
  }

  function buildMiniMapSvg(atlas) {
    const nodeMap = new Map((atlas.nodes || []).map((n) => [n.id, n]));
    const edgesSvg = (atlas.edges || []).map((e) => {
      const s = nodeMap.get(e.from);
      const t = nodeMap.get(e.to);
      if (!s || !t || !s.coords || !t.coords) return '';
      const dash = e.strength === 'weak' ? 'stroke-dasharray="5 6"' : '';
      return `<line x1="${s.coords[0]}" y1="${s.coords[1]}" x2="${t.coords[0]}" y2="${t.coords[1]}" stroke="var(--map-edge)" stroke-width="${e.strength === 'strong' ? 3 : 2}" ${dash} />`;
    }).join('');
    const nodesSvg = (atlas.nodes || []).map((n) => (
      n.coords ? `<circle cx="${n.coords[0]}" cy="${n.coords[1]}" r="9" fill="var(--map-node)" fill-opacity="0.82" />` : ''
    )).join('');
    const eras = atlas.timeline && atlas.timeline.eras;
    const eraLines = eras && eras.length > 1
      ? Array.from({ length: eras.length - 1 }, (_, i) => {
          const x = Math.round(110 + ((i + 1) * 1980) / eras.length);
          return `<line x1="${x}" y1="60" x2="${x}" y2="1120" stroke="var(--line-strong)" stroke-width="2" stroke-dasharray="8 10" />`;
        }).join('')
      : '';
    return `<svg viewBox="0 0 2200 1180" preserveAspectRatio="xMidYMid meet">${eraLines}${edgesSvg}${nodesSvg}</svg>`;
  }

  function downloadText(filename, content, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function render() {
    updateCounts();
    const [section, sub] = state.nav.split(':');
    const q = state.query.trim().toLowerCase();
    const saved = S.getSavedReadings();

    const titles = {
      'atlases:all': 'All Atlases',
      'atlases:source': 'Books & Papers',
      'atlases:domain': 'Domains',
      'saved:all': 'Saved References',
    };
    document.getElementById('ws-heading').textContent = titles[state.nav] || 'Library';
    document.getElementById('ws-atlas-filter').classList.toggle('hidden', section !== 'saved');
    document.getElementById('ws-kind-filter').classList.toggle('hidden', section !== 'saved');

    let items = [];
    if (section === 'atlases') {
      items = state.records.filter((rec) => {
        const a = rec.data;
        if (sub !== 'all' && a.meta.mode !== sub) return false;
        if (!q) return true;
        return `${a.meta.title} ${a.meta.author} ${a.regions.map((r) => r.title).join(' ')}`.toLowerCase().includes(q);
      }).map((rec) => ({ kind: 'atlas', id: rec.id, rec }));
    } else {
      items = state.readings.filter((r) => {
        if (!saved.has(r.key)) return false;
        if (state.atlasFilter !== 'all' && r.atlasId !== state.atlasFilter) return false;
        if (state.kindFilter !== 'all' && r.kind !== state.kindFilter) return false;
        if (!q) return true;
        return `${r.title} ${r.subtitle} ${r.source || ''} ${r.atlasTitle}`.toLowerCase().includes(q);
      }).map((r) => ({ kind: 'reading', id: r.key, data: r }));
    }

    if (!state.selected || !items.some((x) => x.kind === state.selected.kind && x.id === state.selected.id)) {
      state.selected = items[0] || null;
    }

    const listEl = document.getElementById('ws-list');
    listEl.innerHTML = '';

    if (!items.length) {
      const msg = section === 'saved'
        ? '<strong>No saved references yet</strong>在任一圖譜的 Readings 面板中點擊「+ Save」，即可將該書、論文或權威文章收錄至此處，並保留其所屬圖譜與核心概念定位。'
        : '<strong>No matching atlases</strong>調整搜尋條件，或拖曳一份 .atlas.json 至視窗匯入新圖譜。';
      listEl.innerHTML = `<div class="ws-empty">${msg}</div>`;
    } else {
      for (const item of items) {
        const btn = document.createElement('button');
        const sel = state.selected && state.selected.kind === item.kind && state.selected.id === item.id;
        btn.className = `ws-row ${sel ? 'selected' : ''}`;
        if (item.kind === 'atlas') {
          const a = item.rec.data;
          const rc = S.getReadNodeIds(a.meta.id).size;
          const tot = a.nodes.length;
          const pct = tot ? Math.round((rc / tot) * 100) : 0;
          btn.innerHTML = `
            <div>
              <div class="ws-row-title">${a.meta.title}</div>
              <div class="ws-row-meta">${a.meta.author} · ${a.regions.map((r) => r.short_label || r.title).join(' / ')}</div>
            </div>
            <div class="ws-row-right">
              <span>${rc}/${tot}</span>
              <span class="ws-bar"><i style="width:${pct}%"></i></span>
            </div>
          `;
        } else {
          const r = item.data;
          btn.innerHTML = `
            <div>
              <div class="ws-row-title">${r.title}</div>
              <div class="ws-row-meta">${r.subtitle}${r.source ? ` · ${r.source}` : ''} · ${r.atlasTitle}</div>
            </div>
            <div class="ws-row-right">
              <span>${r.year || ''}</span>
              <span>${r.kind}</span>
            </div>
          `;
        }
        btn.addEventListener('click', () => { state.selected = item; render(); });
        listEl.appendChild(btn);
      }
    }

    renderInspector(saved);
  }

  function renderNodeLinks(label, nodes, atlasId) {
    if (!nodes || !nodes.length) return '';
    return `
      <div class="ws-ins-group">
        <div class="ws-ins-group-lbl">${label}</div>
        ${nodes.map((n) => `
          <a class="ws-ins-node-link" href="${atlasHref(atlasId, { node: n.id })}">
            <span>${n.title}</span>
            <span class="ws-ins-node-tag">${n.location_tag || ''}</span>
          </a>
        `).join('')}
      </div>
    `;
  }

  function renderInspector(saved) {
    const ins = document.getElementById('ws-inspector');
    if (!state.selected) {
      ins.innerHTML = '<div class="ws-ins-sub">Select an atlas or saved reference to inspect details.</div>';
      return;
    }

    if (state.selected.kind === 'atlas') {
      const rec = state.selected.rec;
      const a = rec.data;
      const readSet = S.getReadNodeIds(a.meta.id);
      const colCnt = a.meta.mode === 'domain' ? `${(a.readings || []).length} readings` : `${(a.chapters || []).length} chapters`;
      const isSource = a.meta.mode === 'source';
      const isSrcSaved = isSource && saved.has(S.makeReadingKey(a.meta.id, a.meta.id));

      ins.innerHTML = `
        <div>
          <div class="ws-ins-kicker">${a.meta.mode === 'domain' ? 'Domain Atlas' : `Source · ${a.meta.source_type}`}</div>
          <h2 class="ws-ins-title">${a.meta.title}</h2>
          <div class="ws-ins-sub">${a.meta.author}</div>
        </div>
        <div class="ws-ins-map">${buildMiniMapSvg(a)}</div>
        ${a.meta.subtitle ? `<p class="ws-ins-desc">${a.meta.subtitle}</p>` : ''}
        <dl class="ws-ins-dl">
          <div><dt>Regions</dt><dd>${a.regions.length}</dd></div>
          <div><dt>Progress</dt><dd>${readSet.size} / ${a.nodes.length} read</dd></div>
          <div><dt>Index</dt><dd>${colCnt}</dd></div>
          <div><dt>Figures</dt><dd>${(a.figures || []).length}</dd></div>
          <div><dt>Storage</dt><dd>${rec.origin === 'imported' ? 'Local IndexedDB' : 'Built-in Example'}</dd></div>
        </dl>
        <a class="ws-cta" href="${atlasHref(a.meta.id)}">Open Atlas →</a>
        <div class="ws-ins-actions">
          ${isSource ? `<button type="button" class="ws-text-act ${isSrcSaved ? 'is-active' : ''}" id="ins-save-src">${isSrcSaved ? '★ Saved' : '+ Save Reference'}</button>` : ''}
          <button type="button" class="ws-text-act" id="ins-exp-json">Export JSON</button>
          <button type="button" class="ws-text-act" id="ins-exp-csv">Export CSV</button>
          ${rec.origin === 'imported' ? '<button type="button" class="ws-text-act is-danger" id="ins-del-atlas">Delete</button>' : ''}
        </div>
      `;
      const saveSrcBtn = document.getElementById('ins-save-src');
      if (saveSrcBtn) {
        saveSrcBtn.addEventListener('click', () => {
          S.toggleSavedReading(a.meta.id, a.meta.id);
          render();
        });
      }
      document.getElementById('ins-exp-json').addEventListener('click', () => {
        const latest = (state.records.find((r) => r.id === rec.id) || rec).data;
        downloadText(`${latest.meta.id}-atlas.json`, JSON.stringify(latest, null, 2), 'application/json');
      });
      document.getElementById('ins-exp-csv').addEventListener('click', () => {
        const latest = (state.records.find((r) => r.id === rec.id) || rec).data;
        downloadText(`${latest.meta.id}-nodes.csv`, S.atlasToCsv(latest, readSet), 'text/csv;charset=utf-8');
      });
      const delBtn = document.getElementById('ins-del-atlas');
      if (delBtn) {
        delBtn.addEventListener('click', async () => {
          await S.deleteStoredAtlas(rec.id);
          state.records = state.records.filter((r) => r.id !== rec.id);
          saveRecordsCache(state.records);
          buildReadingsIndex();
          state.selected = null;
          showToast(`Removed "${a.meta.title}" from local library.`);
          render();
        });
      }
    } else {
      const r = state.selected.data;
      ins.innerHTML = `
        <div>
          <div class="ws-ins-kicker">${r.kind}${r.year ? ` · ${r.year}` : ''}</div>
          <h2 class="ws-ins-title">${r.title}</h2>
          <div class="ws-ins-sub">${r.subtitle}</div>
        </div>
        ${r.summary ? `<p class="ws-ins-desc">${r.summary}</p>` : ''}
        <dl class="ws-ins-dl">
          <div><dt>Source</dt><dd>${r.source || '—'}</dd></div>
          <div><dt>Atlas</dt><dd>${r.atlasTitle}</dd></div>
        </dl>
        ${renderNodeLinks('Primary Concepts', r.primaryNodes, r.atlasId)}
        ${renderNodeLinks('Referenced Concepts', r.referencedNodes, r.atlasId)}
        <a class="ws-cta" href="${r.atlasHref}">View in ${r.atlasTitle} →</a>
        <div class="ws-ins-actions">
          ${r.url ? `<a class="ws-text-act is-link" href="${r.url}" target="_blank" rel="noopener noreferrer">Open Source ↗</a>` : ''}
          <button type="button" class="ws-text-act is-danger" id="ins-remove-saved">Remove</button>
        </div>
      `;
      document.getElementById('ins-remove-saved').addEventListener('click', () => {
        S.toggleSavedReading(r.atlasId, r.id);
        state.selected = null;
        render();
      });
    }
  }

  async function importAtlasFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const errs = S.validateAtlasClient(parsed);
      if (errs.length) {
        showToast(`Import rejected: ${errs[0]}`, true);
        return;
      }
      const rec = await S.saveStoredAtlas(parsed, 'imported');
      const idx = state.records.findIndex((r) => r.id === rec.id);
      if (idx >= 0) state.records[idx] = rec;
      else state.records.unshift(rec);
      saveRecordsCache(state.records);
      buildReadingsIndex();
      state.nav = 'atlases:all';
      document.querySelectorAll('.ws-nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.nav === state.nav));
      state.selected = { kind: 'atlas', id: rec.id, rec };
      showToast(`Imported "${parsed.meta.title}" (${parsed.nodes.length} concepts) into local IndexedDB.`);
      render();
    } catch (err) {
      showToast(`Import failed: ${err.message}`, true);
    }
  }

  document.querySelectorAll('.ws-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.nav = btn.dataset.nav;
      document.querySelectorAll('.ws-nav-btn').forEach((b) => b.classList.toggle('active', b === btn));
      render();
    });
  });

  document.querySelectorAll('[data-theme-set]').forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeSet));
  });

  document.getElementById('ws-search').addEventListener('input', (e) => { state.query = e.target.value; render(); });
  document.getElementById('ws-atlas-filter').addEventListener('change', (e) => { state.atlasFilter = e.target.value; render(); });
  document.getElementById('ws-kind-filter').addEventListener('change', (e) => { state.kindFilter = e.target.value; render(); });

  const fileInput = document.getElementById('file-import');
  document.getElementById('btn-import').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files[0]) importAtlasFile(fileInput.files[0]);
    fileInput.value = '';
  });

  const overlay = document.getElementById('drop-overlay');
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth += 1;
    overlay.classList.remove('hidden');
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) overlay.classList.add('hidden');
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    overlay.classList.add('hidden');
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) importAtlasFile(file);
  });

  // Hydrate synchronously before first paint (eliminates empty-frame flash on back-navigation)
  applyTheme(S.getLibraryTheme());
  let lastFp = '';
  const cached = loadRecordsCache();
  if (cached) {
    state.records = cached;
    lastFp = recordsFingerprint(cached);
    buildReadingsIndex();
    render();
  }

  async function init() {
    const localRows = await S.listStoredAtlases();
    if (localRows.length) {
      const sortedLocal = [...localRows].sort((a, b) => {
        if (a.origin !== b.origin) return a.origin === 'imported' ? -1 : 1;
        return (a.data.meta.title || '').localeCompare(b.data.meta.title || '');
      });
      state.records = sortedLocal;
      const fp = recordsFingerprint(sortedLocal);
      if (fp !== lastFp) {
        lastFp = fp;
        buildReadingsIndex();
        render();
      }
    }

    const synced = await S.loadAllAtlasesWithBuiltinSync();
    state.records = synced;
    saveRecordsCache(synced);
    const syncedFp = recordsFingerprint(synced);
    if (syncedFp !== lastFp) {
      lastFp = syncedFp;
      buildReadingsIndex();
      render();
    }
  }

  init();
})();
