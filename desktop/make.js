// Make Atlas in the desktop app: BYOK keys (encrypted with the OS keychain via safeStorage), the
// model catalog, reading preferences, and generation jobs that run the shared pipeline
// (harness/lib/pipeline.mjs) in the main process. AGENTS.md Invariant #7: API keys only, sent only
// to their own provider.
const { app, ipcMain, safeStorage, dialog } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const PIPELINE = path.join(__dirname, '..', 'harness', 'lib', 'pipeline.mjs');
const MOCK = process.env.TABULA_MAKE_MOCK === '1'; // plumbing tests: no keys, no model calls

const PROVIDERS = {
  openai: { name: 'OpenAI', console: 'https://platform.openai.com/api-keys' },
  anthropic: { name: 'Anthropic', console: 'https://platform.claude.com/settings/keys' },
  google: { name: 'Google', console: 'https://aistudio.google.com/apikey' },
};

// USD per 1M input tokens; output is 5x on every model listed. Per-book cost scales from the measured
// GPT-6.1 Terra run (Zero to One: $0.33 for 40,704 body words at $1 input). `recommended`: has passed
// the harness benchmark (docs/HARNESS-EXPERIMENTS.md); `featured`: offered on the setup screen while
// it waits for that benchmark.
const CATALOG = [
  { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', provider: 'openai', input: 1, recommended: true },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', provider: 'anthropic', input: 2, featured: true },
  { id: 'gemini-4-neon', name: 'Gemini 4 Neon', provider: 'google', input: 3, featured: true },
  { id: 'gpt-6-astra', name: 'GPT-6 Astra', provider: 'openai', input: 10 },
  { id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol', provider: 'openai', input: 2 },
  { id: 'gpt-6-luna', name: 'GPT-6 Luna', provider: 'openai', input: 0.1 },
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', provider: 'anthropic', input: 8 },
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', provider: 'anthropic', input: 4 },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', provider: 'anthropic', input: 0.1 },
];
const USD_PER_WORD_PER_INPUT_DOLLAR = 0.33 / 40704;

let pipelineMod = null;
const pipeline = async () => (pipelineMod ||= await import(pathToFileURL(PIPELINE).href));

const userFile = (name) => path.join(app.getPath('userData'), name);
const makeDir = () => path.join(app.getPath('userData'), 'make');
// Shared with the Tabula skill. TABULA_PREFS_FILE isolates tests from the real file.
const prefsFile = () => process.env.TABULA_PREFS_FILE || path.join(app.getPath('documents'), 'Tabula', 'preferences.json');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf-8')); } catch (_) { return fallback; }
}
function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(`${file}.tmp`, file);
}
const slug = (s, fb = 'atlas') => (String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || fb);

// ---------------------------------------------------------------- preferences

const LANG_CODES = ['en', 'zh-Hant', 'zh-Hans', 'ja', 'ko', 'es', 'fr', 'de', 'ar', 'cs', 'nl', 'he', 'hi', 'id', 'it', 'ms', 'pl', 'pt', 'ru', 'sv', 'th', 'tr', 'uk', 'vi'];

function systemLanguage() {
  const tags = (app.getPreferredSystemLanguages && app.getPreferredSystemLanguages()) || [app.getLocale()];
  for (const raw of tags) {
    const t = String(raw || '');
    if (/^zh-(Hant|TW|HK|MO)/i.test(t)) return 'zh-Hant';
    if (/^zh/i.test(t)) return 'zh-Hans';
    const base = t.split('-')[0];
    if (LANG_CODES.includes(base)) return base;
  }
  return 'en';
}

// Domain atlases recommend readings of these kinds (the schema's `readings[].kind`).
const READING_KINDS = ['book', 'paper', 'article', 'essay', 'report'];

function readPrefs() {
  const stored = readJson(prefsFile(), null);
  const defaults = { content_language: systemLanguage(), audience: 'intro', scale: 'concise', figures: 'auto', readings: 'yes', reading_kinds: [...READING_KINDS], model: 'gpt-6.1-terra', max_cost_usd: 1 };
  return { ...defaults, ...(stored || {}), _saved: Boolean(stored) };
}

