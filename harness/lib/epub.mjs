// EPUB extraction in JS: the desktop app's replacement for extract_source.py's EPUB path, so the
// app needs no Python. Same output as the Python script (tests/parity.test.mjs checks): one
// <out>/NNN-<slug>.txt per spine document with readable text, plus index.json. Section titles
// come from the EPUB's navigation (nav, else NCX), then the document's first heading or <title>.
// A short part-title page is dropped and its TOC label carried to the next document.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// ---------------------------------------------------------------- zip

/** Entries of a zip archive: Map(name -> () => Buffer). Stored and deflated entries only. */
export function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a zip archive (no end-of-central-directory record).');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Corrupt zip central directory.');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const flags = buf.readUInt16LE(p + 8);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString(flags & 0x800 ? 'utf-8' : 'latin1');
    entries.set(name, () => {
      const lnlen = buf.readUInt16LE(local + 26);
      const lxlen = buf.readUInt16LE(local + 28);
      const start = local + 30 + lnlen + lxlen;
      const data = buf.subarray(start, start + csize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return zlib.inflateRawSync(data);
      throw new Error(`Unsupported zip compression method ${method} for ${name}.`);
    });
    p += 46 + nlen + xlen + clen;
  }
  return entries;
}

// ---------------------------------------------------------------- markup

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '­', mdash: '—', ndash: '–', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™', deg: '°',
  middot: '·', bull: '•', times: '×', divide: '÷', minus: '−', plusmn: '±', sect: '§', para: '¶', dagger: '†', Dagger: '‡',
  thinsp: ' ', ensp: ' ', emsp: ' ', zwnj: '‌', zwj: '‍', eacute: 'é', egrave: 'è', ecirc: 'ê',
  aacute: 'á', agrave: 'à', acirc: 'â', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß',
  ccedil: 'ç', ntilde: 'ñ', iacute: 'í', oacute: 'ó', uacute: 'ú', euro: '€', pound: '£', yen: '¥', cent: '¢', frac12: '½',
};
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '�';
    }
    return NAMED[e] ?? m;
  });
}

