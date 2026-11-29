// The atlas generation pipeline, shared by the CLI harness (harness/run.mjs) and the desktop app
// (desktop/make.js):
//   extract -> read (map, per section) -> design (reduce) -> write (batched prose) -> assemble
//   -> portraits -> lay out and validate.
// No agent loop: plain structured API calls, cached on disk by request hash, so a stopped or failed
// run resumes without paying again for finished calls.
import fs from 'node:fs';
import path from 'node:path';
import { LLM, pool, StageError } from './llm.mjs';
import { loadCorpus, quoteMatches, slug, isBody, resolveAnchor } from './text.mjs';
import { extractPdf } from './extract.mjs';
import { findPortraits, modelPicker, applyPortraits } from './portraits.mjs';
import {
  READ_SCHEMA, DESIGN_SCHEMA, WRITE_SCHEMA, FIGURES_SCHEMA,
  readPrompt, designPrompt, formatRules, writeSystem, writeUser, figuresUser,
} from './stages.mjs';
import { ROOT, SKILL_DIR, layoutAndValidate } from './common.mjs';
import { extractEpub } from './epub.mjs';

export { ROOT, SKILL_DIR };
export { makeDomainAtlas, DOMAIN_STAGES } from './domain.mjs';

export const STAGES = ['extract', 'read', 'design', 'write', 'portraits', 'check'];

/** A file's language tag ("en-US", "zh-TW", "zh_CN") as a guide language code; English when unknown. */
export function normalizeLanguage(tag) {
  const t = String(tag || '').replace('_', '-');
  if (/^zh-(Hant|TW|HK|MO)/i.test(t)) return 'zh-Hant';
  if (/^zh/i.test(t)) return 'zh-Hans';
  return t.split('-')[0].toLowerCase() || 'en';
}

// ---------------------------------------------------------------- extract + inspect

/** Extract a source into <workDir>/source once; later calls reuse it. Returns index.json. */
export async function extract({ source, workDir, skillDir = SKILL_DIR }) {
  const sourceDir = path.join(workDir, 'source');
  const indexFile = path.join(sourceDir, 'index.json');
  if (!fs.existsSync(indexFile)) {
    fs.mkdirSync(sourceDir, { recursive: true });
    // Both formats in JS (pdf.js; a small zip reader for EPUB), so the app needs no Python.
    if (source.toLowerCase().endsWith('.pdf')) await extractPdf(source, sourceDir);
    else extractEpub(source, sourceDir);
  }
  return JSON.parse(fs.readFileSync(indexFile, 'utf-8'));
}

/** What the app shows before generating: title, author and the body / apparatus split. */
export async function inspectSource({ source, workDir, skillDir = SKILL_DIR }) {
  const index = await extract({ source, workDir, skillDir });
  const sections = index.sections.map((s) => ({ file: s.file, title: s.title, source_ref: s.source_ref || '', words: s.words || 0, body: isBody(s) }));
  return {
    title: index.title || null,
    author: index.author || null,
    language: index.language || null,
    split: index.split || 'outline',
    sections,
    bodyWords: sections.filter((s) => s.body).reduce((a, s) => a + s.words, 0),
  };
}

// ---------------------------------------------------------------- mock responses (plumbing tests)