function savePrefs(patch) {
  const { _saved, ...current } = readPrefs();
  const allowed = ['content_language', 'audience', 'scale', 'figures', 'readings', 'reading_kinds', 'model', 'max_cost_usd'];
  const next = { ...current };
  for (const k of allowed) if (k in patch) next[k] = patch[k];
  // At least one kind; only known kinds.
  next.reading_kinds = [...new Set((next.reading_kinds || []).filter((k) => READING_KINDS.includes(k)))];
  if (!next.reading_kinds.length) next.reading_kinds = [...READING_KINDS];
  writeJsonAtomic(prefsFile(), next);
  return readPrefs();
}

// ---------------------------------------------------------------- keys

const keysFile = () => userFile('keys.json');
const readKeys = () => readJson(keysFile(), {});

function keyFor(provider) {
  const rec = readKeys()[provider];
  if (!rec || !rec.enc) return null;
  try { return safeStorage.decryptString(Buffer.from(rec.enc, 'base64')); } catch (_) { return null; }
}

/** Check a key by listing the provider's models: free, and it tells us what the key can reach. */
async function listProviderModels(provider, key) {
  if (provider === 'openai') {
    const { default: OpenAI } = await import('openai');
    const ids = [];
    for await (const m of new OpenAI({ apiKey: key, maxRetries: 1 }).models.list()) ids.push(m.id);
    return ids;
  }
  if (provider === 'anthropic') {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const ids = [];
    for await (const m of new Anthropic({ apiKey: key, maxRetries: 1 }).models.list()) ids.push(m.id);
    return ids;
  }
  if (provider === 'google') {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
    if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; throw e; }
    const body = await res.json();
    return (body.models || []).map((m) => String(m.name || '').replace(/^models\//, ''));
  }
  throw new Error(`Unknown provider ${provider}`);
}

async function setKey(provider, key) {
  if (!PROVIDERS[provider]) throw new Error('Unknown provider');
  const trimmed = String(key || '').trim();
  if (!trimmed) return { ok: false, message: 'Paste a key first.' };
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, message: 'This computer’s keychain is not available, so the key cannot be stored securely.' };
  let models;
  try {
    models = await listProviderModels(provider, trimmed);
  } catch (err) {
    const status = err.status || err.statusCode;
    const message = status === 401 || status === 403 || status === 400
      ? `${PROVIDERS[provider].name} did not accept this key.`
      : `Could not reach ${PROVIDERS[provider].name}. Check the connection and try again.`;
    return { ok: false, message };
  }
  const all = readKeys();
  all[provider] = { enc: safeStorage.encryptString(trimmed).toString('base64'), tail: trimmed.slice(-4), status: 'ok', checkedAt: Date.now(), models };
  writeJsonAtomic(keysFile(), all);
  return { ok: true };
}

function removeKey(provider) {
  const all = readKeys();
  delete all[provider];
  writeJsonAtomic(keysFile(), all);
  return true;
}

function markKey(provider, status) {
  const all = readKeys();
  if (all[provider]) { all[provider].status = status; writeJsonAtomic(keysFile(), all); }
}

function providerState() {
  const keys = readKeys();
  return Object.entries(PROVIDERS).map(([id, p]) => {
    const k = keys[id];
    return { id, name: p.name, console: p.console, status: MOCK ? 'ok' : k ? k.status : 'none', tail: k ? k.tail : '' };
  });
}

/** The model list the pickers show: catalog models whose provider key works (or mock), plus why not. */
function catalogState() {
  const keys = readKeys();
  return CATALOG.map((m) => {
    const k = keys[m.provider];
    const reachable = MOCK || (k && k.status === 'ok' && (!k.models || !k.models.length || k.models.includes(m.id)));
    const status = MOCK ? 'ok' : !k ? 'none' : k.status !== 'ok' ? 'bad' : reachable ? 'ok' : 'unavailable';
    return { ...m, providerName: PROVIDERS[m.provider].name, status, usdPerWord: m.input * USD_PER_WORD_PER_INPUT_DOLLAR };
  });
}

// ---------------------------------------------------------------- jobs

const jobsFile = () => path.join(makeDir(), 'jobs.json');
let jobs = [];
const controllers = new Map();
let notify = () => {};

