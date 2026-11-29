// Figure portraits from Wikimedia Commons, embedded in the atlas as small data-URI thumbnails.
//   1. Wikidata search on the figure's original-language name, then each candidate's claims:
//      human (P31 = Q5), birth / death years (P569 / P570), image (P18).
//   2. A candidate is chosen when its years match the figure's `summary_role` years; otherwise
//      the ambiguous figures go to the model in one call that may also answer "none".
//   3. Commons file metadata: only public domain, CC0, CC BY and CC BY-SA are accepted, and the
//      author / licence / file page go into `portrait_credit`.
// Figures without a confident match or a free image keep the app's initials badge.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const WIKIDATA = 'https://www.wikidata.org/w/api.php';
const COMMONS = 'https://commons.wikimedia.org/w/api.php';
// Generic client name only: no personal or project contact details (owner's choice).
const USER_AGENT = 'Tabula/0.1 (atlas portrait fetcher)';
const THUMB_WIDTHS = [250, 120]; // Wikimedia standard thumbnail steps; fall back when too large
const MAX_BYTES = 60 * 1024; // keeps the base64 string under the validator's 96 KB limit
const GAP_MS = 250;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const str = { type: 'string' };
const PICK_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['picks'],
  properties: { picks: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'qid'], properties: { id: str, qid: str } } } },
};

/** The name to search for: the original in parentheses (`尼爾斯·波耳 (Niels Bohr)`), else the name. */
export function searchName(name) {
  const m = name.match(/[(（]([^()（）]+)[)）]\s*$/); // ASCII or full-width parentheses
  return (m ? m[1] : name).trim();
}

/** Birth / death years from a `summary_role` such as `1815–1852 · Ch. 1` or `1955– · Part II`. */
export function yearsOf(summaryRole = '') {
  const m = summaryRole.match(/(?<!\d)(\d{3,4})\s*[–—-]\s*(\d{3,4})?(?!\d)/);
  if (m) return { birth: Number(m[1]), death: m[2] ? Number(m[2]) : null };
  const b = summaryRole.match(/\bb\.\s*(\d{3,4})(?!\d)/); // "b. 1906"
  return b ? { birth: Number(b[1]), death: null } : null;
}

/** Free licences only. `license` is Commons' machine-readable code, `short` its display name. */
export function isFreeLicense(license = '', short = '') {
  const code = license.toLowerCase();
  if (/(^|-)(nc|nd)(-|$)/.test(code) || /\b(nc|nd)\b/i.test(short)) return false;
  if (code) return /^(pd|cc0|cc-by-(sa-)?\d)/.test(code);
  return /^(public domain|cc0|cc by(-sa)? \d)/i.test(short.trim());
}

/** Plain text from Commons' HTML `Artist` field. */
export function plainText(html = '') {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(.+?) \1$/, '$1') // Commons often renders the creator twice ("Unknown author Unknown author")
    .slice(0, 160);
}

const yearOfClaim = (claims, prop) => {
  const t = claims?.[prop]?.[0]?.mainsnak?.datavalue?.value?.time; // "+1815-12-10T00:00:00Z"
  const m = t && t.match(/^([+-])(\d+)-/);
  return m ? Number(m[2]) * (m[1] === '-' ? -1 : 1) : null;
};

/** Candidates whose years agree with the figure's; an unknown death year matches anything. */
export function matchByYears(candidates, years) {
  if (!years) return [];
  const fits = (slack) => candidates.filter((c) => c.birth != null && Math.abs(c.birth - years.birth) <= slack
    && (years.death == null || (c.death != null && Math.abs(c.death - years.death) <= slack)));
  const exact = fits(0);
  return exact.length ? exact : fits(1);
}

class Http {
  constructor(cacheDir) {
    this.dir = path.join(cacheDir, 'wikimedia');
    fs.mkdirSync(this.dir, { recursive: true });
    this.requests = 0;
    this.throttled = 0;
    this.last = 0;
  }

  async get(url, kind = 'json') {
    // Both kinds are stored as JSON (images as { type, base64 }).
    const file = path.join(this.dir, `${crypto.createHash('sha256').update(url).digest('hex').slice(0, 32)}.${kind}.json`);
    if (fs.existsSync(file)) {
      const cached = JSON.parse(fs.readFileSync(file, 'utf-8'));
      if (!cached.error) return cached; // API error bodies are never valid answers; refetch
    }
    for (let attempt = 0; ; attempt++) {
      // Wikimedia asks automated clients to send requests one at a time; keep a short gap.
      const wait = this.last + GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      this.last = Date.now();
      this.requests++;
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, 'Api-User-Agent': USER_AGENT } });
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        this.throttled++;
        await sleep(Math.max(Number(res.headers.get('retry-after')) * 1000 || 0, 2000 * 2 ** attempt));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
      const out = kind === 'json'
        ? await res.json()
        : { type: (res.headers.get('content-type') || '').split(';')[0].trim(), base64: Buffer.from(await res.arrayBuffer()).toString('base64') };
      if (out.error) throw new Error(`${new URL(url).host}: ${out.error.code}`);
      fs.writeFileSync(file, JSON.stringify(out));
      return out;
    }
  }
}

