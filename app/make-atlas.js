// Make Atlas (desktop only): one-time setup, source, review, settings sheets, the model and
// guide-language pickers, and the Library rows / inspector states of atlases being made.
// The generation itself runs in the main process (desktop/make.js); keys never reach this page.
(() => {
  const desk = window.tabulaDesktop && window.tabulaDesktop.make;
  const L = window.TabulaLibrary;
  if (!desk || !L) return;
  const esc = L.esc;

  const ICON = {
    plus: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>',
    arrow: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8h9.6M9 4.2 12.8 8 9 11.8"/></svg>',
    chev: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>',
    search: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg>',
    check: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m3 8.5 3.2 3L13 4.5"/></svg>',
    warn: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M8 3v6M8 12v.5"/></svg>',
  };

  const LANGS = [
    ['en', 'English', 'English', 1], ['zh-Hant', '繁體中文', 'Chinese (Traditional)', 1], ['zh-Hans', '简体中文', 'Chinese (Simplified)', 1],
    ['ja', '日本語', 'Japanese', 1], ['ko', '한국어', 'Korean', 1], ['es', 'Español', 'Spanish', 1], ['fr', 'Français', 'French', 1], ['de', 'Deutsch', 'German', 1],
    ['ar', 'العربية', 'Arabic'], ['cs', 'Čeština', 'Czech'], ['nl', 'Nederlands', 'Dutch'], ['he', 'עברית', 'Hebrew'], ['hi', 'हिन्दी', 'Hindi'],
    ['id', 'Bahasa Indonesia', 'Indonesian'], ['it', 'Italiano', 'Italian'], ['ms', 'Bahasa Melayu', 'Malay'], ['pl', 'Polski', 'Polish'],
    ['pt', 'Português', 'Portuguese'], ['ru', 'Русский', 'Russian'], ['sv', 'Svenska', 'Swedish'], ['th', 'ไทย', 'Thai'], ['tr', 'Türkçe', 'Turkish'],
    ['uk', 'Українська', 'Ukrainian'], ['vi', 'Tiếng Việt', 'Vietnamese'],
  ].map(([code, native, english, common]) => ({ code, native, english, common: Boolean(common) }));

  const STAGES = [
    ['read', 'Reading chapters'], ['design', 'Designing the map'], ['write', 'Writing guides'],
    ['portraits', 'Finding portraits'], ['check', 'Checking excerpts'],
  ];
  const DOMAIN_STAGES = [
    ['draft', 'Drafting the map'], ['write', 'Writing guides'], ['factcheck', 'Fact-checking sources'],
    ['portraits', 'Finding portraits'], ['check', 'Checking the atlas'],
  ];
  const stagesOf = (job) => (job.kind === 'domain' ? DOMAIN_STAGES : STAGES);
  const STAGE_SPAN = { extract: [0, 0.04], read: [0.04, 0.5], design: [0.5, 0.62], write: [0.62, 0.9], portraits: [0.9, 0.95], check: [0.95, 1] };
  const DOMAIN_SPAN = { draft: [0, 0.12], write: [0.12, 0.4], factcheck: [0.4, 0.9], portraits: [0.9, 0.96], check: [0.96, 1] };
  // A domain atlas's cost: tokens scale with the model's input price (measured on GPT-6.1 Terra at
  // the concise scale, docs/HARNESS-EXPERIMENTS.md), plus the provider's web search fee.
  const DOMAIN_TOKENS_USD_PER_INPUT_DOLLAR = 0.47;
  const DOMAIN_SEARCHES = 12;
  const SEARCH_USD = { openai: 0.01, anthropic: 0.01, google: 0.014 };
  const TYPICAL_BOOK_WORDS = 40000;
  const PROVIDER_NAMES = { openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google' };

  let S = null; // state from the main process: prefs, providers, catalog, jobs, systemLanguage
  const announced = new Set();
  const NEW_KEY = 'tabula_new_atlases';
  const newIds = new Set((() => { try { return JSON.parse(sessionStorage.getItem(NEW_KEY) || '[]'); } catch (_) { return []; } })());
  const rememberNew = (id) => { newIds.add(id); try { sessionStorage.setItem(NEW_KEY, JSON.stringify([...newIds])); } catch (_) {} };

  const money = (v) => `$${Number(v || 0).toFixed(2)}`;
  const bookCost = (m) => (m.usdPerWord * TYPICAL_BOOK_WORDS < 0.1 ? '< $0.10 a book' : `≈ ${money(m.usdPerWord * TYPICAL_BOOK_WORDS)} a book`);
  const modelById = (id) => S.catalog.find((m) => m.id === id);
  const usableModels = () => S.catalog.filter((m) => m.status === 'ok');
  const langName = (code) => {
    if (code === 'source') return 'Same as the book';
    const l = LANGS.find((x) => x.code === code);
    return l ? l.native : code;
  };

  async function refresh() {
    S = await desk.state();
    handleJobs(S.jobs);
    return S;
  }

  // ---------------------------------------------------------------- jobs → Library

  function handleJobs(jobs) {
    for (const job of jobs) {
      if (job.status !== 'done' || announced.has(job.id)) continue;
      announced.add(job.id);
      rememberNew(job.atlasId);
      showReadyToast(job);
      desk.dismiss(job.id);
      L.selectAtlas(job.atlasId);
    }
    if (S) S.jobs = jobs;
    L.setJobs(jobs.filter((j) => j.status !== 'done'));
  }

  function showReadyToast(job) {
    let t = document.getElementById('make-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'make-toast';
      t.className = 'undo-toast is-ok';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    const fc = job.factcheck;
    const checked = fc ? ` Fact-check: ${fc.corrected} corrected, ${fc.removed} removed.` : '';
    t.innerHTML = `<span>“${esc(job.title)}” is ready.${esc(checked)}</span><a class="undo-btn" href="${L.atlasHref(job.atlasId)}">Open</a>`;
    t.classList.remove('hidden');
    clearTimeout(showReadyToast.timer);
    showReadyToast.timer = setTimeout(() => t.classList.add('hidden'), 9000);
  }

  function stageText(job) {
    if (job.stage === 'extract') return 'Reading the file';
    const label = (stagesOf(job).find(([k]) => k === job.stage) || [null, 'Working'])[1];
    return job.stage === 'read' || job.stage === 'write' ? `${label} ${job.done} of ${job.total}` : label;
  }
  function fraction(job) {
    const [a, b] = (job.kind === 'domain' ? DOMAIN_SPAN : STAGE_SPAN)[job.stage] || [0, 0];
    return a + (b - a) * (job.total ? Math.min(1, job.done / job.total) : 0);
  }
  const elapsed = (job) => {
    const s = Math.max(0, Math.round(((job.finishedAt || Date.now()) - job.startedAt) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  function renderJobRow(job, sel) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `c-plate-row ${sel ? 'selected' : ''}`;
    const running = job.status === 'running' || job.status === 'queued';
    const tag = running ? '<span class="kind-tag">Making</span>'
      : job.status === 'paused' ? '<span class="kind-tag is-alert">Paused</span>'
        : '<span class="kind-tag is-alert">Failed</span>';
    const pct = Math.round(fraction(job) * 100);
    btn.innerHTML = `
      <div class="c-thumb is-pending"></div>
      <div>
        <div class="row-top"><span class="row-title">${esc(job.title)}</span>${job.kind === 'domain' ? '<span class="kind-tag is-domain">Domain</span>' : '<span class="kind-tag is-source">Book</span>'}${tag}</div>
        <div class="row-sub">${esc(job.author || job.modelName)}</div>
        <div class="row-meta-pills"><span>${esc(running ? stageText(job) : pausedCopy(job).short)}</span><span>·</span><span>${money(job.spent)}</span></div>
      </div>
      <div><span class="prog"><span>${pct}%</span><span class="prog-bar is-making is-wide"><i style="width:${pct}%"></i></span></span></div>`;
    return btn;
  }

  function pausedCopy(job) {
    const e = job.error || {};
    const who = PROVIDER_NAMES[e.provider] || 'The provider';
    switch (e.kind) {
      case 'auth': return { short: 'Key not accepted', t: `${who} did not accept the key`, b: 'It may have been revoked or mistyped. Finished steps are kept, so resuming does not pay for them again.' };
      case 'quota': return { short: 'Out of credit or not on this plan', t: `${who} refused the request`, b: `The account may be out of credit, or this model is not available on the key’s plan. ${e.message || ''}` };
      case 'budget': return { short: 'Spending limit reached', t: `Stopped at your ${money(job.maxCostUsd)} limit`, b: 'Raise the limit in Settings › Spending, then resume. Finished steps are kept.' };
      case 'aborted': return { short: 'Stopped', t: 'Stopped', b: 'Finished steps are kept; resuming continues from where it stopped.' };
      case 'interrupted': return { short: 'Interrupted', t: 'Interrupted', b: 'Tabula was closed while this atlas was being made. Finished steps are kept.' };
      default: return { short: 'Failed', t: 'Something went wrong', b: e.message || 'The run stopped with an error.' };
    }
  }

  function renderJobInspector(job, els) {
    const running = job.status === 'running' || job.status === 'queued';
    els.kickerEl.textContent = running ? `Making · ${job.kind === 'domain' ? 'Domain' : 'Book'}` : job.status === 'paused' ? 'Paused' : 'Failed';
    els.toolsEl.innerHTML = '';
    const list = stagesOf(job);
    const cur = list.findIndex(([k]) => k === job.stage);
    const stages = list.map(([key, label], i) => {
      let st = i < cur ? 'done' : i === cur ? (running ? 'active' : 'stopped') : 'wait';
      if (job.stage === 'extract') st = 'wait';
      const detail = st === 'done' ? 'Done'
        : st === 'active' ? ((key === 'read' || key === 'write') ? `${job.done} of ${job.total}` : 'Working')
          : st === 'stopped' ? ((key === 'read' || key === 'write') ? `Stopped at ${job.done} of ${job.total}` : 'Stopped') : '';
      return `<li class="stage-row ${st === 'active' || st === 'stopped' ? 'is-active' : st === 'wait' ? 'is-wait' : ''}"><span class="sem-dot is-${st}"></span>${label}<span class="stage-st ${st === 'stopped' ? 'is-alert' : ''}">${detail}</span></li>`;
    }).join('');
    const copy = running ? null : pausedCopy(job);
    els.bodyEl.innerHTML = `
      <div><h2 class="ins-title">${esc(job.title)}</h2><div class="ins-sub">${esc(job.author || '')}</div></div>
      ${copy ? `<div class="notice" role="alert"><span class="notice-t">${esc(copy.t)}</span><span class="notice-b">${esc(copy.b)}</span></div>` : ''}
      <ol class="stage-list" aria-label="Stages">${stages}</ol>
      <div class="spec-grid">
        <div class="spec-cell"><span class="spec-k">Model</span><span class="spec-v">${esc(job.modelName)}</span></div>
        <div class="spec-cell"><span class="spec-k">Spent</span><span class="spec-v">${money(job.spent)}</span></div>
        <div class="spec-cell"><span class="spec-k">Elapsed</span><span class="spec-v" id="make-elapsed">${elapsed(job)}</span></div>
        <div class="spec-cell"><span class="spec-k">Estimate</span><span class="spec-v">${job.estimate ? esc(job.estimate) : '—'}</span></div>
      </div>
      ${running ? '<p class="note">You can keep reading other atlases; this one appears when it is ready.</p>' : ''}`;

    if (running) {
      els.footEl.innerHTML = '<button type="button" class="btn-secondary" id="make-stop">Stop</button>';
      document.getElementById('make-stop').addEventListener('click', () => desk.stop(job.id));
      return;
    }
    const kind = (job.error || {}).kind;
    const primary = kind === 'auth' || kind === 'quota'
      ? '<button type="button" class="btn-primary" id="make-fix">Update Key</button>'
      : `<button type="button" class="btn-primary" id="make-resume">${job.status === 'failed' ? 'Try Again' : 'Resume'}</button>`;
    const secondary = kind === 'auth' || kind === 'quota'
      ? '<button type="button" class="btn-secondary" id="make-resume">Resume</button>'
      : kind === 'budget' ? '<button type="button" class="btn-secondary" id="make-limit">Spending Limit</button>' : '';
    els.footEl.innerHTML = `${primary}<div class="foot-row">${secondary}<button type="button" class="btn-secondary" id="make-discard">Discard</button></div>`;
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    on('make-fix', () => openSettings('keys'));
    on('make-limit', () => openSettings('spend'));
    on('make-resume', () => desk.resume(job.id));
    on('make-discard', () => desk.dismiss(job.id));
  }

  setInterval(() => {
    const el = document.getElementById('make-elapsed');
    if (!el || !S) return;
    const running = (S.jobs || []).find((j) => j.status === 'running');
    if (running && document.querySelector('#make-stop')) el.textContent = elapsed(running);
  }, 1000);

  // ---------------------------------------------------------------- sheet frame

  let sheet = null;
  // left: { back: [label, fn] } | { text } | null
  function openSheet({ title, left = null, wide = false }) {
    closeSheet();
    const bd = document.createElement('div');
    bd.className = 'modal-backdrop make-backdrop';
    const leftHtml = left && left.back ? `<button type="button" class="mk-back" data-back>‹ ${esc(left.back[0])}</button>`
      : left && left.text ? `<span class="mk-head-left">${esc(left.text)}</span>` : '<span></span>';
    bd.innerHTML = `
      <div class="mk-sheet ${wide ? 'is-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="mk-head">${leftHtml}<span class="mk-head-title">${esc(title)}</span><button type="button" class="mk-close" data-close aria-label="Close">×</button></div>
        <div class="mk-body ${wide ? 'is-split' : ''}"></div>
        <div class="mk-foot"></div>
      </div>`;
    document.body.appendChild(bd);
    document.body.classList.add('make-open');
    bd.addEventListener('mousedown', (e) => { if (e.target === bd) closeSheet(); });
    bd.querySelector('[data-close]').addEventListener('click', closeSheet);
    if (left && left.back) bd.querySelector('[data-back]').addEventListener('click', left.back[1]);
    sheet = { root: bd, body: bd.querySelector('.mk-body'), foot: bd.querySelector('.mk-foot') };
    return sheet;
  }
  function closeSheet() {
    closeMenu();
    if (sheet) sheet.root.remove();
    sheet = null;
    document.body.classList.remove('make-open');
  }
  window.addEventListener('keydown', (e) => {
    if (menu && e.key === 'Escape') { closeMenu(); e.preventDefault(); return; }
    if (sheet && e.key === 'Escape') {
      closeSheet();
      e.preventDefault();
    } else if (!sheet && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      openMake();
    }
  });

  const segHtml = (name, options, value, block = false) => `
    <span class="mk-seg ${block ? 'is-block' : ''}" role="group" aria-label="${esc(name)}">
      ${options.map(([v, label]) => `<button type="button" class="${v === value ? 'on' : ''}" data-seg="${esc(name)}" data-val="${esc(v)}" aria-pressed="${v === value}">${esc(label)}</button>`).join('')}
    </span>`;
  function wireSegs(root, onPick) {
    root.querySelectorAll('[data-seg]').forEach((b) => b.addEventListener('click', () => onPick(b.dataset.seg, b.dataset.val)));
  }
  function setSeg(root, name, val) {
    root.querySelectorAll(`[data-seg="${name}"]`).forEach((b) => { b.classList.toggle('on', b.dataset.val === val); b.setAttribute('aria-pressed', String(b.dataset.val === val)); });
  }
  const readingRows = (st) => `
    <div class="mk-row"><span class="mk-row-k">Guide language<small id="mk-lang-why"></small></span><span id="mk-lang"></span></div>
    <div class="mk-row"><span>Reading level</span>${segHtml('audience', [['intro', 'Introductory'], ['advanced', 'Advanced']], st.audience)}</div>
    <div class="mk-row"><span>Map size</span>${segHtml('scale', [['concise', 'Concise'], ['full', 'Full']], st.scale)}</div>
    <div class="mk-row"><span>Key figures</span>${segHtml('figures', [['auto', 'When relevant'], ['yes', 'Always'], ['no', 'Never']], st.figures)}</div>`;
  // Recommended readings (domain atlases): whether to list any, which kinds, and (per atlas) years.
  const READING_KINDS = [['book', 'Books'], ['paper', 'Papers'], ['article', 'Articles'], ['essay', 'Essays'], ['report', 'Reports']];
  const readingChoiceRows = (st, { years = false } = {}) => `
    <div class="mk-row"><span class="mk-row-k">Readings<small>Canonical works linked to the landmarks</small></span>${segHtml('readings', [['yes', 'Recommend'], ['no', 'None']], st.readings)}</div>
    <div class="mk-row ${st.readings === 'no' ? 'hidden' : ''}" data-reading-row><span class="mk-row-k">Kinds</span>
      <span class="mk-seg is-multi" role="group" aria-label="Reading kinds">${READING_KINDS.map(([k, label]) => `<button type="button" class="${st.reading_kinds.includes(k) ? 'on' : ''}" data-kind="${k}" aria-pressed="${st.reading_kinds.includes(k)}">${label}</button>`).join('')}</span></div>
    ${years ? `<div class="mk-row ${st.readings === 'no' ? 'hidden' : ''}" data-reading-row><span class="mk-row-k">Reading years<small id="mk-ry-why">Only readings published in these years</small></span>
      <span style="display:flex;align-items:center;gap:6px"><span class="mk-field-group" style="width:72px"><input id="mk-ry-from" type="text" inputmode="numeric" maxlength="5" placeholder="1990" aria-label="Readings published from"></span><span class="mk-muted">to</span><span class="mk-field-group" style="width:72px"><input id="mk-ry-to" type="text" inputmode="numeric" maxlength="5" placeholder="2025" aria-label="Readings published until"></span></span></div>` : ''}`;
  /** Wire the readings rows; `onChange(patch)` gets { readings } or { reading_kinds } or { reading_years }. */
  function wireReadingChoices(root, st, onChange) {
    root.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.kind;
      const next = st.reading_kinds.includes(k) ? st.reading_kinds.filter((x) => x !== k) : [...st.reading_kinds, k];
      if (!next.length) return; // keep at least one kind
      st.reading_kinds = READING_KINDS.map(([x]) => x).filter((x) => next.includes(x));
      root.querySelectorAll('[data-kind]').forEach((x) => { const on = st.reading_kinds.includes(x.dataset.kind); x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
      onChange({ reading_kinds: st.reading_kinds });
    }));
    const from = root.querySelector('#mk-ry-from');
    const to = root.querySelector('#mk-ry-to');
    if (from && to) {
      const sync = () => {
        const a = from.value.trim();
        const b = to.value.trim();
        const bad = (a || b) && !(yearOk(a) && yearOk(b) && Number(a) <= Number(b));
        const why = root.querySelector('#mk-ry-why');
        why.textContent = bad ? 'Two years, the first not later' : 'Only readings published in these years';
        why.classList.toggle('is-alert', Boolean(bad));
        onChange({ reading_years: bad ? 'bad' : a || b ? [Number(a), Number(b)] : null });
      };
      from.addEventListener('input', sync);
      to.addEventListener('input', sync);
    }
  }
  const showReadingRows = (root, on) => root.querySelectorAll('[data-reading-row]').forEach((r) => r.classList.toggle('hidden', !on));

  const langWhy = (code) => (code === 'source' ? 'Matches each book' : code === S.systemLanguage ? 'From your system' : '');

  // ---------------------------------------------------------------- dropdowns

  // A dropdown button with its arrow in a separate well; the menu is position: fixed on <body>
  // so a scrolling sheet body never clips it.
  let menu = null;
  function closeMenu() {
    if (!menu) return;
    menu.el.remove();
    menu.btn.setAttribute('aria-expanded', 'false');
    window.removeEventListener('mousedown', menu.outside, true);
    window.removeEventListener('resize', closeMenu);
    menu = null;
  }
  function popup(host, { valueHtml, renderList, searchLabel, footHtml, block = false, width = 340 }) {
    host.innerHTML = `<button type="button" class="mk-popup ${block ? 'is-block' : ''}" aria-haspopup="listbox" aria-expanded="false"></button>`;
    const btn = host.firstElementChild;
    const paintButton = () => { btn.innerHTML = `<span class="mk-popup-val">${valueHtml()}</span><span class="mk-popup-well">${ICON.chev}</span>`; };

    function place(el) {
      const r = btn.getBoundingClientRect();
      const w = Math.min(width, window.innerWidth - 24);
      const left = Math.max(12, Math.min(r.right - w, window.innerWidth - w - 12));
      const below = window.innerHeight - r.bottom - 16;
      const above = r.top - 16;
      const up = below < 260 && above > below;
      el.style.width = `${w}px`;
      el.style.left = `${left}px`;
      el.style.maxHeight = `${Math.min(440, up ? above : below)}px`;
      if (up) { el.style.bottom = `${window.innerHeight - r.top + 6}px`; el.style.top = ''; } else { el.style.top = `${r.bottom + 6}px`; el.style.bottom = ''; }
    }
    function open() {
      closeMenu();
      const el = document.createElement('div');
      el.className = 'mk-menu';
      el.innerHTML = `
        <label class="mk-menu-search">${ICON.search}<input type="text" placeholder="${esc(searchLabel)}" aria-label="${esc(searchLabel)}"></label>
        <div class="mk-menu-list" role="listbox"></div>
        ${footHtml ? `<div class="mk-menu-foot">${footHtml}</div>` : ''}`;
      document.body.appendChild(el);
      btn.setAttribute('aria-expanded', 'true');
      place(el);
      const input = el.querySelector('input');
      const list = el.querySelector('.mk-menu-list');
      let active = -1;
      const items = () => [...list.querySelectorAll('[data-pick]')];
      const mark = (i) => {
        const all = items();
        active = Math.max(0, Math.min(all.length - 1, i));
        all.forEach((o, j) => o.classList.toggle('is-active', j === active));
        if (all[active]) all[active].scrollIntoView({ block: 'nearest' });
      };
      const pick = (o) => {
        closeMenu();
        host.dispatchEvent(new CustomEvent('pick', { detail: o.dataset.pick }));
        paintButton();
        btn.focus();
      };
      const paint = () => {
        list.innerHTML = renderList(input.value.trim().toLowerCase());
        items().forEach((o) => o.addEventListener('click', () => pick(o)));
        active = -1;
      };
      input.addEventListener('input', paint);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { mark(active + 1); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { mark(active - 1); e.preventDefault(); }
        else if (e.key === 'Enter') { const o = items()[active < 0 ? 0 : active]; if (o) pick(o); e.preventDefault(); }
      });
      paint();
      const sel = list.querySelector('.is-sel');
      if (sel) sel.scrollIntoView({ block: 'nearest' });
      input.focus();
      const outside = (e) => { if (!el.contains(e.target) && !btn.contains(e.target)) closeMenu(); };
      menu = { el, btn, outside };
      window.addEventListener('mousedown', outside, true);
      window.addEventListener('resize', closeMenu);
    }
    btn.addEventListener('click', () => (menu && menu.btn === btn ? closeMenu() : open()));
    paintButton();
    return { repaint: paintButton };
  }

  const menuItem = (pick, selected, mainHtml, aside = '', enabled = true) => `
    <button type="button" class="mk-menu-item ${selected ? 'is-sel' : ''}" role="option" aria-selected="${selected}" ${enabled ? `data-pick="${esc(pick)}"` : 'disabled'}>
      <span class="tick" aria-hidden="true">${selected ? '✓' : ''}</span><span>${mainHtml}</span><span class="aside">${aside}</span></button>`;

  function modelPicker(host, value, onChange, opts = {}) {
    let cur = value;
    const why = { none: 'Add a key', bad: 'Key not accepted', unavailable: 'Not on this key' };
    const item = (m, sub) => menuItem(m.id, m.id === cur, `${esc(m.name)}${sub ? `<small>${esc(sub)}</small>` : ''}`,
      m.status === 'ok' ? bookCost(m) : why[m.status] || '', m.status === 'ok');
    const p = popup(host, {
      ...opts,
      searchLabel: 'Search models',
      footHtml: 'Cost is an estimate for a book of about 40,000 words. Other models have not been checked with Tabula; results and cost may vary.',
      valueHtml: () => {
        const m = modelById(cur) || S.catalog[0];
        return `${esc(m.name)}${m.status === 'ok' ? '' : ' <span>· needs a key</span>'}`;
      },
      renderList: (q) => {
        const hit = (m) => !q || m.name.toLowerCase().includes(q) || m.providerName.toLowerCase().includes(q);
        const rec = S.catalog.filter((m) => m.recommended && hit(m));
        let html = rec.length ? `<div class="mk-menu-sec">Recommended</div>${rec.map((m) => item(m, m.providerName)).join('')}` : '';
        for (const prov of S.providers) {
          const ms = S.catalog.filter((m) => m.provider === prov.id && !m.recommended && hit(m));
          if (!ms.length && !(prov.status !== 'ok' && (!q || prov.name.toLowerCase().includes(q)))) continue;
          const note = prov.status === 'ok' ? '' : prov.status === 'bad' ? '<span class="is-alert">Key not accepted · Settings</span>' : '<span>No key · Settings</span>';
          html += `<div class="mk-menu-sec"><span>${esc(prov.name)}</span>${note}</div>`;
          if (prov.status === 'ok') html += ms.map((m) => item(m, '')).join('');
        }
        return html || `<div class="mk-menu-empty">No model matches “${esc(q)}”.</div>`;
      },
    });
    host.addEventListener('pick', (e) => { cur = e.detail; onChange(cur); });
    return p;
  }

  function languagePicker(host, value, bookLanguage, onChange, opts = {}) {
    let cur = value;
    const item = (l) => menuItem(l.code, l.code === cur, `<span lang="${l.code}">${esc(l.native)}</span>${l.native !== l.english ? `<small>${esc(l.english)}</small>` : ''}`, l.code === S.systemLanguage ? 'System' : '');
    const book = LANGS.find((l) => l.code === bookLanguage);
    const p = popup(host, {
      width: 300,
      ...opts,
      searchLabel: 'Search languages',
      footHtml: 'Menus stay in English. Excerpts always stay in the book’s original language.',
      valueHtml: () => {
        if (cur === 'source') return `Same as the book${book ? ` <span>· ${esc(book.english)}</span>` : ''}`;
        const l = LANGS.find((x) => x.code === cur) || LANGS[0];
        return `<span lang="${l.code}">${esc(l.native)}</span>`;
      },
      renderList: (q) => {
        const hit = (l) => !q || l.native.toLowerCase().includes(q) || l.english.toLowerCase().includes(q) || l.code.toLowerCase() === q;
        let html = '';
        if (!opts.noSource && (!q || 'same as the book'.includes(q))) {
          html += menuItem('source', cur === 'source', `Same as the book<small>${book ? `${esc(book.english)}, detected` : 'Detected from each file'}</small>`);
        }
        const common = LANGS.filter((l) => l.common && hit(l));
        const rest = LANGS.filter((l) => !l.common && hit(l));
        if (common.length) html += `<div class="mk-menu-sec">Common</div>${common.map(item).join('')}`;
        if (rest.length) html += `<div class="mk-menu-sec">All languages</div>${rest.map(item).join('')}`;
        return html || `<div class="mk-menu-empty">No language matches “${esc(q)}”.</div>`;
      },
    });
    host.addEventListener('pick', (e) => { cur = e.detail; onChange(cur); });
    return p;
  }

  // ---------------------------------------------------------------- entry

  async function openMake() {
    await refresh();
    if (!S.prefs._saved || !usableModels().length) openSetup();
    else openSource();
  }

  // ---------------------------------------------------------------- one-time setup

  function openSetup() {
    const rec = S.catalog.filter((m) => m.recommended);
    const also = S.catalog.filter((m) => m.featured && !m.recommended);
    const shown = [...rec, ...also];
    const st = {
      choice: shown.some((m) => m.id === S.prefs.model) ? S.prefs.model : rec[0].id,
      other: 'openai', message: '', messageCls: 'mk-note', busy: false,
      language: S.prefs.content_language || S.systemLanguage, audience: S.prefs.audience, scale: S.prefs.scale, figures: S.prefs.figures,
    };
    const s = openSheet({ title: 'Set Up Make Atlas' });
    const providerOf = () => (st.choice === 'other' ? st.other : modelById(st.choice).provider);
    const choice = (id, main, aside) => `<button type="button" class="mk-choice" role="radio" aria-checked="${st.choice === id}" data-choice="${esc(id)}">
      <span class="mk-radio ${st.choice === id ? 'on' : ''}" aria-hidden="true"></span><span>${main}</span><span class="mk-muted mk-num">${aside}</span></button>`;
    const modelChoice = (m) => choice(m.id, `${esc(m.name)} <span class="mk-muted">· ${esc(m.providerName)}</span>`, esc(bookCost(m)));

    function paint() {
      const prov = S.providers.find((p) => p.id === providerOf());
      const connected = prov.status === 'ok';
      s.body.innerHTML = `
        <div>
          <h1 class="mk-h1">Before your first atlas</h1>
          <p class="mk-sub">Choose the model that reads your books and how its guides should read. Saved on this computer for every atlas.</p>
        </div>
        <div class="mk-label">Recommended</div>
        <div class="mk-group" role="radiogroup" aria-label="Recommended model">${rec.map(modelChoice).join('')}</div>
        <div class="mk-label">Also available</div>
        <div class="mk-group" role="radiogroup" aria-label="Other models">
          ${also.map(modelChoice).join('')}
          ${choice('other', 'Another model', 'OpenAI, Anthropic, or Google')}
          ${st.choice === 'other' ? `<div class="mk-row"><span>Provider</span>${segHtml('provider', S.providers.map((p) => [p.id, p.name]), st.other)}</div>` : ''}
        </div>
        ${connected
    ? `<p class="mk-note is-ok">${esc(prov.name)} is connected${prov.tail ? ` · key ending ${esc(prov.tail)}` : ''}.</p>`
    : `<div style="display:flex;flex-direction:column;gap:6px">
            <label class="mk-label" for="mk-key">${esc(prov.name)} API key</label>
            <div class="mk-field-group"><input id="mk-key" type="password" placeholder="Paste key" autocomplete="off" spellcheck="false"><button type="button" id="mk-verify" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Checking…' : 'Verify'}</button></div>
            <p class="${st.messageCls}">${st.message ? esc(st.message) : `Encrypted with this computer’s keychain and sent only to ${esc(prov.name)}. You pay ${esc(prov.name)} directly. <a class="mk-link" href="${esc(prov.console)}" target="_blank" rel="noopener noreferrer">Get a key</a>`}</p>
          </div>`}
        <div class="mk-label">Reading</div>
        <div class="mk-group">${readingRows(st)}</div>`;
      s.foot.innerHTML = `<p class="mk-note">Change any time in Settings.</p><button type="button" class="mk-btn primary" id="mk-save" ${connected ? '' : 'disabled'}>Save &amp; Continue</button>`;

      s.body.querySelectorAll('[data-choice]').forEach((b) => b.addEventListener('click', () => { st.choice = b.dataset.choice; st.message = ''; paint(); }));
      wireSegs(s.body, (name, val) => {
        if (name === 'provider') { st.other = val; st.message = ''; paint(); return; }
        st[name] = val; setSeg(s.body, name, val);
      });
      const why = s.body.querySelector('#mk-lang-why');
      why.textContent = langWhy(st.language);
      languagePicker(s.body.querySelector('#mk-lang'), st.language, null, (v) => { st.language = v; why.textContent = langWhy(v); });
      const verify = s.body.querySelector('#mk-verify');
      if (verify) {
        const input = s.body.querySelector('#mk-key');
        const go = async () => {
          st.busy = true; paint();
          const r = await desk.setKey(prov.id, input.value);
          await refresh();
          st.busy = false;
          st.message = r.ok ? '' : r.message;
          st.messageCls = r.ok ? 'mk-note is-ok' : 'mk-note is-alert';
          paint();
        };
        verify.addEventListener('click', go);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
        input.focus();
      }
      s.foot.querySelector('#mk-save').addEventListener('click', async () => {
        const model = st.choice === 'other'
          ? (usableModels().find((m) => m.provider === st.other) || {}).id
          : st.choice;
        await desk.savePrefs({ model, content_language: st.language, audience: st.audience, scale: st.scale, figures: st.figures });
        await refresh();
        openSource();
      });
    }
    paint();
  }

  // ---------------------------------------------------------------- source

  const yearOk = (v) => /^-?\d{1,4}$/.test(String(v).trim());
  function scopeOf(st) {
    const field = st.field.trim();
    const from = st.from.trim();
    const to = st.to.trim();
    const timeline = st.axis === 'history';
    const years = timeline && (from || to) ? (yearOk(from) && yearOk(to) && Number(from) < Number(to) ? [Number(from), Number(to)] : 'bad') : null;
    return { field, focus: st.focus.trim(), axis: st.axis, years };
  }

  function openSource(presetPath, presetScope) {
    const st = { kind: presetScope ? 'field' : 'file', busy: false, info: null, error: '', field: '', focus: '', axis: 'auto', from: '', to: '' };
    if (presetScope) Object.assign(st, { field: presetScope.field, focus: presetScope.focus || '', axis: presetScope.axis || 'auto', from: presetScope.years ? String(presetScope.years[0]) : '', to: presetScope.years ? String(presetScope.years[1]) : '' });
    const s = openSheet({ title: 'Make Atlas', left: { text: '1 of 2' } });

    async function load(p) {
      if (!p) return;
      st.busy = true; st.error = ''; paint();
      try {
        st.info = await desk.inspect(p);
      } catch (err) {
        st.info = null;
        st.error = String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      }
      st.busy = false;
      paint();
    }

    function paint() {
      const info = st.info;
      const bodyCount = info ? info.sections.filter((x) => x.body).length : 0;
      const how = info && ({ outline: 'from the table of contents', headings: 'from headings in the text', pages: 'in 20-page parts (no headings found)' }[info.split] || '');
      const words = info ? (info.bodyWords < 1000 ? `${info.bodyWords} words` : `About ${Math.round(info.bodyWords / 1000).toLocaleString('en-US')},000 words`) : '';
      s.body.innerHTML = `
        <h1 class="mk-h1">What should the atlas map?</h1>
        ${segHtml('kind', [['file', 'A book or paper'], ['field', 'A field of knowledge']], st.kind, true)}
        ${st.kind === 'file' && !info ? `
          <div class="mk-drop" id="mk-drop">
            <span class="mk-drop-title">${st.busy ? 'Reading the file…' : 'Drop an EPUB or PDF'}</span>
            ${st.busy ? '' : '<button type="button" class="mk-btn" id="mk-choose">Choose File…</button>'}
            <span class="${st.error ? 'mk-note is-alert' : 'mk-note'}">${st.error ? esc(st.error) : 'PDFs need selectable text; scanned pages are not supported yet.'}</span>
          </div>` : ''}
        ${st.kind === 'file' && info ? `
          <div class="mk-group">
            <div class="mk-row">
              <span style="display:flex;align-items:center;gap:10px;min-width:0">
                <span class="mk-file-badge">${esc(info.fileName.split('.').pop().toUpperCase())}</span>
                <span class="mk-row-k"><span style="font-weight:600;overflow-wrap:anywhere">${esc(info.fileName)}</span></span>
              </span>
              <button type="button" class="mk-btn" id="mk-replace">Replace…</button>
            </div>
          </div>
          <ul class="mk-group mk-checks" aria-label="What Tabula found">
            <li>${ICON.check}${bodyCount} ${bodyCount === 1 ? 'section' : 'chapters'} ${esc(how)}</li>
            <li>${ICON.check}${words} of body text</li>
            <li class="${info.title ? '' : 'is-warn'}">${info.title ? ICON.check : ICON.warn}${info.title ? `Title: ${esc(info.title)}` : 'No title in the file; the model will read it from the text'}</li>
          </ul>` : ''}
        ${st.kind === 'field' ? `
          <div style="display:flex;flex-direction:column;gap:6px">
            <label for="mk-topic" class="mk-label">Field</label>
            <div class="mk-field-group"><input id="mk-topic" type="text" maxlength="200" placeholder="Behavioral economics" value="${esc(st.field)}" autocomplete="off"></div>
          </div>
          <div class="mk-group">
            <div class="mk-row"><label class="mk-row-k" for="mk-focus">Focus<small>Optional; what to emphasize</small></label><span class="mk-field-group" style="width:60%"><input id="mk-focus" type="text" maxlength="300" placeholder="Core theories, policy applications…" value="${esc(st.focus)}" autocomplete="off"></span></div>
            <div class="mk-row"><span class="mk-row-k">Map<small>${{ auto: 'The model chooses', history: 'Landmarks placed by year', concepts: 'From foundations to advanced, no dates' }[st.axis]}</small></span>${segHtml('axis', [['auto', 'Auto'], ['history', 'Timeline'], ['concepts', 'Concepts']], st.axis)}</div>
            ${st.axis === 'history' ? `<div class="mk-row"><span class="mk-row-k">Years<small id="mk-years-why">Optional; the span the timeline covers</small></span>
              <span style="display:flex;align-items:center;gap:6px"><span class="mk-field-group" style="width:76px"><input id="mk-from" type="text" inputmode="numeric" maxlength="5" placeholder="1950" aria-label="Timeline from year" value="${esc(st.from)}"></span><span class="mk-muted">to</span><span class="mk-field-group" style="width:76px"><input id="mk-to" type="text" inputmode="numeric" maxlength="5" placeholder="2020" aria-label="Timeline to year" value="${esc(st.to)}"></span></span></div>` : ''}
          </div>
          <p class="mk-note">The model drafts the map from what it knows. A second pass then checks every landmark, reading and person against authoritative sources (library and journal databases, and the provider’s web search) and removes what it cannot confirm.</p>` : ''}`;
      s.foot.innerHTML = `<button type="button" class="mk-btn quiet" id="mk-cancel">Cancel</button><button type="button" class="mk-btn primary" id="mk-next" disabled>Review</button>`;
      const next = s.foot.querySelector('#mk-next');
      const sync = () => {
        if (st.kind === 'file') { next.disabled = !info; return; }
        const sc = scopeOf(st);
        next.disabled = !sc.field || sc.years === 'bad';
        const why = s.body.querySelector('#mk-years-why');
        if (why) { why.textContent = sc.years === 'bad' ? 'Two years, the first earlier' : 'Optional; the span the timeline covers'; why.classList.toggle('is-alert', sc.years === 'bad'); }
      };
      for (const [sel, k] of [['#mk-topic', 'field'], ['#mk-focus', 'focus'], ['#mk-from', 'from'], ['#mk-to', 'to']]) {
        const el = s.body.querySelector(sel);
        if (!el) continue;
        el.addEventListener('input', () => { st[k] = el.value; sync(); });
        el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !next.disabled) next.click(); });
      }
      sync();
      if (st.kind === 'field') s.body.querySelector('#mk-topic').focus();

      wireSegs(s.body, (name, v) => { st[name] = v; paint(); }); // kind (book or field) and axis (map shape)
      const choose = s.body.querySelector('#mk-choose');
      if (choose) choose.addEventListener('click', async () => load(await desk.chooseSource()));
      const replace = s.body.querySelector('#mk-replace');
      if (replace) replace.addEventListener('click', async () => { const p = await desk.chooseSource(); if (p) load(p); });
      const drop = s.body.querySelector('#mk-drop');
      if (drop) {
        drop.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.add('is-over'); });
        drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
        drop.addEventListener('drop', (e) => {
          e.preventDefault(); e.stopPropagation();
          const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (f) load(desk.pathForFile(f));
        });
      }
      s.foot.querySelector('#mk-cancel').addEventListener('click', closeSheet);
      next.addEventListener('click', () => (st.kind === 'field' ? openDomainReview(scopeOf(st)) : openReview(st.info)));
    }
    paint();
    if (presetPath) load(presetPath);
  }

  // ---------------------------------------------------------------- review

  function openReview(info) {
    const firstUsable = usableModels()[0];
    const st = {
      on: new Set(info.sections.filter((x) => x.body).map((x) => x.file)),
      model: (modelById(S.prefs.model) && modelById(S.prefs.model).status === 'ok') ? S.prefs.model : firstUsable && firstUsable.id,
      language: S.prefs.content_language || S.systemLanguage, audience: S.prefs.audience, scale: S.prefs.scale,
    };
    const s = openSheet({ title: 'Review', left: { back: ['Source', () => openSource(info.source)] }, wide: true });
    const title = info.title || info.fileName.replace(/\.(epub|pdf)$/i, '');
    // PDF metadata often holds a login name ("ongardie") instead of the author; the model reads the
    // real author from the text, so a single token without spaces is not shown.
    const author = info.author && (/\s/.test(info.author.trim()) || /[^\x00-\x7F]/.test(info.author)) ? info.author.trim() : '';
    const sizeK = (w) => (w < 1000 ? `${w} words` : `${(w / 1000).toFixed(1)}k words`);

    function estimate() {
      const words = info.sections.filter((x) => st.on.has(x.file)).reduce((a, x) => a + x.words, 0);
      const m = modelById(st.model);
      const c = m ? m.usdPerWord * words : 0;
      return { words, lo: c * 0.85, hi: c * 1.2, minutes: Math.max(1, Math.round((3.2 * words) / 40704)) };
    }
    function paintSide() {
      const e = estimate();
      const cap = Number(S.prefs.max_cost_usd) || 1;
      const m = modelById(st.model);
      const mid = (e.lo + e.hi) / 2;
      s.body.querySelector('#mk-est').innerHTML = `
        <div class="mk-group">
          <div class="mk-row"><span>Estimated cost</span><span class="mk-num" style="font-weight:600" title="${money(e.lo)}–${Number(e.hi).toFixed(2)}">${mid < 0.1 ? '< $0.10' : `≈ ${money(mid)}`}</span></div>
          <div class="mk-row"><span>Time</span><span class="mk-num">about ${e.minutes} min</span></div>
          <div class="mk-row"><span>Spending limit</span><span class="mk-num">${money(cap)}</span></div>
        </div>
        <p class="${e.hi > cap ? 'mk-note is-alert' : 'mk-note'}">${e.hi > cap
    ? `The estimate may pass your ${money(cap)} limit; Tabula would stop there and keep the finished steps. <button type="button" class="mk-link" id="mk-limit">Change the limit</button>`
    : `Paid to ${esc(m ? m.providerName : 'the provider')} with your key. If the cost would pass your limit, Tabula stops and keeps the finished steps.`}</p>`;
      const lim = s.body.querySelector('#mk-limit');
      if (lim) lim.addEventListener('click', () => openSettings('spend'));
      s.body.querySelector('#mk-count').textContent = `${st.on.size} of ${info.sections.length} included`;
      s.foot.querySelector('#mk-start').disabled = !st.on.size || !st.model;
    }

    s.body.innerHTML = `
      <div class="mk-col">
        <div>
          <h1 class="mk-h1">${esc(title)}</h1>
          <div class="mk-sub">${esc(author || info.fileName)}</div>
        </div>
        <div class="mk-label">Sections <span id="mk-count"></span></div>
        <div class="mk-group">
          ${info.sections.map((x) => {
    const m = /^((?:Ch|Sec)\.\s*\S+|Part\s+\S+)\s+(.*)$/.exec(x.title);
    const lbl = m ? m[1] : '';
    const ttl = m ? m[2] : x.title;
    return `<label class="mk-sec-row ${st.on.has(x.file) ? '' : 'is-off'}">
              <input type="checkbox" data-file="${esc(x.file)}" ${st.on.has(x.file) ? 'checked' : ''}>
              <span class="ttl">${lbl ? `<span class="lbl">${esc(lbl)}</span>` : ''}${esc(ttl)}${x.body ? '' : '<span class="tag">front or back matter</span>'}</span>
              <span class="meta">${x.source_ref ? `${esc(x.source_ref)} · ` : ''}${sizeK(x.words)}</span></label>`;
  }).join('')}
        </div>
        <p class="mk-note">Untick anything outside the argument, such as acknowledgments or an index.</p>
      </div>
      <div class="mk-col">
        <div class="mk-group">
          <div class="mk-row"><span>Model</span><span id="mk-model"></span></div>
          <div class="mk-row"><span>Language</span><span id="mk-glang"></span></div>
          <div class="mk-row"><span>Level</span>${segHtml('audience', [['intro', 'Introductory'], ['advanced', 'Advanced']], st.audience)}</div>
          <div class="mk-row"><span>Map size</span>${segHtml('scale', [['concise', 'Concise'], ['full', 'Full']], st.scale)}</div>
        </div>
        <p class="mk-note">Changes apply to this atlas only. <button type="button" class="mk-link" id="mk-keys">Models &amp; keys</button></p>
        <div id="mk-est" class="mk-col"></div>
      </div>`;
    s.foot.innerHTML = '<button type="button" class="mk-btn" id="mk-cancel">Cancel</button><button type="button" class="mk-btn primary" id="mk-start">Make Atlas</button>';

    s.body.querySelectorAll('input[data-file]').forEach((cb) => cb.addEventListener('change', () => {
      if (cb.checked) st.on.add(cb.dataset.file); else st.on.delete(cb.dataset.file);
      cb.closest('.mk-sec-row').classList.toggle('is-off', !cb.checked);
      paintSide();
    }));
    wireSegs(s.body, (name, val) => { st[name] = val; setSeg(s.body, name, val); });
    modelPicker(s.body.querySelector('#mk-model'), st.model, (v) => { st.model = v; paintSide(); }, { width: 360 });
    languagePicker(s.body.querySelector('#mk-glang'), st.language, info.language && LANGS.find((l) => l.code === info.language.split('-')[0]) ? info.language.split('-')[0] : null, (v) => { st.language = v; });
    s.body.querySelector('#mk-keys').addEventListener('click', () => openSettings('keys'));
    s.foot.querySelector('#mk-cancel').addEventListener('click', closeSheet);
    s.foot.querySelector('#mk-start').addEventListener('click', async () => {
      const e = estimate();
      const exclude = info.sections.filter((x) => x.body && !st.on.has(x.file)).map((x) => x.file);
      const include = info.sections.filter((x) => !x.body && st.on.has(x.file)).map((x) => x.file);
      const id = await desk.start({
        draftId: info.draftId, source: info.source, fileName: info.fileName, title, author,
        model: st.model, prefs: { content_language: st.language, audience: st.audience, scale: st.scale },
        exclude, include, estimate: `${money(e.lo)}–${Number(e.hi).toFixed(2)}`,
      });
      closeSheet();
      await refresh();
      L.selectJob(id);
    });
    paintSide();
  }

  // ---------------------------------------------------------------- domain review

  function openDomainReview(scope) {
    const firstUsable = usableModels()[0];
    const st = {
      model: (modelById(S.prefs.model) && modelById(S.prefs.model).status === 'ok') ? S.prefs.model : firstUsable && firstUsable.id,
      // "Same as the book" has no book here; it falls back to the system language.
      language: S.prefs.content_language && S.prefs.content_language !== 'source' ? S.prefs.content_language : S.systemLanguage,
      audience: S.prefs.audience, scale: S.prefs.scale, figures: S.prefs.figures,
      readings: S.prefs.readings || 'yes', reading_kinds: [...(S.prefs.reading_kinds || READING_KINDS.map(([k]) => k))], reading_years: null,
    };
    const s = openSheet({ title: 'Review', left: { back: ['Source', () => openSource(null, scope)] }, wide: true });

    function estimate() {
      const m = modelById(st.model);
      if (!m) return { lo: 0, hi: 0, searches: 0, minutes: 0 };
      const size = st.scale === 'full' ? 1.5 : 1;
      const searches = Math.round(DOMAIN_SEARCHES * size);
      const c = DOMAIN_TOKENS_USD_PER_INPUT_DOLLAR * m.input * size + searches * (SEARCH_USD[m.provider] || 0.01);
      return { lo: c * 0.75, hi: c * 1.35, searches, minutes: Math.round(8 * size) };
    }
    function paintSide() {
      const e = estimate();
      const cap = Number(S.prefs.max_cost_usd) || 1;
      const m = modelById(st.model);
      const mid = (e.lo + e.hi) / 2;
      s.body.querySelector('#mk-est').innerHTML = `
        <div class="mk-group">
          <div class="mk-row"><span>Estimated cost</span><span class="mk-num" style="font-weight:600" title="${money(e.lo)}–${Number(e.hi).toFixed(2)}">≈ ${money(mid)}</span></div>
          <div class="mk-row"><span>Time</span><span class="mk-num">about ${e.minutes} min</span></div>
          <div class="mk-row"><span>Spending limit</span><span class="mk-num">${money(cap)}</span></div>
        </div>
        <p class="${e.hi > cap ? 'mk-note is-alert' : 'mk-note'}">${e.hi > cap
    ? `The estimate may pass your ${money(cap)} limit; Tabula would stop there and keep the finished steps. <button type="button" class="mk-link" id="mk-limit">Change the limit</button>`
    : `Paid to ${esc(m ? m.providerName : 'the provider')} with your key, including about ${e.searches} web searches. If the cost would pass your limit, Tabula stops and keeps the finished steps.`}</p>`;
      const lim = s.body.querySelector('#mk-limit');
      if (lim) lim.addEventListener('click', () => openSettings('spend'));
      s.foot.querySelector('#mk-start').disabled = !st.model || st.reading_years === 'bad';
    }

    const years = scope.axis === 'concepts' ? 'Map of concepts' : scope.axis === 'history'
      ? (scope.years ? `Timeline, ${scope.years[0]}–${scope.years[1]}` : 'Timeline') : 'Timeline or map of concepts, chosen by the model';
    s.body.innerHTML = `
      <div class="mk-col">
        <div>
          <h1 class="mk-h1">${esc(scope.field)}</h1>
          <div class="mk-sub">${esc(scope.focus || 'Core ideas and how they lead to one another')} · ${esc(years)}</div>
        </div>
        <div class="mk-label">How it is made</div>
        <ol class="mk-group mk-steps">
          <li><span class="mk-step-n">1</span><span class="mk-row-k">Draft<small>The model lays out eras, regions, landmark ideas, canonical readings and the people behind them, from what it knows.</small></span></li>
          <li><span class="mk-step-n">2</span><span class="mk-row-k">Write<small>Guides for each landmark at your reading level.</small></span></li>
          <li><span class="mk-step-n">3</span><span class="mk-row-k">Fact-check<small>Every reading and person is looked up in library, journal and Wikidata records; every landmark, reading and person is checked with web search against authoritative sources.</small></span></li>
          <li><span class="mk-step-n">4</span><span class="mk-row-k">Correct<small>Errors are fixed, anything that cannot be confirmed is removed, and a reading keeps a link only after Tabula opens the page and finds the work.</small></span></li>
        </ol>
        <p class="mk-note">Readings follow the authority policy: primary works, academic reviews and research institutions, and vetted science publications; no Wikipedia or content farms.</p>
      </div>
      <div class="mk-col">
        <div class="mk-group">
          <div class="mk-row"><span>Model</span><span id="mk-model"></span></div>
          <div class="mk-row"><span>Language</span><span id="mk-glang"></span></div>
          <div class="mk-row"><span>Level</span>${segHtml('audience', [['intro', 'Introductory'], ['advanced', 'Advanced']], st.audience)}</div>
          <div class="mk-row"><span>Map size</span>${segHtml('scale', [['concise', 'Concise'], ['full', 'Full']], st.scale)}</div>
        </div>
        <div class="mk-group">${readingChoiceRows(st, { years: true })}</div>
        <p class="mk-note">Changes apply to this atlas only. <button type="button" class="mk-link" id="mk-keys">Models &amp; keys</button></p>
        <div id="mk-est" class="mk-col"></div>
      </div>`;
    s.foot.innerHTML = '<button type="button" class="mk-btn" id="mk-cancel">Cancel</button><button type="button" class="mk-btn primary" id="mk-start">Make Atlas</button>';

    wireSegs(s.body, (name, val) => {
      st[name] = val; setSeg(s.body, name, val);
      if (name === 'readings') showReadingRows(s.body, val === 'yes');
      paintSide();
    });
    wireReadingChoices(s.body, st, (patch) => { Object.assign(st, patch); paintSide(); });
    modelPicker(s.body.querySelector('#mk-model'), st.model, (v) => { st.model = v; paintSide(); }, { width: 360 });
    languagePicker(s.body.querySelector('#mk-glang'), st.language, null, (v) => { st.language = v; }, { noSource: true });
    s.body.querySelector('#mk-keys').addEventListener('click', () => openSettings('keys'));
    s.foot.querySelector('#mk-cancel').addEventListener('click', closeSheet);
    s.foot.querySelector('#mk-start').addEventListener('click', async () => {
      const e = estimate();
      const id = await desk.start({
        kind: 'domain', scope: { ...scope, reading_years: st.readings === 'yes' ? st.reading_years : null }, title: scope.field, model: st.model,
        prefs: { content_language: st.language, audience: st.audience, scale: st.scale, readings: st.readings, reading_kinds: st.reading_kinds },
        estimate: `${money(e.lo)}–${Number(e.hi).toFixed(2)}`,
      });
      closeSheet();
      await refresh();
      L.selectJob(id);
    });
    paintSide();
  }

  // ---------------------------------------------------------------- settings

  async function openSettings(tab = 'keys') {
    await refresh();
    const st = { tab, editing: '', message: '', messageCls: 'mk-note', busy: false };
    const s = openSheet({ title: 'Settings' });

    function providerRow(prov) {
      const status = prov.status === 'ok' ? `<small style="display:flex;align-items:center;gap:6px"><span class="mk-dot ok"></span>Connected${prov.tail ? ` · ••••${esc(prov.tail)}` : ''}</small>`
        : prov.status === 'bad' ? '<small class="is-alert" style="display:flex;align-items:center;gap:6px"><span class="mk-dot bad"></span>Key not accepted</small>'
          : '<small style="display:flex;align-items:center;gap:6px"><span class="mk-dot none"></span>No key</small>';
      const editing = st.editing === prov.id;
      const acts = editing ? '<button type="button" class="mk-btn quiet" data-edit="">Cancel</button>'
        : prov.status === 'none' ? `<button type="button" class="mk-btn" data-edit="${prov.id}">Add Key…</button>`
          : `<button type="button" class="mk-btn" data-edit="${prov.id}">Replace…</button><button type="button" class="mk-btn quiet" data-remove="${prov.id}">Remove</button>`;
      const edit = editing ? `
        <div style="flex-basis:100%;display:flex;flex-direction:column;gap:6px;padding-top:4px">
          <div class="mk-field-group"><input id="mk-key" type="password" placeholder="Paste ${esc(prov.name)} API key" aria-label="${esc(prov.name)} API key" autocomplete="off" spellcheck="false"><button type="button" id="mk-save-key" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Checking…' : 'Verify &amp; Save'}</button></div>
          <p class="${st.messageCls}">${st.message ? esc(st.message) : `<a class="mk-link" href="${esc(prov.console)}" target="_blank" rel="noopener noreferrer">Get a ${esc(prov.name)} key</a>`}</p>
        </div>` : '';
      return `<div class="mk-row ${editing ? 'is-wrap' : ''}"><span class="mk-row-k">${esc(prov.name)}${status}</span><span class="mk-row-acts">${acts}</span>${edit}</div>`;
    }

    function paint() {
      const p = S.prefs;
      let html = segHtml('tab', [['keys', 'Models & Keys'], ['reading', 'Reading'], ['spend', 'Spending']], st.tab, true);
      if (st.tab === 'keys') {
        html += `
          <div class="mk-group">
            <div class="mk-row"><span class="mk-row-k">Default model<small>Each atlas can switch on its review step</small></span><span id="mk-def"></span></div>
          </div>
          <div class="mk-label">Providers</div>
          <div class="mk-group">${S.providers.map(providerRow).join('')}</div>
          <p class="mk-note">Keys are encrypted with this computer’s keychain and sent only to their own provider. Book text goes only to the provider of the model in use.</p>`;
      } else if (st.tab === 'reading') {
        html += `<div class="mk-group">${readingRows(p)}</div>
          <div class="mk-label">Fields of knowledge</div>
          <div class="mk-group">${readingChoiceRows({ readings: p.readings || 'yes', reading_kinds: [...(p.reading_kinds || READING_KINDS.map(([k]) => k))] })}</div>
          <p class="mk-note">Applies to new atlases, here and in the Tabula skill. Existing atlases keep the language and level they were made with.</p>`;
      } else {
        html += `<div class="mk-group">
            <div class="mk-row"><span class="mk-row-k">Limit per atlas<small>Tabula stops before passing it</small></span><span class="mk-stepper"><button type="button" aria-label="Lower the limit" id="mk-cap-down">−</button><span>${money(p.max_cost_usd)}</span><button type="button" aria-label="Raise the limit" id="mk-cap-up">+</button></span></div>
          </div>
          <p class="mk-note">Tabula checks the estimate before it starts and stops once spending reaches the limit, keeping the finished steps. The figures are Tabula’s own count; your provider’s bill is authoritative.</p>`;
      }
      s.body.innerHTML = html;
      s.foot.innerHTML = '<p class="mk-note">Changes save automatically.</p><button type="button" class="mk-btn primary" id="mk-done">Done</button>';
      s.foot.querySelector('#mk-done').addEventListener('click', closeSheet);

      wireSegs(s.body, async (name, val) => {
        if (name === 'tab') { st.tab = val; st.editing = ''; paint(); return; }
        setSeg(s.body, name, val);
        if (name === 'readings') showReadingRows(s.body, val === 'yes');
        S.prefs = await desk.savePrefs({ [name]: val });
      });
      if (st.tab === 'reading') {
        const rs = { readings: S.prefs.readings || 'yes', reading_kinds: [...(S.prefs.reading_kinds || READING_KINDS.map(([k]) => k))] };
        wireReadingChoices(s.body, rs, async (patch) => { S.prefs = await desk.savePrefs(patch); });
      }
      const def = s.body.querySelector('#mk-def');
      if (def) modelPicker(def, S.prefs.model, async (v) => { S.prefs = await desk.savePrefs({ model: v }); }, { width: 360 });
      const lang = s.body.querySelector('#mk-lang');
      if (lang) {
        const why = s.body.querySelector('#mk-lang-why');
        why.textContent = langWhy(S.prefs.content_language);
        languagePicker(lang, S.prefs.content_language, null, async (v) => { why.textContent = langWhy(v); S.prefs = await desk.savePrefs({ content_language: v }); });
      }
      s.body.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => { st.editing = b.dataset.edit; st.message = ''; paint(); }));
      s.body.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', async () => { await desk.removeKey(b.dataset.remove); await refresh(); paint(); }));
      const save = s.body.querySelector('#mk-save-key');
      if (save) {
        const input = s.body.querySelector('#mk-key');
        const go = async () => {
          st.busy = true; paint();
          const r = await desk.setKey(st.editing, input.value);
          await refresh();
          st.busy = false;
          if (r.ok) { st.editing = ''; st.message = ''; } else { st.message = r.message; st.messageCls = 'mk-note is-alert'; }
          paint();
        };
        save.addEventListener('click', go);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
        input.focus();
      }
      const step = async (d) => { S.prefs = await desk.savePrefs({ max_cost_usd: Math.max(0.25, Math.round((Number(S.prefs.max_cost_usd) + d) * 100) / 100) }); paint(); };
      const down = s.body.querySelector('#mk-cap-down');
      if (down) { down.addEventListener('click', () => step(-0.25)); s.body.querySelector('#mk-cap-up').addEventListener('click', () => step(0.25)); }
    }
    paint();
  }


  // ---------------------------------------------------------------- wiring

  window.TabulaMake = {
    renderJobRow,
    renderJobInspector,
    isNew: (id) => newIds.has(id),
    open: openMake,
    openSettings,
    openSourcePath: (p) => openSource(p),
    openWithFile: async (file) => {
      await refresh();
      const p = desk.pathForFile(file);
      if (!S.prefs._saved || !usableModels().length) openSetup(); else openSource(p);
    },
  };

  const makeBtn = document.getElementById('btn-make-atlas');
  makeBtn.classList.remove('hidden');
  makeBtn.addEventListener('click', openMake);
  const settingsBtn = document.getElementById('btn-settings');
  settingsBtn.classList.remove('hidden');
  settingsBtn.addEventListener('click', () => openSettings('keys'));
  desk.onJobs(handleJobs);
  refresh().then(() => L.render());
})();
