// Text helpers mirroring scripts/validate_atlas.py so excerpts are checked the same way.
import fs from 'node:fs';
import path from 'node:path';

export function norm(s) {
  return s
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function loadCorpus(sourceDir) {
  const files = fs.readdirSync(sourceDir).filter((f) => f.endsWith('.txt')).sort();
  return norm(files.map((f) => fs.readFileSync(path.join(sourceDir, f), 'utf-8')).join('\n'));
}

/** Same rule as the validator: split on ellipses / bracketed insertions, every piece >= 18 chars must match. */
export function quoteMatches(quote, corpus) {
  const parts = quote.split(/…|\.\.\.|\[[^\]]+\]/).map((p) => p.trim()).filter((p) => p.length >= 18);
  if (!parts.length) return corpus.includes(norm(quote));
  return parts.every((p) => corpus.includes(norm(p)));
}

export function slug(s, fallback = 'item') {
  const out = s
    .normalize('NFKD')
    .replace(/[^\x00-\x7F]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 48);
  return out || fallback;
}

// Characters that differ between the model's rendering and the printed text.
const FLEX = { "'": "['’‘]", '’': "['’‘]", '‘': "['’‘]", '"': '["“”]', '“': '["“”]', '”': '["“”]', '-': '[-–—]', '–': '[-–—]', '—': '[-–—]' };
const anchorRegex = (words) =>
  words
    .trim()
    .split(/\s+/)
    .map((w) => [...w].map((ch) => FLEX[ch] || ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(''))
    .join('\\s+');

/**
 * Locate a passage from its first and last words and return the exact text between them, so an
 * excerpt is verbatim by construction and the model never has to reproduce the passage itself.
 */
export function resolveAnchor(text, start, end, maxChars = 900) {
  if (!start?.trim() || !end?.trim()) return null;
  const s = new RegExp(anchorRegex(start)).exec(text);
  if (!s) return null;
  const tail = text.slice(s.index, s.index + maxChars);
  const e = new RegExp(anchorRegex(end)).exec(tail.slice(Math.max(0, s[0].length - end.length)));
  if (!e) return null;
  const stop = Math.max(0, s[0].length - end.length) + e.index + e[0].length;
  return tail.slice(0, stop).replace(/\s+/g, ' ').trim();
}

const APPARATUS = /^(title page|title$|half title|front matter|copyright|contents|table of contents|index|notes?( \d+)?|bibliography|references|acknowledg|about the author|newsletter|dedication|epigraph|permissions|also by|praise for|reviews?$|(photo|illustration|image|picture) credits|credits$|cover|glossary|formulary|answers to|solutions to|(annotated )?further reading|physical constants)/i;
// Leading numbering and "Appendix II" prefixes are ignored when matching ("12 Acknowledgments", "Appendix III Glossary").
const NUMBERING = /^((appendix|chapter|part)\s+[\dIVXLCA-Z]{1,6}\b[.:]?\s*|\d{1,3}(\.\d+)*\.?\s+)/i;

/** Body vs apparatus (see plugins/tabula/skills/tabula-atlas/references/source-mode.md step 1). */
export function isBody(section) {
  if (APPARATUS.test(section.title.trim().replace(NUMBERING, ''))) return false;
  return section.words >= 150;
}