// No `maxlag`: it is meant for edits, and on Wikidata it also tracks query-service lag, which
// rejects plain reads for minutes at a time.
const api = (base, params) => `${base}?${new URLSearchParams({ format: 'json', formatversion: '2', ...params })}`;

const chunks = (xs, n) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const fileTitle = (name) => `File:${name.replace(/_/g, ' ')}`;

/** Wikidata items for many ids in as few requests as possible (50 per request). */
async function entities(http, ids) {
  const out = {};
  for (const part of chunks([...new Set(ids)], 50)) {
    const r = await http.get(api(WIKIDATA, { action: 'wbgetentities', ids: part.join('|'), props: 'claims|labels|descriptions', languages: 'en' }));
    Object.assign(out, r.entities || {});
  }
  return out;
}

const asCandidate = (e) => ({
  qid: e.id,
  label: e.labels?.en?.value || '',
  description: e.descriptions?.en?.value || '',
  birth: yearOfClaim(e.claims, 'P569'),
  death: yearOfClaim(e.claims, 'P570'),
  image: e.claims?.P18?.[0]?.mainsnak?.datavalue?.value || '',
});
const isHuman = (e) => (e?.claims?.P31 || []).some((c) => c.mainsnak?.datavalue?.value?.id === 'Q5');

/** Commons metadata for many files at one thumbnail width (50 titles per request). */
async function imageInfos(http, fileNames, width) {
  const out = new Map();
  for (const part of chunks([...new Set(fileNames)], 50)) {
    const q = await http.get(api(COMMONS, { action: 'query', titles: part.map(fileTitle).join('|'), prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiurlwidth: String(width) }));
    const normalized = new Map((q.query?.normalized || []).map((n) => [n.from, n.to]));
    const byTitle = new Map((q.query?.pages || []).map((pg) => [pg.title, pg.imageinfo?.[0]]));
    for (const name of part) {
      const t = fileTitle(name);
      out.set(name, byTitle.get(normalized.get(t) || t) || null);
    }
  }
  return out;
}

/** Licence check, thumbnail download, data URI and credit for one Commons file. */
async function portraitFrom(http, info) {
  if (!info) return { status: 'image_missing' };
  const meta = Object.fromEntries(Object.entries(info.extmetadata || {}).map(([k, v]) => [k, String(v?.value ?? '')]));
  if (!isFreeLicense(meta.License, meta.LicenseShortName)) return { status: 'license_rejected', license: meta.LicenseShortName || meta.License || 'unknown' };
  const img = await http.get(info.thumburl, 'img');
  if (!/^image\/(jpeg|png|webp)$/.test(img.type)) return { status: 'format_rejected', format: img.type };
  if (Buffer.byteLength(img.base64, 'base64') > MAX_BYTES) return { status: 'too_large' };
  const credit = { license: meta.LicenseShortName || meta.License, source_url: info.descriptionurl };
  const author = plainText(meta.Artist);
  if (author) credit.author = author;
  if (meta.LicenseUrl) credit.license_url = meta.LicenseUrl;
  return { status: 'ok', portrait: `data:${img.type};base64,${img.base64}`, portrait_credit: credit };
}

/**
 * Find portraits for `figures` (atlas figures: id, name, role, summary_role). Returns
 * { found: Map(id -> { portrait, portrait_credit }), report: [{ id, status, qid?, ... }] }.
 * `pick` resolves ambiguous figures (one model call); without it they are skipped.
 * Requests: one Wikidata search per figure, then batched entity and Commons metadata lookups.
 */
/**
 * Wikidata people for `figures`: one search per figure (serial), one batched entity lookup.
 * Returns { candidates: Map(id -> [{ qid, label, description, birth, death, image }]), errors:
 * Map(id -> Error), http }. Shared by the portrait step and the domain fact-check.
 */
export async function lookupPeople(figures, { cacheDir, http = new Http(cacheDir) }) {
  const errors = new Map();
  const hits = new Map();
  for (const f of figures) {
    try {
      const r = await http.get(api(WIKIDATA, { action: 'wbsearchentities', search: searchName(f.name), language: 'en', uselang: 'en', type: 'item', limit: '7' }));
      hits.set(f.id, (r.search || []).map((s) => s.id));
    } catch (err) { errors.set(f.id, err); }
  }
  let ents = {};
  try { ents = await entities(http, [...hits.values()].flat()); } catch (err) { for (const id of hits.keys()) errors.set(id, err); hits.clear(); }
  const candidates = new Map([...hits].map(([id, qids]) => [id, qids.map((q) => ents[q]).filter(isHuman).map(asCandidate)]));
  return { candidates, errors, http };
}

