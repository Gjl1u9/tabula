// Tabula demo: a 31-second loop. Every frame is a pure function of time t (render(t)), so the same
// page plays live (open index.html, or embed it) and renders frame by frame (render.mjs, ?render).
//
// Story: make an atlas with the Agent Skill in Claude Code; or with Make Atlas in the app; books,
// papers, and whole fields all become maps; open one and read a landmark's guide in the side notes.
(() => {
  const D = 31;
  const EXT = window.STILL_EXT || 'png'; // the site copy uses lighter WebP stills
  const still = (name) => `stills/${name}.${EXT}`;
  const $ = (id) => document.getElementById(id);
  const stage = $('stage');

  // ---------- easing ----------
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const seg = (t, a, b) => clamp((t - a) / (b - a));
  const io = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const out = (x) => 1 - Math.pow(1 - x, 3);
  const back = (x) => { const c = 1.4; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
  const lerp = (a, b, x) => a + (b - a) * x;
  const rng = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const css = (el, o) => { for (const k in o) el.style[k] = o[k]; };

  // ---------- timeline ----------
  const T = {
    termIn: [0.2, 0.9], cmd: [1.0, 1.7], menu: [1.25, 2.2], arg: [1.95, 2.9], enter: 3.1, step0: 3.3, gap: 0.48, run: 0.38,
    dock: [6.4, 7.4], termOut: [8.3, 8.9], appIn: [6.4, 7.6], origin: 7.95,
    mkClick: 9.5, sheetIn: [9.55, 9.9], optClick: 10.2, type: [10.6, 11.4], goClick: 11.85, sheetOut: [11.95, 12.25],
    job: [12.15, 13.8], domainDone: 13.85,
    kinds: [14.2, 15.1, 16.0, 16.95], cardClick: 17.7, expand: [17.8, 18.9], map: 18.9,
    stops: [19.2, 23.4, 26.6], move: 0.9, close: [29.4, 29.9], fit: [29.4, 30.3], appOut: [30.3, 31.0],
  };
  const CAPTIONS = [
    { t: [0.3, 6.3], text: 'Make an atlas from Claude Code with the Tabula skill' },
    { t: [8.6, 13.95], text: '…or right in the app with Make Atlas' },
    { t: [14.1, 17.35], words: [['Books.', T.kinds[0]], ['Papers.', T.kinds[1]], ['Whole fields.', T.kinds[2]]] },
    { t: [19.0, 29.6], text: 'Open a landmark to read its guide' },
  ];

  // ---------- backdrop ----------
  (function contours() {
    const r = rng(7);
    let s = '';
    for (const [cx, cy, n] of [[1500, 230, 9], [360, 930, 8], [1000, 640, 6]]) {
      const ph = [r() * 6, r() * 6, r() * 6];
      for (let k = 1; k <= n; k++) {
        const R = 70 * k; let d = '';
        for (let i = 0; i <= 120; i++) {
          const a = (i / 120) * Math.PI * 2;
          const w = 1 + 0.12 * Math.sin(3 * a + ph[0] + k * 0.3) + 0.07 * Math.sin(5 * a + ph[1]) + 0.05 * Math.sin(7 * a + ph[2] - k * 0.2);
          d += (i ? 'L' : 'M') + (cx + Math.cos(a) * R * w * 1.25).toFixed(1) + ' ' + (cy + Math.sin(a) * R * w).toFixed(1);
        }
        s += `<path d="${d}Z" fill="none" stroke="rgba(70,50,30,${k % 4 === 0 ? 0.2 : 0.1})" stroke-width="${k % 4 === 0 ? 1.6 : 1}"/>`;
      }
    }
    for (let x = 0; x <= 2000; x += 160) s += `<path d="M${x} 0V1160" stroke="rgba(70,50,30,.06)"/>`;
    for (let y = 40; y <= 1160; y += 160) s += `<path d="M0 ${y}H2000" stroke="rgba(70,50,30,.06)"/>`;
    $('contours').innerHTML = s;
  })();

  // ---------- Library: books, papers, and fields (public-domain works; fields need no source) ----------
  const ITEMS = [
    ['The Origin of Species', 'Charles Darwin', 'book', 35], ['Behavioral Economics', '1955–2020s', 'domain', 24],
    ['Flatland', 'Edwin A. Abbott', 'book', 22], ['On Liberty', 'John Stuart Mill', 'book', 22],
    ['On the Electrodynamics of Moving Bodies', 'Albert Einstein', 'paper', 19], ['Quantum Mechanics', '1900–1980s', 'domain', 32],
    ['The Wealth of Nations', 'Adam Smith', 'book', 34], ['Experiments in Plant Hybridization', 'Gregor Mendel', 'paper', 18],
    ['Information Theory', '1924–2000s', 'domain', 26], ['The Republic', 'Plato', 'book', 30],
    ['A Dynamical Theory of the Electromagnetic Field', 'James Clerk Maxwell', 'paper', 21], ['Leviathan', 'Thomas Hobbes', 'book', 28],
    ['Plate Tectonics', '1912–1990s', 'domain', 22], ['Walden', 'Henry David Thoreau', 'book', 21],
    ['Game Theory', '1928–2000s', 'domain', 25], ['Meditations', 'Marcus Aurelius', 'book', 22],
  ];
  const BANDS = ['#e6c9bb', '#bfd2da', '#d2d8bd', '#d3c9de', '#ded3ad', '#e3cfb4'];
  function bandPath(y0, y1, x0, x1, r) {
    let top = '', bot = '';
    for (let i = 0; i <= 8; i++) {
      const x = lerp(x0, x1, i / 8);
      top += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + (y0 + (r() - 0.5) * 5).toFixed(1);
      bot = 'L' + x.toFixed(1) + ' ' + (y1 + (r() - 0.5) * 5).toFixed(1) + bot;
    }
    return top + bot + 'Z';
  }
  function miniMap(i) {
    const r = rng(101 + i * 37), W = 300, H = 110;
    let nodes = [], edges = [], bands = [];
    if (i === 0 && window.ORIGIN_MINI) {
      const m = window.ORIGIN_MINI;
      const xs = m.nodes.map((n) => n[0]), ys = m.nodes.map((n) => n[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      nodes = m.nodes.map(([x, y, g]) => [lerp(24, W - 24, (x - x0) / (x1 - x0)), lerp(15, H - 13, (y - y0) / (y1 - y0)), g]);
      edges = m.edges;
      bands = m.regions.map((_, g) => { const yy = nodes.filter((n) => n[2] === g).map((n) => n[1]); return [Math.min(...yy) - 7, Math.max(...yy) + 7]; });
    } else {
      const nb = 3 + Math.floor(r() * 3), n = ITEMS[i][3];
      for (let b = 0; b < nb; b++) bands.push([lerp(10, H - 10, b / nb) + 2, lerp(10, H - 10, (b + 1) / nb) - 2]);
      const timeline = ITEMS[i][2] === 'domain';
      for (let k = 0; k < n; k++) {
        const g = Math.floor(r() * nb), [a, b2] = bands[g];
        nodes.push([timeline ? lerp(22, W - 22, k / (n - 1)) + (r() - 0.5) * 6 : lerp(22, W - 22, r()), lerp(a + 5, b2 - 5, r()), g]);
      }
      for (let k = 0; k < n * 1.5; k++) { const a = Math.floor(r() * n); const b = timeline ? Math.min(n - 1, a + 1 + Math.floor(r() * 4)) : Math.floor(r() * n); if (a !== b) edges.push([a, b, r() > 0.5 ? 1 : 0]); }
    }
    let s = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">`;
    bands.forEach(([a, b], g) => { s += `<path d="${bandPath(a, b, 10, W - 10, r)}" fill="${BANDS[g % BANDS.length]}" opacity=".75" stroke="rgba(90,70,40,.25)" stroke-width=".6"/>`; });
    for (const [a, b, st] of edges) {
      const p = nodes[a], q = nodes[b];
      s += `<path d="M${p[0].toFixed(1)} ${p[1].toFixed(1)}Q${((p[0] + q[0]) / 2).toFixed(1)} ${(Math.min(p[1], q[1]) - 8).toFixed(1)} ${q[0].toFixed(1)} ${q[1].toFixed(1)}" fill="none" stroke="rgba(60,45,30,${st ? 0.38 : 0.2})" stroke-width="${st ? 0.8 : 0.6}"${st ? '' : ' stroke-dasharray="2 2"'}/>`;
    }
    for (const [x, y] of nodes) s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.9" fill="#fbf6ea" stroke="#5b4733" stroke-width=".8"/>`;
    return s + '</svg>';
  }
  const KIND = { book: 'BOOK', paper: 'PAPER', domain: 'DOMAIN' };
  const JOB_STEPS = ['Drafting the map', 'Writing guides', 'Fact-checking sources', 'Checking the atlas'];
  $('grid').innerHTML = ITEMS.map(([t, a, k, n], i) => `<div class="card" id="card${i}"><div class="th">${miniMap(i)}${i === 1 ? '<div class="job"><div class="st"><span id="job-step"></span><span id="job-pct"></span></div><div class="bar"><i id="job-bar"></i></div></div>' : ''}</div><div class="tx"><div class="t">${t}</div><div class="a"><span class="kind ${k}">${KIND[k]}</span><span>${a} · ${n} concepts</span></div></div>${i < 2 ? '<div class="new">New</div><div class="glow"></div>' : ''}</div>`).join('');
  const cards = ITEMS.map((_, i) => $(`card${i}`));

  // ---------- terminal ----------
  const CMD = '/tabula-atlas', ARG = ' ~/Books/origin-of-species.epub';
  const STEPS = [
    ['Extracting 17 sections from origin-of-species.epub', ''],
    ['Reading every chapter · 11 readers in parallel', ''],
    ['Designing the map · 5 regions · 35 landmarks', ''],
    ['Verifying excerpts against the source text', '31/31 matched'],
    ['Saved to your Tabula Library', 'the-origin-of-species.atlas.json'],
  ];
  const SPIN = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
  function termHTML(t) {
    let h = `<div class="box"><span class="pr">✻</span> Tabula skill is installed <span class="dim">· ~/.claude/skills/tabula-atlas</span></div>`;
    const typed = CMD.slice(0, Math.round(CMD.length * seg(t, ...T.cmd))) + ARG.slice(0, Math.round(ARG.length * seg(t, ...T.arg)));
    const entered = t >= T.enter;
    const caret = !entered && Math.floor(t * 2.2) % 2 === 0 ? '<span class="caret"></span>' : '';
    h += `<div><span class="pr">&gt;</span> <span${entered ? ' class="dim"' : ''}>${esc(typed)}</span>${caret}</div>`;
    if (t >= T.menu[0] && t < T.menu[1]) h += `<div class="menu"><div class="on"><b>/tabula-atlas</b>&nbsp;&nbsp; Build a Tabula reading atlas for a book, paper, or field</div><div>/review&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; Review the current changes</div><div>/init&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; Initialize a CLAUDE.md file</div></div>`;
    if (entered) {
      h += '<div style="height:10px"></div>';
      STEPS.forEach(([label, tail], i) => {
        const t0 = T.step0 + i * T.gap;
        if (t < t0) return;
        const done = t >= t0 + T.run;
        h += `<div class="line${done ? ' ok' : ''}"><span class="st">${done ? '✓' : SPIN[Math.floor(t * 14) % SPIN.length]}</span><span${done ? '' : ' class="dim"'}>${esc(label)}</span>${done && tail ? `<span class="tail">${esc(tail)}</span>` : ''}</div>`;
      });
      if (t >= T.step0 + STEPS.length * T.gap + 0.05) h += `<div style="margin-top:12px"><span class="pr">⏺</span> Open it in Tabula: 35 landmarks, every excerpt checked word for word.</div>`;
    }
    return h;
  }

  // ---------- side notes ----------
  const NOTES = window.NOTES || {};
  const TOUR = ['Natural Selection', 'Struggle for Existence', 'Homology and Embryology'].map((label, i) => ({
    label, t: T.stops[i], click: T.stops[i] + T.move + 0.05,
    still: 'antique-' + label.toLowerCase().replace(/ and /g, '-').replace(/[^a-z]+/g, '-').replace(/-+$/, ''),
  }));
  TOUR[2].still = 'antique-homology-embryology';
  const notes = TOUR.map(({ label }) => {
    const n = NOTES[label] || { kicker: '', title: label, excerpt: '', excerptBy: '', body: [], up: 0, down: 0, figures: [] };
    const el = document.createElement('div');
    el.className = 'note';
    const words = n.excerpt.split(' ').map((w) => `<span>${esc(w)}</span>`).join(' ');
    el.innerHTML = `<div class="k">${esc(n.kicker)}</div><h3>${esc(n.title)}</h3>`
      + (n.figures.length ? `<div class="lbl">KEY FIGURES</div><div class="figs">${n.figures.map((f) => `<div class="fig">${f.portrait ? `<img src="${f.portrait}" alt="">` : ''}<div><b>${esc(f.name)}</b><span>${esc(f.role.split(' · ')[0])}</span></div></div>`).join('')}</div>` : '')
      + (n.excerpt ? `<div class="ex">“${words}”<small>${esc(n.excerptBy)}</small></div>` : '')
      + n.body.map((p) => `<p>${p}</p>`).join('')
      + `<div class="links"><div><i style="border:2px solid #3f6f93"></i>UPSTREAM ${n.up}</div><div><i style="background:#a5382b"></i>DOWNSTREAM ${n.down}</div></div>`;
    $('folio').appendChild(el);
    return { el, parts: [...el.children], words: [...el.querySelectorAll('.ex span')] };
  });

  // ---------- map camera ----------
  const P = window.POSITIONS || {};
  const at = (label) => (P.antique && P.antique[label]) || [720, 450];
  const Z = 1.55, VX = 460, VY = 450;
  const clampCam = (z, tx, ty) => [clamp(tx, 1440 - 1416 * z, 0), clamp(ty, 900 - 900 * z, 0)];
  const focus = (label) => { const [x, y] = at(label); const [tx, ty] = clampCam(Z, VX - x * Z, VY - y * Z); return { z: Z, tx, ty }; };
  const FIT = { z: 1, tx: 0, ty: 0 };
  const mixCam = (a, b, m) => ({ z: lerp(a.z, b.z, m), tx: lerp(a.tx, b.tx, m), ty: lerp(a.ty, b.ty, m) });
  function camAt(t) {
    let cam = FIT, from = 'antique', to = 'antique', fade = 1, stop = -1;
    TOUR.forEach((s, i) => {
      if (t < s.t) return;
      const prev = i === 0 ? FIT : focus(TOUR[i - 1].label);
      cam = mixCam(prev, focus(s.label), io(seg(t, s.t, s.t + T.move)));
      from = i === 0 ? 'antique' : TOUR[i - 1].still; to = s.still; fade = seg(t, s.click, s.click + 0.3); stop = i;
    });
    if (t >= T.fit[0]) { cam = mixCam(focus(TOUR[2].label), FIT, io(seg(t, ...T.fit))); from = TOUR[2].still; to = 'antique'; fade = seg(t, T.fit[0] + 0.2, T.fit[1]); }
    return { ...cam, from, to, fade, stop };
  }
  const onMap = (cam, [x, y]) => [cam.tx + x * cam.z, cam.ty + y * cam.z];

  // ---------- geometry measured with no transforms ----------
  const APP = { x: 240, y: 132 };
  const M = {};
  function measure() {
    const prev = stage.style.transform; stage.style.transform = 'none';
    const app = $('app').getBoundingClientRect();
    const rel = (el) => { const r = el.getBoundingClientRect(); return { x: r.left - app.left, y: r.top - app.top, w: r.width, h: r.height }; };
    const mid = (el) => { const r = rel(el); return [APP.x + r.x + r.w / 2, APP.y + r.y + r.h / 2]; };
    $('veil').style.display = $('sheet').style.display = 'block';
    $('fields').style.height = 'auto';
    M.thumb = rel(cards[0].querySelector('.th'));
    M.card0 = mid(cards[0]); M.mk = mid($('mk-btn')); M.opt = mid($('opt-field')); M.go = mid($('go-btn'));
    M.fieldsH = $('fields').getBoundingClientRect().height;
    stage.style.transform = prev;
  }

  // ---------- cursor ----------
  const CLICKS = [T.mkClick, T.optClick, T.goClick, T.cardClick, ...TOUR.map((s) => s.click)];
  function cursorAt(t) {
    const path = [[8.7, 980, 1040], [T.mkClick - 0.1, ...M.mk], [T.optClick - 0.25, ...M.mk], [T.optClick - 0.1, ...M.opt], [T.goClick - 0.45, ...M.opt], [T.goClick - 0.1, ...M.go], [T.kinds[0], ...M.go], [16.9, 1180, 900], [T.cardClick - 0.1, ...M.card0], [T.map, ...M.card0]];
    if (t >= path[0][0] && t < T.map) {
      for (let i = 0; i < path.length - 1; i++) {
        const [a, ax, ay] = path[i], [b, bx, by] = path[i + 1];
        if (t >= a && t < b) { const m = io(seg(t, a, b)); return [lerp(ax, bx, m), lerp(ay, by, m)]; }
      }
      return path[path.length - 1].slice(1);
    }
    if (t >= T.map && t < T.close[0]) {
      const cam = camAt(t);
      let target = null;
      for (let i = TOUR.length - 1; i >= 0; i--) if (t >= TOUR[i].t - 0.5) { target = at(TOUR[i].label); break; }
      if (!target) target = at(TOUR[0].label);
      const [x, y] = onMap(cam, target);
      return [APP.x + x + 3, APP.y + y + 3];
    }
    return null;
  }

  // ---------- render ----------
  let lastTerm = '', lastOvl = '';
  function render(t) {
    t = ((t % D) + D) % D;

    // Caption
    let cap = '';
    for (const c of CAPTIONS) {
      if (t < c.t[0] - 0.01 || t > c.t[1] + 0.01) continue;
      const o = Math.min(seg(t, c.t[0], c.t[0] + 0.35), 1 - seg(t, c.t[1] - 0.35, c.t[1]));
      if (c.text) cap = `<span style="opacity:${o.toFixed(3)};transform:translateY(${((1 - out(seg(t, c.t[0], c.t[0] + 0.5))) * 12).toFixed(1)}px)">${c.text}</span>`;
      else cap = c.words.map(([w, wt]) => { const p = out(seg(t, wt, wt + 0.4)); return `<span style="opacity:${(p * Math.min(1, 1 - seg(t, c.t[1] - 0.35, c.t[1]))).toFixed(3)};transform:translateY(${((1 - p) * 14).toFixed(1)}px)">${w}</span>`; }).join('&nbsp; ');
    }
    if ($('cap').dataset.h !== cap) { $('cap').innerHTML = cap; $('cap').dataset.h = cap; }

    // Terminal
    const term = $('term');
    const tin = out(seg(t, ...T.termIn)), dock = io(seg(t, ...T.dock)), tout = seg(t, ...T.termOut);
    css(term, {
      transform: `translate(${lerp(510, 90, dock) - tout * 120}px, ${lerp(285, 640, dock) + (1 - tin) * 24}px) scale(${lerp(lerp(0.96, 1, tin), 0.56, dock)})`,
      opacity: (tin * (1 - tout)).toFixed(3), display: t < T.termOut[1] + 0.05 ? 'block' : 'none',
    });
    const th = t < T.termOut[1] ? termHTML(Math.min(t, T.dock[1])) : lastTerm;
    if (th !== lastTerm) { $('term-body').innerHTML = th; lastTerm = th; }

    // App window
    const app = $('app');
    const ain = out(seg(t, ...T.appIn)), aout = io(seg(t, ...T.appOut));
    css(app, { transform: `translate(${(1 - ain) * 480}px, ${(1 - ain) * 24 + aout * 30}px) scale(${lerp(0.92, 1, ain) * lerp(1, 0.94, aout)})`, opacity: (ain * (1 - aout)).toFixed(3) });

    // Library cards, counts, kinds highlight
    const kindOn = t >= T.kinds[0] && t < T.kinds[3] ? (t < T.kinds[1] ? 'book' : t < T.kinds[2] ? 'paper' : 'domain') : null;
    const kindMix = Math.min(seg(t, T.kinds[0], T.kinds[0] + 0.3), 1 - seg(t, T.kinds[3], T.kinds[3] + 0.3));
    cards.forEach((c, i) => {
      let p, o;
      if (i === 0) { p = back(seg(t, T.origin, T.origin + 0.55)); o = seg(t, T.origin, T.origin + 0.25); }
      else if (i === 1) { p = back(seg(t, T.job[0] - 0.1, T.job[0] + 0.4)); o = seg(t, T.job[0] - 0.1, T.job[0] + 0.15); }
      else { const t0 = 7.0 + i * 0.04; p = out(seg(t, t0, t0 + 0.5)); o = p; }
      const lift = kindOn && ITEMS[i][2] === kindOn ? kindMix : 0;
      const dim = kindOn && ITEMS[i][2] !== kindOn ? kindMix : 0;
      css(c, {
        opacity: (clamp(o) * (1 - dim * 0.68)).toFixed(3),
        transform: `translateY(${((1 - p) * 18 - lift * 6).toFixed(2)}px) scale(${(lerp(0.9, 1, p) * (1 + lift * 0.035)).toFixed(4)})`,
        boxShadow: lift ? `0 ${(14 * lift).toFixed(1)}px ${(30 * lift).toFixed(1)}px rgba(60,40,15,${(0.2 * lift).toFixed(3)})` : '',
        zIndex: lift ? 3 : 1,
      });
    });
    const glowA = (a) => (a * (0.55 + 0.45 * Math.cos((t - T.origin) * 4))).toFixed(3);
    cards[0].querySelector('.glow').style.opacity = glowA(seg(t, T.origin + 0.2, T.origin + 0.5) * (1 - seg(t, 13.6, 14.0)));
    cards[1].querySelector('.glow').style.opacity = glowA(seg(t, T.domainDone, T.domainDone + 0.3) * (1 - seg(t, T.kinds[0], T.kinds[0] + 0.3)));
    cards[1].querySelector('.new').style.opacity = seg(t, T.domainDone, T.domainDone + 0.2).toFixed(3);
    const job = cards[1].querySelector('.job');
    job.style.opacity = (1 - seg(t, T.domainDone - 0.05, T.domainDone + 0.25)).toFixed(3);
    const jp = seg(t, ...T.job);
    $('job-step').textContent = JOB_STEPS[Math.min(JOB_STEPS.length - 1, Math.floor(jp * JOB_STEPS.length))] + '…';
    $('job-pct').textContent = Math.round(jp * 100) + '%';
    $('job-bar').style.width = (jp * 100).toFixed(1) + '%';
    const nAll = 14 + (t >= T.origin ? 1 : 0) + (t >= T.job[0] ? 1 : 0);
    $('n-all').textContent = nAll; $('n-src').textContent = 9 + (t >= T.origin ? 1 : 0); $('n-dom').textContent = 4 + (t >= T.job[0] ? 1 : 0);

    // Make Atlas sheet
    const sin = out(seg(t, ...T.sheetIn)), sout = seg(t, ...T.sheetOut);
    const sheetOn = t >= T.sheetIn[0] && t < T.sheetOut[1];
    $('veil').style.display = $('sheet').style.display = sheetOn ? 'block' : 'none';
    if (sheetOn) {
      $('veil').style.opacity = (sin * (1 - sout)).toFixed(3);
      css($('sheet'), { opacity: (sin * (1 - sout)).toFixed(3), transform: `translateY(${((1 - sin) * 16 + sout * 10).toFixed(1)}px) scale(${lerp(0.96, 1, sin).toFixed(4)})` });
      $('opt-field').classList.toggle('sel', t >= T.optClick);
      $('fields').style.height = (M.fieldsH * io(seg(t, T.optClick + 0.05, T.optClick + 0.35))).toFixed(1) + 'px';
      const typed = 'Behavioral Economics'.slice(0, Math.round(20 * seg(t, ...T.type)));
      const caret = t < T.goClick && Math.floor(t * 2.4) % 2 === 0 ? '<span class="caret"></span>' : '';
      const fv = esc(typed) + caret;
      if ($('field-v').dataset.h !== fv) { $('field-v').innerHTML = fv; $('field-v').dataset.h = fv; }
    }

    // Card expands into the map
    const zx = io(seg(t, ...T.expand));
    const zoomer = $('zoomer');
    const zOn = t >= T.expand[0] - 0.05 && t < T.map + 0.05;
    zoomer.style.display = zOn ? 'block' : 'none';
    if (zOn) {
      const r = M.thumb;
      css(zoomer, { left: lerp(r.x, 0, zx) + 'px', top: lerp(r.y, 0, zx) + 'px', width: lerp(r.w, 1440, zx) + 'px', height: lerp(r.h, 900, zx) + 'px', borderRadius: lerp(6, 0, zx) + 'px', overflow: 'hidden', boxShadow: `0 ${20 * (1 - zx)}px ${50 * (1 - zx)}px rgba(40,25,10,.35)` });
      zoomer.firstElementChild.style.opacity = seg(t, T.expand[0], T.expand[0] + 0.4).toFixed(3);
    }
    $('lib').style.opacity = (1 - seg(t, T.expand[0] + 0.45, T.expand[1] - 0.1)).toFixed(3);
    $('lib').style.display = t < T.map + 0.05 ? 'flex' : 'none';

    // Map camera and stills
    const camEl = $('cam');
    camEl.style.display = t >= T.map ? 'block' : 'none';
    let ov = '';
    if (t >= T.map) {
      const c = camAt(t);
      camEl.style.transform = `translate(${c.tx.toFixed(2)}px, ${c.ty.toFixed(2)}px) scale(${c.z.toFixed(4)})`;
      const a = still(c.from), b = still(c.to);
      if (imA.getAttribute('src') !== a) imA.setAttribute('src', a);
      if (imB.getAttribute('src') !== b) imB.setAttribute('src', b);
      imB.style.opacity = (c.from === c.to ? 1 : c.fade).toFixed(3);
      for (const s of TOUR) {
        const pulse = seg(t, s.click, s.click + 0.7);
        if (pulse > 0 && pulse < 1) {
          const [x, y] = onMap(c, at(s.label));
          ov += `<div class="ring" style="left:${x}px;top:${y}px;opacity:${((1 - pulse) * 0.9).toFixed(3)};transform:scale(${lerp(0.6, 1.9, out(pulse)).toFixed(3)})"></div>`;
        }
      }
    }
    if (ov !== lastOvl) { $('ovl').innerHTML = ov; lastOvl = ov; }

    // Side notes
    const folio = $('folio');
    const fo = io(seg(t, TOUR[0].click, TOUR[0].click + 0.45)) * (1 - io(seg(t, ...T.close)));
    folio.style.display = fo > 0.001 ? 'block' : 'none';
    folio.style.transform = `translateX(${((1 - fo) * 540).toFixed(1)}px)`;
    notes.forEach((n, j) => {
      const c0 = TOUR[j].click, c1 = j + 1 < TOUR.length ? TOUR[j + 1].click : Infinity;
      const vis = t >= c0 - 0.01 && t < c1 + 0.25;
      n.el.style.display = vis ? 'block' : 'none';
      if (!vis) return;
      const lt = t - c0;
      n.el.style.opacity = (1 - seg(t, c1, c1 + 0.2)).toFixed(3);
      n.parts.forEach((p, k) => { const m = out(seg(lt, 0.15 + k * 0.08, 0.55 + k * 0.08)); p.style.opacity = m.toFixed(3); p.style.transform = `translateY(${((1 - m) * 14).toFixed(1)}px)`; });
      const q0 = 0.75, q1 = q0 + Math.min(2.4, 0.11 * n.words.length);
      n.words.forEach((w, i) => { w.style.backgroundSize = `${(seg(lt, lerp(q0, q1, i / n.words.length), lerp(q0, q1, (i + 1) / n.words.length)) * 100).toFixed(1)}% 100%`; });
    });

    // Backdrop drift
    $('bg').style.transform = `translate(${(-Math.sin((t / D) * Math.PI * 2) * 18).toFixed(2)}px, ${(Math.cos((t / D) * Math.PI * 2) * 10 - 10).toFixed(2)}px) scale(1.02)`;

    // Cursor
    const cur = $('cursor'), cl = $('click');
    const pos = cursorAt(t);
    cur.style.display = pos ? 'block' : 'none';
    let clickA = 0;
    if (pos) {
      const press = Math.max(0, ...CLICKS.map((c) => 1 - Math.min(1, Math.abs(t - c) / 0.12)));
      cur.style.transform = `translate(${(pos[0] - 4).toFixed(1)}px, ${(pos[1] - 3).toFixed(1)}px) scale(${(1 - 0.12 * press).toFixed(3)})`;
      for (const c of CLICKS) if (t >= c && t < c + 0.55) clickA = 1 - (t - c) / 0.55;
    }
    cl.style.display = clickA > 0 ? 'block' : 'none';
    if (clickA > 0) css(cl, { left: pos[0] + 'px', top: pos[1] + 'px', opacity: (clickA * 0.9).toFixed(3), transform: `scale(${lerp(1.6, 0.5, clickA).toFixed(3)})` });
  }
  const imA = $('imA'), imB = $('imB');

  // ---------- boot ----------
  const STILLS = ['antique', ...TOUR.map((s) => s.still)];
  const ready = Promise.all([
    document.fonts.ready,
    ...STILLS.map((s) => new Promise((res) => { const i = new Image(); i.onload = i.onerror = res; i.src = still(s); })),
  ]).then(() => { measure(); render(0); });
  window.__D = D; window.__ready = ready; window.__seek = (t) => render(t);

  const fit = () => { const k = Math.min(innerWidth / 1920, innerHeight / 1080); stage.style.transform = `translate(${(innerWidth - 1920 * k) / 2}px, ${(innerHeight - 1080 * k) / 2}px) scale(${k})`; };
  const q = new URLSearchParams(location.search);
  $('zoomer').firstElementChild.src = still('antique');
  if (!q.has('render')) {
    addEventListener('resize', fit); fit();
    const startAt = parseFloat(q.get('t') || '0');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    ready.then(() => {
      if (q.has('still') || reduce) return render(reduce ? 22.8 : startAt);
      // Plays only while on screen (an embedding page scrolls it away), resuming where it paused.
      let clock = startAt, last = null, visible = true, raf = 0;
      const loop = (now) => { if (last !== null) clock += (now - last) / 1000; last = now; render(clock); raf = requestAnimationFrame(loop); };
      const play = () => { if (!raf) { last = null; raf = requestAnimationFrame(loop); } };
      const stop = () => { cancelAnimationFrame(raf); raf = 0; };
      new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible && !document.hidden ? play() : stop(); }, { threshold: 0.15 }).observe(stage);
      document.addEventListener('visibilitychange', () => (document.hidden || !visible ? stop() : play()));
      play();
    });
  }
})();
