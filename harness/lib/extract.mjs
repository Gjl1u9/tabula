// PDF extraction in JS (pdf.js), the in-app replacement for extract_source.py's PDF path, so the
// desktop app needs no Python. Writes the same layout: <out>/NNN-<slug>.txt + index.json.
// Sections follow the top-level outline. Without an outline, headings are found by font size
// (`findHeadings`) and sections split at the heading line; 20-page chunks are the last resort.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { slug } from './text.mjs';

/** Lines of one page as { text, size }; size is the font size carrying most of the line's characters. */
async function pageLines(doc, n) {
  const tc = await (await doc.getPage(n)).getTextContent();
  const lines = [];
  let parts = [];
  const flush = () => {
    const text = parts.map((x) => x.str).join('').replace(/\s+/g, ' ').trim();
    if (text) {
      const bySize = new Map();
      for (const x of parts) bySize.set(x.size, (bySize.get(x.size) || 0) + x.str.trim().length);
      lines.push({ text, size: [...bySize].sort((a, b) => b[1] - a[1])[0][0] });
    }
    parts = [];
  };
  for (const it of tc.items) {
    parts.push({ str: it.str, size: Math.round(Math.hypot(it.transform[2], it.transform[3]) * 10) / 10 });
    if (it.hasEOL) flush();
  }
  flush();
  return lines;
}

// A heading line: short, starts with a letter or digit, mostly letters (rejects large math glyphs).
const LABEL_ONLY = /^(\d{1,3}|[IVXLC]{1,6}|(chapter|part|book|lecture|appendix)\s+[\dIVXLCA-Z]{1,6})$/i;
const NEW_HEADING = /^(\d{1,3}(\.\d+)*\.?\s+\S|abstract|introduction|contents|preface|foreword|references|bibliography|appendix|index|acknowledg|conclusions?)\b/i;
function headingLike(text) {
  if (text.length > 90 || !/^[\p{L}\d]/u.test(text) || /[,;]$/.test(text)) return false;
  if (LABEL_ONLY.test(text)) return true;
  const visible = text.replace(/\s/g, '');
  const letters = (visible.match(/\p{L}/gu) || []).length;
  return /\p{L}{3,}/u.test(text) && letters / visible.length >= 0.6; // needs a real word, not "λ ( )d v"
}

/** Body font size: the size carrying the most characters. */
function bodySize(pages) {
  const chars = new Map();
  for (const lines of pages) for (const l of lines) chars.set(l.size, (chars.get(l.size) || 0) + l.text.length);
  return [...chars].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
}

/**
 * Section starts for a PDF without an outline: lines set clearly larger than the body text.
 * A bare label ("1", "Chapter 3") joins the title line under it, and a title wrapped over two
 * lines of the same size is one heading. The split level is the smallest heading size that
 * still gives 2..MAX_SECTIONS headings, so a book splits by chapter and a paper by section.
 */
export function findHeadings(pages, maxSections = 40) {
  const body = bodySize(pages);
  const heads = [];
  pages.forEach((lines, p) => {
    let prev = null;
    lines.forEach((l, i) => {
      const isHead = l.size >= body * 1.15 && headingLike(l.text);
      if (!isHead) { prev = null; return; }
      const joins = prev && (LABEL_ONLY.test(prev.title) || (Math.abs(prev.lastSize - l.size) < 0.3 && !NEW_HEADING.test(l.text)));
      if (joins) {
        prev.title = `${prev.title} ${l.text}`;
        prev.size = Math.max(prev.size, l.size);
        prev.lastSize = l.size;
        return;
      }
      prev = { page: p + 1, line: i, title: l.text, size: l.size, lastSize: l.size };
      heads.push(prev);
    });
  });
  const tiers = [...new Set(heads.map((h) => h.size))].sort((a, b) => a - b);
  for (const t of tiers) {
    const chosen = heads.filter((h) => h.size >= t);
    if (chosen.length >= 2 && chosen.length <= maxSections) return chosen;
  }
  return [];
}

