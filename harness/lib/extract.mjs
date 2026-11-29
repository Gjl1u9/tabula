// PDF extraction in JS (pdf.js), the in-app replacement for extract_source.py's PDF path, so the
// desktop app needs no Python. Writes the same layout: <out>/NNN-<slug>.txt + index.json.
// Sections follow the top-level outline; pages without an outline fall back to 20-page chunks.
import fs from 'node:fs';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { slug } from './text.mjs';

async function pageLines(doc, n) {
  const tc = await (await doc.getPage(n)).getTextContent();
  const text = tc.items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join('');
  return text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** A running header is a first line that repeats across pages once its digits are removed. */
function findHeaders(pages) {
  const counts = new Map();
  for (const lines of pages) {
    if (!lines.length) continue;
    const key = lines[0].replace(/\d+/g, '').trim();
    if (key.length <= 80) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return new Set([...counts].filter(([, c]) => c >= 3).map(([k]) => k));
}

function cleanPage(lines, headers) {
  const out = [...lines];
  if (out.length && headers.has(out[0].replace(/\d+/g, '').trim())) out.shift();
  while (out.length && /^\d{1,4}$/.test(out[0])) out.shift();
  while (out.length && /^\d{1,4}$/.test(out[out.length - 1])) out.pop();
  return out;
}

function cleanText(text) {
  return text
    .replace(/([a-z])-\n([a-z])/g, '$1$2') // line-end hyphenation
    .replace(/ ([’'])(?=[a-z])/g, '$1') // kerning space before an apostrophe: "Atanasoff ’s"
    .replace(/([.,;:!?”’"])\s(\d{1,3})(?=\s+[A-Z“"])/g, '$1') // superscript note numbers after punctuation
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim() + '\n';
}

export async function extractPdf(src, outDir) {
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(src)), verbosity: 0 }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(await pageLines(doc, i));
  if (pages.reduce((a, l) => a + l.join(' ').length, 0) < 200 * doc.numPages * 0.1) {
    throw new Error('This PDF has no usable text layer (scanned images). It needs OCR first.');
  }
  const headers = findHeaders(pages);
  const cleaned = pages.map((l) => cleanPage(l, headers));

  const outline = (await doc.getOutline()) || [];
  const starts = [];
  for (const o of outline) {
    const dest = typeof o.dest === 'string' ? await doc.getDestination(o.dest) : o.dest;
    if (!dest) continue;
    starts.push({ page: (await doc.getPageIndex(dest[0])) + 1, title: o.title.replace(/\s*\|\s*/g, ' ').trim() });
  }
  starts.sort((a, b) => a.page - b.page);
  if (starts.length < 2) {
    starts.length = 0;
    for (let p = 1; p <= doc.numPages; p += 20) starts.push({ page: p, title: `Pages ${p}-${Math.min(p + 19, doc.numPages)}` });
  } else if (starts[0].page > 1) starts.unshift({ page: 1, title: 'Front matter' });

  fs.mkdirSync(outDir, { recursive: true });
  for (const f of fs.readdirSync(outDir)) if (f.endsWith('.txt')) fs.unlinkSync(path.join(outDir, f));
  const sections = [];
  for (let i = 0; i < starts.length; i++) {
    const first = starts[i].page;
    const last = i + 1 < starts.length ? starts[i + 1].page - 1 : doc.numPages;
    if (last < first) continue;
    const text = cleanText(cleaned.slice(first - 1, last).map((l) => l.join('\n')).join('\n'));
    if (text.trim().length < 40) continue;
    const file = `${String(sections.length + 1).padStart(3, '0')}-${slug(starts[i].title, 'section')}.txt`;
    fs.writeFileSync(path.join(outDir, file), text);
    sections.push({ file, title: starts[i].title, source_ref: `pages ${first}-${last}`, chars: text.length, words: text.split(/\s+/).length, images: 0 });
  }
  const meta = await doc.getMetadata().catch(() => ({}));
  const index = { source_file: path.basename(src), title: meta.info?.Title || null, author: meta.info?.Author || null, language: null, sections, running_headers_removed: headers.size };
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  return index;
}
