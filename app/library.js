(() => {
  const S = window.TabulaStorage;
  const CACHE_KEY = 'tabula_lib_cache_v1';

  const ICONS = {
    download: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v7.5M5.2 7.2 8 10l2.8-2.8M2.8 11.2v2h10.4v-2"/></svg>',
    ext: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.2H3.2v9.6h9.6V9.5M9.5 3.2h3.3v3.3M8 8l4.8-4.8"/></svg>',
    arrow: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8h9.6M9 4.2 12.8 8 9 11.8"/></svg>',
    bookmark: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 2.5h7.6v11l-3.8-2.6-3.8 2.6v-11Z"/></svg>',
    bookmarkFill: '<svg class="ico-sm" viewBox="0 0 16 16" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 2.5h7.6v11l-3.8-2.6-3.8 2.6v-11Z"/></svg>',
    unbookmark: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 2.5h7.6v11l-3.8-2.6-3.8 2.6v-11Z"/><path d="M6.2 6.5h3.6"/></svg>',
    trash: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.8 4.4h10.4M6 4.4V3h4v1.4M4.3 4.4l.6 8.6h6.2l.6-8.6"/></svg>',
  };

  const state = {
    nav: 'atlases:all',
    shelfAtlas: 'all',
    kindFilter: 'all',
    query: '',
    records: [],
    readings: [],
    selected: null,
    lastRemoved: null,
  };

  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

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
          source: 'Source Monograph',
          url: '',
          summary: a.meta.subtitle || '',
          atlasTitle: aTitle,
          atlasHref: atlasHref(aId),
          primaryNodes: (a.nodes || []).slice(0, 5),
          referencedNodes: [],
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
          });
        }
      }
    }
    state.readings = out;
    if (state.shelfAtlas !== 'all' && !state.records.some((r) => r.id === state.shelfAtlas)) {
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

    document.querySelectorAll('.ws-nav-btn').forEach((btn) => {
      const isShelfBtn = btn.dataset.nav === 'shelf:all';
      const active = isShelfBtn
        ? (state.nav === 'shelf:all' && state.shelfAtlas === 'all')
        : (btn.dataset.nav === state.nav);
      btn.classList.toggle('active', active);
    });

    const tree = document.getElementById('ws-shelf-tree');
    tree.innerHTML = state.records.map((rec) => {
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

  function renderInspector(saved) {
    const kickerEl = document.getElementById('ws-ins-kicker');
    const toolsEl = document.getElementById('ws-ins-tools');
    const bodyEl = document.getElementById('ws-ins-body');
    const footEl = document.getElementById('ws-ins-foot');

    if (!state.selected) {
      kickerEl.textContent = 'Inspector';
      toolsEl.innerHTML = '';
      bodyEl.innerHTML = '<div class="ws-empty" style="padding:24px 0;"><strong>Nothing selected</strong>Select an atlas or bookmarked work to inspect its topology and conceptual links.</div>';
      footEl.innerHTML = '';
      return;
    }

    if (state.selected.kind === 'atlas') {
      const rec = state.records.find((r) => r.id === state.selected.id) || state.selected.rec;
      const a = rec.data;
      const readSet = S.getReadNodeIds(a.meta.id);
      const isDomain = a.meta.mode === 'domain';
      const idxStr = isDomain ? `${(a.readings || []).length} readings` : `${(a.chapters || []).length} chapters`;
      const isSource = !isDomain;
      const isSrcSaved = isSource && saved.has(S.makeReadingKey(a.meta.id, a.meta.id));

      kickerEl.textContent = isDomain ? 'Domain Atlas' : `Source · ${a.meta.source_type}`;
      toolsEl.innerHTML = `
        ${isSource ? `<button type="button" class="icon-btn ${isSrcSaved ? 'is-active' : ''}" id="ins-save-src" title="${isSrcSaved ? 'Remove from Reference Shelf' : 'Save to Reference Shelf'}">${isSrcSaved ? ICONS.bookmarkFill : ICONS.bookmark}</button>` : ''}
        ${rec.origin === 'imported' ? `<button type="button" class="icon-btn is-danger" id="ins-del-atlas" title="Delete imported atlas">${ICONS.trash}</button>` : ''}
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
        <div class="ws-ins-subacts">
          <button type="button" class="btn-outline" id="ins-exp-json">${ICONS.download}<span>Export JSON</span></button>
          <button type="button" class="btn-outline" id="ins-exp-csv">${ICONS.download}<span>Export CSV</span></button>
        </div>
      `;

      const saveSrcBtn = document.getElementById('ins-save-src');
      if (saveSrcBtn) {
        saveSrcBtn.addEventListener('click', () => {
          if (isSrcSaved) {
            removeSavedReference(a.meta.id, a.meta.id, a.meta.title);
          } else {
            S.toggleSavedReading(a.meta.id, a.meta.id);
            showToast(`Saved “${a.meta.title}” to Reference Shelf.`);
            render();
          }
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
          showToast(`Removed “${a.meta.title}” from local archive.`);
          render();
        });
      }
      return;
    }

    const r = state.selected.data;
    kickerEl.textContent = `Reference · ${r.kind}`;
    toolsEl.innerHTML = `
      ${r.url ? `<a class="icon-btn" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" title="Open external source">${ICONS.ext}</a>` : ''}
      <button type="button" class="icon-btn is-danger" id="ins-hdr-remove" title="Remove from Reference Shelf">${ICONS.unbookmark}</button>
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
      <div class="ws-ins-subacts">
        ${r.url ? `<a class="btn-outline" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${ICONS.ext}<span>External Source</span></a>` : ''}
        <button type="button" class="btn-outline is-danger" id="ins-remove-saved">${ICONS.unbookmark}<span>Remove</span></button>
      </div>
    `;

    const onRemove = () => removeSavedReference(r.atlasId, r.id, r.title);
    document.getElementById('ins-hdr-remove').addEventListener('click', onRemove);
    document.getElementById('ins-remove-saved').addEventListener('click', onRemove);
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
    document.getElementById('ws-search-box').classList.toggle('has-val', Boolean(state.query));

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
        if (state.shelfAtlas !== 'all' && r.atlasId !== state.shelfAtlas) return false;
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
      const msg = section === 'shelf'
        ? '<strong>Reference Shelf is empty</strong>在任一圖譜的 Readings 面板點擊「+ Save」，即可將書目、論文或權威文章收錄至此，並保留其所屬圖譜與核心概念定位。'
        : '<strong>No matching atlases</strong>調整篩選關鍵字，或將 .atlas.json 檔案拖曳至視窗匯入新圖譜。';
      listEl.innerHTML = `<div class="ws-empty">${msg}</div>`;
    } else {
      for (const item of items) {
        const sel = state.selected && state.selected.kind === item.kind && state.selected.id === item.id;
        if (item.kind === 'atlas') {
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
              ${r.url ? `<a class="icon-btn hover-only" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" title="Open external source">${ICONS.ext}</a>` : ''}
              <button type="button" class="icon-btn is-danger hover-only" data-row-remove title="Remove from Reference Shelf">${ICONS.unbookmark}</button>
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

    renderInspector(saved);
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
      showToast(`Imported “${parsed.meta.title}” (${parsed.nodes.length} concepts) into local archive.`);
      render();
    } catch (err) {
      showToast(`Import failed: ${err.message}`, true);
    }
  }

  // Navigation & Controls
  document.querySelectorAll('.ws-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.nav = btn.dataset.nav;
      state.shelfAtlas = btn.dataset.shelfAtlas || 'all';
      render();
    });
  });

  document.querySelectorAll('[data-theme-set]').forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeSet));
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

  const searchInput = document.getElementById('ws-search');
  searchInput.addEventListener('input', (e) => {
    state.query = e.target.value;
    render();
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.query) {
      state.query = '';
      searchInput.value = '';
      render();
    }
  });
  document.getElementById('ws-search-clr').addEventListener('click', () => {
    state.query = '';
    searchInput.value = '';
    searchInput.focus();
    render();
  });

  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
      e.preventDefault();
      searchInput.focus();
    }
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
    if (file) importAtlasFile(file);
  });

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