function loadJobs() {
  jobs = readJson(jobsFile(), []).filter((j) => j && j.id);
  for (const j of jobs) {
    if (j.status === 'running' || j.status === 'queued') {
      j.status = 'paused';
      j.error = { kind: 'interrupted', message: 'Tabula was closed while this atlas was being made.' };
    }
  }
  saveJobs();
}
function saveJobs() { writeJsonAtomic(jobsFile(), jobs); }
const publicJobs = () => jobs.map(({ exclude, include, ...j }) => j);
function update(job, patch) {
  Object.assign(job, patch);
  saveJobs();
  notify(publicJobs());
}

function uniqueAtlasId(base, archiveDir) {
  let id = base;
  for (let n = 2; fs.existsSync(path.join(archiveDir, `${id}.atlas.json`)); n++) id = `${base}-${n}`;
  return id;
}

async function inspect(source) {
  const draftId = `${slug(path.basename(source, path.extname(source)), 'book')}-${Date.now().toString(36)}`;
  const workDir = path.join(makeDir(), 'runs', draftId);
  const { inspectSource } = await pipeline();
  const info = await inspectSource({ source, workDir });
  return { draftId, source, fileName: path.basename(source), ...info };
}

async function run(job, getArchiveDir) {
  const { makeAtlas, makeDomainAtlas } = await pipeline();
  const domain = job.kind === 'domain';
  const controller = new AbortController();
  controllers.set(job.id, controller);
  const model = job.model;
  const provider = (CATALOG.find((m) => m.id === model) || {}).provider || (model.startsWith('gpt-') ? 'openai' : model.startsWith('gemini-') ? 'google' : 'anthropic');
  update(job, { status: 'running', error: null, stage: domain ? 'draft' : 'extract', done: 0, total: 1 });
  try {
    const prefs = readPrefs();
    const common = {
      id: job.atlasId, workDir: path.join(makeDir(), 'runs', job.draftId),
      cacheDir: path.join(makeDir(), 'cache'),
      prefs: { ...prefs, ...job.prefs },
      keys: { [provider]: keyFor(provider) },
      mock: MOCK, mockDelayMs: MOCK ? Number(process.env.TABULA_MAKE_MOCK_DELAY || 0) : 0,
      maxCostUsd: job.maxCostUsd,
      signal: controller.signal,
      onProgress: (p) => {
        job.stage = p.stage; job.done = p.done; job.total = p.total; job.spent = p.spent;
        notify(publicJobs());
      },
    };
    const { atlas, valid, validateOut, metrics } = domain
      ? await makeDomainAtlas({ ...common, scope: job.scope, models: { draft: model, write: model, check: model } })
      : await makeAtlas({ ...common, source: job.source, models: { read: model, design: model, write: model }, exclude: job.exclude || [], include: job.include || [] });
    if (!valid) throw Object.assign(new Error(validateOut.split('\n')[0] || 'The atlas did not pass validation.'), { kind: 'invalid' });
    const archiveDir = getArchiveDir();
    const file = path.join(archiveDir, `${job.atlasId}.atlas.json`);
    writeJsonAtomic(file, atlas);
    const factcheck = metrics.factcheck ? { corrected: metrics.factcheck.corrected.length, removed: metrics.factcheck.removed.length, urls: metrics.factcheck.urls_added } : null;
    update(job, { status: 'done', stage: 'check', spent: metrics.cost_usd, seconds: metrics.wall_seconds, result: metrics.result, factcheck, finishedAt: Date.now() });
  } catch (err) {
    const kind = err.kind || 'error';
    if (kind === 'auth') markKey(provider, 'bad');
    const paused = ['auth', 'quota', 'budget', 'aborted', 'interrupted'].includes(kind);
    update(job, { status: paused ? 'paused' : 'failed', error: { kind, message: String(err.message || err).slice(0, 400), provider } });
  } finally {
    controllers.delete(job.id);
  }
}

