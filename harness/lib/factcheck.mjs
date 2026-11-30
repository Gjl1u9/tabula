// Second-layer fact-check for domain atlases (AGENTS.md Invariant #4), Tabula's own half:
//   - bibliographic and biographical lookups in open databases (Crossref for papers and reports,
//     Open Library for books, Wikidata for people), passed to the model as evidence;
//   - opening every proposed reading URL and keeping it only when the page is that work;
//   - applying the model's verdicts to the atlas deterministically.
// The model's half (web search on each claim) lives in domain.mjs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { lookupPeople, matchByYears, yearsOf } from './portraits.mjs';

// Generic client name only: no personal or project contact details (owner's choice).
const USER_AGENT = 'Tabula/0.1 (atlas fact checker)';
const GAP_MS = 250;
const PAGE_BYTES = 600 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Sources the reading authority policy excludes outright (plugins/tabula/skills/tabula-atlas/references/domain-mode.md).
const EXCLUDED_HOSTS = /(^|\.)(wikipedia\.org|wikiwand\.com|britannica\.com\/summary|medium\.com|quora\.com|reddit\.com|blogspot\.com|wordpress\.com|investopedia\.com|coursehero\.com|studocu\.com|scribd\.com)$/i;

// ---------------------------------------------------------------- text matching

const STOP = new Set(('the a an of and or in on for to with from by at as is are be its into via vs versus über und der die das le la les des du de et en un une el los las y del della di il ' +
  'theory theories introduction study studies essay essays notes some new').split(' '));

