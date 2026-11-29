(() => {
  const S = window.TabulaStorage;
  const CACHE_KEY = 'tabula_lib_cache_v1';

  const ICONS = {
    sun: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="2.8"/><path d="M8 1.8v1.5M8 12.7v1.5M1.8 8h1.5M12.7 8h1.5M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1"/></svg>',
    moon: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.8 9.9A5.2 5.2 0 0 1 6.1 3.2a5.3 5.3 0 1 0 6.7 6.7Z"/></svg>',
    more: '<svg class="ico" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="12.5" cy="8" r="1.2"/></svg>',
    download: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v7.5M5.2 7.2 8 10l2.8-2.8M2.8 11.2v2h10.4v-2"/></svg>',
    ext: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.2H3.2v9.6h9.6V9.5M9.5 3.2h3.3v3.3M8 8l4.8-4.8"/></svg>',
    arrow: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8h9.6M9 4.2 12.8 8 9 11.8"/></svg>',
    unbookmark: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 2.5h7.6v11l-3.8-2.6-3.8 2.6v-11Z"/><path d="M6.2 6.5h3.6"/></svg>',
    trash: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.8 4.4h10.4M6 4.4V3h4v1.4M4.3 4.4l.6 8.6h6.2l.6-8.6"/></svg>',
  };

  const state = {
    nav: 'atlases:all',
    shelfAtlas: 'all',
    kindFilter: 'all',
    query: '',
    records: [],
    readings: [],
    visibleItems: [],
    selected: null,
    lastRemoved: null,
    jobs: [], // Make Atlas jobs (desktop); rendered by make-atlas.js
    pendingSelect: null, // atlas id to select once it appears in the archive
  };
  const MK = () => window.TabulaMake || null;

  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function atlasHref(id, extra = {}) {
    const params = new URLSearchParams();
    // The website build has no default atlas and lives below the site root.
    if (id !== 'what-is-real' || S.isStatic) params.set('atlas', id);
    if (extra.node) params.set('node', extra.node);
    if (extra.reading) params.set('reading', extra.reading);
    const qs = params.toString();
    const base = S.isStatic ? './' : '/';
    return qs ? `${base}?${qs}` : base;
  }

  function showToast(msg, isErr = false) {
    const el = document.getElementById('ws-status');
    el.textContent = msg;
    el.classList.toggle('is-err', isErr);
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 4200);
  }

  function showUndoToast(atlasId, readingId, title) {
    state.lastRemoved = { atlasId, readingId, key: S.makeReadingKey(atlasId, readingId), title };
    const toast = document.getElementById('undo-toast');
    document.getElementById('undo-msg').textContent = `Removed “${title}”`;
    toast.classList.remove('hidden');
    clearTimeout(showUndoToast._t);
    showUndoToast._t = setTimeout(() => {
      toast.classList.add('hidden');
      state.lastRemoved = null;
    }, 5500);
  }

  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    document.body.dataset.theme = isDark ? 'dark' : 'light';
    const btn = document.getElementById('btn-theme-toggle');
    if (btn) {
      btn.innerHTML = isDark ? ICONS.sun : ICONS.moon;
      btn.title = isDark ? 'Switch to Light mode' : 'Switch to Dark mode';
      btn.setAttribute('aria-label', btn.title);
    }
    S.setLibraryTheme(isDark ? 'dark' : 'light');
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
      if (a.meta.mode !== 'domain') continue;
      const aId = a.meta.id;
      const aTitle = a.meta.title;
      const nodeMap = new Map((a.nodes || []).map((n) => [n.id, n]));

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
        });
      }
    }
    state.readings = out;
    if (state.shelfAtlas !== 'all' && !state.records.some((r) => r.id === state.shelfAtlas && r.data.meta.mode === 'domain')) {
      state.shelfAtlas = 'all';
    }
  }

  function buildMiniMapSvg(atlas, strokeW = 2.8, nodeR = 9.5) {
    const nodeMap = new Map((atlas.nodes || []).map((n) => [n.id, n]));
    const edgesSvg = (atlas.edges || []).map((e) => {
      const s = nodeMap.get(e.from);
      const t = nodeMap.get(e.to);
      if (!s || !t || !s.coords || !t.coords) return '';
      const dash = e.strength === 'weak' ? 'stroke-dasharray="6 7"' : '';
      const sw = e.strength === 'strong' ? strokeW : strokeW * 0.72;
      return `<line x1="${s.coords[0]}" y1="${s.coords[1]}" x2="${t.coords[0]}" y2="${t.coords[1]}" stroke="var(--map-edge)" stroke-width="${sw}" ${dash} />`;
    }).join('');
    const nodesSvg = (atlas.nodes || []).map((n) => (
      n.coords ? `<circle cx="${n.coords[0]}" cy="${n.coords[1]}" r="${nodeR}" fill="var(--map-node)" fill-opacity="0.86" />` : ''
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

  function removeSavedReference(atlasId, readingId, title) {
    if (!S.isReadingSaved(atlasId, readingId)) return;
    S.toggleSavedReading(atlasId, readingId);
    if (state.selected && state.selected.kind === 'reading' && state.selected.id === S.makeReadingKey(atlasId, readingId)) {
      state.selected = null;
    }
    showUndoToast(atlasId, readingId, title);
    render();
  }

  function updateSidebar(saved) {
    const shelfItems = state.readings.filter((r) => saved.has(r.key));
    document.getElementById('cnt-atlases-all').textContent = String(state.records.length);
    document.getElementById('cnt-atlases-source').textContent = String(state.records.filter((r) => r.data.meta.mode === 'source').length);
    document.getElementById('cnt-atlases-domain').textContent = String(state.records.filter((r) => r.data.meta.mode === 'domain').length);
    document.getElementById('cnt-shelf').textContent = String(shelfItems.length);

    const representedAtlases = state.records.filter(
      (rec) => rec.data.meta.mode === 'domain' && shelfItems.some((r) => r.atlasId === rec.id)
    );
    if (representedAtlases.length < 2 || !representedAtlases.some((r) => r.id === state.shelfAtlas)) {
      if (state.shelfAtlas !== 'all') state.shelfAtlas = 'all';
    }

    document.querySelectorAll('.ws-nav-btn').forEach((btn) => {
      const isShelfBtn = btn.dataset.nav === 'shelf:all';
      const active = isShelfBtn
        ? (state.nav === 'shelf:all' && state.shelfAtlas === 'all')
        : (btn.dataset.nav === state.nav);
      btn.classList.toggle('active', active);
    });

    const tree = document.getElementById('ws-shelf-tree');
    if (representedAtlases.length < 2) {
      tree.innerHTML = '';
      tree.classList.add('hidden');
      return;
    }

    tree.classList.remove('hidden');
    tree.innerHTML = representedAtlases.map((rec) => {
      const cnt = shelfItems.filter((r) => r.atlasId === rec.id).length;
      const active = state.nav === 'shelf:all' && state.shelfAtlas === rec.id;
      return `<button type="button" class="ws-subbtn ${active ? 'active' : ''}" data-shelf-atlas="${esc(rec.id)}"><span>${esc(rec.data.meta.title)}</span><span class="ws-cnt">${cnt}</span></button>`;
    }).join('');

    tree.querySelectorAll('.ws-subbtn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.nav = 'shelf:all';
        state.shelfAtlas = btn.dataset.shelfAtlas;
        render();
      });
    });
  }

  function renderConceptLinks(label, dotCls, nodes, atlasId) {
    if (!nodes || !nodes.length) return '';
    return `
      <div class="ins-section">
        <div class="ins-sec-hdr"><span>${label}</span><span>${nodes.length}</span></div>
        ${nodes.map((n) => `
          <a class="ins-node-link" href="${atlasHref(atlasId, { node: n.id })}">
            <span class="ins-node-l"><span class="sem-dot ${dotCls}"></span><span>${esc(n.title)}</span></span>
            <span class="ins-node-tag">${esc(n.location_tag || '')}</span>
          </a>
        `).join('')}
      </div>
    `;
  }

  function closeOverflowMenus() {
    document.querySelectorAll('.ins-menu-pop').forEach((m) => m.classList.add('hidden'));
  }

  function renderInspector() {
    const kickerEl = document.getElementById('ws-ins-kicker');
    const toolsEl = document.getElementById('ws-ins-tools');
    const bodyEl = document.getElementById('ws-ins-body');
    const footEl = document.getElementById('ws-ins-foot');

    if (!state.selected) {
      kickerEl.textContent = 'Inspector';
      toolsEl.innerHTML = '';
      bodyEl.innerHTML = '<div class="ws-empty" style="padding:24px 0;"><strong>Nothing selected</strong>Select an atlas or saved reference to inspect its structure and conceptual links.</div>';
      footEl.innerHTML = '';
      return;
    }

    if (state.selected.kind === 'job') {
      const job = state.jobs.find((j) => j.id === state.selected.id) || state.selected.job;
      if (MK()) MK().renderJobInspector(job, { kickerEl, toolsEl, bodyEl, footEl });
      return;
    }

    if (state.selected.kind === 'atlas') {
      const rec = state.records.find((r) => r.id === state.selected.id) || state.selected.rec;
      const a = rec.data;
      const readSet = S.getReadNodeIds(a.meta.id);
      const isDomain = a.meta.mode === 'domain';
      const idxStr = isDomain ? `${(a.readings || []).length} readings` : `${(a.chapters || []).length} chapters`;

      kickerEl.textContent = isDomain ? 'Domain Atlas' : `Source · ${a.meta.source_type}`;
      toolsEl.innerHTML = `
        <button type="button" class="quiet-btn" id="ins-more-btn" title="More actions" aria-label="More actions">${ICONS.more}</button>
        <div id="ins-more-menu" class="ins-menu-pop hidden" role="menu">
          <button type="button" class="ins-menu-item" id="ins-exp-json" role="menuitem">${ICONS.download}<span>Export JSON</span></button>
          <button type="button" class="ins-menu-item" id="ins-exp-csv" role="menuitem">${ICONS.download}<span>Export CSV</span></button>
          ${rec.origin === 'imported' ? `<div class="ins-menu-sep"></div><button type="button" class="ins-menu-item is-danger" id="ins-del-atlas" role="menuitem">${ICONS.trash}<span>Delete Atlas</span></button>` : ''}
        </div>
      `;

      bodyEl.innerHTML = `
        <div>
          <h2 class="ins-title">${esc(a.meta.title)}</h2>
          <div class="ins-sub">${esc(a.meta.author)}</div>
        </div>
        <div class="map-frame">${buildMiniMapSvg(a, 2.8, 9.5)}</div>
        ${a.meta.subtitle ? `<p class="ins-desc">${esc(a.meta.subtitle)}</p>` : ''}
        <div class="spec-grid">
          <div class="spec-cell"><span class="spec-k">Regions</span><span class="spec-v">${a.regions.length}</span></div>
          <div class="spec-cell"><span class="spec-k">Progress</span><span class="spec-v">${readSet.size} / ${a.nodes.length}</span></div>
          <div class="spec-cell"><span class="spec-k">Index</span><span class="spec-v">${esc(idxStr)}</span></div>
          <div class="spec-cell"><span class="spec-k">Figures</span><span class="spec-v">${(a.figures || []).length}</span></div>
        </div>
      `;

      footEl.innerHTML = `
        <a class="btn-primary" href="${atlasHref(a.meta.id)}"><span>Open Atlas</span>${ICONS.arrow}</a>
      `;

      const moreBtn = document.getElementById('ins-more-btn');
      const moreMenu = document.getElementById('ins-more-menu');
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        moreMenu.classList.toggle('hidden');
      });

      document.getElementById('ins-exp-json').addEventListener('click', () => {
        closeOverflowMenus();
        const latest = (state.records.find((r) => r.id === rec.id) || rec).data;
        downloadText(`${latest.meta.id}-atlas.json`, JSON.stringify(latest, null, 2), 'application/json');
      });
      document.getElementById('ins-exp-csv').addEventListener('click', () => {
        closeOverflowMenus();
        const latest = (state.records.find((r) => r.id === rec.id) || rec).data;
        downloadText(`${latest.meta.id}-nodes.csv`, S.atlasToCsv(latest, readSet), 'text/csv;charset=utf-8');
      });

      const delBtn = document.getElementById('ins-del-atlas');
      if (delBtn) {
        delBtn.addEventListener('click', async () => {
          closeOverflowMenus();
          await S.deleteStoredAtlas(rec.id);
          state.records = state.records.filter((r) => r.id !== rec.id);
          saveRecordsCache(state.records);
          buildReadingsIndex();
          state.selected = null;
          showToast(`Removed “${a.meta.title}” from library.`);
          render();
        });
      }
      return;
    }

    const r = state.selected.data;
    kickerEl.textContent = `Reference · ${r.kind}`;
    toolsEl.innerHTML = `
      ${r.url ? `<a class="quiet-btn" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" title="Open external source" aria-label="Open external source">${ICONS.ext}</a>` : ''}
      <button type="button" class="quiet-btn is-danger" id="ins-remove-saved" title="Remove from Reference Shelf" aria-label="Remove from Reference Shelf">${ICONS.unbookmark}</button>
    `;

    bodyEl.innerHTML = `
      <div>
        <h2 class="ins-title">${esc(r.title)}</h2>
        <div class="ins-sub">${esc(r.subtitle)}${r.year ? ` · ${esc(r.year)}` : ''}</div>
      </div>
      ${r.summary ? `<p class="ins-desc">${esc(r.summary)}</p>` : ''}
      <div class="spec-grid">
        <div class="spec-cell"><span class="spec-k">Type</span><span class="spec-v">${esc(r.kind)}</span></div>
        <div class="spec-cell"><span class="spec-k">Atlas</span><span class="spec-v">${esc(r.atlasTitle)}</span></div>
        <div class="spec-cell is-wide"><span class="spec-k">Source</span><span class="spec-v">${esc(r.source || 'Primary Monograph')}</span></div>
      </div>
      ${renderConceptLinks('Primary Concepts', 'primary', r.primaryNodes, r.atlasId)}
      ${renderConceptLinks('Referenced Concepts', 'referenced', r.referencedNodes, r.atlasId)}
    `;

    footEl.innerHTML = `
      <a class="btn-primary" href="${r.atlasHref}"><span>Open in ${esc(r.atlasTitle)}</span>${ICONS.arrow}</a>
    `;

    document.getElementById('ins-remove-saved').addEventListener('click', () => {
      removeSavedReference(r.atlasId, r.id, r.title);
    });
  }

  function render() {
    const saved = S.getSavedReadings();
    updateSidebar(saved);

    const [section, sub] = state.nav.split(':');
    const q = state.query.trim().toLowerCase();

    const titles = {
      'atlases:all': 'All Atlases',
      'atlases:source': 'Books & Papers',
      'atlases:domain': 'Domains',
      'shelf:all': 'Reference Shelf',
    };
    let heading = titles[state.nav] || 'Library';
    if (section === 'shelf' && state.shelfAtlas !== 'all') {
      const aRec = state.records.find((r) => r.id === state.shelfAtlas);
      if (aRec) heading = `Reference Shelf / ${aRec.data.meta.title}`;
    }
    document.getElementById('ws-heading').textContent = heading;

    document.getElementById('ws-kind-seg').classList.toggle('hidden', section !== 'shelf');
    const searchInput = document.getElementById('ws-search');
    searchInput.placeholder = section === 'shelf' ? 'Filter shelf…' : 'Filter atlases…';
    document.getElementById('ws-search-open').classList.toggle('is-active', Boolean(state.query));

    let items = [];
    if (section === 'atlases') {
      items = state.records.filter((rec) => {
        const a = rec.data;
        if (sub !== 'all' && a.meta.mode !== sub) return false;
        if (!q) return true;
        return `${a.meta.title} ${a.meta.author} ${a.regions.map((r) => r.title).join(' ')}`.toLowerCase().includes(q);
      }).map((rec) => ({ kind: 'atlas', id: rec.id, rec }));
      if (sub !== 'domain') {
        const jobItems = state.jobs
          .filter((j) => j.status !== 'done' && (!q || `${j.title} ${j.author}`.toLowerCase().includes(q)))
          .map((j) => ({ kind: 'job', id: j.id, job: j }));
        items = [...jobItems, ...items];
      }
    } else {
      items = state.readings.filter((r) => {
        if (!saved.has(r.key)) return false;
        if (state.shelfAtlas !== 'all' && r.atlasId !== state.shelfAtlas) return false;
        if (state.kindFilter !== 'all' && r.kind !== state.kindFilter) return false;
        if (!q) return true;
        return `${r.title} ${r.subtitle} ${r.source || ''} ${r.atlasTitle}`.toLowerCase().includes(q);
      }).map((r) => ({ kind: 'reading', id: r.key, data: r }));
    }

    state.visibleItems = items;
    if (!state.selected || !items.some((x) => x.kind === state.selected.kind && x.id === state.selected.id)) {
      state.selected = items[0] || null;
    }

    const listEl = document.getElementById('ws-list');
    listEl.innerHTML = '';

    if (!items.length) {
      const msg = section === 'shelf'
        ? '<strong>Reference Shelf is empty</strong>Click “+ Save” inside any domain atlas Readings panel to keep books, papers, and authoritative articles anchored to their concepts here.'
        : '<strong>No matching atlases</strong>Adjust your filter query or drop an .atlas.json file anywhere in the window to import.';
      listEl.innerHTML = `<div class="ws-empty">${msg}</div>`;
    } else {
      for (const item of items) {
        const sel = state.selected && state.selected.kind === item.kind && state.selected.id === item.id;
        if (item.kind === 'job') {
          if (!MK()) continue;
          const row = MK().renderJobRow(item.job, sel);
          row.addEventListener('click', () => { state.selected = item; render(); });
          listEl.appendChild(row);
        } else if (item.kind === 'atlas') {
          const a = item.rec.data;
          const rc = S.getReadNodeIds(a.meta.id).size;
          const tot = a.nodes.length;
          const pct = tot ? Math.round((rc / tot) * 100) : 0;
          const isDomain = a.meta.mode === 'domain';
          const idxLabel = isDomain ? `${(a.readings || []).length} readings` : `${(a.chapters || []).length} chapters`;

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `c-plate-row ${sel ? 'selected' : ''}`;
          btn.innerHTML = `
            <div class="c-thumb">${buildMiniMapSvg(a, 4.2, 13)}</div>
            <div>
              <div class="row-top">
                <span class="row-title">${esc(a.meta.title)}</span>
                <span class="kind-tag ${isDomain ? 'is-domain' : 'is-source'}">${isDomain ? 'Domain' : esc(a.meta.source_type)}</span>
                ${MK() && MK().isNew(a.meta.id) ? '<span class="kind-tag is-ok">New</span>' : ''}
              </div>
              <div class="row-sub">${esc(a.meta.author)}</div>
              <div class="row-meta-pills">
                <span>${a.regions.length} regions</span><span>·</span>
                <span>${tot} concepts</span><span>·</span>
                <span>${esc(idxLabel)}</span>
              </div>
            </div>
            <div>
              <span class="prog"><span>${rc}/${tot}</span><span class="prog-bar"><i style="width:${pct}%"></i></span></span>
            </div>
          `;
          btn.addEventListener('click', () => { state.selected = item; render(); });
          btn.addEventListener('dblclick', () => { window.location.href = atlasHref(a.meta.id); });
          listEl.appendChild(btn);
        } else {
          const r = item.data;
          const row = document.createElement('div');
          row.className = `c-ref-row ${sel ? 'selected' : ''}`;
          row.setAttribute('role', 'button');
          row.tabIndex = 0;
          row.innerHTML = `
            <div>
              <div class="row-top">
                <span class="row-title">${esc(r.title)}</span>
                <span class="kind-tag">${esc(r.kind)}</span>
              </div>
              <div class="row-sub">${esc(r.subtitle)}${r.year ? ` (${esc(r.year)})` : ''}${r.source ? ` · ${esc(r.source)}` : ''}</div>
              <div class="row-meta-pills">
                <span>Atlas: ${esc(r.atlasTitle)}</span><span>·</span>
                <span>${r.primaryNodes.length} primary</span>
                ${r.referencedNodes.length ? `<span>· ${r.referencedNodes.length} referenced</span>` : ''}
              </div>
            </div>
            <div class="c-ref-acts">
              ${r.url ? `<a class="quiet-btn hover-only" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" title="Open external source">${ICONS.ext}</a>` : ''}
              <button type="button" class="quiet-btn is-danger hover-only" data-row-remove title="Remove from Reference Shelf">${ICONS.unbookmark}</button>
            </div>
          `;
          row.addEventListener('click', (e) => {
            if (e.target.closest('[data-row-remove]') || e.target.closest('a')) return;
            state.selected = item;
            render();
          });
          row.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); state.selected = item; render(); }
          });
          row.querySelector('[data-row-remove]').addEventListener('click', (e) => {
            e.stopPropagation();
            removeSavedReference(r.atlasId, r.id, r.title);
          });
          listEl.appendChild(row);
        }
      }
    }

    renderInspector();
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
      state.shelfAtlas = 'all';
      state.selected = { kind: 'atlas', id: rec.id, rec };
      showToast(`Imported “${parsed.meta.title}” (${parsed.nodes.length} concepts).`);
      render();
    } catch (err) {
      showToast(`Import failed: ${err.message}`, true);
    }
  }

  // F3 Header Crossfade Search Overlay Controls
  const searchOverlay = document.getElementById('ws-search-overlay');
  const searchInput = document.getElementById('ws-search');
  function openSearchOverlay() {
    searchOverlay.classList.add('open');
    searchOverlay.setAttribute('aria-hidden', 'false');
    setTimeout(() => searchInput.focus(), 35);
  }
  function closeSearchOverlay(clearQuery = false) {
    if (clearQuery) {
      state.query = '';
      searchInput.value = '';
      render();
    }
    searchOverlay.classList.remove('open');
    searchOverlay.setAttribute('aria-hidden', 'true');
  }

  document.getElementById('ws-search-open').addEventListener('click', openSearchOverlay);
  document.getElementById('ws-search-close').addEventListener('click', () => closeSearchOverlay(true));
  searchInput.addEventListener('input', (e) => {
    state.query = e.target.value;
    render();
  });
  searchInput.addEventListener('blur', () => {
    if (!state.query.trim()) closeSearchOverlay(false);
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      searchInput.blur();
      closeSearchOverlay(true);
    }
  });

  // Navigation & Controls
  document.querySelectorAll('.ws-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.nav = btn.dataset.nav;
      state.shelfAtlas = btn.dataset.shelfAtlas || 'all';
      render();
    });
  });

  document.getElementById('btn-theme-toggle').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });

  document.querySelectorAll('#ws-kind-seg .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.kindFilter = btn.dataset.kind;
      document.querySelectorAll('#ws-kind-seg .seg-btn').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      render();
    });
  });

  const isMacPlatform = window.tabulaDesktop
    ? window.tabulaDesktop.platform === 'darwin'
    : /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
  if (!isMacPlatform) {
    document.querySelectorAll('[data-mod-key]').forEach((elKbd) => {
      elKbd.textContent = `Ctrl+${elKbd.dataset.modKey}`;
    });
  }

  const shortcutsModal = document.getElementById('lib-shortcuts-modal');
  document.getElementById('btn-lib-shortcuts').addEventListener('click', () => shortcutsModal.classList.remove('hidden'));
  document.getElementById('lib-shortcuts-close').addEventListener('click', () => shortcutsModal.classList.add('hidden'));
  shortcutsModal.addEventListener('click', (e) => { if (e.target === shortcutsModal) shortcutsModal.classList.add('hidden'); });

  function stepSelection(delta) {
    const items = state.visibleItems;
    if (!items.length) return;
    const curIdx = state.selected
      ? items.findIndex((x) => x.kind === state.selected.kind && x.id === state.selected.id)
      : -1;
    const nextIdx = curIdx < 0 ? 0 : Math.max(0, Math.min(items.length - 1, curIdx + delta));
    if (nextIdx === curIdx) return;
    state.selected = items[nextIdx];
    render();
    const selEl = document.querySelector('#ws-list .selected');
    if (selEl) selEl.scrollIntoView({ block: 'nearest' });
  }

  function openSelectedItem() {
    if (!state.selected) return;
    if (state.selected.kind === 'atlas') {
      window.location.href = atlasHref(state.selected.id);
    } else if (state.selected.data && state.selected.data.atlasHref) {
      window.location.href = state.selected.data.atlasHref;
    }
  }

  window.addEventListener('click', closeOverflowMenus);

  window.addEventListener('keydown', (e) => {
    if (document.body.classList.contains('make-open')) return; // a Make Atlas sheet owns the keyboard
    const tag = (e.target && e.target.tagName) || '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if ((e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) && !typing) {
      e.preventDefault();
      shortcutsModal.classList.add('hidden');
      openSearchOverlay();
      return;
    }
    if (e.key === '?' && !typing) {
      e.preventDefault();
      shortcutsModal.classList.toggle('hidden');
      return;
    }
    if (e.key === 'Escape') {
      if (!shortcutsModal.classList.contains('hidden')) {
        shortcutsModal.classList.add('hidden');
      } else {
        closeOverflowMenus();
      }
      return;
    }
    if (typing || !shortcutsModal.classList.contains('hidden') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); stepSelection(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); stepSelection(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); openSelectedItem(); }
    else if (e.key === '[') { e.preventDefault(); window.history.back(); }
    else if (e.key === ']') { e.preventDefault(); window.history.forward(); }
  });

  document.getElementById('undo-btn').addEventListener('click', () => {
    if (!state.lastRemoved) return;
    const { atlasId, readingId, key } = state.lastRemoved;
    if (!S.isReadingSaved(atlasId, readingId)) {
      S.toggleSavedReading(atlasId, readingId);
    }
    const restored = state.readings.find((r) => r.key === key);
    if (restored && state.nav === 'shelf:all') {
      state.selected = { kind: 'reading', id: key, data: restored };
    }
    state.lastRemoved = null;
    document.getElementById('undo-toast').classList.add('hidden');
    render();
  });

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
    if (file && /\.(epub|pdf)$/i.test(file.name) && MK()) MK().openWithFile(file);
    else if (file) importAtlasFile(file);
  });

  const desk = window.tabulaDesktop && window.tabulaDesktop.isDesktop ? window.tabulaDesktop : null;
  if (desk) {
    const folderBtn = document.getElementById('btn-open-folder');
    if (folderBtn) {
      folderBtn.classList.remove('hidden');
      folderBtn.addEventListener('click', () => desk.openArchiveFolder());
    }
    desk.onArchiveChanged(() => {
      syncArchive(true);
    });
  }

  // Hydrate synchronously before first paint (zero empty-frame flash on back-navigation)
  applyTheme(S.getLibraryTheme());
  let lastFp = '';
  const cached = loadRecordsCache();
  if (cached) {
    state.records = cached;
    lastFp = recordsFingerprint(cached);
    buildReadingsIndex();
    render();
  }

  async function syncArchive(force = false) {
    const synced = await S.loadAllAtlasesWithBuiltinSync();
    state.records = synced;
    saveRecordsCache(synced);
    const syncedFp = recordsFingerprint(synced);
    const pending = state.pendingSelect && synced.find((r) => r.id === state.pendingSelect);
    if (pending) {
      state.pendingSelect = null;
      state.nav = 'atlases:all';
      state.selected = { kind: 'atlas', id: pending.id, rec: pending };
    }
    if (force || pending || syncedFp !== lastFp) {
      lastFp = syncedFp;
      buildReadingsIndex();
      render();
    }
  }

  // Hooks for make-atlas.js (desktop Make Atlas).
  window.TabulaLibrary = {
    esc,
    showToast,
    setJobs(jobs) {
      state.jobs = jobs || [];
      render();
    },
    selectJob(id) {
      const job = state.jobs.find((j) => j.id === id);
      if (!job) return;
      state.nav = 'atlases:all';
      state.query = '';
      state.selected = { kind: 'job', id, job };
      render();
    },
    selectAtlas(id) {
      const rec = state.records.find((r) => r.id === id);
      if (rec) {
        state.nav = 'atlases:all';
        state.selected = { kind: 'atlas', id, rec };
        render();
      } else {
        state.pendingSelect = id;
        syncArchive(true);
      }
    },
    atlasHref,
    render,
  };

  async function init() {
    if (!desk) {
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
    }
    await syncArchive(false);
  }

  init();
})();