function startJob(opts, getArchiveDir) {
  const archiveDir = getArchiveDir();
  const prefs = readPrefs();
  const domain = opts.kind === 'domain';
  const atlasId = uniqueAtlasId(slug(opts.title || opts.fileName), archiveDir);
  const cat = CATALOG.find((m) => m.id === opts.model);
  let scope = null;
  if (domain) {
    const field = String(opts.scope?.field || '').trim().slice(0, 200);
    if (!field) throw new Error('Name a field to map.');
    const years = Array.isArray(opts.scope.years) && opts.scope.years.length === 2 && opts.scope.years.every(Number.isInteger) && opts.scope.years[0] < opts.scope.years[1] ? opts.scope.years : null;
    const ry = opts.scope.reading_years;
    const readingYears = Array.isArray(ry) && ry.length === 2 && ry.every(Number.isInteger) && ry[0] <= ry[1] ? ry : null;
    const axis = ['history', 'concepts'].includes(opts.scope.axis) ? opts.scope.axis : 'auto';
    scope = { field, focus: String(opts.scope.focus || '').trim().slice(0, 300), axis, years: axis === 'concepts' ? null : years, reading_years: readingYears };
  }
  const job = {
    id: `job-${Date.now().toString(36)}`, kind: domain ? 'domain' : 'source', scope,
    draftId: domain ? `${slug(scope.field, 'field')}-${Date.now().toString(36)}` : opts.draftId, source: domain ? null : opts.source, atlasId,
    title: opts.title || opts.fileName, author: opts.author || '', model: opts.model,
    modelName: cat ? cat.name : opts.model, prefs: opts.prefs || {}, exclude: opts.exclude || [], include: opts.include || [],
    estimate: opts.estimate || null, maxCostUsd: Number(prefs.max_cost_usd) || null,
    status: 'queued', stage: domain ? 'draft' : 'extract', done: 0, total: 1, spent: 0, startedAt: Date.now(),
  };
  jobs.unshift(job);
  update(job, {});
  run(job, getArchiveDir);
  return job.id;
}

// ---------------------------------------------------------------- IPC

function register({ getArchiveDir, getWindow }) {
  fs.mkdirSync(makeDir(), { recursive: true });
  loadJobs();
  notify = (list) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('tabula:make-jobs', list);
  };

  ipcMain.handle('tabula:make-state', () => ({
    mock: MOCK, prefs: readPrefs(), systemLanguage: systemLanguage(),
    providers: providerState(), catalog: catalogState(), jobs: publicJobs(),
  }));
  ipcMain.handle('tabula:make-save-prefs', (_e, patch) => savePrefs(patch || {}));
  ipcMain.handle('tabula:make-set-key', (_e, provider, key) => setKey(provider, key));
  ipcMain.handle('tabula:make-remove-key', (_e, provider) => removeKey(provider));
  ipcMain.handle('tabula:make-choose-source', async () => {
    const r = await dialog.showOpenDialog(getWindow(), {
      title: 'Choose a book or paper', properties: ['openFile'],
      filters: [{ name: 'Books and papers', extensions: ['epub', 'pdf'] }],
    });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('tabula:make-inspect', async (_e, source) => {
    if (!/\.(epub|pdf)$/i.test(String(source || '')) || !fs.existsSync(source)) throw new Error('Choose an EPUB or PDF file.');
    return inspect(source);
  });
  ipcMain.handle('tabula:make-start', (_e, opts) => startJob(opts, getArchiveDir));
  ipcMain.handle('tabula:make-stop', (_e, id) => {
    const c = controllers.get(id);
    if (c) c.abort();
    return Boolean(c);
  });
  ipcMain.handle('tabula:make-resume', (_e, id, model) => {
    const job = jobs.find((j) => j.id === id);
    if (!job || job.status === 'running') return false;
    if (model) {
      const cat = CATALOG.find((m) => m.id === model);
      Object.assign(job, { model, modelName: cat ? cat.name : model });
    }
    job.maxCostUsd = Number(readPrefs().max_cost_usd) || null;
    run(job, getArchiveDir);
    return true;
  });
  ipcMain.handle('tabula:make-dismiss', (_e, id) => {
    const job = jobs.find((j) => j.id === id);
    if (!job || job.status === 'running') return false;
    jobs = jobs.filter((j) => j.id !== id);
    saveJobs();
    if (job.status !== 'done') fs.rmSync(path.join(makeDir(), 'runs', job.draftId), { recursive: true, force: true });
    notify(publicJobs());
    return true;
  });
}

module.exports = { register, CATALOG };