const SENTENCE = /[^.!?\n]{40,280}[.!?]/g;
const mockRead = (s) => {
  const sentences = (s.text.match(SENTENCE) || []).filter((t) => !/[一-鿿]/.test(t)).map((t) => t.trim().split(/\s+/));
  return {
    argument: sentences.slice(0, 3).map((w) => w.join(' ')).join(' '),
    landmarks: [{ name: s.title, gist: sentences[0]?.join(' ') || s.title }],
    people: [],
    back_references: [],
    quotes: sentences.slice(0, 2).map((w) => ({ start: w.slice(0, 6).join(' '), end: w.slice(-4).join(' '), why: 'mock' })),
  };
};
const mockDesign = (book, notes) => {
  const regions = [0, 1, 2].map((i) => ({ id: `region-${i + 1}`, title: `Region ${i + 1}`, short_label: `R${i + 1}`, subtitle: 'Mock region', latin_title: '' }));
  const nodes = notes.map((n, i) => ({
    id: slug(n.title, `node-${i}`), title: n.title, region_id: regions[Math.min(2, Math.floor((i * 3) / notes.length))].id,
    section_file: n.file, location_tag: `Ch. ${i + 1}`, figure_ids: [], gist: n.landmarks[0]?.gist || n.title,
  }));
  return {
    meta: { title: book.title, subtitle: '', author: book.author, source_type: 'book' },
    regions, figures: [], nodes,
    edges: nodes.slice(1).map((n, i) => ({ from: nodes[i].id, to: n.id, strength: 'strong', relation: 'mock' })),
    chapters: nodes.map((n, i) => ({ section_files: [n.section_file], label: `Ch. ${i + 1}`, title: notes[i].title, subtitle: '', group: '', summary: n.gist, primary_node_ids: [n.id], referenced_node_ids: [] })),
  };
};

// ---------------------------------------------------------------- assemble + deterministic repairs

export function assemble({ id, prefs, design, written, bios, corpus, repairs }) {
  const bump = (k, n = 1) => { repairs[k] = (repairs[k] || 0) + n; };
  const regions = design.regions.map((r, i) => {
    const out = { id: r.id, title: r.title, order: i + 1 };
    for (const k of ['short_label', 'subtitle', 'latin_title']) if (r[k]) out[k] = r[k];
    return out;
  });
  const regionIds = new Set(regions.map((r) => r.id));
  const figures = design.figures.map((f, i) => {
    const out = { id: f.id, order: i + 1, name: f.name, role: f.role, bio_md: bios.get(f.id) || f.role };
    if (f.summary_role) out.summary_role = f.summary_role;
    return out;
  });
  const figureIds = new Set(figures.map((f) => f.id));

  // chapters: ids, order (front matter before the first numbered chapter is order 0)
  let seenNumbered = false;
  const chapters = design.chapters.map((c, i) => {
    const numbered = /^(Ch|Sec)\.\s/.test(c.label);
    if (numbered) seenNumbered = true;
    const out = { id: `ch-${String(i + 1).padStart(2, '0')}`, order: numbered || seenNumbered ? i + 1 : 0, label: c.label, title: c.title, summary: c.summary, primary_node_ids: [...c.primary_node_ids], referenced_node_ids: [...c.referenced_node_ids], _files: c.section_files };
    if (c.subtitle) out.subtitle = c.subtitle;
    if (c.group) out.group = c.group;
    return out;
  });
  const chapterByFile = new Map(chapters.flatMap((c) => c._files.map((f) => [f, c])));

  const seen = new Set();
  const nodes = [];
  for (const n of design.nodes) {
    if (seen.has(n.id)) { bump('duplicate_node_dropped'); continue; }
    seen.add(n.id);
    const w = written.get(n.id);
    if (!w) bump('node_prose_missing');
    const node = {
      id: n.id, order: nodes.length + 1, title: n.title,
      region_id: regionIds.has(n.region_id) ? n.region_id : (bump('unknown_region_fixed'), regions[0].id),
      location_tag: n.location_tag,
      figure_ids: n.figure_ids.filter((f) => figureIds.has(f) || (bump('unknown_figure_dropped'), false)),
      content_md: w?.content_md || n.gist,
    };
    const ex = w?.excerpt_text?.trim();
    if (ex) {
      if (quoteMatches(ex, corpus)) {
        const ch = chapterByFile.get(n.section_file);
        const location = !ch ? n.location_tag : ch.label === ch.title ? ch.label : `${ch.label} · ${ch.title}`;
        node.excerpt = { text: ex, location, verified: true };
        if (w.excerpt_attribution) node.excerpt.attribution = w.excerpt_attribution;
      } else bump('excerpt_failed_verification_dropped');
    }
    node._file = n.section_file;
    nodes.push(node);
  }
  const nodeIds = new Set(nodes.map((n) => n.id));

  const pairs = new Set();
  const edges = [];
  for (const e of design.edges) {
    const key = `${e.from}>${e.to}`;
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) { bump('dangling_edge_dropped'); continue; }
    if (e.from === e.to) { bump('self_edge_dropped'); continue; }
    if (pairs.has(key)) { bump('duplicate_edge_dropped'); continue; }
    pairs.add(key);
    edges.push({ from: e.from, to: e.to, strength: e.strength, relation: e.relation });
  }

  for (const c of chapters) {
    const p = c.primary_node_ids.filter((x) => nodeIds.has(x) || (bump('chapter_unknown_node_dropped'), false));
    const r = c.referenced_node_ids.filter((x) => (nodeIds.has(x) && !p.includes(x)) || (bump('chapter_ref_dropped'), false));
    c.primary_node_ids = [...new Set(p)];
    c.referenced_node_ids = [...new Set(r)];
  }
  const primaryAnywhere = new Set(chapters.flatMap((c) => c.primary_node_ids));
  for (const n of nodes) {
    if (primaryAnywhere.has(n.id)) continue;
    const ch = chapterByFile.get(n._file) || chapters[0];
    ch.referenced_node_ids = ch.referenced_node_ids.filter((x) => x !== n.id);
    ch.primary_node_ids.push(n.id);
    bump('node_made_primary_in_its_chapter');
  }
  const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
  repairs.isolated_nodes_left = nodes.filter((n) => !linked.has(n.id)).length;

  for (const n of nodes) delete n._file;
  for (const c of chapters) delete c._files;
  const meta = { id, mode: 'source', title: design.meta.title, author: design.meta.author, source_type: design.meta.source_type || 'book', language: prefs.content_language };
  if (design.meta.subtitle) meta.subtitle = design.meta.subtitle;
  return { schema_version: '1.0', meta, regions, nodes, edges, chapters, figures };
}