export async function findPortraits(figures, { cacheDir, pick }) {
  const report = new Map();
  const fail = (id, err, extra = {}) => report.set(id, { id, status: 'error', ...extra, error: err.message });

  // 1-2. searches (serial; Wikimedia throttles parallel clients), one batched entity lookup,
  // then match by years
  const { candidates, errors, http } = await lookupPeople(figures, { cacheDir });
  for (const [id, err] of errors) fail(id, err);
  const chosen = new Map();
  const ambiguous = [];
  for (const f of figures) {
    if (!candidates.has(f.id)) continue;
    const cands = candidates.get(f.id);
    if (!cands.length) { report.set(f.id, { id: f.id, status: 'not_found' }); continue; }
    const byYears = matchByYears(cands, yearsOf(f.summary_role));
    if (byYears.length === 1) chosen.set(f.id, { cand: byYears[0], how: 'years' });
    else ambiguous.push({ f, cands: byYears.length ? byYears : cands });
  }

  // 3. ambiguous names: one model call, which may answer "none"
  if (ambiguous.length && pick) {
    const picks = await pick(ambiguous.map(({ f, cands }) => ({
      id: f.id, name: f.name, role: f.role, summary_role: f.summary_role || '',
      candidates: cands.map(({ qid, label, description, birth, death }) => ({ qid, label, description, birth, death })),
    })));
    for (const { f, cands } of ambiguous) {
      const cand = cands.find((c) => c.qid === picks.get(f.id));
      if (cand) chosen.set(f.id, { cand, how: 'model' });
      else report.set(f.id, { id: f.id, status: 'ambiguous_none_chosen', candidates: cands.length });
    }
  } else {
    for (const { f, cands } of ambiguous) report.set(f.id, { id: f.id, status: 'ambiguous_skipped', candidates: cands.length });
  }

  // 4. batched Commons metadata; a thumbnail over the size cap retries at the next width
  const found = new Map();
  let pending = [...chosen].filter(([id, { cand, how }]) => cand.image || (report.set(id, { id, status: 'no_image', qid: cand.qid, how }), false));
  for (const width of THUMB_WIDTHS) {
    if (!pending.length) break;
    let infos;
    try { infos = await imageInfos(http, pending.map(([, { cand }]) => cand.image), width); } catch (err) { for (const [id, { cand }] of pending) fail(id, err, { qid: cand.qid }); break; }
    const retry = [];
    for (const [id, { cand, how }] of pending) {
      try {
        const r = await portraitFrom(http, infos.get(cand.image));
        if (r.status === 'too_large' && width !== THUMB_WIDTHS.at(-1)) { retry.push([id, { cand, how }]); continue; }
        if (r.status === 'ok') found.set(id, { portrait: r.portrait, portrait_credit: r.portrait_credit });
        const { portrait, portrait_credit, ...rest } = r;
        report.set(id, { id, qid: cand.qid, how, file: cand.image, ...rest, ...(portrait_credit ? { license: portrait_credit.license } : {}) });
      } catch (err) { fail(id, err, { qid: cand.qid }); }
    }
    pending = retry;
  }
  return { found, report: figures.map((f) => report.get(f.id)), requests: http.requests, throttled: http.throttled };
}

/** A `pick` function backed by one structured model call through the harness LLM wrapper. */
export function modelPicker(llm, { model, effort }) {
  return async (items) => {
    const out = await llm.json({
      stage: 'portraits', label: 'disambiguate', model, effort, maxTokens: 8000, schema: PICK_SCHEMA,
      system: 'You match people named in a book to Wikidata entries. For each figure, choose the candidate that is the same person, judged by name, life dates, and role. If no candidate is clearly the same person, answer an empty qid. Never guess.',
      user: `Figures and their Wikidata candidates (JSON):\n${JSON.stringify(items, null, 1)}\n\nReturn one pick per figure id.`,
      mockFn: () => ({ picks: [] }),
    });
    return new Map(out.picks.map((p) => [p.id, p.qid]));
  };
}

/** Write found portraits into atlas figures in place; returns the number added. */
export function applyPortraits(atlas, found) {
  let n = 0;
  for (const f of atlas.figures || []) {
    const p = found.get(f.id);
    if (!p) continue;
    f.portrait = p.portrait;
    f.portrait_credit = p.portrait_credit;
    n++;
  }
  return n;
}
