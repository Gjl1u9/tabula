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

const APPARATUS = /^(title page|copyright|contents|table of contents|index|notes?( \d+)?|bibliography|references|acknowledg|about the author|newsletter|dedication|epigraph|permissions|also by|praise for|cover)/i;

/** Body vs apparatus (see skills/tabula-atlas/references/source-mode.md step 1). */
export function isBody(section) {
  if (APPARATUS.test(section.title.trim())) return false;
  return section.words >= 150;
}
