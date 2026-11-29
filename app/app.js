(() => {
  const G = window.TabulaGraph;
  const S = window.TabulaStorage;

  const STRENGTH_LABEL = {
    strong: 'Strong',
    weak: 'Weak',
  };

  const EDITION_PALETTE = {
    antique: {
      isDark: false,
      up: '#225870',
      down: '#9e2a2b',
      neutral: '#5c4936',
      amber: '#b8842f',
      read: '#2a5d4f',
      checkInk: '#faf5e8',
      dotFill: '#faf5e8',
      dotStroke: '#3a2b1d',
      refFill: '#e8cf9d',
      refStroke: '#a87d32',
      foot: '#a17428',
      activeHalo: 'rgba(158, 42, 43, 0.12)',
      refHalo: 'rgba(207, 160, 82, 0.16)',
      footHalo: 'rgba(161, 116, 40, 0.16)',
    },
    plate: {
      isDark: false,
      up: '#21495b',
      down: '#8f2822',
      neutral: '#383732',
      amber: '#9c7429',
      read: '#2a5649',
      checkInk: '#f4f2ea',
      dotFill: '#f4f2ea',
      dotStroke: '#1d1d1b',
      refFill: '#e5d3ab',
      refStroke: '#87631f',
      foot: '#87631f',
      activeHalo: 'rgba(143, 40, 34, 0.12)',
      refHalo: 'rgba(156, 116, 41, 0.16)',
      footHalo: 'rgba(135, 99, 31, 0.16)',
    },
    blueprint: {
      isDark: true,
      up: '#77c6e0',
      down: '#e08d4f',
      neutral: '#8eb1cc',
      amber: '#dfbe6f',
      read: '#6ec4a7',
      checkInk: '#10202e',
      dotFill: '#16293a',
      dotStroke: '#dceaf6',
      refFill: '#3b4a42',
      refStroke: '#dfbe6f',
      foot: '#c4a65e',
      activeHalo: 'rgba(224, 141, 79, 0.18)',
      refHalo: 'rgba(223, 190, 111, 0.16)',
      footHalo: 'rgba(196, 166, 94, 0.18)',
    },
    chart: {
      isDark: true,
      up: '#7da9c9',
      down: '#d96d5b',
      neutral: '#9c927d',
      amber: '#d4b06a',
      read: '#72b899',
      checkInk: '#101216',
      dotFill: '#17191f',
      dotStroke: '#e6decb',
      refFill: '#352f24',
      refStroke: '#d4b06a',
      foot: '#b89552',
      activeHalo: 'rgba(217, 109, 91, 0.18)',
      refHalo: 'rgba(212, 176, 106, 0.16)',
      footHalo: 'rgba(184, 149, 82, 0.18)',
    },
    folio: {
      isDark: false,
      up: '#1f536b',
      down: '#9e2a2b',
      neutral: '#57554f',
      amber: '#a67624',
      read: '#27584a',
      checkInk: '#fcfbf8',
      dotFill: '#fcfbf8',
      dotStroke: '#191918',
      refFill: '#efe3c6',
      refStroke: '#a67624',
      foot: '#8a6c34',
      activeHalo: 'rgba(158, 42, 43, 0.11)',
      refHalo: 'rgba(166, 118, 36, 0.15)',
      footHalo: 'rgba(138, 108, 52, 0.15)',
    },
  };

  const PLATE_TINTS = ['#dfd2c3', '#cfd8d5', '#d4dbcc', '#d7d2db', '#e2d9bd', '#d6ccd1'];
  const CHART_TINTS = ['#3a2b2a', '#23313a', '#283329', '#30293a', '#383123', '#352831'];
  const PLATE_ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];

  const MAP_BOUNDS = { minX: 14, maxX: 2186, minY: 12, maxY: 1168 };
  const MIN_SCALE = 1.0;
  const MAX_SCALE = 2.8;
  const DEFAULT_FOLIO_W = 455;
  const STORAGE_FOLIO_W = 'tabula_folio_width_v1';

  const VALID_EDITIONS = new Set(['antique', 'plate', 'blueprint', 'chart', 'folio']);
  const initEdParam = new URLSearchParams(window.location.search).get('edition');
  const bootEd = document.documentElement.dataset.edition || document.body.dataset.edition;

  // ============================================================================
  // STRICT SINGLE-MODE HIGHLIGHT STATE MACHINE (Tabula Spec v1.0)
  // Exactly ONE map focus mode is ever active:
  //   { type: 'overview' }
  //   { type: 'concept', id } -> Selected node + Upstream/Downstream
  //   { type: 'chapter', id } -> Chapter Primary + Referenced nodes & internal edges
  //   { type: 'figure',  id } -> Figure footprint nodes & internal edges
  // Hover previews direct 1-hop links ONLY in 'overview' mode.
  // ============================================================================
  const state = {
    atlas: null,
    meta: null,
    atlasMode: 'source',
    timeline: null,
    regions: [],
    regionMap: new Map(),
    nodes: [],
    nodeMap: new Map(),
    edges: [],
    edgesOut: new Map(),
    edgesIn: new Map(),
    chapters: [],
    chapMap: new Map(),
    figures: [],
    figureMap: new Map(),
    edition: VALID_EDITIONS.has(initEdParam) ? initEdParam : (VALID_EDITIONS.has(bootEd) ? bootEd : 'antique'),
    mode: { type: 'overview' },
    hoveredId: null,
    pulseNodeId: null,
    lens: 'all',
    deepLineage: false,
    chapGroupFilter: 'all',
    readIds: new Set(),
    readStorageKey: 'tabula_read_default_v1',
    cam: { x: 0, y: 0, scale: 1 },
    camAnimRaf: null,
    dragging: false,
    dragStartScreen: { x: 0, y: 0 },
    dragStartCam: { x: 0, y: 0 },
    resizing: false,
    folioW: DEFAULT_FOLIO_W,
    trail: [],
    trailIdx: -1,
    qsItems: [],
    qsIdx: 0,
  };

  const isMacPlatform = window.tabulaDesktop
    ? window.tabulaDesktop.platform === 'darwin'
    : /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');

  function syncPlatformShortcutLabels() {
    if (isMacPlatform) return;
    document.querySelectorAll('[data-mod-key]').forEach((elKbd) => {
      elKbd.textContent = `Ctrl+${elKbd.dataset.modKey}`;
    });
    const searchBtn = document.getElementById('btn-search');
    if (searchBtn) searchBtn.title = 'Quick Search (Ctrl+K or /)';
  }
  syncPlatformShortcutLabels();

  const svg = document.getElementById('atlas-svg');
  const cameraLayer = document.getElementById('camera-layer');
  const backdropLayer = document.getElementById('backdrop-layer');
  const regionsLayer = document.getElementById('regions-layer');
  const ornamentsLayer = document.getElementById('ornaments-layer');
  const edgesLayer = document.getElementById('edges-layer');
  const nodesLayer = document.getElementById('nodes-layer');
  const viewport = document.getElementById('viewport');
  const folio = document.getElementById('folio');
  const resizer = document.getElementById('folio-resizer');

  try {
    const savedW = parseInt(localStorage.getItem(STORAGE_FOLIO_W), 10);
    if (savedW >= 340 && savedW <= 960) state.folioW = savedW;
  } catch (_) {}

  function applyFolioWidth(w) {
    const maxW = Math.min(860, Math.round(window.innerWidth * 0.78));
    const clamped = Math.max(340, Math.min(maxW, Math.round(w)));
    state.folioW = clamped;
    document.documentElement.style.setProperty('--folio-w', `${clamped}px`);
    const wk = document.getElementById('weight-key');
    if (wk) {
      const openLeftPx = window.innerWidth - (folio.classList.contains('hidden') ? 0 : clamped);
      wk.style.visibility = openLeftPx < 760 ? 'hidden' : 'visible';
    }
    try { localStorage.setItem(STORAGE_FOLIO_W, String(clamped)); } catch (_) {}
  }
  applyFolioWidth(state.folioW);

  function el(tag, attrs = {}, textContent = null) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (textContent !== null) node.textContent = textContent;
    return node;
  }

  function regionTitle(regionId) {
    const r = state.regionMap.get(regionId);
    return r ? r.title : regionId;
  }

  // ============================================================================
  // Mode Transitions & Mode Banner
  // ============================================================================
  function setMode(nextMode) {
    state.mode = nextMode;
    state.hoveredId = null;
    updateFocusPill();
  }

  function colTerms() {
    if (state.atlasMode === 'domain') {
      return {
        plural: 'Readings',
        singular: 'Reading',
        kicker: 'Literature Lens',
        heading: 'Essential Literature',
        back: 'All Readings',
        searchPh: 'Filter books & papers by title, author, or theme…',
      };
    }
    return {
      plural: 'Chapters',
      singular: 'Chapter',
      kicker: 'Chapter Lens',
      heading: 'Table of Contents',
      back: 'All Chapters',
      searchPh: 'Filter chapters by title or theme…',
    };
  }

  function updateFocusPill() {
    const pill = document.getElementById('focus-pill');
    const txt = document.getElementById('focus-pill-text');
    const m = state.mode;
    if (m.type === 'chapter') {
      const ch = state.chapMap.get(m.id);
      if (ch) {
        txt.textContent = `${colTerms().singular} · ${ch.label}: ${ch.title} (${ch.primary_node_ids.length} primary · ${ch.referenced_node_ids.length} referenced)`;
        pill.classList.remove('hidden');
        return;
      }
    } else if (m.type === 'figure') {
      const p = state.figureMap.get(m.id);
      const cnt = state.nodes.filter((n) => (n.figure_ids || []).includes(m.id)).length;
      if (p) {
        txt.textContent = `Figure · ${p.name} (${cnt} concept${cnt === 1 ? '' : 's'})`;
        pill.classList.remove('hidden');
        return;
      }
    }
    pill.classList.add('hidden');
  }

  // ============================================================================
  // 60fps Caches: Static Canvas Paper Grain, Viewport Rect, Edge Geometry
  // ============================================================================
  let cachedRect = null;
  const edgeGeoCache = new Map();

  function refreshViewportRect() {
    // Measure the untransformed viewport: the SVG's own rect includes the camera transform.
    cachedRect = viewport.getBoundingClientRect();
  }

  function initPaperGrain() {
    const overlay = document.getElementById('paper-grain-overlay');
    if (!overlay) return;
    try {
      const c = document.createElement('canvas');
      c.width = 160; c.height = 160;
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(160, 160);
      const d = img.data;
      let seed = 1337;
      for (let i = 0; i < d.length; i += 4) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const n = (seed >>> 24) & 255;
        const g = 128 + ((n - 128) >> 2);
        d[i] = g;
        d[i + 1] = g;
        d[i + 2] = g;
        d[i + 3] = 22;
      }
      ctx.putImageData(img, 0, 0);
      overlay.style.backgroundImage = `url(${c.toDataURL('image/png')})`;
    } catch (_) {}
  }

  function getViewportMetrics(assumeFolioOpen = null) {
    if (!cachedRect || !cachedRect.width) refreshViewportRect();
    const rect = cachedRect;
    const w = rect.width || window.innerWidth || 1440;
    const h = rect.height || (window.innerHeight - 44) || 856;
    const k = Math.min(w / 2200, h / 1180);
    const visW = w / k;
    const visH = h / k;
    const visLeft = (2200 - visW) / 2;
    const visTop = (1180 - visH) / 2;
    const isFolioOpen = assumeFolioOpen !== null ? assumeFolioOpen : !folio.classList.contains('hidden');
    const folioSvg = (isFolioOpen ? state.folioW : 0) / k;
    const openLeft = visLeft;
    const openRight = visLeft + visW - folioSvg;
    const openW = Math.max(240, openRight - openLeft);
    return { rect, k, visW, visH, visLeft, visTop, visRight: visLeft + visW, visBottom: visTop + visH, openLeft, openRight, openW, folioSvg, isFolioOpen };
  }

  function clampCamera(cam, assumeFolioOpen = null) {
    const m = getViewportMetrics(assumeFolioOpen);
    const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cam.scale));
    const mapW = (MAP_BOUNDS.maxX - MAP_BOUNDS.minX) * scale;
    const mapH = (MAP_BOUNDS.maxY - MAP_BOUNDS.minY) * scale;

    let x = cam.x, y = cam.y;
    if (mapW <= m.openW) {
      x = m.openLeft + (m.openW - mapW) / 2 - MAP_BOUNDS.minX * scale;
    } else {
      const maxX = m.openLeft - MAP_BOUNDS.minX * scale;
      const minX = m.openRight - MAP_BOUNDS.maxX * scale;
      x = Math.max(minX, Math.min(maxX, x));
    }
    if (mapH <= m.visH) {
      y = m.visTop + (m.visH - mapH) / 2 - MAP_BOUNDS.minY * scale;
    } else {
      const maxY = m.visTop - MAP_BOUNDS.minY * scale;
      const minY = m.visBottom - MAP_BOUNDS.maxY * scale;
      y = Math.max(minY, Math.min(maxY, y));
    }
    return { x, y, scale };
  }

  // Camera state stays in SVG user units ({x, y, scale} as before). It is applied to the HTML
  // #camera-layer in screen pixels: with viewBox fit factor k and letterbox offset o, an SVG point
  // p lands at k * (scale * p + t) + o, which equals scale * (k * p + o) + (k * t + (1 - scale) * o).
  let cameraSettleTimer = null;
  function setCameraTransform(x, y, scale) {
    const m = getViewportMetrics();
    const ox = (m.rect.width - 2200 * m.k) / 2;
    const oy = (m.rect.height - 1180 * m.k) / 2;
    const tx = m.k * x + (1 - scale) * ox;
    const ty = m.k * y + (1 - scale) * oy;
    // Promote the layer only while moving; dropping it at rest re-rasters text crisply at the final scale.
    cameraLayer.classList.add('is-moving');
    clearTimeout(cameraSettleTimer);
    cameraSettleTimer = setTimeout(() => cameraLayer.classList.remove('is-moving'), 160);
    cameraLayer.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scale.toFixed(5)})`;
  }

  function applyCamera() {
    state.cam = clampCamera(state.cam);
    setCameraTransform(state.cam.x, state.cam.y, state.cam.scale);
  }

  function cancelCameraAnim() {
    if (state.camAnimRaf) {
      cancelAnimationFrame(state.camAnimRaf);
      state.camAnimRaf = null;
    }
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function animateCameraTo(targetCam, duration = 380, assumeFolioOpen = null) {
    cancelCameraAnim();
    const start = { ...state.cam };
    const end = clampCamera(targetCam, assumeFolioOpen);

    const dist = Math.hypot(end.x - start.x, end.y - start.y);
    const dScale = Math.abs(end.scale - start.scale);
    if (dist < 1.5 && dScale < 0.004) {
      state.cam = end;
      setCameraTransform(end.x, end.y, end.scale);
      return;
    }

    const startCX = (1100 - start.x) / start.scale;
    const startCY = (590 - start.y) / start.scale;
    const endCX = (1100 - end.x) / end.scale;
    const endCY = (590 - end.y) / end.scale;
    // Gentle zoom arc only on very long cross-map flights; short/medium clicks glide monotonically
    const midDip = dist > 1100 ? Math.min(0.08, (dist - 1100) / 9000) : 0;
    let t0 = null;

    function step(now) {
      if (t0 === null) t0 = now;
      const rawT = Math.min(1, (now - t0) / duration);
      const t = easeOutCubic(rawT);
      const baseScale = start.scale + (end.scale - start.scale) * t;
      const arcScale = Math.max(MIN_SCALE, baseScale * (1 - midDip * Math.sin(Math.PI * t)));

      const curCX = startCX + (endCX - startCX) * t;
      const curCY = startCY + (endCY - startCY) * t;
      const cx = 1100 - curCX * arcScale;
      const cy = 590 - curCY * arcScale;

      state.cam = { x: cx, y: cy, scale: arcScale };
      setCameraTransform(cx, cy, arcScale);

      if (rawT < 1) state.camAnimRaf = requestAnimationFrame(step);
      else {
        state.cam = end;
        setCameraTransform(end.x, end.y, end.scale);
        state.camAnimRaf = null;
      }
    }
    state.camAnimRaf = requestAnimationFrame(step);
  }

  function zoomAtSvgPoint(sx, sy, targetScale, animate = false) {
    const newScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, targetScale));
    const wx = (sx - state.cam.x) / state.cam.scale;
    const wy = (sy - state.cam.y) / state.cam.scale;
    const next = { x: sx - wx * newScale, y: sy - wy * newScale, scale: newScale };
    if (animate) animateCameraTo(next, 240);
    else { cancelCameraAnim(); state.cam = next; applyCamera(); }
  }

  function panToCoords(wx, wy, assumeFolioOpen = true) {
    const m = getViewportMetrics(assumeFolioOpen);
    const targetScale = Math.max(state.cam.scale, 1.32);
    const openCenterX = m.openLeft + m.openW * 0.5;
    const openCenterY = m.visTop + m.visH * 0.5;
    animateCameraTo({ x: openCenterX - wx * targetScale, y: openCenterY - wy * targetScale, scale: targetScale }, 380, assumeFolioOpen);
  }

  function frameNodes(nodeIds, assumeFolioOpen = true) {
    const pts = (nodeIds || []).map((id) => state.nodeMap.get(id)).filter(Boolean);
    if (!pts.length) { resetCamera(true); return; }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of pts) {
      minX = Math.min(minX, n.coords[0]); maxX = Math.max(maxX, n.coords[0]);
      minY = Math.min(minY, n.coords[1]); maxY = Math.max(maxY, n.coords[1]);
    }
    const m = getViewportMetrics(assumeFolioOpen);
    const spanX = Math.max(420, maxX - minX + 280);
    const spanY = Math.max(260, maxY - minY + 230);
    const scale = Math.min(1.55, Math.max(MIN_SCALE, Math.min((m.openW * 0.88) / spanX, (m.visH * 0.78) / spanY)));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    renderAll();
    animateCameraTo({ x: m.openLeft + m.openW * 0.5 - cx * scale, y: m.visTop + m.visH * 0.52 - cy * scale, scale }, 400, assumeFolioOpen);
  }

  function resetCamera(animate = true) {
    state.hoveredId = null;
    const target = clampCamera({ x: 0, y: 0, scale: 1.0 });
    renderAll();
    if (animate) animateCameraTo(target, 420);
    else { cancelCameraAnim(); state.cam = target; applyCamera(); }
  }

  // ============================================================================
  // Deterministic Auto-Layout Fallback & Dynamic Region Geometry (via TabulaGraph)
  // ============================================================================
  function ensureNodeCoords() {
    G.ensureNodeCoords(state);
  }

  function computeRegionBoxes() {
    return G.computeRegionBoxes(state);
  }

  function buildOrganicLandPath(x, y, w, h, seed) {
    const topPts = [];
    const botPts = [];
    const segs = Math.max(5, Math.min(9, Math.round(w / 240)));
    const jitter = (k) => Math.sin(seed * 13.7 + k * 2.41) * 14 + Math.cos(seed * 5.3 + k * 4.1) * 6;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const px = x + t * w;
      const edgeFade = Math.sin(t * Math.PI);
      const dyTop = jitter(i + 1) * (0.35 + 0.65 * edgeFade);
      const dyBot = jitter(i + 31) * (0.35 + 0.65 * edgeFade);
      topPts.push([px, y + dyTop]);
      botPts.push([px, y + h + dyBot]);
    }
    const leftMid = [x - 16 + jitter(71) * 0.4, y + h * 0.5];
    const rightMid = [x + w + 16 + jitter(83) * 0.4, y + h * 0.5];
    const pts = [
      ...topPts,
      rightMid,
      ...botPts.reverse(),
      leftMid,
    ];
    return `M ${pts.map(([px, py]) => `${px.toFixed(0)},${py.toFixed(0)}`).join(' L ')} Z`;
  }

  // ============================================================================
  // Exact Cubic Bezier Geometry (Cached)
  // ============================================================================
  function evalCubic(p0, p1, p2, p3, t) {
    const mt = 1 - t, mt2 = mt * mt, t2 = t * t;
    return {
      x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
      y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
    };
  }

  function splitCubic(p0, p1, p2, p3, t) {
    const lerp = (a, b) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const a = lerp(p0, p1), b = lerp(p1, p2), c = lerp(p2, p3);
    const d = lerp(a, b), e = lerp(b, c);
    const f = lerp(d, e);
    return { left: [p0, a, d, f], right: [f, e, c, p3] };
  }

  function trimBezier(p0, p1, p2, p3, startPad, endPad) {
    let lo = 0.5, hi = 1.0;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) * 0.5;
      const pt = evalCubic(p0, p1, p2, p3, mid);
      if (Math.hypot(pt.x - p3.x, pt.y - p3.y) > endPad) lo = mid;
      else hi = mid;
    }
    const [a0, a1, a2, a3] = splitCubic(p0, p1, p2, p3, (lo + hi) * 0.5).left;

    let slo = 0.0, shi = 0.4;
    for (let i = 0; i < 12; i++) {
      const mid = (slo + shi) * 0.5;
      const pt = evalCubic(a0, a1, a2, a3, mid);
      if (Math.hypot(pt.x - a0.x, pt.y - a0.y) < startPad) slo = mid;
      else shi = mid;
    }
    const [q0, q1, q2, q3] = splitCubic(a0, a1, a2, a3, (slo + shi) * 0.5).right;

    let tx = q3.x - q2.x, ty = q3.y - q2.y;
    const len = Math.hypot(tx, ty) || 1;
    const midPt = evalCubic(q0, q1, q2, q3, 0.5);
    const d = `M ${q0.x.toFixed(1)} ${q0.y.toFixed(1)} C ${q1.x.toFixed(1)} ${q1.y.toFixed(1)}, ${q2.x.toFixed(1)} ${q2.y.toFixed(1)}, ${q3.x.toFixed(1)} ${q3.y.toFixed(1)}`;
    return { d, tip: q3, tx: tx / len, ty: ty / len, midPt };
  }

  function routeEdgeCached(srcId, dstId, p0, p3, startPad, endPad) {
    const key = `${state.edition}|${srcId}|${dstId}|${startPad}|${endPad}`;
    const hit = edgeGeoCache.get(key);
    if (hit) return hit;
    const dx = p3.x - p0.x, dy = p3.y - p0.y;
    let res;
    if (state.edition === 'plate' || state.edition === 'folio' || state.edition === 'blueprint') {
      const cOff = state.edition === 'blueprint'
        ? Math.max(36, Math.abs(dx) * 0.34)
        : Math.max(46, Math.abs(dx) * 0.46);
      const dir = dx >= 0 ? 1 : -1;
      res = trimBezier(p0, { x: p0.x + dir * cOff, y: p0.y }, { x: p3.x - dir * cOff, y: p3.y }, p3, startPad, endPad);
    } else {
      const bend = Math.min(42, Math.hypot(dx, dy) * 0.14);
      const p1 = { x: p0.x + dx * 0.42, y: p0.y + dy * 0.14 - bend * 0.45 };
      const p2 = { x: p3.x - dx * 0.42, y: p3.y - dy * 0.14 - bend * 0.45 };
      res = trimBezier(p0, p1, p2, p3, startPad, endPad);
    }
    edgeGeoCache.set(key, res);
    return res;
  }

  function arrowPoints(tip, tx, ty, size) {
    const backX = tip.x - tx * size, backY = tip.y - ty * size;
    const notchX = tip.x - tx * (size * 0.72), notchY = tip.y - ty * (size * 0.72);
    const nx = -ty, ny = tx, hw = size * 0.42;
    const lx = backX + nx * hw, ly = backY + ny * hw;
    const rx = backX - nx * hw, ry = backY - ny * hw;
    return `${tip.x.toFixed(2)},${tip.y.toFixed(2)} ${lx.toFixed(2)},${ly.toFixed(2)} ${notchX.toFixed(2)},${notchY.toFixed(2)} ${rx.toFixed(2)},${ry.toFixed(2)}`;
  }

  function makeArrowhead(tip, tx, ty, size, fill, opacity) {
    return el('polygon', {
      class: 'route-arrow',
      points: arrowPoints(tip, tx, ty, size),
      fill, 'fill-opacity': opacity,
    });
  }

  // ============================================================================
  // Dual Curated Print Editions: Atlas & Plate (Dynamic 2..6 Regions)
  // ============================================================================
  function renderTimelineAxis() {
    if (!state.timeline || !state.timeline.eras || !state.timeline.eras.length) return;
    const segs = G.computeEraSegments(state.timeline, 110, 2090);
    const topY = state.edition === 'plate' ? 76 : 62;
    const botY = 1126;

    // Subtle horizontal chronological baseline rules
    ornamentsLayer.appendChild(el('line', {
      x1: 110, y1: topY + 6, x2: 2090, y2: topY + 6,
      stroke: 'var(--ink-dim)', 'stroke-width': 0.7, 'stroke-opacity': 0.28,
    }));
    ornamentsLayer.appendChild(el('line', {
      x1: 110, y1: botY - 14, x2: 2090, y2: botY - 14,
      stroke: 'var(--ink-dim)', 'stroke-width': 0.7, 'stroke-opacity': 0.28,
    }));

    segs.forEach((seg, i) => {
      // Meridian line at era start (rendered above landmasses, below edges/nodes)
      if (i > 0) {
        ornamentsLayer.appendChild(el('line', {
          x1: seg.x0, y1: topY + 6, x2: seg.x0, y2: botY - 14,
          class: 'tl-meridian',
        }));
      }
      // Year tick at era start
      ornamentsLayer.appendChild(el('line', {
        x1: seg.x0, y1: topY + 2, x2: seg.x0, y2: topY + 10,
        stroke: 'var(--ink-mid)', 'stroke-width': 1, 'stroke-opacity': 0.55,
      }));
      ornamentsLayer.appendChild(el('text', { x: seg.x0, y: topY - 4, class: 'tl-year-tick' }, String(seg.start_year)));
      ornamentsLayer.appendChild(el('text', { x: seg.x0, y: botY + 2, class: 'tl-year-tick' }, String(seg.start_year)));

      // Era label centered in segment
      ornamentsLayer.appendChild(el('text', {
        x: seg.xMid, y: topY - 3, class: 'tl-era-label',
      }, (seg.label || '').toUpperCase()));
    });

    const last = segs[segs.length - 1];
    ornamentsLayer.appendChild(el('line', {
      x1: last.x1, y1: topY + 2, x2: last.x1, y2: topY + 10,
      stroke: 'var(--ink-mid)', 'stroke-width': 1, 'stroke-opacity': 0.55,
    }));
    ornamentsLayer.appendChild(el('text', { x: last.x1, y: topY - 4, class: 'tl-year-tick' }, String(last.end_year)));
    ornamentsLayer.appendChild(el('text', { x: last.x1, y: botY + 2, class: 'tl-year-tick' }, String(last.end_year)));
  }

  function renderEditionStage() {
    backdropLayer.innerHTML = '';
    regionsLayer.innerHTML = '';
    ornamentsLayer.innerHTML = '';
    const boxes = computeRegionBoxes();
    if (state.edition === 'plate') renderPlateStage(boxes);
    else if (state.edition === 'blueprint') renderBlueprintStage(boxes);
    else if (state.edition === 'chart') renderChartStage(boxes);
    else if (state.edition === 'folio') renderFolioStage(boxes);
    else renderAntiqueStage(boxes);
    renderTimelineAxis();
    ornamentsLayer.querySelectorAll('[data-cartouche]').forEach(fitCartouche);
    if (document.fonts && document.fonts.status !== 'loaded' && !renderEditionStage.refitPending) {
      // Widths measured with a fallback font are wrong; measure again once the serif has loaded.
      renderEditionStage.refitPending = true;
      document.fonts.ready.then(() => { renderEditionStage(); renderAll(); });
    }
  }

  /**
   * Keep the title cartouche's text inside its frame. A title that does not fit first shrinks
   * (down to 78% of its size), then breaks onto two lines; the frame grows downward and the
   * whole cartouche moves up by the same amount so its bottom edge stays put. Author lines only
   * shrink (down to 70%).
   */
  function fitCartouche(ct) {
    let grow = 0;
    for (const t of ct.querySelectorAll('text[data-fit]')) {
      const max = Number(t.dataset.max);
      const width = t.getComputedTextLength();
      if (!width || width <= max) continue;
      const base = parseFloat(getComputedStyle(t).fontSize) || 16;
      const setSize = (px) => { t.style.fontSize = `${px}px`; };
      if (t.dataset.fit === 'line' || base * (max / width) >= base * 0.78) {
        setSize(Math.max(base * (t.dataset.fit === 'line' ? 0.7 : 0.78), base * (max / width) * 0.98));
        continue;
      }
      // Two lines: break at the space nearest the middle, or mid-string for text without spaces.
      const text = t.textContent;
      const mid = text.length / 2;
      let cut = -1;
      for (let i = 0; i < text.length; i++) if (text[i] === ' ' && (cut < 0 || Math.abs(i - mid) < Math.abs(cut - mid))) cut = i;
      const [a, b] = cut > 0 ? [text.slice(0, cut), text.slice(cut + 1)] : [text.slice(0, Math.ceil(mid)), text.slice(Math.ceil(mid))];
      const x = t.getAttribute('x');
      t.textContent = '';
      const lineA = el('tspan', { x }, a);
      const lineB = el('tspan', { x }, b);
      t.append(lineA, lineB);
      let size = base;
      setSize(size);
      const widest = () => Math.max(lineA.getComputedTextLength(), lineB.getComputedTextLength());
      if (widest() > max) { size = Math.max(base * 0.7, base * (max / widest()) * 0.98); setSize(size); }
      const lead = Math.round(size * 1.08);
      lineB.setAttribute('dy', lead);
      const y = Number(t.getAttribute('y'));
      grow += lead;
      for (const c of ct.children) {
        if (c === t) continue;
        if (c.tagName === 'rect' && Number(c.getAttribute('y')) <= y && Number(c.getAttribute('y')) + Number(c.getAttribute('height')) > y) {
          c.setAttribute('height', Number(c.getAttribute('height')) + lead);
        } else if (c.tagName === 'text' && Number(c.getAttribute('y')) > y) {
          c.setAttribute('y', Number(c.getAttribute('y')) + lead);
        } else if (c.tagName === 'line' && Number(c.getAttribute('y1')) > y) {
          c.setAttribute('y1', Number(c.getAttribute('y1')) + lead);
          c.setAttribute('y2', Number(c.getAttribute('y2')) + lead);
        }
      }
    }
    if (grow) {
      const m = /translate\(\s*([-\d.]+)[ ,]+([-\d.]+)\s*\)/.exec(ct.getAttribute('transform') || '');
      if (m) ct.setAttribute('transform', `translate(${m[1]}, ${Number(m[2]) - grow})`);
    }
  }

  function metaStatsLine() {
    const parts = [`${state.nodes.length} CONCEPTS`];
    if (state.figures.length) parts.push(`${state.figures.length} FIGURES`);
    if (state.chapters.length) parts.push(`${state.chapters.length} ${colTerms().plural.toUpperCase()}`);
    return parts.join(' · ');
  }

  function renderAntiqueStage(boxes) {
    backdropLayer.appendChild(el('rect', { x: -400, y: -400, width: 3000, height: 1980, fill: 'url(#ocean-wash)' }));

    const cx = 252, cy = 735, r = 44;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      backdropLayer.appendChild(el('line', {
        x1: cx, y1: cy, x2: cx + Math.cos(a) * 2600, y2: cy + Math.sin(a) * 2600,
        stroke: '#7d6649', 'stroke-opacity': 0.11, 'stroke-width': 0.65,
      }));
    }

    const x0 = 28, y0 = 24, w = 2144, h = 1132, band = 8;
    backdropLayer.appendChild(el('rect', { x: x0, y: y0, width: w, height: h, fill: 'none', stroke: '#3a2b1d', 'stroke-width': 1.6 }));
    backdropLayer.appendChild(el('rect', { x: x0 + band, y: y0 + band, width: w - band * 2, height: h - band * 2, fill: 'none', stroke: '#3a2b1d', 'stroke-width': 0.9 }));
    for (let x = x0 + band, i = 0; x < x0 + w - band; x += 110, i++) {
      const cw = Math.min(110, x0 + w - band - x);
      if (i % 2 === 0) {
        backdropLayer.appendChild(el('rect', { x, y: y0 + 1, width: cw, height: band - 2, fill: '#4a3928', 'fill-opacity': 0.65 }));
        backdropLayer.appendChild(el('rect', { x, y: y0 + h - band + 1, width: cw, height: band - 2, fill: '#4a3928', 'fill-opacity': 0.65 }));
      }
    }
    for (let y = y0 + band, i = 0; y < y0 + h - band; y += 90, i++) {
      const ch = Math.min(90, y0 + h - band - y);
      if (i % 2 === 0) {
        backdropLayer.appendChild(el('rect', { x: x0 + 1, y, width: band - 2, height: ch, fill: '#4a3928', 'fill-opacity': 0.65 }));
        backdropLayer.appendChild(el('rect', { x: x0 + w - band + 1, y, width: band - 2, height: ch, fill: '#4a3928', 'fill-opacity': 0.65 }));
      }
    }

    for (const b of boxes) {
      const d = buildOrganicLandPath(b.x, b.y, b.w, b.h, b.idx + 1);
      const rg = el('g', { class: 'realm-group', 'data-realm': b.region.id });
      rg.appendChild(el('path', { class: 'coast-halo', d }));
      rg.appendChild(el('path', { class: `landmass land-${b.idx % 6}`, d }));
      rg.appendChild(el('path', { class: 'land-stipple', d }));
      const label = (b.region.latin_title || b.region.title || '').toUpperCase();
      rg.appendChild(el('text', { class: 'realm-title', x: b.x + b.w * 0.5, y: b.y + 28 }, label));
      regionsLayer.appendChild(rg);
    }

    // Compass rose (only draw if bottom-left ocean is unobstructed by nodes)
    const cg = el('g', { transform: `translate(${cx}, ${cy})` });
    cg.appendChild(el('circle', { r, fill: '#f3ead5', 'fill-opacity': 0.78, stroke: '#4a3928', 'stroke-width': 1 }));
    cg.appendChild(el('circle', { r: r - 5, fill: 'none', stroke: '#8c6d46', 'stroke-width': 0.7, 'stroke-dasharray': '2 3' }));
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const len = i % 2 === 0 ? r * 0.9 : r * 0.56, side = r * 0.13;
      const px = Math.sin(a) * len, py = -Math.cos(a) * len;
      const lx = Math.sin(a - Math.PI / 2) * side, ly = -Math.cos(a - Math.PI / 2) * side;
      const rx = Math.sin(a + Math.PI / 2) * side, ry = -Math.cos(a + Math.PI / 2) * side;
      cg.appendChild(el('polygon', { points: `0,0 ${lx},${ly} ${px},${py}`, fill: i === 0 ? '#9e2a2b' : '#3d2e1f', stroke: '#241b13', 'stroke-width': 0.45 }));
      cg.appendChild(el('polygon', { points: `0,0 ${px},${py} ${rx},${ry}`, fill: '#faf5e8', stroke: '#241b13', 'stroke-width': 0.45 }));
    }
    cg.appendChild(el('circle', { r: 3, fill: '#a17428', stroke: '#241b13', 'stroke-width': 0.7 }));
    cg.appendChild(el('text', { x: 0, y: -r - 7, 'text-anchor': 'middle', fill: '#9e2a2b', 'font-family': 'Cinzel, serif', 'font-size': 12, 'font-weight': 700 }, 'N'));
    ornamentsLayer.appendChild(cg);

    // Dynamic Cartouche
    const ct = el('g', { transform: 'translate(64, 886)', 'data-cartouche': '' });
    ct.appendChild(el('rect', { x: 0, y: 0, width: 380, height: 170, fill: '#f3ead5', 'fill-opacity': 0.93, stroke: '#4a3928', 'stroke-width': 1.5 }));
    ct.appendChild(el('rect', { x: 6, y: 6, width: 368, height: 158, fill: 'none', stroke: '#8c6d46', 'stroke-width': 0.85 }));
    ct.appendChild(el('text', { x: 190, y: 40, 'text-anchor': 'middle', class: 'cart-latin' }, 'TABULA · ATLAS EDITION'));
    ct.appendChild(el('line', { x1: 78, y1: 52, x2: 302, y2: 52, stroke: '#8c6d46', 'stroke-width': 0.8 }));
    ct.appendChild(el('text', { x: 190, y: 82, 'text-anchor': 'middle', class: 'cart-title', 'data-fit': 'title', 'data-max': 340 }, state.meta.title));
    ct.appendChild(el('text', { x: 190, y: 106, 'text-anchor': 'middle', class: 'cart-sub', 'data-fit': 'line', 'data-max': 340 }, `Reading Atlas · ${state.meta.author}`));
    ct.appendChild(el('text', { x: 190, y: 132, 'text-anchor': 'middle', class: 'cart-meta' }, metaStatsLine()));
    ct.appendChild(el('text', { x: 190, y: 151, 'text-anchor': 'middle', class: 'cart-hint' }, 'Press ⌘K to search · Press ? for shortcuts'));
    ornamentsLayer.appendChild(ct);
  }

  function renderPlateStage(boxes) {
    backdropLayer.appendChild(el('rect', { x: -400, y: -400, width: 3000, height: 1980, fill: '#f1efe6' }));
    backdropLayer.appendChild(el('rect', { x: 34, y: 28, width: 2132, height: 1124, fill: 'none', stroke: '#1d1d1b', 'stroke-width': 1.4 }));
    backdropLayer.appendChild(el('rect', { x: 40, y: 34, width: 2120, height: 1112, fill: 'none', stroke: '#1d1d1b', 'stroke-width': 0.55 }));
    backdropLayer.appendChild(el('text', {
      x: 1100, y: 58, 'text-anchor': 'middle',
      'font-family': 'Cinzel, serif', 'font-size': 11, 'letter-spacing': 4.5, fill: '#43423c',
    }, `TABULA · ${(state.meta.title || '').toUpperCase()} · ENGRAVING PLATES`));

    for (const b of boxes) {
      const roman = `PLATE ${PLATE_ROMAN[b.idx] || (b.idx + 1)}`;
      const tint = PLATE_TINTS[b.idx % PLATE_TINTS.length];
      const rg = el('g', { class: 'realm-group', 'data-realm': b.region.id });
      rg.appendChild(el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, fill: tint, 'fill-opacity': 0.34 }));
      rg.appendChild(el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, fill: 'url(#plate-hatch)' }));
      rg.appendChild(el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, fill: 'none', stroke: '#1d1d1b', 'stroke-width': 1.0 }));
      rg.appendChild(el('rect', { x: b.x + 4, y: b.y + 4, width: b.w - 8, height: b.h - 8, fill: 'none', stroke: '#1d1d1b', 'stroke-width': 0.45, 'stroke-opacity': 0.5 }));
      rg.appendChild(el('text', { x: b.x + 18, y: b.y + 24, class: 'plate-head' }, roman));
      rg.appendChild(el('text', { x: b.x + 106, y: b.y + 24, class: 'plate-sub' }, b.region.title));
      regionsLayer.appendChild(rg);
    }

    const ct = el('g', { transform: 'translate(74, 868)', 'data-cartouche': '' });
    ct.appendChild(el('rect', { x: 0, y: 0, width: 392, height: 196, fill: '#f4f2ea', stroke: '#1d1d1b', 'stroke-width': 1.3 }));
    ct.appendChild(el('rect', { x: 5, y: 5, width: 382, height: 186, fill: 'none', stroke: '#1d1d1b', 'stroke-width': 0.55 }));
    ct.appendChild(el('text', { x: 196, y: 38, 'text-anchor': 'middle', 'font-family': 'Cinzel, serif', 'font-size': 11, 'letter-spacing': 3, fill: '#43423c' }, 'TABULA · PLATE EDITION'));
    ct.appendChild(el('line', { x1: 64, y1: 50, x2: 328, y2: 50, stroke: '#1d1d1b', 'stroke-width': 0.6 }));
    ct.appendChild(el('text', { x: 196, y: 86, 'text-anchor': 'middle', 'font-family': 'Cormorant Garamond, serif', 'font-size': 26, 'font-weight': 700, fill: '#1d1d1b', 'data-fit': 'title', 'data-max': 350 }, state.meta.title));
    ct.appendChild(el('text', { x: 196, y: 112, 'text-anchor': 'middle', 'font-family': 'Cormorant Garamond, serif', 'font-style': 'italic', 'font-size': 14.5, fill: '#43423c', 'data-fit': 'line', 'data-max': 350 }, state.meta.author));
    ct.appendChild(el('text', { x: 196, y: 142, 'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace', 'font-size': 9.2, fill: '#6d6b61' }, metaStatsLine()));
    ct.appendChild(el('text', { x: 196, y: 168, 'text-anchor': 'middle', 'font-family': 'Cormorant Garamond, serif', 'font-style': 'italic', 'font-size': 12.5, fill: '#8f2822' }, 'Press ⌘K to search · Press ? for shortcuts'));
    ornamentsLayer.appendChild(ct);
  }

  function renderBlueprintStage(boxes) {
    backdropLayer.appendChild(el('rect', { x: -400, y: -400, width: 3000, height: 1980, fill: '#16293a' }));
    backdropLayer.appendChild(el('rect', { x: -400, y: -400, width: 3000, height: 1980, fill: 'url(#bp-grid)' }));
    backdropLayer.appendChild(el('rect', { x: 32, y: 26, width: 2136, height: 1128, fill: 'none', stroke: '#cfe5f7', 'stroke-width': 1.3, 'stroke-opacity': 0.65 }));
    backdropLayer.appendChild(el('rect', { x: 38, y: 32, width: 2124, height: 1116, fill: 'none', stroke: '#cfe5f7', 'stroke-width': 0.5, 'stroke-opacity': 0.35 }));

    // Corner registration crosshairs
    [[54, 48], [2146, 48], [54, 1132], [2146, 1132]].forEach(([rx, ry]) => {
      ornamentsLayer.appendChild(el('circle', { cx: rx, cy: ry, r: 5, fill: 'none', stroke: '#cfe5f7', 'stroke-width': 0.7, 'stroke-opacity': 0.5 }));
      ornamentsLayer.appendChild(el('path', { d: `M ${rx - 9} ${ry} H ${rx + 9} M ${rx} ${ry - 9} V ${ry + 9}`, stroke: '#cfe5f7', 'stroke-width': 0.7, 'stroke-opacity': 0.5 }));
    });

    for (const b of boxes) {
      const rg = el('g', { class: 'realm-group', 'data-realm': b.region.id });
      rg.appendChild(el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, fill: '#22425e', 'fill-opacity': 0.34, stroke: '#9cc1df', 'stroke-width': 0.9, 'stroke-opacity': 0.52 }));
      // Architectural corner brackets
      const k = 12;
      const corners = [
        `M ${b.x} ${b.y + k} V ${b.y} H ${b.x + k}`,
        `M ${b.x + b.w - k} ${b.y} H ${b.x + b.w} V ${b.y + k}`,
        `M ${b.x} ${b.y + b.h - k} V ${b.y + b.h} H ${b.x + k}`,
        `M ${b.x + b.w - k} ${b.y + b.h} H ${b.x + b.w} V ${b.y + b.h - k}`,
      ];
      corners.forEach((d) => rg.appendChild(el('path', { d, fill: 'none', stroke: '#e6f1fa', 'stroke-width': 1.5, 'stroke-opacity': 0.72 })));
      const zoneNum = String(b.idx + 1).padStart(2, '0');
      rg.appendChild(el('text', { x: b.x + 16, y: b.y + 22, class: 'bp-head' }, `ZONE ${zoneNum} · ${(b.region.short_label || b.region.title).toUpperCase()}`));
      regionsLayer.appendChild(rg);
    }

    // Engineering Title Stamp (Bottom-Left)
    const ct = el('g', { transform: 'translate(74, 876)', 'data-cartouche': '' });
    ct.appendChild(el('rect', { x: 0, y: 0, width: 390, height: 184, fill: '#122230', 'fill-opacity': 0.94, stroke: '#cfe5f7', 'stroke-width': 1.1, 'stroke-opacity': 0.72 }));
    ct.appendChild(el('line', { x1: 0, y1: 34, x2: 390, y2: 34, stroke: '#cfe5f7', 'stroke-width': 0.6, 'stroke-opacity': 0.45 }));
    ct.appendChild(el('line', { x1: 0, y1: 140, x2: 390, y2: 140, stroke: '#cfe5f7', 'stroke-width': 0.6, 'stroke-opacity': 0.45 }));
    ct.appendChild(el('text', { x: 16, y: 22, 'font-family': 'JetBrains Mono, monospace', 'font-size': 9.5, 'letter-spacing': 2, fill: '#9cc1df' }, 'TABULA · CYANOTYPE BLUEPRINT'));
    ct.appendChild(el('text', { x: 16, y: 78, 'font-family': 'Cormorant Garamond, serif', 'font-size': 27, 'font-weight': 700, fill: '#edf4fa', 'data-fit': 'title', 'data-max': 358 }, state.meta.title));
    ct.appendChild(el('text', { x: 16, y: 106, 'font-family': 'Cormorant Garamond, serif', 'font-style': 'italic', 'font-size': 14.5, fill: '#b6c9d9', 'data-fit': 'line', 'data-max': 358 }, state.meta.author));
    ct.appendChild(el('text', { x: 16, y: 166, 'font-family': 'JetBrains Mono, monospace', 'font-size': 9.2, fill: '#77c6e0' }, metaStatsLine()));
    ornamentsLayer.appendChild(ct);
  }

  function renderChartStage(boxes) {
    backdropLayer.appendChild(el('rect', { x: -400, y: -400, width: 3000, height: 1980, fill: '#15171c' }));

    // Celestial meridian arcs & compass radials
    const cx = 252, cy = 735, r = 42;
    [480, 840, 1220, 1600, 1980].forEach((rad) => {
      backdropLayer.appendChild(el('circle', { cx: 1100, cy: 1480, r: rad, fill: 'none', stroke: '#cbb482', 'stroke-width': 0.65, 'stroke-opacity': 0.1 }));
    });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      backdropLayer.appendChild(el('line', {
        x1: cx, y1: cy, x2: cx + Math.cos(a) * 2600, y2: cy + Math.sin(a) * 2600,
        stroke: '#cbb482', 'stroke-opacity': 0.08, 'stroke-width': 0.6,
      }));
    }

    backdropLayer.appendChild(el('rect', { x: 30, y: 24, width: 2140, height: 1132, fill: 'none', stroke: '#cbb482', 'stroke-width': 1.2, 'stroke-opacity': 0.5 }));
    backdropLayer.appendChild(el('rect', { x: 36, y: 30, width: 2128, height: 1120, fill: 'none', stroke: '#cbb482', 'stroke-width': 0.5, 'stroke-opacity': 0.28 }));

    for (const b of boxes) {
      const d = buildOrganicLandPath(b.x, b.y, b.w, b.h, b.idx + 1);
      const rg = el('g', { class: 'realm-group', 'data-realm': b.region.id });
      rg.appendChild(el('path', { d, fill: CHART_TINTS[b.idx % CHART_TINTS.length], 'fill-opacity': 0.62, stroke: '#cbb482', 'stroke-width': 0.9, 'stroke-opacity': 0.36 }));
      const label = (b.region.latin_title || b.region.title || '').toUpperCase();
      rg.appendChild(el('text', { class: 'chart-head', x: b.x + b.w * 0.5, y: b.y + 28 }, label));
      regionsLayer.appendChild(rg);
    }

    // Nocturne engraved star compass
    const cg = el('g', { transform: `translate(${cx}, ${cy})` });
    cg.appendChild(el('circle', { r, fill: '#17191f', 'fill-opacity': 0.85, stroke: '#cbb482', 'stroke-width': 0.9, 'stroke-opacity': 0.6 }));
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const len = i % 2 === 0 ? r * 0.88 : r * 0.52, side = r * 0.12;
      const px = Math.sin(a) * len, py = -Math.cos(a) * len;
      const lx = Math.sin(a - Math.PI / 2) * side, ly = -Math.cos(a - Math.PI / 2) * side;
      const rx = Math.sin(a + Math.PI / 2) * side, ry = -Math.cos(a + Math.PI / 2) * side;
      cg.appendChild(el('polygon', { points: `0,0 ${lx},${ly} ${px},${py}`, fill: i === 0 ? '#d96d5b' : '#cbb482', 'fill-opacity': 0.85 }));
      cg.appendChild(el('polygon', { points: `0,0 ${px},${py} ${rx},${ry}`, fill: '#2a2d36', stroke: '#cbb482', 'stroke-width': 0.4 }));
    }
    cg.appendChild(el('text', { x: 0, y: -r - 7, 'text-anchor': 'middle', fill: '#d96d5b', 'font-family': 'Cinzel, serif', 'font-size': 11, 'font-weight': 700 }, 'N'));
    ornamentsLayer.appendChild(cg);

    const ct = el('g', { transform: 'translate(64, 886)', 'data-cartouche': '' });
    ct.appendChild(el('rect', { x: 0, y: 0, width: 380, height: 170, fill: '#17191f', 'fill-opacity': 0.94, stroke: '#cbb482', 'stroke-width': 1.1, 'stroke-opacity': 0.65 }));
    ct.appendChild(el('rect', { x: 6, y: 6, width: 368, height: 158, fill: 'none', stroke: '#cbb482', 'stroke-width': 0.5, 'stroke-opacity': 0.35 }));
    ct.appendChild(el('text', { x: 190, y: 40, 'text-anchor': 'middle', 'font-family': 'Cinzel, serif', 'font-size': 11.5, 'letter-spacing': 2.6, fill: '#d4b06a' }, 'TABULA · NOCTURNE CHART'));
    ct.appendChild(el('line', { x1: 78, y1: 52, x2: 302, y2: 52, stroke: '#cbb482', 'stroke-width': 0.6, 'stroke-opacity': 0.45 }));
    ct.appendChild(el('text', { x: 190, y: 84, 'text-anchor': 'middle', 'font-family': 'Cormorant Garamond, serif', 'font-size': 25, 'font-weight': 700, fill: '#ece6d8', 'data-fit': 'title', 'data-max': 340 }, state.meta.title));
    ct.appendChild(el('text', { x: 190, y: 108, 'text-anchor': 'middle', 'font-family': 'Cormorant Garamond, serif', 'font-style': 'italic', 'font-size': 14, fill: '#b9b09d', 'data-fit': 'line', 'data-max': 340 }, state.meta.author));
    ct.appendChild(el('text', { x: 190, y: 134, 'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace', 'font-size': 9, fill: '#827a6a' }, metaStatsLine()));
    ct.appendChild(el('text', { x: 190, y: 153, 'text-anchor': 'middle', 'font-family': 'Cormorant Garamond, serif', 'font-style': 'italic', 'font-size': 12, fill: '#b9b09d' }, 'Press ⌘K to search · Press ? for shortcuts'));
    ornamentsLayer.appendChild(ct);
  }

  function renderFolioStage(boxes) {
    backdropLayer.appendChild(el('rect', { x: -400, y: -400, width: 3000, height: 1980, fill: '#fcfbf8' }));
    // Minimal scholarly broadsheet top/bottom double rules only
    backdropLayer.appendChild(el('line', { x1: 56, y1: 34, x2: 2144, y2: 34, stroke: '#191918', 'stroke-width': 1.4 }));
    backdropLayer.appendChild(el('line', { x1: 56, y1: 38, x2: 2144, y2: 38, stroke: '#191918', 'stroke-width': 0.5 }));
    backdropLayer.appendChild(el('line', { x1: 56, y1: 1142, x2: 2144, y2: 1142, stroke: '#191918', 'stroke-width': 0.5 }));
    backdropLayer.appendChild(el('line', { x1: 56, y1: 1146, x2: 2144, y2: 1146, stroke: '#191918', 'stroke-width': 1.4 }));

    for (const b of boxes) {
      const roman = PLATE_ROMAN[b.idx] || String(b.idx + 1);
      const rg = el('g', { class: 'realm-group', 'data-realm': b.region.id });
      rg.appendChild(el('line', { x1: 72, y1: b.y, x2: 2128, y2: b.y, stroke: '#191918', 'stroke-width': 0.75, 'stroke-opacity': 0.24 }));
      rg.appendChild(el('text', { x: 76, y: b.y + 19, class: 'folio-head-svg' }, `${roman}. ${(b.region.title || '').toUpperCase()}`));
      if (b.region.subtitle) {
        rg.appendChild(el('text', { x: 2124, y: b.y + 19, 'text-anchor': 'end', class: 'folio-sub-svg' }, b.region.subtitle));
      }
      regionsLayer.appendChild(rg);
    }

    // Minimal typographic colophon (no heavy box)
    const ct = el('g', { transform: 'translate(76, 916)', 'data-cartouche': '' });
    ct.appendChild(el('line', { x1: 0, y1: 0, x2: 356, y2: 0, stroke: '#191918', 'stroke-width': 1.2 }));
    ct.appendChild(el('line', { x1: 0, y1: 128, x2: 356, y2: 128, stroke: '#191918', 'stroke-width': 0.7 }));
    ct.appendChild(el('text', { x: 0, y: 24, 'font-family': 'Cinzel, serif', 'font-size': 10, 'letter-spacing': 2.4, fill: '#76746e' }, 'TABULA · FOLIO BROADSHEET'));
    ct.appendChild(el('text', { x: 0, y: 60, 'font-family': 'Cormorant Garamond, serif', 'font-size': 28, 'font-weight': 700, fill: '#191918', 'data-fit': 'title', 'data-max': 356 }, state.meta.title));
    ct.appendChild(el('text', { x: 0, y: 84, 'font-family': 'Cormorant Garamond, serif', 'font-style': 'italic', 'font-size': 14.5, fill: '#474642', 'data-fit': 'line', 'data-max': 356 }, state.meta.author));
    ct.appendChild(el('text', { x: 0, y: 112, 'font-family': 'JetBrains Mono, monospace', 'font-size': 9.2, fill: '#76746e' }, metaStatsLine()));
    ornamentsLayer.appendChild(ct);
  }

  // ============================================================================
  // Graph Traversal & Unified Visual Resolver (via TabulaGraph)
  // ============================================================================
  function getDirect(nodeId) {
    return G.getDirectLinks(state, nodeId);
  }

  function resolveVisualContext() {
    return G.resolveVisualContext(state, state.mode, state.hoveredId, state.deepLineage);
  }

  // ============================================================================
  // Persistent SVG DOM Pool (Zero Tear-Down on Click/Hover -> True CSS Transitions)
  // ============================================================================
  const edgeDomPool = new Map(); // edgeKey -> { edge, src, dst, path, arrow, hit, hitMounted, meta }
  const nodeDomPool = new Map(); // nodeId  -> { node, g, halo, core, check, pin, label, tag, pulse }

  function ensureEdgeDom() {
    if (edgeDomPool.size === state.edges.length && edgesLayer.childElementCount > 0) return;
    edgesLayer.innerHTML = '';
    edgeDomPool.clear();

    for (const edge of state.edges) {
      const src = state.nodeMap.get(edge.from);
      const dst = state.nodeMap.get(edge.to);
      if (!src || !dst) continue;
      const edgeKey = `${src.id}->${dst.id}`;
      const isStrong = edge.strength === 'strong';
      const path = el('path', { class: 'route-line' });
      if (!isStrong) path.setAttribute('stroke-dasharray', '3.5 3.5');
      const arrow = el('polygon', { class: 'route-arrow' });
      const hit = el('path', { fill: 'none', stroke: 'transparent', 'stroke-width': 13, cursor: 'pointer' });

      const entry = {
        edge, src, dst, path, arrow, hit, hitMounted: false,
        meta: { baseW: 1, baseOp: 0.4, stroke: '#5c4936', midPt: { x: 0, y: 0 }, tipText: `${STRENGTH_LABEL[edge.strength]} · ${edge.relation}` },
      };

      hit.addEventListener('mouseenter', () => {
        path.classList.add('is-hovered');
        arrow.classList.add('is-hovered');
        path.setAttribute('stroke-width', (entry.meta.baseW + 1.15).toFixed(2));
        path.setAttribute('stroke-opacity', '0.98');
        arrow.setAttribute('fill-opacity', '0.98');
        showRouteTooltip(entry.meta.midPt.x, entry.meta.midPt.y, entry.meta.tipText, entry.meta.stroke);
      });
      hit.addEventListener('mouseleave', () => {
        path.setAttribute('stroke-width', String(entry.meta.baseW));
        path.setAttribute('stroke-opacity', String(entry.meta.baseOp));
        arrow.setAttribute('fill-opacity', String(entry.meta.baseOp));
        path.classList.remove('is-hovered');
        arrow.classList.remove('is-hovered');
        document.getElementById('edge-tooltip').style.display = 'none';
      });

      edgesLayer.appendChild(path);
      edgesLayer.appendChild(arrow);
      edgeDomPool.set(edgeKey, entry);
    }
  }

  function renderEdges(ctx) {
    ensureEdgeDom();
    const pal = EDITION_PALETTE[state.edition];

    for (const [edgeKey, entry] of edgeDomPool.entries()) {
      const { edge, src, dst, path, arrow, hit } = entry;
      const isStrong = edge.strength === 'strong';
      const p0 = { x: src.coords[0], y: src.coords[1] };
      const p3 = { x: dst.coords[0], y: dst.coords[1] };
      const isBigDst = (ctx.kind === 'concept' && dst.id === ctx.focusId) || (ctx.kind === 'chapter' && ctx.primary.has(dst.id));
      const isBigSrc = (ctx.kind === 'concept' && src.id === ctx.focusId) || (ctx.kind === 'chapter' && ctx.primary.has(src.id));
      const routed = routeEdgeCached(src.id, dst.id, p0, p3, isBigSrc ? 10.5 : 8.5, isBigDst ? 12.5 : 10);

      let stroke = pal.neutral;
      let strokeW = isStrong ? 1.4 : 0.85;
      let opacity = isStrong ? 0.46 : 0.28;
      let arrowSize = isStrong ? 8.0 : 6.2;
      let showArrow = true;

      if (ctx.kind === 'concept' || ctx.kind === 'hover') {
        const isDirectUp = dst.id === ctx.focusId && ctx.lin.directUp.has(src.id);
        const isDirectDown = src.id === ctx.focusId && ctx.lin.directDown.has(dst.id);
        const isUpChain = ctx.lin.upEdges.has(edgeKey);
        const isDownChain = ctx.lin.downEdges.has(edgeKey);
        if (isDirectUp) {
          stroke = pal.up;
          strokeW = isStrong ? 2.4 : 1.45;
          opacity = isStrong ? 0.96 : 0.84;
          arrowSize = isStrong ? 10.0 : 7.8;
        } else if (isDirectDown) {
          stroke = pal.down;
          strokeW = isStrong ? 2.4 : 1.45;
          opacity = isStrong ? 0.96 : 0.84;
          arrowSize = isStrong ? 10.0 : 7.8;
        } else if (isUpChain) {
          stroke = pal.up; opacity = 0.44;
        } else if (isDownChain) {
          stroke = pal.down; opacity = 0.44;
        } else {
          opacity = 0.05; showArrow = false;
        }
      } else if (ctx.kind === 'chapter') {
        const sIn = ctx.primary.has(src.id) || ctx.referenced.has(src.id);
        const dIn = ctx.primary.has(dst.id) || ctx.referenced.has(dst.id);
        if (ctx.primary.has(src.id) && ctx.primary.has(dst.id)) {
          stroke = pal.down; strokeW = isStrong ? 2.0 : 1.3; opacity = 0.86; arrowSize = 8.2;
        } else if (sIn && dIn) {
          stroke = pal.amber; strokeW = 1.15; opacity = 0.58; arrowSize = 6.8;
        } else {
          opacity = 0.05; showArrow = false;
        }
      } else if (ctx.kind === 'figure') {
        if (ctx.set.has(src.id) && ctx.set.has(dst.id)) {
          stroke = pal.foot; strokeW = isStrong ? 1.8 : 1.2; opacity = 0.78; arrowSize = 7.8;
        } else {
          opacity = 0.05; showArrow = false;
        }
      } else {
        const lensMatch = state.lens === 'all' || src.region_id === state.lens || dst.region_id === state.lens;
        if (!lensMatch) { opacity = 0.06; showArrow = false; }
      }

      if (path.getAttribute('d') !== routed.d) path.setAttribute('d', routed.d);
      path.setAttribute('stroke', stroke);
      path.setAttribute('stroke-width', String(strokeW));
      path.setAttribute('stroke-opacity', String(opacity));

      arrow.setAttribute('points', arrowPoints(routed.tip, routed.tx, routed.ty, arrowSize));
      arrow.setAttribute('fill', stroke);
      arrow.setAttribute('fill-opacity', showArrow ? String(opacity) : '0');

      entry.meta.baseW = strokeW;
      entry.meta.baseOp = opacity;
      entry.meta.stroke = stroke;
      entry.meta.midPt = routed.midPt;

      // Keep hit path mounted ONLY for visible edges (zero ghost tooltips on dimmed 0.05 edges)
      if (showArrow) {
        if (hit.getAttribute('d') !== routed.d) hit.setAttribute('d', routed.d);
        if (!entry.hitMounted) {
          edgesLayer.appendChild(hit);
          entry.hitMounted = true;
        }
      } else if (entry.hitMounted) {
        hit.remove();
        entry.hitMounted = false;
      }
    }
  }

  function showRouteTooltip(x, y, text, accentColor = null) {
    const tip = document.getElementById('edge-tooltip');
    tip.innerHTML = '';
    const cjkLen = (text.match(/[\u4e00-\u9fff]/g) || []).length;
    const estW = Math.max(170, (text.length - cjkLen) * 7.2 + cjkLen * 13.6 + 34);
    const cs = getComputedStyle(document.body);
    const bgFill = cs.getPropertyValue('--ink').trim() || '#241b13';
    const textFill = cs.getPropertyValue('--paper-hi').trim() || '#faf5e8';
    const barFill = accentColor || cs.getPropertyValue('--brass').trim() || '#a17428';
    const rx = Math.max(54, Math.min(2146 - estW, x - estW / 2));
    const ry = Math.max(48, y - 22);

    // Subtle ground shadow + high-contrast inverted plate + left semantic accent bar
    tip.appendChild(el('rect', {
      x: rx + 2, y: ry + 2.5, width: estW, height: 28,
      fill: '#000000', 'fill-opacity': 0.18,
    }));
    tip.appendChild(el('rect', {
      x: rx, y: ry, width: estW, height: 28,
      fill: bgFill, stroke: barFill, 'stroke-width': 0.8, 'stroke-opacity': 0.7,
    }));
    tip.appendChild(el('rect', {
      x: rx, y: ry, width: 3.5, height: 28,
      fill: barFill,
    }));
    tip.appendChild(el('text', {
      x: rx + estW / 2 + 2, y: ry + 18, 'text-anchor': 'middle', fill: textFill,
      'font-family': 'var(--font-serif)', 'font-size': 12.8, 'font-weight': 600,
    }, text));
    tip.style.display = 'block';
  }

  function ensureNodeDom() {
    if (nodeDomPool.size === state.nodes.length && nodesLayer.childElementCount > 0) return;
    nodesLayer.innerHTML = '';
    nodeDomPool.clear();

    for (const n of state.nodes) {
      const g = el('g', {
        class: 'city-node',
        transform: `translate(${n.coords[0]}, ${n.coords[1]})`,
      });

      const halo = el('circle', { class: 'node-halo', r: 15.5, fill: 'none', stroke: 'none', opacity: 0, 'pointer-events': 'none' });
      const core = el('circle', { class: 'node-core', r: 6.0 });
      const check = el('path', {
        d: 'M -3.1,0.2 L -0.9,2.5 L 3.4,-2.4',
        fill: 'none',
        'stroke-width': 1.65,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'pointer-events': 'none',
        class: 'node-mark', opacity: 0,
      });
      const pin = el('circle', { class: 'node-mark', r: 2.0, 'pointer-events': 'none', opacity: 0 });
      const label = el('text', { class: 'city-label', y: 22 }, n.title);
      const tag = el('text', { class: 'city-chap', y: 34 }, n.location_tag || '');

      g.appendChild(halo);
      g.appendChild(core);
      g.appendChild(check);
      g.appendChild(pin);
      g.appendChild(label);
      g.appendChild(tag);

      g.addEventListener('mouseenter', () => {
        if (state.mode.type === 'overview' && state.hoveredId !== n.id) {
          state.hoveredId = n.id;
          renderAll();
        }
      });
      g.addEventListener('mouseleave', () => {
        if (state.mode.type === 'overview' && state.hoveredId === n.id) {
          state.hoveredId = null;
          renderAll();
        }
      });
      g.addEventListener('click', (e) => {
        e.stopPropagation();
        if (e.shiftKey) { toggleNodeRead(n.id); return; }
        openEvent(n.id, true);
      });
      g.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleNodeRead(n.id);
      });

      nodesLayer.appendChild(g);
      nodeDomPool.set(n.id, { node: n, g, halo, core, check, pin, label, tag, pulse: null });
    }
  }

  function renderNodes(ctx) {
    ensureNodeDom();
    const pal = EDITION_PALETTE[state.edition];

    for (const [id, entry] of nodeDomPool.entries()) {
      const { node: n, g, halo, core, check, pin, tag } = entry;
      const isRead = state.readIds.has(id);
      let isSelected = false, isChapPrimary = false, isChapReferenced = false, isFootprint = false;
      let isUp = false, isDown = false, dim = false;

      if (ctx.kind === 'concept' || ctx.kind === 'hover') {
        isSelected = id === ctx.focusId;
        isUp = ctx.lin.allUp.has(id);
        isDown = ctx.lin.allDown.has(id);
        dim = !isSelected && !isUp && !isDown;
      } else if (ctx.kind === 'chapter') {
        isChapPrimary = ctx.primary.has(id);
        isChapReferenced = ctx.referenced.has(id);
        dim = !isChapPrimary && !isChapReferenced;
      } else if (ctx.kind === 'figure') {
        isFootprint = ctx.set.has(id);
        dim = !isFootprint;
      } else {
        dim = state.lens !== 'all' && n.region_id !== state.lens;
      }

      g.classList.toggle('dim', dim);
      g.classList.toggle('selected', isSelected);
      g.classList.toggle('lib-primary', isChapPrimary);
      g.classList.toggle('lib-referenced', isChapReferenced);
      g.classList.toggle('footprint', isFootprint);
      g.classList.toggle('is-read', isRead);

      // Arrival pulse ring (lightweight single-element toggle without rebuilding node)
      if (state.pulseNodeId === id) {
        if (!entry.pulse) {
          entry.pulse = el('circle', { class: 'arrival-pulse', r: 10 });
          g.insertBefore(entry.pulse, halo);
        }
      } else if (entry.pulse) {
        entry.pulse.remove();
        entry.pulse = null;
      }

      // Strict 1-Symbol = 1-Meaning Outer Rings (stroke-dasharray ONLY on Referenced)
      if (isSelected || isChapPrimary) {
        halo.setAttribute('r', '15.5');
        halo.setAttribute('fill', pal.activeHalo);
        halo.setAttribute('stroke', pal.down);
        halo.setAttribute('stroke-width', '1.4');
        halo.removeAttribute('stroke-dasharray');
        halo.setAttribute('opacity', '1');
      } else if (isChapReferenced) {
        halo.setAttribute('r', '14');
        halo.setAttribute('fill', pal.refHalo);
        halo.setAttribute('stroke', pal.amber);
        halo.setAttribute('stroke-width', '1.2');
        halo.setAttribute('stroke-dasharray', '3 2.5');
        halo.setAttribute('opacity', '1');
      } else if (isFootprint) {
        halo.setAttribute('r', '15.5');
        halo.setAttribute('fill', pal.footHalo);
        halo.setAttribute('stroke', pal.foot);
        halo.setAttribute('stroke-width', '1.4');
        halo.removeAttribute('stroke-dasharray');
        halo.setAttribute('opacity', '1');
      } else {
        halo.setAttribute('opacity', '0');
        halo.removeAttribute('stroke-dasharray');
      }

      const isNeutral = !isSelected && !isChapPrimary && !isChapReferenced && !isFootprint && !isUp && !isDown;
      const dotR = isSelected || isChapPrimary ? 8.0 : isRead ? 7.2 : isChapReferenced ? 6.4 : 6.0;
      const dotFill = isSelected || isChapPrimary ? pal.down
        : isChapReferenced ? pal.refFill
        : isFootprint ? pal.foot
        : isUp ? pal.up
        : isDown ? pal.down
        : isRead ? pal.read
        : pal.dotFill;
      const dotStroke = isSelected || isChapPrimary || isDown ? pal.down
        : isChapReferenced ? pal.refStroke
        : isUp ? pal.up
        : isRead ? pal.read
        : pal.dotStroke;

      core.setAttribute('r', String(dotR));
      core.setAttribute('fill', dotFill);
      core.setAttribute('stroke', dotStroke);
      core.setAttribute('stroke-width', isSelected || isChapPrimary ? '1.8' : '1.4');

      // Fade the centre marks with the dot's own colour and size change; an instant display toggle
      // left a hole that refilled 0.2 s later, which read as a flicker (PITFALLS #19).
      const showCheck = isRead && !isChapReferenced;
      const showPin = !showCheck && isNeutral;
      if (showCheck) check.setAttribute('stroke', pal.checkInk);
      if (showPin) pin.setAttribute('fill', pal.dotStroke);
      check.setAttribute('opacity', showCheck ? '1' : '0');
      pin.setAttribute('opacity', showPin ? '1' : '0');

      const baseTag = n.location_tag || '';
      const nextTag = isRead ? `✓ ${baseTag}`.trim() : baseTag;
      if (tag.textContent !== nextTag) tag.textContent = nextTag;
    }
  }

  function renderAll() {
    document.querySelectorAll('.realm-group').forEach((rg) => {
      rg.classList.toggle('dim', state.mode.type === 'overview' && state.lens !== 'all' && rg.dataset.realm !== state.lens);
    });
    const ctx = resolveVisualContext();
    renderEdges(ctx);
    renderNodes(ctx);
    updateReadProgress();
  }

  function updateReadProgress() {
    const elCnt = document.getElementById('read-count');
    if (elCnt) elCnt.textContent = `${state.readIds.size} / ${state.nodes.length}`;
  }

  function setEdition(ed, persist = false) {
    if (!VALID_EDITIONS.has(ed)) return;
    state.edition = ed;
    document.documentElement.dataset.edition = ed;
    document.body.dataset.edition = ed;
    document.querySelectorAll('.ed-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.edition === ed);
    });
    if (persist && state.meta && state.meta.id) {
      try { localStorage.setItem(`tabula_edition_${state.meta.id}_v1`, ed); } catch (_) {}
    }
    const url = new URL(window.location.href);
    if (!persist && !url.searchParams.has('edition')) {
      // Keep clean URL on initial load
    } else if (ed === 'antique') {
      url.searchParams.delete('edition');
    } else {
      url.searchParams.set('edition', ed);
    }
    history.replaceState(null, '', url.toString());
    renderEditionStage();
    renderAll();
  }

  // ============================================================================
  // Keyboard-Only Reading Trail (Alt+← / Alt+→ / [ / ])
  // ============================================================================
  function pushTrail(entry) {
    const cur = state.trail[state.trailIdx];
    if (cur && cur.type === entry.type && cur.id === entry.id) return;
    state.trail = state.trail.slice(0, state.trailIdx + 1);
    state.trail.push(entry);
    state.trailIdx = state.trail.length - 1;
  }

  function navigateTrail(delta) {
    const nextIdx = state.trailIdx + delta;
    if (nextIdx < 0 || nextIdx >= state.trail.length) return;
    state.trailIdx = nextIdx;
    const item = state.trail[nextIdx];
    if (item.type === 'event') openEvent(item.id, true, false);
    else if (item.type === 'figure') openFigure(item.id, false);
    else if (item.type === 'chapter') openChapterItem(item.id, false);
  }

  // ============================================================================
  // Accordion Helpers (Default Collapsed)
  // ============================================================================
  function setAccordionState(sectionId, btnId, isOpen) {
    const sec = document.getElementById(sectionId);
    const btn = document.getElementById(btnId);
    if (!sec || !btn) return;
    sec.classList.toggle('is-open', isOpen);
    btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  }

  function collapseAllConceptAccordions() {
    setAccordionState('ev-up-wrap', 'acc-btn-up', false);
    setAccordionState('ev-down-wrap', 'acc-btn-down', false);
    setAccordionState('ev-chap-wrap', 'acc-btn-chap', false);
  }

  function collapseAllFigureAccordions() {
    setAccordionState('p-events-wrap', 'acc-btn-p-events', false);
    setAccordionState('p-peers-wrap', 'acc-btn-p-peers', false);
  }

  [
    ['ev-up-wrap', 'acc-btn-up'],
    ['ev-down-wrap', 'acc-btn-down'],
    ['ev-chap-wrap', 'acc-btn-chap'],
    ['p-events-wrap', 'acc-btn-p-events'],
    ['p-peers-wrap', 'acc-btn-p-peers'],
  ].forEach(([secId, btnId]) => {
    document.getElementById(btnId).addEventListener('click', () => {
      const sec = document.getElementById(secId);
      setAccordionState(secId, btnId, !sec.classList.contains('is-open'));
    });
  });

  // ============================================================================
  // Prose, Portraits & Folio Views
  // ============================================================================
  function renderProse(md) {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const inline = (s) =>
      esc(s)
        .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>')
        .replace(/\$10\^\{25\}\$/g, '10<sup>25</sup>');
    return (md || '').trim().split(/\n\s*\n/).map((p) => `<p>${inline(p.replace(/\n/g, ' '))}</p>`).join('');
  }

  function figureInitials(name) {
    const raw = (name || '?').trim();
    const paren = raw.match(/\(([^)]+)\)/);
    if (paren) {
      const words = paren[1].trim().split(/\s+/).filter(Boolean);
      if (words.length >= 2) return (words[0][0] + words[words.length - 1][0]).toUpperCase();
      if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    }
    return raw.replace(/[()]/g, '').trim().slice(0, 2).toUpperCase();
  }

  function portraitHtml(fig, cls) {
    const initials = figureInitials(fig.name);
    if (fig.portrait) {
      return `<img class="${cls}" src="${fig.portrait}" alt="${fig.name}" onerror="this.outerHTML='<span class=\\'${cls}\\'>${initials}</span>'" />`;
    }
    return `<span class="${cls}">${initials}</span>`;
  }

  function makeFigureChip(fig) {
    const btn = document.createElement('button');
    btn.className = 'p-chip';
    btn.innerHTML = `${portraitHtml(fig, 'p-av')}<span><span class="p-chip-name">${fig.name}</span><span class="p-chip-yr">${fig.summary_role || ''}</span></span>`;
    btn.addEventListener('click', () => openFigure(fig.id));
    return btn;
  }

  function makeLeanRow({ title, tagMeta, tagText, tagClass, subtitle, isRead, onClick }) {
    const b = document.createElement('button');
    b.className = 'lean-row';
    b.innerHTML = `
      <div class="lr-top">
        <span class="lr-left">
          ${isRead ? '<i class="lr-read-badge" title="Read">✓</i>' : ''}
          <span class="lr-title">${title}</span>
          ${tagMeta ? `<span class="lr-yr">${tagMeta}</span>` : ''}
        </span>
        ${tagText ? `<span class="lr-tag ${tagClass || ''}">${tagText}</span>` : ''}
      </div>
      ${subtitle ? `<div class="lr-rel">${subtitle}</div>` : ''}
    `;
    b.addEventListener('click', onClick);
    return b;
  }

  function showFolioView(viewId) {
    ['view-event', 'view-people-dir', 'view-person', 'view-chapters-dir', 'view-chap-item'].forEach((id) => {
      document.getElementById(id).classList.toggle('hidden', id !== viewId);
    });
    document.getElementById('btn-chapters').classList.toggle('is-active', viewId === 'view-chapters-dir' || viewId === 'view-chap-item');
    document.getElementById('btn-people').classList.toggle('is-active', viewId === 'view-people-dir' || viewId === 'view-person');
    folio.classList.remove('hidden');
    document.body.classList.add('folio-open');
    applyFolioWidth(state.folioW);
  }

  function closeFolio() {
    folio.classList.add('hidden');
    document.body.classList.remove('folio-open');
    document.getElementById('btn-chapters').classList.remove('is-active');
    document.getElementById('btn-people').classList.remove('is-active');
    state.pulseNodeId = null;
    setMode({ type: 'overview' });
    applyFolioWidth(state.folioW);
    renderAll();
    animateCameraTo(state.cam, 300, false);
  }

  function syncReadIcon(id) {
    const btn = document.getElementById('btn-mark-read');
    if (!btn) return;
    const isRead = state.readIds.has(id);
    btn.classList.toggle('is-read', isRead);
    btn.title = isRead ? 'Marked as read · Click to undo (M)' : 'Mark as read (M · or Right-click node on map)';
  }

  function toggleNodeRead(id) {
    if (!id) return;
    if (state.readIds.has(id)) state.readIds.delete(id);
    else state.readIds.add(id);
    try { localStorage.setItem(state.readStorageKey, JSON.stringify([...state.readIds])); } catch (_) {}
    if (state.mode.type === 'concept' && state.mode.id === id) syncReadIcon(id);
    renderAll();
  }

  function toggleCurrentRead() {
    if (state.mode.type !== 'concept') return;
    toggleNodeRead(state.mode.id);
  }

  function openEvent(id, centerOnMap = false, recordTrail = true) {
    const n = state.nodeMap.get(id);
    if (!n) return;
    setMode({ type: 'concept', id });
    state.pulseNodeId = id;
    if (recordTrail) pushTrail({ type: 'event', id });

    document.getElementById('ev-chap').textContent = n.location_tag || '';
    document.getElementById('ev-realm').textContent = regionTitle(n.region_id);
    document.getElementById('ev-verified').classList.toggle('hidden', !(n.excerpt && n.excerpt.verified));
    document.getElementById('ev-title').textContent = n.title;
    syncReadIcon(id);

    const pBlock = document.getElementById('ev-people-block');
    const pWrap = document.getElementById('ev-people');
    pWrap.innerHTML = '';
    const linkedFigs = (n.figure_ids || []).map((fid) => state.figureMap.get(fid)).filter(Boolean);
    pBlock.classList.toggle('hidden', linkedFigs.length === 0);
    linkedFigs.forEach((f) => pWrap.appendChild(makeFigureChip(f)));

    const pqWrap = document.getElementById('ev-quote-wrap');
    if (n.excerpt && n.excerpt.text) {
      pqWrap.classList.remove('hidden');
      document.getElementById('ev-quote-text').textContent = `“${n.excerpt.text}”`;
      const parts = [n.excerpt.attribution, n.excerpt.location].filter(Boolean);
      document.getElementById('ev-quote-attr').textContent = `— ${parts.join(' · ')}`;
    } else {
      pqWrap.classList.add('hidden');
    }

    document.getElementById('ev-story').innerHTML = renderProse(n.content_md);

    // Default-collapsed accordions with exact counts
    collapseAllConceptAccordions();

    const { up, down } = getDirect(id);
    const strengthRank = (s) => (s === 'strong' ? 2 : 1);

    const upWrap = document.getElementById('ev-up-wrap');
    const upList = document.getElementById('ev-up-list');
    upList.innerHTML = '';
    upWrap.style.display = up.length ? 'block' : 'none';
    document.getElementById('ev-up-cnt').textContent = String(up.length);
    up.sort((a, b) => strengthRank(b.strength) - strengthRank(a.strength)).forEach((item) => {
      upList.appendChild(makeLeanRow({
        title: item.node.title,
        tagMeta: item.node.location_tag,
        tagText: STRENGTH_LABEL[item.strength],
        tagClass: item.strength,
        subtitle: item.relation,
        isRead: state.readIds.has(item.node.id),
        onClick: () => openEvent(item.node.id, true),
      }));
    });

    const downWrap = document.getElementById('ev-down-wrap');
    const downList = document.getElementById('ev-down-list');
    downList.innerHTML = '';
    downWrap.style.display = down.length ? 'block' : 'none';
    document.getElementById('ev-down-cnt').textContent = String(down.length);
    down.sort((a, b) => strengthRank(b.strength) - strengthRank(a.strength)).forEach((item) => {
      downList.appendChild(makeLeanRow({
        title: item.node.title,
        tagMeta: item.node.location_tag,
        tagText: STRENGTH_LABEL[item.strength],
        tagClass: item.strength,
        subtitle: item.relation,
        isRead: state.readIds.has(item.node.id),
        onClick: () => openEvent(item.node.id, true),
      }));
    });

    const cWrap = document.getElementById('ev-chap-wrap');
    const cList = document.getElementById('ev-chap-list');
    cList.innerHTML = '';
    const covering = G.deriveNodeChapters(state, id);
    cWrap.style.display = covering.length ? 'block' : 'none';
    document.getElementById('ev-chap-cnt').textContent = String(covering.length);
    covering.forEach(({ ch, level }) => {
      const card = document.createElement('button');
      card.className = `biblio-row ${level === 'primary' ? 'is-primary' : ''}`;
      card.innerHTML = `
        <div class="br-top">
          <span class="br-title">${ch.label}: ${ch.title}</span>
          <span class="br-tag ${level}">${level === 'primary' ? 'Primary' : 'Referenced'}</span>
        </div>
        <div class="br-meta">${ch.subtitle || ''}</div>
      `;
      card.addEventListener('click', () => openChapterItem(ch.id));
      cList.appendChild(card);
    });

    renderAll();
    showFolioView('view-event');
    document.querySelector('#view-event .folio-scroll').scrollTop = 0;
    if (centerOnMap) panToCoords(n.coords[0], n.coords[1], true);
    setTimeout(() => {
      if (state.pulseNodeId === id) {
        state.pulseNodeId = null;
        const entry = nodeDomPool.get(id);
        if (entry && entry.pulse) { entry.pulse.remove(); entry.pulse = null; }
      }
    }, 900);
  }

  function openFiguresDir(query = '') {
    setMode({ type: 'overview' });
    const grid = document.getElementById('people-grid');
    grid.innerHTML = '';
    const q = query.trim().toLowerCase();
    for (const f of state.figures) {
      const hay = `${f.name} ${f.role} ${f.summary_role || ''}`.toLowerCase();
      if (q && !hay.includes(q)) continue;
      const relCount = state.nodes.filter((n) => (n.figure_ids || []).includes(f.id)).length;
      const card = document.createElement('button');
      card.className = 'p-card';
      card.innerHTML = `
        <div class="pc-top">
          ${portraitHtml(f, 'pc-img')}
          <div>
            <div class="pc-name">${f.name}</div>
            <div class="pc-yrs">${f.summary_role || ''}</div>
          </div>
        </div>
        <div class="pc-role">${f.role || ''}</div>
        <div class="pc-cnt">${relCount} concept${relCount === 1 ? '' : 's'}</div>
      `;
      card.addEventListener('click', () => openFigure(f.id));
      grid.appendChild(card);
    }
    showFolioView('view-people-dir');
    renderAll();
  }

  // Attribution for an embedded portrait (CC BY / BY-SA require it). Built with textContent:
  // author and licence strings come from the atlas file.
  function renderPortraitCredit(f) {
    const el = document.getElementById('p-portrait-credit');
    const c = f.portrait && f.portrait_credit;
    el.replaceChildren();
    el.classList.toggle('hidden', !c);
    if (!c) return;
    el.append('Portrait');
    if (c.author) el.append(` · ${c.author}`);
    el.append(' · ');
    const lic = document.createElement(c.license_url ? 'a' : 'span');
    lic.textContent = c.license;
    if (c.license_url) Object.assign(lic, { href: c.license_url, target: '_blank', rel: 'noopener noreferrer' });
    el.append(lic, ' · ');
    const src = document.createElement('a');
    Object.assign(src, { href: c.source_url, target: '_blank', rel: 'noopener noreferrer', textContent: 'Source' });
    el.append(src);
  }

  function openFigure(figureId, recordTrail = true) {
    const f = state.figureMap.get(figureId);
    if (!f) return;
    setMode({ type: 'figure', id: figureId });
    if (recordTrail) pushTrail({ type: 'figure', id: figureId });

    const initials = figureInitials(f.name);
    document.getElementById('p-portrait').innerHTML = f.portrait
      ? `<img src="${f.portrait}" alt="${f.name}" onerror="this.parentElement.textContent='${initials}'" />`
      : initials;
    renderPortraitCredit(f);
    document.getElementById('p-part').textContent = f.summary_role || '';
    document.getElementById('p-name').textContent = f.name;
    document.getElementById('p-stance').textContent = f.role || '';
    document.getElementById('p-bio').innerHTML = renderProse(f.bio_md);

    const related = state.nodes.filter((n) => (n.figure_ids || []).includes(f.id));
    // Derive appearing chapters dynamically from chapters + figure's nodes (single source of truth)
    const appearingChaps = G.deriveFigureChapters(state, f.id);
    const chapStrip = document.getElementById('p-chapters-strip');
    const chapEl = document.getElementById('p-chapters');
    chapEl.innerHTML = '';
    chapStrip.classList.toggle('hidden', appearingChaps.length === 0);
    for (const ch of appearingChaps) {
      const b = document.createElement('button');
      b.className = 'lab-pill';
      b.textContent = ch.label;
      b.addEventListener('click', () => openChapterItem(ch.id));
      chapEl.appendChild(b);
    }

    collapseAllFigureAccordions();

    const evWrap = document.getElementById('p-events-wrap');
    const evEl = document.getElementById('p-events');
    evEl.innerHTML = '';
    evWrap.style.display = related.length ? 'block' : 'none';
    document.getElementById('p-events-cnt').textContent = String(related.length);
    for (const n of related) {
      evEl.appendChild(makeLeanRow({
        title: n.title,
        tagMeta: n.location_tag,
        subtitle: regionTitle(n.region_id),
        isRead: state.readIds.has(n.id),
        onClick: () => openEvent(n.id, true),
      }));
    }

    const peerIds = new Set();
    for (const n of related) {
      for (const fid of n.figure_ids || []) if (fid !== f.id) peerIds.add(fid);
    }
    const pWrap = document.getElementById('p-peers-wrap');
    const pRow = document.getElementById('p-peers');
    pRow.innerHTML = '';
    pWrap.style.display = peerIds.size ? 'block' : 'none';
    document.getElementById('p-peers-cnt').textContent = String(peerIds.size);
    for (const fid of peerIds) {
      const op = state.figureMap.get(fid);
      if (op) pRow.appendChild(makeFigureChip(op));
    }

    showFolioView('view-person');
    document.querySelector('#view-person .folio-scroll').scrollTop = 0;
    frameNodes(related.map((n) => n.id), true);
  }

  function openChaptersDir() {
    setMode({ type: 'overview' });
    const list = document.getElementById('chap-list');
    list.innerHTML = '';
    const q = (document.getElementById('chap-search').value || '').trim().toLowerCase();

    let lastGroup = null;
    const showGroupHeadings = state.chapGroupFilter === 'all' && !q;
    const filtered = G.filterChapters(state.chapters, state.chapGroupFilter, q);

    for (const ch of filtered) {

      if (showGroupHeadings && ch.group && ch.group !== lastGroup) {
        const gh = document.createElement('div');
        gh.className = 'chap-group-heading';
        gh.textContent = ch.group;
        list.appendChild(gh);
        lastGroup = ch.group;
      }

      const primTotal = (ch.primary_node_ids || []).length;
      const primRead = (ch.primary_node_ids || []).filter((id) => state.readIds.has(id)).length;
      const refTotal = (ch.referenced_node_ids || []).length;

      const btn = document.createElement('button');
      btn.className = 'lib-entry';
      btn.innerHTML = `
        <div class="le-top">
          <span class="le-title">${ch.title}</span>
          <span class="le-kind">${ch.label}</span>
        </div>
        <div class="le-meta">${ch.subtitle || ''}</div>
        ${ch.source ? `<div class="le-source">${ch.source}${ch.url ? ' ↗' : ''}</div>` : ''}
        <div class="le-cov">
          <span><strong>${primTotal}</strong> primary</span>
          <span><em>${refTotal}</em> referenced</span>
          ${primRead > 0 ? `<span class="le-read">✓ ${primRead}/${primTotal} read</span>` : ''}
        </div>
      `;
      btn.addEventListener('click', () => openChapterItem(ch.id));
      list.appendChild(btn);
    }
    showFolioView('view-chapters-dir');
    renderAll();
  }

  function openChapterItem(chapId, recordTrail = true) {
    const ch = state.chapMap.get(chapId);
    if (!ch) return;
    setMode({ type: 'chapter', id: chapId });
    if (recordTrail) pushTrail({ type: 'chapter', id: chapId });

    document.getElementById('ci-label').textContent = (ch.label || '').toUpperCase();
    document.getElementById('ci-group').textContent = ch.group || '';
    const saveBtn = document.getElementById('btn-save-reading');
    if (saveBtn) {
      if (state.atlasMode === 'domain' && S) {
        saveBtn.classList.remove('hidden');
        const syncSave = () => {
          const saved = S.isReadingSaved(state.meta.id, ch.id);
          saveBtn.classList.toggle('is-saved', saved);
          saveBtn.querySelector('.save-label').textContent = saved ? 'On your shelf' : 'Save to shelf';
          saveBtn.title = saved ? 'Remove from your Reference Shelf' : 'Save to your Reference Shelf';
          saveBtn.setAttribute('aria-pressed', String(saved));
        };
        syncSave();
        saveBtn.onclick = () => {
          S.toggleSavedReading(state.meta.id, ch.id);
          syncSave();
        };
      } else {
        saveBtn.classList.add('hidden');
        saveBtn.onclick = null;
      }
    }
    document.getElementById('ci-title').textContent = ch.title;
    // A reading's subtitle is "Authors — translated title" (atlas-format.md): shown as a labelled
    // citation (author, where it appeared, link) under the translated title, not as one line.
    const isReading = state.atlasMode === 'domain';
    const cut = isReading && ch.subtitle ? ch.subtitle.indexOf(' — ') : -1;
    const authors = isReading ? (cut >= 0 ? ch.subtitle.slice(0, cut) : ch.subtitle || '') : '';
    const subEl = document.getElementById('ci-subtitle');
    subEl.textContent = isReading ? (cut >= 0 ? ch.subtitle.slice(cut + 3) : '') : ch.subtitle || '';
    subEl.classList.toggle('is-translation', isReading);
    subEl.classList.toggle('is-empty', isReading && !subEl.textContent);
    const cite = document.getElementById('ci-cite');
    const row = (id, label, value) => {
      const r = document.getElementById(id);
      r.classList.toggle('hidden', !value);
      if (label) r.querySelector('dt').textContent = label;
      if (value && id !== 'ci-cite-link') r.querySelector('dd').textContent = value;
    };
    const sourceLabel = { book: 'Publisher', report: 'Issued by' }[ch.kind] || 'Published in';
    row('ci-cite-author', authors.includes(',') || / and |&|、/.test(authors) ? 'Authors' : 'Author', authors);
    row('ci-cite-source', sourceLabel, ch.source || '');
    row('ci-cite-link', 'Link', ch.url || '');
    if (ch.url) {
      const link = document.getElementById('ci-source-link');
      link.href = ch.url;
      link.textContent = `${ch.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')} ↗`;
    }
    cite.classList.toggle('hidden', !isReading || !(authors || ch.source || ch.url));
    document.getElementById('ci-summary').textContent = ch.summary || '';

    const primList = document.getElementById('ci-primary-list');
    primList.innerHTML = '';
    for (const nid of ch.primary_node_ids || []) {
      const n = state.nodeMap.get(nid);
      if (!n) continue;
      primList.appendChild(makeLeanRow({
        title: n.title,
        tagMeta: n.location_tag,
        tagText: 'Primary',
        tagClass: 'primary',
        subtitle: regionTitle(n.region_id),
        isRead: state.readIds.has(n.id),
        onClick: () => openEvent(n.id, true),
      }));
    }

    const rWrap = document.getElementById('ci-referenced-wrap');
    const rList = document.getElementById('ci-referenced-list');
    rList.innerHTML = '';
    const refs = (ch.referenced_node_ids || []).map((nid) => state.nodeMap.get(nid)).filter(Boolean);
    rWrap.style.display = refs.length ? 'block' : 'none';
    for (const n of refs) {
      rList.appendChild(makeLeanRow({
        title: n.title,
        tagMeta: n.location_tag,
        tagText: 'Referenced',
        tagClass: 'referenced',
        subtitle: regionTitle(n.region_id),
        isRead: state.readIds.has(n.id),
        onClick: () => openEvent(n.id, true),
      }));
    }

    showFolioView('view-chap-item');
    document.querySelector('#view-chap-item .folio-scroll').scrollTop = 0;
    frameNodes([...(ch.primary_node_ids || []), ...(ch.referenced_node_ids || [])], true);
  }

  // ============================================================================
  // Quick Index Search Palette (⌘K / /)
  // ============================================================================
  const searchModal = document.getElementById('search-modal');
  const shortcutsModal = document.getElementById('shortcuts-modal');
  const exportModal = document.getElementById('export-modal');
  const qsInput = document.getElementById('quick-search-input');
  const qsResults = document.getElementById('quick-search-results');

  function openQuickSearch() {
    shortcutsModal.classList.add('hidden');
    exportModal.classList.add('hidden');
    searchModal.classList.remove('hidden');
    qsInput.value = '';
    renderQuickSearch('');
    setTimeout(() => qsInput.focus(), 20);
  }

  function closeQuickSearch() { searchModal.classList.add('hidden'); }

  function renderQuickSearch(query) {
    const q = query.trim().toLowerCase();
    const matches = [];
    for (const n of state.nodes) {
      const hay = `${n.title} ${n.location_tag} ${regionTitle(n.region_id)} ${n.content_md}`.toLowerCase();
      if (!q || hay.includes(q)) {
        matches.push({ type: 'event', id: n.id, title: n.title, sub: `${n.location_tag} · ${regionTitle(n.region_id)}`, badge: 'Concept', kindCls: '' });
      }
    }
    for (const ch of state.chapters) {
      const hay = `${ch.label} ${ch.title} ${ch.subtitle || ''} ${ch.group || ''} ${ch.summary}`.toLowerCase();
      if (!q || hay.includes(q)) {
        matches.push({ type: 'chapter', id: ch.id, title: `${ch.label}: ${ch.title}`, sub: ch.subtitle || ch.group || '', badge: colTerms().singular, kindCls: 'kind-chap' });
      }
    }
    for (const f of state.figures) {
      const hay = `${f.name} ${f.role} ${f.summary_role || ''}`.toLowerCase();
      if (!q || hay.includes(q)) {
        matches.push({ type: 'figure', id: f.id, title: f.name, sub: f.role, badge: 'Figure', kindCls: 'kind-fig' });
      }
    }
    state.qsItems = matches.slice(0, 14);
    state.qsIdx = 0;
    qsResults.innerHTML = '';
    if (!state.qsItems.length) {
      qsResults.innerHTML = '<div class="qs-empty">No matching concepts, chapters, or figures.</div>';
      return;
    }
    state.qsItems.forEach((m, idx) => {
      const btn = document.createElement('button');
      btn.className = `qs-item ${idx === 0 ? 'active' : ''}`;
      btn.innerHTML = `
        <div>
          <div class="qs-title">${m.title}</div>
          <div class="qs-sub">${m.sub || ''}</div>
        </div>
        <span class="qs-kind ${m.kindCls}">${m.badge}</span>
      `;
      btn.addEventListener('mouseenter', () => { state.qsIdx = idx; syncQsActive(); });
      btn.addEventListener('click', () => executeQsItem(m));
      qsResults.appendChild(btn);
    });
  }

  function syncQsActive() {
    qsResults.querySelectorAll('.qs-item').forEach((elItem, i) => {
      elItem.classList.toggle('active', i === state.qsIdx);
      if (i === state.qsIdx) elItem.scrollIntoView({ block: 'nearest' });
    });
  }

  function executeQsItem(m) {
    if (!m) return;
    closeQuickSearch();
    if (m.type === 'event') openEvent(m.id, true);
    else if (m.type === 'chapter') openChapterItem(m.id);
    else if (m.type === 'figure') openFigure(m.id);
  }

  // ============================================================================
  // Dynamic Masthead & Chapter Group Bar Builders
  // ============================================================================
  function buildDynamicChrome() {
    const ct = colTerms();
    document.title = `${state.meta.title} — Tabula`;
    document.getElementById('atlas-title').textContent = state.meta.title;
    document.getElementById('atlas-author').textContent = state.meta.author || '';
    document.getElementById('btn-chapters-label').textContent = ct.plural;
    document.getElementById('btn-chapters').title = `Open ${ct.plural} Index`;
    document.getElementById('ev-chap-label').textContent = ct.plural;
    document.getElementById('chap-dir-kicker').textContent = ct.kicker;
    document.getElementById('chap-dir-heading').textContent = ct.heading;
    document.getElementById('chap-dir-source').textContent = state.meta.title;
    document.querySelector('#btn-back-chap .back-label').textContent = ct.back;
    document.getElementById('chap-search').placeholder = ct.searchPh;
    document.getElementById('chap-count').textContent = String(state.chapters.length);
    // A domain atlas made without readings has no index to open.
    document.getElementById('btn-chapters').classList.toggle('hidden', state.chapters.length === 0);

    const btnPeople = document.getElementById('btn-people');
    if (state.figures.length === 0) {
      btnPeople.classList.add('hidden');
    } else {
      btnPeople.classList.remove('hidden');
      document.getElementById('people-count').textContent = String(state.figures.length);
      document.getElementById('people-dir-count').textContent = `${state.figures.length} Figures`;
    }

    // Build dynamic top Region filter tabs (All + 2..6 regions)
    const tabsWrap = document.getElementById('realm-tabs');
    tabsWrap.innerHTML = '';
    const mkTab = (lens, label, active) => {
      const b = document.createElement('button');
      b.className = `realm-tab${active ? ' active' : ''}`;
      b.dataset.lens = lens;
      b.textContent = label;
      b.addEventListener('click', () => {
        tabsWrap.querySelectorAll('.realm-tab').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        state.lens = lens;
        if (!folio.classList.contains('hidden')) closeFolio();
        else if (state.mode.type !== 'overview') setMode({ type: 'overview' });
        renderAll();
      });
      return b;
    };
    tabsWrap.appendChild(mkTab('all', 'All', true));
    state.regions.forEach((r) => tabsWrap.appendChild(mkTab(r.id, r.short_label || r.title, false)));

    // Build dynamic Chapter directory group tabs (strictly inside Chapters drawer)
    const groups = [];
    for (const ch of state.chapters) {
      if (ch.group && !groups.includes(ch.group)) groups.push(ch.group);
    }
    const gBar = document.getElementById('chap-group-bar');
    gBar.innerHTML = '';
    if (groups.length > 0) {
      gBar.classList.remove('hidden');
      const mkGTab = (val, label, active) => {
        const b = document.createElement('button');
        b.className = `lib-tab${active ? ' active' : ''}`;
        b.dataset.group = val;
        b.textContent = label;
        b.addEventListener('click', () => {
          gBar.querySelectorAll('.lib-tab').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          state.chapGroupFilter = val;
          openChaptersDir();
        });
        return b;
      };
      gBar.appendChild(mkGTab('all', 'All', true));
      groups.forEach((g) => {
        const short = g.includes(':') ? g.split(':')[0].trim() : g;
        gBar.appendChild(mkGTab(g, short, false));
      });
    } else {
      gBar.classList.add('hidden');
    }

    const exCnt = state.nodes.filter((n) => n.excerpt).length;
    document.getElementById('export-desc').innerHTML =
      `Canonical Tabula v1.0 dataset (<code>${state.meta.id}</code>, mode: <code>${state.atlasMode}</code>): ${state.regions.length} regions, ${state.nodes.length} concepts (${exCnt} excerpts), ${state.edges.length} edges, ${state.chapters.length} ${ct.plural.toLowerCase()}${state.figures.length ? `, ${state.figures.length} figures` : ''}.`;
  }

  // ============================================================================
  // Resizable Folio, Clamped Pan, Cursor-Centered Zoom & Event Listeners
  // ============================================================================
  resizer.addEventListener('mousedown', (e) => {
    e.preventDefault(); e.stopPropagation();
    state.resizing = true;
    document.body.classList.add('is-resizing');
  });
  resizer.addEventListener('dblclick', () => {
    applyFolioWidth(DEFAULT_FOLIO_W);
    applyCamera();
  });

  viewport.addEventListener('mousedown', (e) => {
    if (e.target.closest('.city-node') || e.target.closest('.fit-btn') || e.target.closest('.canvas-controls') || e.target.closest('.edition-dock') || e.target.closest('.weight-key')) return;
    cancelCameraAnim();
    state.dragging = true;
    viewport.classList.add('dragging');
    state.dragStartScreen = { x: e.clientX, y: e.clientY };
    state.dragStartCam = { x: state.cam.x, y: state.cam.y };
  });

  window.addEventListener('mousemove', (e) => {
    if (state.resizing) {
      applyFolioWidth(window.innerWidth - e.clientX);
      applyCamera();
      return;
    }
    if (!state.dragging) return;
    const m = getViewportMetrics();
    state.cam.x = state.dragStartCam.x + (e.clientX - state.dragStartScreen.x) / m.k;
    state.cam.y = state.dragStartCam.y + (e.clientY - state.dragStartScreen.y) / m.k;
    applyCamera();
  });

  window.addEventListener('mouseup', () => {
    if (state.resizing) { state.resizing = false; document.body.classList.remove('is-resizing'); }
    state.dragging = false;
    viewport.classList.remove('dragging');
  });

  viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    const m = getViewportMetrics();
    const sx = m.visLeft + (e.clientX - m.rect.left) / m.k;
    const sy = m.visTop + (e.clientY - m.rect.top) / m.k;
    zoomAtSvgPoint(sx, sy, state.cam.scale * (e.deltaY < 0 ? 1.12 : 0.89), false);
  }, { passive: false });

  window.addEventListener('resize', () => {
    refreshViewportRect();
    applyFolioWidth(state.folioW);
    applyCamera();
  });

  svg.addEventListener('click', () => {
    if (state.mode.type === 'concept') closeFolio();
  });

  document.getElementById('zoom-reset').addEventListener('click', () => resetCamera(true));

  document.querySelectorAll('.seg-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.deepLineage = btn.dataset.depth === 'full';
      document.querySelectorAll('.seg-opt').forEach((b) => {
        b.classList.toggle('active', (b.dataset.depth === 'full') === state.deepLineage);
      });
      renderAll();
    });
  });

  document.querySelectorAll('.ed-btn').forEach((btn) => {
    btn.addEventListener('click', () => setEdition(btn.dataset.edition, true));
  });

  document.getElementById('focus-pill-clear').addEventListener('click', () => {
    setMode({ type: 'overview' });
    if (!folio.classList.contains('hidden')) closeFolio();
    resetCamera(true);
  });

  document.getElementById('btn-mark-read').addEventListener('click', toggleCurrentRead);

  document.getElementById('btn-people').addEventListener('click', () => openFiguresDir(document.getElementById('people-search').value));
  document.getElementById('btn-back-people').addEventListener('click', () => openFiguresDir(document.getElementById('people-search').value));
  document.getElementById('people-search').addEventListener('input', (e) => openFiguresDir(e.target.value));

  document.getElementById('btn-chapters').addEventListener('click', openChaptersDir);
  document.getElementById('btn-back-chap').addEventListener('click', openChaptersDir);
  document.getElementById('chap-search').addEventListener('input', openChaptersDir);

  document.getElementById('btn-search').addEventListener('click', openQuickSearch);
  searchModal.addEventListener('click', (e) => { if (e.target === searchModal) closeQuickSearch(); });
  qsInput.addEventListener('input', (e) => renderQuickSearch(e.target.value));
  qsInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); state.qsIdx = Math.min(state.qsItems.length - 1, state.qsIdx + 1); syncQsActive(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); state.qsIdx = Math.max(0, state.qsIdx - 1); syncQsActive(); }
    else if (e.key === 'Enter') { e.preventDefault(); executeQsItem(state.qsItems[state.qsIdx]); }
  });

  document.getElementById('btn-shortcuts').addEventListener('click', () => shortcutsModal.classList.remove('hidden'));
  document.getElementById('shortcuts-close').addEventListener('click', () => shortcutsModal.classList.add('hidden'));
  shortcutsModal.addEventListener('click', (e) => { if (e.target === shortcutsModal) shortcutsModal.classList.add('hidden'); });

  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeFolio));
  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      window.location.href = 'library.html';
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (searchModal.classList.contains('hidden')) openQuickSearch();
      else closeQuickSearch();
      return;
    }
    if (e.key === '/' && !typing) { e.preventDefault(); openQuickSearch(); return; }
    if (e.key === '?' && !typing) { e.preventDefault(); shortcutsModal.classList.toggle('hidden'); return; }
    if (e.key === '[' && !typing) { e.preventDefault(); navigateTrail(-1); return; }
    if (e.key === ']' && !typing) { e.preventDefault(); navigateTrail(1); return; }
    if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && searchModal.classList.contains('hidden') && shortcutsModal.classList.contains('hidden') && exportModal.classList.contains('hidden')) {
      const dirMap = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
      const dir = dirMap[e.key];
      if (dir) {
        e.preventDefault();
        if (state.mode.type !== 'concept') {
          if (state.nodes.length) openEvent(state.nodes[0].id, true);
        } else {
          const next = G.findDirectionalNode(state.nodes, state.mode.id, dir);
          if (next) openEvent(next.id, true);
        }
        return;
      }
    }
    if (e.key.toLowerCase() === 'm' && !typing && state.mode.type === 'concept') { e.preventDefault(); toggleCurrentRead(); return; }
    if (e.key === '0' && !typing) { resetCamera(true); return; }
    if (e.key === 'Escape') {
      if (!searchModal.classList.contains('hidden')) closeQuickSearch();
      else if (!shortcutsModal.classList.contains('hidden')) shortcutsModal.classList.add('hidden');
      else if (!exportModal.classList.contains('hidden')) exportModal.classList.add('hidden');
      else closeFolio();
    }
  });

  function downloadFile(name, text, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  document.getElementById('btn-export').addEventListener('click', () => exportModal.classList.remove('hidden'));
  document.getElementById('modal-close').addEventListener('click', () => exportModal.classList.add('hidden'));
  exportModal.addEventListener('click', (e) => { if (e.target === exportModal) exportModal.classList.add('hidden'); });

  document.getElementById('exp-json').addEventListener('click', () => {
    downloadFile(`${state.meta.id}-atlas.json`, JSON.stringify(state.atlas, null, 2), 'application/json');
  });
  document.getElementById('exp-svg').addEventListener('click', () => {
    const clone = svg.cloneNode(true);
    const camG = clone.querySelector('#camera-group');
    if (camG) {
      camG.removeAttribute('transform');
      camG.style.transform = '';
    }
    const cs = getComputedStyle(document.body);
    const vars = ['--paper', '--paper-hi', '--paper-deep', '--ink', '--ink-mid', '--ink-dim', '--crimson', '--prussian', '--amber', '--brass', '--read-ink', '--halo']
      .map((v) => `${v}:${cs.getPropertyValue(v).trim()};`).join('');
    const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    styleEl.textContent = `:root{${vars}} .city-label{font-family:Georgia,serif;font-size:12.5px;font-weight:700;fill:var(--ink);text-anchor:middle;paint-order:stroke;stroke:var(--halo);stroke-width:4.5px;} .city-chap{font-family:monospace;font-size:9px;fill:var(--ink-dim);text-anchor:middle;paint-order:stroke;stroke:var(--halo);stroke-width:3px;} .realm-title{font-family:Georgia,serif;font-size:14px;font-weight:600;letter-spacing:4px;fill:#3d2e1f;fill-opacity:0.42;text-anchor:middle;} .tl-meridian{stroke:var(--ink-dim);stroke-width:0.85;stroke-opacity:0.24;stroke-dasharray:4 5;} .tl-era-label{font-family:Georgia,serif;font-size:10.5px;font-weight:700;letter-spacing:2.4px;fill:var(--ink-mid);fill-opacity:0.68;text-anchor:middle;} .tl-year-tick{font-family:monospace;font-size:10px;fill:var(--ink-dim);text-anchor:middle;} .landmass{stroke-width:1.4;} .land-0{fill:#e4cebc;stroke:#8c4832;} .land-1{fill:#cdd7d5;stroke:#3e585d;} .land-2{fill:#d6dcc7;stroke:#4e6443;} .land-3{fill:#d7d0dc;stroke:#58496b;} .land-4{fill:#e3dab9;stroke:#7f6830;} .land-5{fill:#d5cbd0;stroke:#6a4452;}`;
    clone.insertBefore(styleEl, clone.firstChild);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    downloadFile(`${state.meta.id}-${state.edition}.svg`, new XMLSerializer().serializeToString(clone), 'image/svg+xml;charset=utf-8');
  });
  document.getElementById('exp-csv').addEventListener('click', () => {
    if (!S) return;
    downloadFile(`${state.meta.id}-nodes.csv`, S.atlasToCsv(state.atlas, state.readIds), 'text/csv;charset=utf-8');
  });
  document.getElementById('exp-nodes-md').addEventListener('click', () => {
    const md = state.nodes.map((n) => {
      const q = n.excerpt ? `\n> “${n.excerpt.text}”\n> — ${[n.excerpt.attribution, n.excerpt.location].filter(Boolean).join(' · ')}\n` : '';
      return `# ${n.title}\n\n- **Location**: ${n.location_tag}\n- **Region**: ${regionTitle(n.region_id)}\n${q}\n${n.content_md}`;
    }).join('\n\n---\n\n');
    downloadFile(`${state.meta.id}-concepts.md`, md, 'text/markdown;charset=utf-8');
  });
  document.getElementById('exp-people-md').addEventListener('click', () => {
    const md = state.figures.map((f) => `# ${f.name}\n\n*${f.role}*\n\n${f.bio_md}`).join('\n\n---\n\n');
    downloadFile(`${state.meta.id}-figures.md`, md, 'text/markdown;charset=utf-8');
  });

  // ============================================================================
  // Bootstrap Canonical Tabula v1.0 Atlas
  // ============================================================================
  async function init() {
    const atlasParam = new URLSearchParams(window.location.search).get('atlas');
    let data = null;
    if (atlasParam && S) {
      try { data = await S.getStoredAtlas(atlasParam); } catch (_) {}
    }
    if (!data && S && S.isStatic && !atlasParam) {
      window.location.replace('library.html'); // the website build has no default atlas
      return;
    }
    if (!data) {
      const endpoint = S ? S.atlasUrl(atlasParam) : (atlasParam ? `/api/atlas?id=${encodeURIComponent(atlasParam)}` : '/api/atlas');
      const res = await fetch(endpoint, { cache: 'no-store' });
      data = await res.json();
    }
    state.atlas = data;
    state.meta = data.meta;
    // The index's `mode` is the atlas kind ('source' | 'domain'); keep it out of
    // state.mode, which is the highlight state machine ({ type: 'overview' | ... }).
    const { mode: atlasMode, ...idx } = G.buildGraphIndex(data);
    Object.assign(state, idx);
    state.atlasMode = atlasMode;
    state.timeline = idx.timeline;

    state.readStorageKey = `tabula_read_${state.meta.id}_v1`;
    try {
      const savedRead = JSON.parse(localStorage.getItem(state.readStorageKey) || '[]');
      if (Array.isArray(savedRead)) savedRead.forEach((id) => state.readIds.add(id));
    } catch (_) {}

    ensureNodeCoords();
    buildDynamicChrome();
    initPaperGrain();
    refreshViewportRect();
    setEdition(state.edition, false);
    applyCamera();
    requestAnimationFrame(() => viewport.classList.add('is-ready'));

    // Deep-link support from Library (?node=<id> or ?reading=<id>)
    const params = new URLSearchParams(window.location.search);
    const deepNode = params.get('node');
    const deepReading = params.get('reading');
    if (deepNode && state.nodeMap.has(deepNode)) {
      openEvent(deepNode, true, true);
    } else if (deepReading && state.chapMap.has(deepReading)) {
      openChapterItem(deepReading, true);
    }
  }

  init();
})();