/** Tokens of an XML/XHTML string: { type: 'start'|'end'|'empty'|'text', name, attrs, text }. */
export function* tokens(src) {
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/\s*([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g;
  let last = 0;
  let m;
  while ((m = re.exec(src))) {
    if (m.index > last) yield { type: 'text', text: decodeEntities(src.slice(last, m.index)) };
    last = re.lastIndex;
    if (m[1] !== undefined) yield { type: 'text', text: m[1] };
    else if (m[2]) yield { type: 'end', name: m[2].toLowerCase(), raw: m[2] };
    else if (m[3]) {
      const attrs = {};
      for (const a of m[4].matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1].toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? a[4] ?? '');
      yield { type: m[5] ? 'empty' : 'start', name: m[3].toLowerCase(), raw: m[3], attrs };
    }
  }
  if (last < src.length) yield { type: 'text', text: decodeEntities(src.slice(last)) };
}

const local = (name) => name.split(':').pop();

/** A small element tree for the EPUB's XML files (container, OPF, nav, NCX). */
function parseXml(src) {
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  for (const t of tokens(src)) {
    const top = stack[stack.length - 1];
    if (t.type === 'text') top.children.push(t.text);
    else if (t.type === 'empty') top.children.push({ name: local(t.raw), attrs: t.attrs, children: [] });
    else if (t.type === 'start') { const el = { name: local(t.raw), attrs: t.attrs, children: [] }; top.children.push(el); stack.push(el); }
    else if (t.type === 'end') {
      const i = stack.map((e) => e.name).lastIndexOf(local(t.raw));
      if (i > 0) stack.length = i;
    }
  }
  return root;
}
function* iter(el) {
  for (const c of el.children) if (typeof c !== 'string') { yield c; yield* iter(c); }
}
const itertext = (el) => el.children.map((c) => (typeof c === 'string' ? c : itertext(c))).join('');

// ---------------------------------------------------------------- XHTML text

const BLOCK_TAGS = new Set(['address', 'article', 'aside', 'blockquote', 'br', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'td', 'th', 'tr', 'ul']);
const SKIP_TAGS = new Set(['script', 'style', 'head', 'title']);
const HEADING_TAGS = new Set(['h1', 'h2', 'h3']);
const INVISIBLE = /[­​‌‍⁠﻿]/g;
const NOTE_MARK = /^[\s\d*†‡§¶,\-–]{1,6}$/u;
const ws = (s) => s.replace(/\s+/g, ' ').trim();

export function cleanText(text) {
  const t = text.normalize('NFC').replace(INVISIBLE, '').replace(/ /g, ' ').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = t.split('\n').map((ln) => ln.replace(/[ \t\f\v]+/g, ' ').trim());
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

/** Readable text of one XHTML document, without footnote-reference superscripts and scripts. */
export function xhtmlText(src) {
  const parts = [];
  let skip = 0;
  const sups = [];
  let heading = null;
  let headingBuf = null;
  let docTitle = null;
  let inTitle = false;
  let images = 0;
  const emit = (d) => { parts.push(d); if (headingBuf) headingBuf.push(d); };
  const image = (attrs) => {
    images++;
    const alt = ws(attrs.alt || '').replace(/]/g, ')');
    parts.push(alt ? `\n[Image: ${alt}]\n` : '\n[Image]\n');
  };
  for (const t of tokens(src)) {
    if (t.type === 'start') {
      if (t.name === 'title') inTitle = true;
      if ((t.name === 'img' || t.name === 'image') && !skip) image(t.attrs);
      if (SKIP_TAGS.has(t.name)) skip++;
      else if (t.name === 'sup') sups.push([]);
      else if (BLOCK_TAGS.has(t.name)) parts.push('\n');
      if (HEADING_TAGS.has(t.name) && heading === null && headingBuf === null) headingBuf = [];
    } else if (t.type === 'empty') {
      if (t.name === 'br' || t.name === 'hr') parts.push('\n');
      else if ((t.name === 'img' || t.name === 'image') && !skip) image(t.attrs);
    } else if (t.type === 'end') {
      if (t.name === 'title') inTitle = false;
      if (SKIP_TAGS.has(t.name)) skip = Math.max(0, skip - 1);
      else if (t.name === 'sup' && sups.length) {
        const content = sups.pop().join('');
        if (!NOTE_MARK.test(content)) emit(content);
      } else if (BLOCK_TAGS.has(t.name)) parts.push('\n');
      if (HEADING_TAGS.has(t.name) && headingBuf) {
        heading = ws(headingBuf.join('')) || null;
        headingBuf = null;
      }
    } else {
      if (inTitle && t.text.trim() && !docTitle) docTitle = ws(t.text);
      if (skip) continue;
      if (sups.length) { sups[sups.length - 1].push(t.text); continue; }
      emit(t.text);
    }
  }
  return { text: cleanText(parts.join('')), heading, docTitle, images };
}

// ---------------------------------------------------------------- EPUB

const norm = (p) => path.posix.normalize(p).replace(/^\.\//, '');
const unquote = (s) => { try { return decodeURIComponent(s); } catch (_) { return s; } };

function zipRead(zip, name) {
  const get = zip.get(name) || zip.get(unquote(name));
  if (!get) throw Object.assign(new Error(`Missing ${name} in the EPUB.`), { code: 'ENOENT_ZIP' });
  return get();
}

function epubToc(zip, opfDir, navHref, ncxHref) {
  const labels = new Map();
  const add = (baseDir, href, label) => {
    const p = norm(path.posix.join(baseDir, unquote(href.split('#')[0])));
    const l = ws(label);
    if (l && !labels.has(p)) labels.set(p, l);
  };
  if (navHref) {
    const navPath = norm(path.posix.join(opfDir, navHref));
    try {
      const root = parseXml(zipRead(zip, navPath).toString('utf-8'));
      const navs = [...iter(root)].filter((e) => e.name === 'nav');
      const tocNavs = navs.filter((e) => (e.attrs['epub:type'] || '').split(/\s+/).includes('toc'));
      for (const scope of tocNavs.length ? tocNavs : [root]) {
        for (const e of iter(scope)) if (e.name === 'a' && e.attrs.href) add(path.posix.dirname(navPath), e.attrs.href, itertext(e));
      }
    } catch (err) { if (err.code !== 'ENOENT_ZIP') throw err; }
  }
  if (!labels.size && ncxHref) {
    const ncxPath = norm(path.posix.join(opfDir, ncxHref));
    try {
      const root = parseXml(zipRead(zip, ncxPath).toString('utf-8'));
      for (const point of iter(root)) {
        if (point.name !== 'navPoint') continue;
        let text = null;
        let content = null;
        for (const child of point.children) {
          if (typeof child === 'string') continue;
          if (child.name === 'navLabel') text = itertext(child);
          else if (child.name === 'content') content = child.attrs.src;
        }
        if (text && content) add(path.posix.dirname(ncxPath), content, text);
      }
    } catch (err) { if (err.code !== 'ENOENT_ZIP') throw err; }
  }
  return labels;
}

/** { meta: { title, author, language }, sections: [{ title, source_ref, text, images }] } */
export function readEpub(file) {
  const zip = readZip(fs.readFileSync(file));
  const container = parseXml(zipRead(zip, 'META-INF/container.xml').toString('utf-8'));
  const opfPath = [...iter(container)].find((e) => e.name === 'rootfile').attrs['full-path'];
  const opfDir = path.posix.dirname(opfPath) === '.' ? '' : path.posix.dirname(opfPath);
  const opf = parseXml(zipRead(zip, opfPath).toString('utf-8'));

  const meta = {};
  const manifest = new Map();
  const spine = [];
  let ncxId = null;
  for (const e of iter(opf)) {
    if (['title', 'creator', 'language'].includes(e.name) && !(e.name in meta)) {
      const first = e.children.findIndex((c) => typeof c !== 'string');
      const text = (first < 0 ? e.children : e.children.slice(0, first)).join('');
      if (text) meta[e.name] = text.trim();
    } else if (e.name === 'item') manifest.set(e.attrs.id, { href: e.attrs.href, type: e.attrs['media-type'] || '', props: e.attrs.properties || '' });
    else if (e.name === 'spine') ncxId = e.attrs.toc || null;
    else if (e.name === 'itemref' && (e.attrs.linear ?? 'yes') !== 'no') spine.push(e.attrs.idref);
  }
  const navHref = [...manifest.values()].find((m) => m.props.split(/\s+/).includes('nav'))?.href || null;
  const ncxHref = ncxId ? manifest.get(ncxId)?.href || null : null;
  const toc = epubToc(zip, opfDir, navHref, ncxHref);

  const sections = [];
  let carried = null; // TOC label of a dropped part-title page, inherited by the next document
  for (const idref of spine) {
    const item = manifest.get(idref);
    if (!item || !item.type.includes('html')) continue;
    const p = norm(path.posix.join(opfDir, unquote(item.href)));
    const doc = xhtmlText(zipRead(zip, p).toString('utf-8'));
    if ([...doc.text.trim()].length < 40) { carried = toc.get(p) || carried; continue; }
    const title = toc.get(p) || carried || doc.heading || doc.docTitle || path.posix.basename(p, path.posix.extname(p));
    carried = null;
    sections.push({ title, source_ref: p, text: doc.text, images: doc.images });
  }
  return { meta: { title: meta.title ?? null, author: meta.creator ?? null, language: meta.language ?? null }, sections };
}

/** extract_source.py's slugify: ASCII, hyphens, at most 48 characters, no hyphen at either end. */
function pySlug(value, fallback) {
  const v = value.normalize('NFKD').replace(/[^\x00-\x7F]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 48).replace(/^-+|-+$/g, '');
  return v || fallback;
}

/** Extract an EPUB into <outDir> as extract_source.py does. Returns index.json's content. */
export function extractEpub(src, outDir) {
  const { meta, sections } = readEpub(src);
  if (!sections.length) throw new Error('No readable text sections found.');
  fs.mkdirSync(outDir, { recursive: true });
  for (const f of fs.readdirSync(outDir)) if (f.endsWith('.txt')) fs.unlinkSync(path.join(outDir, f));
  const entries = sections.map((sec, i) => {
    const file = `${String(i + 1).padStart(3, '0')}-${pySlug(sec.title, 'section')}.txt`;
    fs.writeFileSync(path.join(outDir, file), sec.text);
    return { file, title: sec.title, source_ref: sec.source_ref, chars: [...sec.text].length, words: sec.text.split(/\s+/).filter(Boolean).length, images: sec.images || 0 };
  });
  const index = { source_file: path.basename(src), ...meta, sections: entries };
  fs.writeFileSync(path.join(outDir, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
  return index;
}