/** Significant lowercase words of a title (accents folded, 3+ letters, no stopwords). */
export function titleWords(s = '') {
  return String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .split(/[^a-z0-9À-ɏͰ-ϿЀ-ӿ぀-ヿ一-鿿]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
}

/** Share of the reading title's significant words found in `other` (0..1). */
export function titleCoverage(title, other) {
  const want = [...new Set(titleWords(title))];
  if (!want.length) return 0;
  const have = new Set(titleWords(other));
  return want.filter((w) => have.has(w)).length / want.length;
}

/** Family names from an authors string ("Daniel Kahneman and Amos Tversky", "Smith, Adam"). */
export function surnames(authors = '') {
  return String(authors).split(/\s*(?:,\s*and\s+|\band\b|&|;|、|，|、)\s*/i).map((a) => a.trim()).filter(Boolean)
    .map((a) => (a.includes(',') ? a.split(',')[0] : a.split(/\s+/).at(-1)))
    .map((n) => titleWords(n)[0] || n.toLowerCase()).filter(Boolean);
}

const authorsAgree = (want, got) => {
  const a = surnames(want);
  const b = new Set(got.map((n) => n.toLowerCase()));
  return a.length > 0 && a.some((n) => b.has(n));
};

/**
 * The confident match among database candidates for a reading, or null. A candidate matches on
 * title (both ways, so subtitles do not count against it), an author's family name, and year.
 */
export function bestMatch(reading, candidates, { yearSlack = 1 } = {}) {
  const gap = (c) => (reading.year && c.year ? Math.abs(c.year - reading.year) : 0);
  const ok = candidates.filter((c) => {
    const there = titleCoverage(reading.title, c.title);
    const back = titleCoverage(c.title, reading.title);
    if (Math.max(there, back * 0.9) < 0.75 || gap(c) > yearSlack) return false;
    // Book records often carry no authors; then only a near-identical title in the same year counts.
    return (c.surnames || []).length ? authorsAgree(reading.authors, c.surnames) : Math.min(there, back) >= 0.9 && gap(c) === 0;
  });
  // The closest year wins: an earlier technical report or a later reprint of the same title loses
  // to the publication itself.
  return ok.sort((x, y) => gap(x) - gap(y))[0] || null;
}

// ---------------------------------------------------------------- HTTP

class Web {
  constructor(cacheDir) {
    this.dir = path.join(cacheDir, 'lookups');
    fs.mkdirSync(this.dir, { recursive: true });
    this.last = new Map();
    this.requests = 0;
  }

  async json(url) {
    const file = path.join(this.dir, `${crypto.createHash('sha256').update(url).digest('hex').slice(0, 32)}.json`);
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf-8'));
    const host = new URL(url).host;
    for (let attempt = 0; ; attempt++) {
      const wait = (this.last.get(host) || 0) + GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      this.last.set(host, Date.now());
      this.requests++;
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if ((res.status === 429 || res.status >= 500) && attempt < 3) { await sleep(2000 * 2 ** attempt); continue; }
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${host}`);
      const out = await res.json();
      fs.writeFileSync(file, JSON.stringify(out));
      return out;
    }
  }
}

// ---------------------------------------------------------------- database lookups

async function crossref(web, r) {
  const q = new URLSearchParams({ 'query.bibliographic': r.title, rows: '5', select: 'DOI,title,author,issued,container-title,type,publisher' });
  if (r.authors) q.set('query.author', r.authors);
  const out = await web.json(`https://api.crossref.org/works?${q}`);
  return (out.message?.items || []).map((it) => ({
    db: 'crossref',
    title: (it.title || [''])[0],
    surnames: (it.author || []).map((a) => titleWords(a.family || a.name || '')[0] || '').filter(Boolean),
    authors: (it.author || []).map((a) => [a.given, a.family].filter(Boolean).join(' ') || a.name).join(', '),
    year: it.issued?.['date-parts']?.[0]?.[0] || null,
    source: (it['container-title'] || [])[0] || it.publisher || '',
    type: it.type,
    doi: it.DOI,
    url: it.DOI ? `https://doi.org/${it.DOI}` : '',
  }));
}

async function openLibrary(web, r) {
  // Open Library matches the title as a phrase, so a subtitle after the colon makes it miss.
  const q = new URLSearchParams({ title: r.title.split(/\s*[:：]\s*/)[0], limit: '5', fields: 'key,title,author_name,first_publish_year,publisher' });
  const first = surnames(r.authors)[0];
  if (first) q.set('author', first);
  const out = await web.json(`https://openlibrary.org/search.json?${q}`);
  return (out.docs || []).map((d) => ({
    db: 'openlibrary',
    title: d.title || '',
    surnames: (d.author_name || []).map((a) => titleWords(a.split(/\s+/).at(-1))[0] || '').filter(Boolean),
    authors: (d.author_name || []).slice(0, 4).join(', '),
    year: d.first_publish_year || null,
    source: '',
    url: d.key ? `https://openlibrary.org${d.key}` : '',
  }));
}

/**
 * Database evidence for every reading and figure. Never throws: a failed lookup becomes
 * `{ error }` evidence and the model checks that item on the web alone.
 * Returns { readings: Map(id -> { match, candidates, error? }), figures: Map(id -> {...}), requests }.
 */
export async function gatherEvidence({ readings, figures, cacheDir }) {
  const web = new Web(cacheDir);
  const out = { readings: new Map(), figures: new Map(), requests: 0 };
  for (const r of readings) {
    try {
      // Open Library's first-publication years are noisy for old books (reissues, misdated
      // records), so a book matches on title and author within a decade, closest year first.
      const books = r.kind === 'book' ? await openLibrary(web, r) : [];
      const bookMatch = bestMatch(r, books, { yearSlack: 10 });
      const works = bookMatch ? [] : await crossref(web, r);
      const candidates = [...books, ...works];
      const match = bookMatch || bestMatch(r, works);
      out.readings.set(r.id, { match, candidates: candidates.slice(0, 5) });
    } catch (err) { out.readings.set(r.id, { match: null, candidates: [], error: err.message }); }
  }
  if (figures.length) {
    const { candidates, errors, http } = await lookupPeople(figures, { cacheDir });
    for (const f of figures) {
      if (errors.has(f.id)) { out.figures.set(f.id, { match: null, candidates: [], error: errors.get(f.id).message }); continue; }
      const cands = candidates.get(f.id) || [];
      const byYears = matchByYears(cands, yearsOf(f.summary_role));
      out.figures.set(f.id, {
        match: byYears.length === 1 ? byYears[0] : null,
        candidates: cands.slice(0, 4).map(({ qid, label, description, birth, death }) => ({ qid, label, description, birth, death })),
      });
    }
    out.requests += http.requests;
  }
  out.requests += web.requests;
  return out;
}

// ---------------------------------------------------------------- reading URLs

/** Whether Tabula may open and keep this URL: public http(s), not a private address, not excluded. */
export function urlAllowed(raw) {
  let u;
  try { u = new URL(raw); } catch (_) { return false; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.') && !h.includes(':')) return false;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || /^(::1?|f[cd][0-9a-f]{2}:|fe80:)/.test(h)) return false;
  if (EXCLUDED_HOSTS.test(h)) return false;
  return true;
}

/** The DOI in a doi.org link or in a publisher path such as `/doi/abs/10.1086/260971`, lowercased. */
export function doiIn(raw) {
  let u;
  try { u = new URL(raw); } catch (_) { return null; }
  const p = decodeURIComponent(u.pathname);
  const m = /^(?:dx\.)?doi\.org$/i.test(u.hostname) ? /^\/(10\.\d{4,9}\/\S+)$/.exec(p) : /\/doi\/(?:(?:abs|full|pdf|epdf|book)\/)?(10\.\d{4,9}\/[^\s]+?)\/?$/i.exec(p);
  return m ? m[1].toLowerCase() : null;
}

/** A DOI's Crossref record ({ title, surnames, year }) or null; cached like the other lookups. */
export function doiLookup(cacheDir) {
  const web = new Web(cacheDir);
  return async (doi) => {
    try {
      const out = await web.json(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
      const it = out.message || {};
      return {
        title: (it.title || [''])[0],
        surnames: (it.author || []).map((a) => titleWords(a.family || a.name || '')[0] || '').filter(Boolean),
        year: it.issued?.['date-parts']?.[0]?.[0] || null,
      };
    } catch (_) { return null; }
  };
}
const pageText = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');

/**
 * Decide whether a proposed URL is the reading. A link carrying a DOI is settled by the DOI
 * registry: the DOI of a confident Crossref match, or a DOI whose Crossref record has the
 * reading's title, author and year, is kept as its canonical https://doi.org/ link even when the
 * publisher blocks automated clients. Any other page is opened and must name the work.
 * Returns { ok, url, how, status? }.
 */
export async function confirmUrl(raw, reading, { matchDoi = null, lookupDoi = null, fetchImpl = fetch } = {}) {
  if (!urlAllowed(raw)) return { ok: false, url: raw, how: 'not_allowed' };
  const doi = doiIn(raw);
  if (doi) {
    const canonical = `https://doi.org/${doi}`;
    if (matchDoi && doi === matchDoi.toLowerCase()) return { ok: true, url: canonical, how: 'doi_match' };
    const rec = lookupDoi ? await lookupDoi(doi) : null;
    if (rec && bestMatch(reading, [rec])) return { ok: true, url: canonical, how: 'doi_record' };
    if (rec) return { ok: false, url: raw, how: 'doi_other_work' };
  }
  let res;
  try {
    res = await fetchImpl(raw, { redirect: 'follow', headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml,application/pdf;q=0.8,*/*;q=0.5' }, signal: AbortSignal.timeout(15000) });
  } catch (err) { return { ok: false, url: raw, how: 'unreachable', error: err.message }; }
  if (res.url && !urlAllowed(res.url)) return { ok: false, url: raw, how: 'redirect_not_allowed' };
  if (!res.ok) return { ok: false, url: raw, how: 'http_error', status: res.status };
  const type = res.headers.get('content-type') || '';
  if (/application\/pdf/i.test(type)) {
    // A PDF's text is not read here; accept it when its address names the work.
    const ok = titleCoverage(reading.title, decodeURIComponent(res.url || raw).replace(/[-_/.]+/g, ' ')) >= 0.6;
    return { ok, url: raw, how: ok ? 'pdf_address' : 'pdf_unchecked' };
  }
  const buf = Buffer.from(await res.arrayBuffer()).subarray(0, PAGE_BYTES).toString('utf-8');
  const title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(buf) || [])[1] || '';
  const metaTitle = (/<meta[^>]+(?:name|property)=["'](?:citation_title|og:title|dc\.title)["'][^>]*content=["']([^"']+)/i.exec(buf) || [])[1] || '';
  const inTitle = Math.max(titleCoverage(reading.title, title), titleCoverage(reading.title, metaTitle));
  const inBody = titleCoverage(reading.title, pageText(buf));
  const author = surnames(reading.authors).some((n) => pageText(buf).toLowerCase().includes(n));
  const ok = inTitle >= 0.6 || (inBody >= 0.8 && author);
  return { ok, url: raw, how: ok ? (inTitle >= 0.6 ? 'page_title' : 'page_text') : 'page_mismatch', status: res.status };
}

// ---------------------------------------------------------------- apply verdicts

const KINDS = new Set(['book', 'paper', 'essay', 'report', 'article']);

/** Replace the life years at the start of a `summary_role` ("1723–1790 · Classical"). */
export function withLifeYears(summaryRole = '', years = '') {
  if (!years) return summaryRole;
  const rest = summaryRole.replace(/^\s*(?:b\.\s*)?\d{3,4}\s*[–—-]?\s*(\d{3,4})?\s*(·\s*)?/, '');
  return rest ? `${years} · ${rest}` : years;
}

/**
 * Apply fact-check verdicts to a domain atlas in place. `verdicts` is a Map(id -> verdict),
 * `urls` a Map(reading id -> confirmed URL). Unsupported items are removed with their links;
 * corrections replace fields; items without a verdict are treated as unconfirmed and removed for
 * readings and figures, kept for nodes (their prose is rewritten only on a correction).
 * Returns a report: { corrected: [...], removed: [...], urls_added, needs_rewrite: [ids] }.
 */
export function applyVerdicts(atlas, verdicts, urls = new Map()) {
  const report = { corrected: [], removed: [], urls_added: 0, needs_rewrite: [] };
  const note = (list, kind, id, what) => report[list].push({ kind, id, what });

  const removedNodes = new Set();
  atlas.nodes = atlas.nodes.filter((n) => {
    const v = verdicts.get(n.id);
    if (v?.status === 'unsupported') { removedNodes.add(n.id); note('removed', 'node', n.id, v.fix_note || n.title); return false; }
    if (v?.status === 'corrected') {
      const changes = [];
      if (n.year != null && v.year && v.year !== n.year) { changes.push(`year ${n.year} → ${v.year}`); n.year = v.year; n.location_tag = String(v.year); }
      if (n.year != null && v.year_end && v.year_end !== n.year_end && v.year_end > n.year) { changes.push(`end year → ${v.year_end}`); n.year_end = v.year_end; }
      if (v.title) { changes.push(`title → ${v.title}`); n.title = v.title; }
      if (v.fix_note) { changes.push(v.fix_note); report.needs_rewrite.push(n.id); }
      if (changes.length) note('corrected', 'node', n.id, changes.join('; '));
    }
    return true;
  });

  const removedFigures = new Set();
  atlas.figures = (atlas.figures || []).filter((f) => {
    const v = verdicts.get(f.id);
    if (!v || v.status === 'unsupported') { removedFigures.add(f.id); note('removed', 'figure', f.id, v?.fix_note || 'not confirmed'); return false; }
    if (v.status === 'corrected') {
      const changes = [];
      if (v.title) { changes.push(`name → ${v.title}`); f.name = v.title; }
      if (v.life_years) { const s = withLifeYears(f.summary_role, v.life_years); if (s !== f.summary_role) { changes.push(`years → ${v.life_years}`); f.summary_role = s; } }
      if (v.fix_note) { changes.push(v.fix_note); report.needs_rewrite.push(f.id); }
      if (changes.length) note('corrected', 'figure', f.id, changes.join('; '));
    }
    return true;
  });

  atlas.readings = atlas.readings.filter((r) => {
    const v = verdicts.get(r.id);
    if (!v || v.status === 'unsupported') { note('removed', 'reading', r.id, v?.fix_note || 'not confirmed'); return false; }
    if (r.kind === 'article' && v.authority_ok === false) { note('removed', 'reading', r.id, 'article source fails the authority policy'); return false; }
    if (v.status === 'corrected') {
      const changes = [];
      if (v.title) { changes.push(`title → ${v.title}`); r.title = v.title; }
      if (v.year && v.year !== r.year) { changes.push(`year ${r.year} → ${v.year}`); r.year = v.year; }
      if (v.reading_kind && KINDS.has(v.reading_kind) && v.reading_kind !== r.kind) { changes.push(`kind → ${v.reading_kind}`); r.kind = v.reading_kind; }
      if (v.source) { changes.push(`source → ${v.source}`); r.source = v.source; }
      if (v.authors && v.authors !== r._authors) {
        changes.push(`authors → ${v.authors}`);
        r.subtitle = r.subtitle ? r.subtitle.replace(r._authors, v.authors) : v.authors;
        r._authors = v.authors;
      }
      if (changes.length) note('corrected', 'reading', r.id, changes.join('; '));
    }
    r.label = `${r.year} · ${r.kind[0].toUpperCase()}${r.kind.slice(1)}`;
    if (urls.has(r.id)) { r.url = urls.get(r.id); report.urls_added++; } else delete r.url;
    r.primary_node_ids = r.primary_node_ids.filter((id) => !removedNodes.has(id));
    r.referenced_node_ids = r.referenced_node_ids.filter((id) => !removedNodes.has(id));
    if (!r.primary_node_ids.length && !r.referenced_node_ids.length) { note('removed', 'reading', r.id, 'no landmarks left'); return false; }
    return true;
  });

  for (const n of atlas.nodes) n.figure_ids = n.figure_ids.filter((id) => !removedFigures.has(id));
  atlas.edges = atlas.edges.filter((e) => !removedNodes.has(e.from) && !removedNodes.has(e.to));
  return report;
}