// ---------------------------------------------------------------- the run

/**
 * Generate an atlas. Options:
 *   source, id, workDir (run folder; reuses an earlier extraction), cacheDir (response cache),
 *   prefs, models { read, design, write }, effort, keys { openai, anthropic, google }, mock, useCache,
 *   exclude / include (section files to leave out / to read although they look like apparatus),
 *   maxSections, portraits (default true),
 *   signal (AbortSignal), maxCostUsd, onProgress({ stage, done, total, spent }), skillDir.
 * Returns { atlas, valid, validateOut, metrics }. Throws StageError with a kind the app can explain
 * ('auth', 'quota', 'budget', 'aborted', 'content_filter', ...).
 */
export async function makeAtlas(opts) {
  let { prefs } = opts;
  const {
    source, id, workDir, cacheDir, models, effort = 'medium', keys = {}, mock = false, useCache = true,
    exclude = [], include = [], maxSections, portraits = true, signal = null, maxCostUsd = null, onProgress = () => {}, skillDir = SKILL_DIR,
  } = opts;
  const t0 = Date.now();
  const progress = { stage: 'extract', done: 0, total: 1, spent: 0 };
  const emit = (patch) => { Object.assign(progress, patch); onProgress({ ...progress }); };
  const llm = new LLM({ cacheDir, mock, mockDelayMs: opts.mockDelayMs || 0, useCache, keys, signal, maxCostUsd, onCall: (_c, spent) => emit({ spent }) });
  fs.mkdirSync(workDir, { recursive: true });
  const save = (name, data) => fs.writeFileSync(path.join(workDir, name), typeof data === 'string' ? data : JSON.stringify(data, null, 2));
  const sourceDir = path.join(workDir, 'source');

  // 1. extract
  emit({ stage: 'extract', done: 0, total: 1 });
  const index = await extract({ source, workDir, skillDir });
  // "Same as the book": the language the extractor detected, else English.
  if (prefs.content_language === 'source') prefs = { ...prefs, content_language: normalizeLanguage(index.language) };
  const book = { title: index.title || id, author: index.author || 'Unknown' };
  const skip = new Set(exclude);
  const force = new Set(include);
  let body = index.sections.filter((s) => (isBody(s) || force.has(s.file)) && !skip.has(s.file)).map((s) => ({ ...s, text: fs.readFileSync(path.join(sourceDir, s.file), 'utf-8') }));
  if (maxSections) body = body.slice(0, maxSections);
  if (!body.length) throw new StageError('No body text to read: every section was left out or looked like front or back matter.');
  const corpus = loadCorpus(sourceDir);
  const sectionsById = new Map(body.map((s) => [s.file, s]));
  emit({ done: 1 });

  // 2. read (map). Quotes come back as first/last-word anchors and are cut from the text locally.
  // A content-filtered section is retried without quotes, then skipped, instead of failing the run.
  const filtered = [];
  let quoteSeq = 0;
  let readDone = 0;
  emit({ stage: 'read', done: 0, total: body.length });
  const notes = await pool(body, 4, async (s) => {
    const call = (withQuotes) => {
      const { system, user } = readPrompt({ book, section: s, withQuotes });
      return llm.json({ stage: 'read', label: `${s.file}${withQuotes ? '' : ' (no quotes)'}`, model: models.read, effort, system, user, schema: READ_SCHEMA, maxTokens: 16000, mockFn: () => mockRead(s) });
    };
    let n;
    try {
      n = await call(true);
    } catch (err) {
      if (!(err instanceof StageError) || err.kind !== 'content_filter') throw err;
      filtered.push(`${s.file}: filtered with quotes`);
      try {
        n = await call(false);
      } catch (err2) {
        if (!(err2 instanceof StageError) || err2.kind !== 'content_filter') throw err2;
        filtered.push(`${s.file}: filtered without quotes, skipped`);
        n = { argument: '', landmarks: [], people: [], back_references: [], quotes: [] };
      }
    }
    const asked = n.quotes.length;
    n.quotes = n.quotes
      .map((q) => ({ why: q.why, text: resolveAnchor(s.text, q.start, q.end) }))
      .filter((q) => q.text && quoteMatches(q.text, corpus))
      .map((q) => ({ id: `q${++quoteSeq}`, ...q }));
    emit({ done: ++readDone });
    return { file: s.file, title: s.title, quotes_asked: asked, ...n };
  });
  save('notes.json', notes);
  const asked = notes.reduce((a, n) => a + n.quotes_asked, 0);
  const located = notes.reduce((a, n) => a + n.quotes.length, 0);

  // 3. design (reduce)
  emit({ stage: 'design', done: 0, total: 1 });
  const rules = formatRules(skillDir);
  const dp = designPrompt({ book, sections: body, notes, prefs, rules });
  const design = await llm.json({ stage: 'design', label: 'design', model: models.design, effort, ...dp, schema: DESIGN_SCHEMA, maxTokens: 64000, mockFn: () => mockDesign(book, notes) });
  save('design.json', design);
  emit({ done: 1 });

  // 4. write (batched prose; shared system prefix is cached)
  const batches = [];
  for (const n of design.nodes) {
    const last = batches[batches.length - 1];
    if (last && last.length < 5) last.push(n); else batches.push([n]);
  }
  const system = writeSystem({ rules, prefs, design });
  const quotesBySection = new Map(notes.map((n) => [n.file, n.quotes]));
  const quoteById = new Map(notes.flatMap((n) => n.quotes.map((q) => [q.id, q.text])));
  let written = 0;
  emit({ stage: 'write', done: 0, total: design.nodes.length });
  const writtenBatches = await pool(batches, 3, async (batch, i) => {
    const candidates = [...new Set(batch.map((n) => n.section_file))].flatMap((f) => (quotesBySection.get(f) || []).map((q) => ({ ...q, file: f })));
    let out;
    try {
      out = await llm.json({
        stage: 'write', label: `batch-${i + 1}`, model: models.write, effort, system,
        user: writeUser({ batch, sectionsById, design, candidates }), schema: WRITE_SCHEMA, maxTokens: 32000,
        mockFn: () => ({ nodes: batch.map((n) => ({ id: n.id, content_md: n.gist, excerpt_quote_id: quotesBySection.get(n.section_file)?.[0]?.id || '', excerpt_attribution: book.author })) }),
      });
    } catch (err) {
      if (!(err instanceof StageError) || err.kind !== 'content_filter') throw err;
      filtered.push(`write batch-${i + 1}: filtered, nodes fall back to their gist`);
      out = { nodes: [] };
    }
    written += batch.length;
    emit({ done: written });
    return out;
  });
  const writtenMap = new Map(writtenBatches.flatMap((b) => b.nodes).map((n) => [n.id, { ...n, excerpt_text: quoteById.get(n.excerpt_quote_id) || '' }]));
  let bios = new Map();
  if (design.figures.length) {
    const f = await llm.json({ stage: 'write', label: 'figures', model: models.write, effort, system, user: figuresUser({ design, notes }), schema: FIGURES_SCHEMA, maxTokens: 32000, mockFn: () => ({ figures: [] }) });
    bios = new Map(f.figures.map((x) => [x.id, x.bio_md]));
  }
  save('written.json', Object.fromEntries(writtenMap));

  // 5. assemble
  const repairs = {};
  const atlas = assemble({ id, prefs, design, written: writtenMap, bios, corpus, repairs });

  // 5b. portraits: Wikidata match by life years (model only for ambiguous names), free-licence
  // Commons thumbnails embedded with their credit. Skipped in mock mode (no network).
  let portraitReport = null;
  if (!mock && portraits && prefs.figures !== 'no' && atlas.figures.length) {
    emit({ stage: 'portraits', done: 0, total: atlas.figures.length });
    const r = await findPortraits(atlas.figures, { cacheDir, pick: modelPicker(llm, { model: models.design, effort: 'low' }) });
    const added = applyPortraits(atlas, r.found);
    portraitReport = { added, of: atlas.figures.length, wikimedia_requests: r.requests, throttled: r.throttled, report: r.report };
    emit({ done: atlas.figures.length });
  }

  // 6. lay out and validate
  emit({ stage: 'check', done: 0, total: 1 });
  save('atlas.json', atlas);
  const { atlas: final, valid, validateOut } = layoutAndValidate({ workDir, skillDir, sourceDir });
  emit({ done: 1 });

  const stages = llm.summary();
  const total = Object.values(stages).reduce((a, s) => ({ cost: a.cost + s.cost, input: a.input + s.input + s.cacheWrite + s.cacheRead, output: a.output + s.output }), { cost: 0, input: 0, output: 0 });
  const metrics = {
    run: path.basename(workDir), source: path.basename(source), mock: Boolean(mock), prefs,
    models, effort,
    wall_seconds: Math.round((Date.now() - t0) / 1000), cost_usd: Number(total.cost.toFixed(4)), tokens: total, stages,
    result: { valid, nodes: final.nodes.length, edges: final.edges.length, regions: final.regions.length, chapters: final.chapters.length, figures: final.figures.length, excerpts: final.nodes.filter((n) => n.excerpt).length, quote_anchors_located: `${located}/${asked}` },
    content_filter: filtered, repairs, portraits: portraitReport, validator: validateOut.trim().split('\n').slice(0, 12),
  };
  save('metrics.json', metrics);
  return { atlas: final, valid, validateOut, metrics };
}