/** A running header is a first line that repeats across pages once its digits are removed. */
function findHeaders(pages) {
  const counts = new Map();
  for (const lines of pages) {
    if (!lines.length) continue;
    const key = lines[0].text.replace(/\d+/g, '').trim();
    if (key.length <= 80) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return new Set([...counts].filter(([, c]) => c >= 3).map(([k]) => k));
}

/** Drops the running header and page numbers; keeps line objects so headings can still be located. */
function cleanPage(lines, headers) {
  const out = [...lines];
  if (out.length && headers.has(out[0].text.replace(/\d+/g, '').trim())) out.shift();
  // A bare number set larger than the page's body text is a chapter label, not a page number.
  const big = (l) => l.size > bodySize([lines]) * 1.15;
  while (out.length && /^\d{1,4}$/.test(out[0].text) && !big(out[0])) out.shift();
  while (out.length && /^\d{1,4}$/.test(out[out.length - 1].text)) out.pop();
  return out;
}

function cleanText(text) {
  return text
    .replace(/([a-z])-\n([a-z])/g, '$1$2') // line-end hyphenation
    .replace(/ ([’'])(?=[a-z])/g, '$1') // kerning space before an apostrophe: "Atanasoff ’s"
    .replace(/([.,;:!?”’"])[ \t](\d{1,3})(?=[ \t]+[A-Z“"])/g, '$1') // superscript note numbers after punctuation (same line only: a number opening a line is a section number)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim() + '\n';
}

// ---------------------------------------------------------------- ligature repair
// Some PDFs drop the f of an fi / fl / ff / ffi ligature glyph, so "first" extracts as "irst",
// "definite" as "deinite" and "efficiency" as "eficiency". With a word list, a token that is not a
// word but becomes exactly one word when an f is put back before i, l or f is repaired, and only
// when the document shows the loss widely (a clean PDF yields few or no such tokens).
// The bundled list (harness/data/README.md) comes first so every platform repairs the same way.
const BUNDLED_WORDS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'words-web2.txt.gz');
const WORDLIST_PATHS = [process.env.TABULA_WORDLIST, BUNDLED_WORDS, '/usr/share/dict/words'].filter(Boolean);
let wordSet;
function loadWords() {
  if (wordSet !== undefined) return wordSet;
  wordSet = null;
  if (process.env.TABULA_WORDLIST === 'none') return wordSet; // repair off
  for (const p of WORDLIST_PATHS) {
    try {
      const raw = fs.readFileSync(p);
      const text = p.endsWith('.gz') ? zlib.gunzipSync(raw).toString('utf-8') : raw.toString('utf-8');
      wordSet = new Set(text.split('\n').map((w) => w.trim().toLowerCase()).filter(Boolean));
      break;
    } catch (_) { /* next */ }
  }
  return wordSet;
}

/** Word test with plain English suffixes stripped, since many word lists hold base forms only. */
export function isWord(w, words) {
  if (words.has(w)) return true;
  const tries = [
    [/ies$/, 'y'], [/ied$/, 'y'], [/ier$/, 'y'], [/ily$/, 'y'], [/es$/, ''], [/s$/, ''], [/ed$/, ''], [/ed$/, 'e'], [/d$/, ''],
    [/ing$/, ''], [/ing$/, 'e'], [/ly$/, ''], [/ally$/, ''], [/er$/, ''], [/ers$/, ''], [/ness$/, ''], [/ment$/, ''], [/ments$/, ''],
    [/ation$/, 'e'], [/ations$/, 'e'], [/ity$/, ''], [/ity$/, 'e'], [/ive$/, 'e'], [/al$/, ''],
  ];
  return tries.some(([re, sub]) => re.test(w) && words.has(w.replace(re, sub)));
}

/** Map of broken token -> repaired token for one document; empty when the loss is not widespread. */
export function ligatureRepairs(text, words, minDistinct = 8) {
  const map = new Map();
  for (const tok of new Set(text.match(/\b[A-Za-z][a-z]{3,}\b/g) || [])) { // lowercase or Capitalized, 4+ letters
    const low = tok.toLowerCase();
    if (isWord(low, words)) continue;
    const found = new Set();
    for (let i = 0; i < low.length; i++) {
      if (!'ilf'.includes(low[i])) continue;
      const c = `${low.slice(0, i)}f${low.slice(i)}`;
      if (isWord(c, words)) found.add(c);
    }
    if (found.size !== 1) continue;
    let fix = [...found][0];
    if (tok[0] !== low[0]) fix = fix[0].toUpperCase() + fix.slice(1);
    map.set(tok, fix);
  }
  return map.size >= minDistinct ? map : new Map();
}

const applyRepairs = (text, map) => (map.size ? text.replace(/\b[A-Za-z][a-z]{3,}\b/g, (t) => map.get(t) || t) : text);

/**
 * Section starts from a resolved outline tree ({ page, title, children }). An entry that has
 * children and covers more than a third of the document is a container (a "Preface" or "Part"
 * that nests every chapter), so its children are used instead, after the entry's own pages.
 */
export function outlineStarts(items, numPages, end = numPages + 1) {
  const starts = [];
  items.forEach((o, i) => {
    const stop = i + 1 < items.length ? items[i + 1].page : end;
    const kids = o.children.filter((c) => c.page >= o.page && c.page < stop);
    if (kids.length >= 2 && stop - o.page > numPages / 3) {
      if (kids[0].page > o.page) starts.push({ page: o.page, line: 0, title: o.title });
      starts.push(...outlineStarts(kids, numPages, stop));
    } else starts.push({ page: o.page, line: 0, title: o.title });
  });
  return starts;
}

export async function extractPdf(src, outDir) {
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(src)), verbosity: 0 }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(await pageLines(doc, i));
  if (pages.reduce((a, ls) => a + ls.reduce((b, l) => b + l.text.length + 1, 0), 0) < 200 * doc.numPages * 0.1) {
    throw new Error('This PDF has no usable text layer (scanned images). It needs OCR first.');
  }
  const headers = findHeaders(pages);
  const cleaned = pages.map((l) => cleanPage(l, headers));

  // Section starts as { page, line, title }; `line` indexes into the cleaned page.
  const resolve = async (items) => {
    const out = [];
    for (const o of items || []) {
      const dest = typeof o.dest === 'string' ? await doc.getDestination(o.dest) : o.dest;
      const page = dest ? (await doc.getPageIndex(dest[0])) + 1 : null;
      out.push({ page, title: o.title.replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim(), children: await resolve(o.items) });
    }
    return out.filter((o) => o.page);
  };
  let starts = outlineStarts(await resolve(await doc.getOutline()), doc.numPages);
  let split = 'outline';
  if (starts.length < 2) {
    starts = findHeadings(cleaned);
    split = 'headings';
  }
  if (starts.length < 2) {
    starts = [];
    split = 'pages';
    for (let p = 1; p <= doc.numPages; p += 20) starts.push({ page: p, line: 0, title: `Pages ${p}-${Math.min(p + 19, doc.numPages)}` });
  }
  starts.sort((a, b) => a.page - b.page || a.line - b.line);
  if (starts[0].page > 1 || starts[0].line > 0) starts.unshift({ page: 1, line: 0, title: 'Front matter' });

  // Flatten to one line list so a section can start mid-page.
  const flat = cleaned.flatMap((lines, p) => lines.map((l, i) => ({ page: p + 1, line: i, text: l.text })));
  const at = (s) => {
    const k = flat.findIndex((x) => x.page > s.page || (x.page === s.page && x.line >= s.line));
    return k === -1 ? flat.length : k;
  };

  // Title: file metadata, else the largest heading on the first pages.
  const meta = await doc.getMetadata().catch(() => ({}));
  const firstPages = findHeadings(cleaned.slice(0, 6), Infinity).sort((a, b) => b.size - a.size);
  const docTitle = meta.info?.Title?.trim() || firstPages[0]?.title || null;

  const words = loadWords();
  const repairs = words ? ligatureRepairs(flat.map((x) => x.text).join('\n'), words) : new Map();

  fs.mkdirSync(outDir, { recursive: true });
  for (const f of fs.readdirSync(outDir)) if (f.endsWith('.txt')) fs.unlinkSync(path.join(outDir, f));
  const sections = [];
  for (let i = 0; i < starts.length; i++) {
    const from = at(starts[i]);
    const to = i + 1 < starts.length ? at(starts[i + 1]) : flat.length;
    if (to <= from) continue;
    const text = applyRepairs(cleanText(flat.slice(from, to).map((x) => x.text).join('\n')), repairs);
    if (text.trim().length < 40) continue;
    const first = flat[from].page;
    const last = flat[to - 1].page;
    // The page that only repeats the document title is the title page, not a chapter.
    const title = docTitle && starts[i].title.toLowerCase() === docTitle.toLowerCase() ? 'Title page' : starts[i].title;
    const file = `${String(sections.length + 1).padStart(3, '0')}-${slug(title, 'section')}.txt`;
    fs.writeFileSync(path.join(outDir, file), text);
    sections.push({ file, title, source_ref: first === last ? `page ${first}` : `pages ${first}-${last}`, chars: text.length, words: text.split(/\s+/).length, images: 0 });
  }
  const index = { source_file: path.basename(src), title: docTitle, author: meta.info?.Author?.trim() || null, language: null, sections, split, running_headers_removed: headers.size, ligature_repairs: words ? repairs.size : 'no word list' };
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  return index;
}
