#!/usr/bin/env node
// Tabula in-app generation harness (experimental). Builds a source-mode atlas from an EPUB/PDF
// with plain Messages API calls and no agent loop:
//   extract -> read (map, per section) -> design (reduce) -> write (batched prose) -> assemble.
// Usage:
//   node harness/run.mjs --source <book.epub> --id <atlas-id> [--label exp1] [--mock]
//        [--model claude-opus-5-5 | gpt-6.1-terra] [--read-model M] [--design-model M] [--write-model M]
//        [--effort medium] [--max-sections N] [--no-cache] [--install]
// API keys: ANTHROPIC_API_KEY (claude-*) / OPENAI_API_KEY (gpt-*), in the environment or in
// harness/.env.local (gitignored).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LLM, pool, StageError, providerOf, KEY_ENV } from './lib/llm.mjs';
import { loadCorpus, quoteMatches, slug, isBody, resolveAnchor } from './lib/text.mjs';
import { extractPdf } from './lib/extract.mjs';
import {
  READ_SCHEMA, DESIGN_SCHEMA, WRITE_SCHEMA, FIGURES_SCHEMA,
  readPrompt, designPrompt, formatRules, writeSystem, writeUser, figuresUser,
} from './lib/stages.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const SKILL = path.join(ROOT, 'skills', 'tabula-atlas');
const SCRIPTS = path.join(SKILL, 'scripts');

// ---------------------------------------------------------------- args & config

function parseArgs(argv) {
  const a = { model: 'claude-opus-5-5', effort: 'medium', label: 'run', cache: true };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === '--source') a.source = v();
    else if (k === '--id') a.id = v();
    else if (k === '--label') a.label = v();
    else if (k === '--model') a.model = v();
    else if (k === '--read-model') a.readModel = v();
    else if (k === '--design-model') a.designModel = v();
    else if (k === '--write-model') a.writeModel = v();
    else if (k === '--effort') a.effort = v();
    else if (k === '--max-sections') a.maxSections = Number(v());
    else if (k === '--mock') a.mock = true;
    else if (k === '--no-cache') a.cache = false;
    else if (k === '--install') a.install = true;
    else throw new Error(`Unknown argument ${k}`);
  }
  if (!a.source || !a.id) throw new Error('Usage: node harness/run.mjs --source <book.epub> --id <atlas-id> [options]');
  a.readModel ||= a.model;
  a.designModel ||= a.model;
  a.writeModel ||= a.model;
  return a;
}

function loadPrefs() {
  const defaults = { content_language: 'zh-Hant', audience: 'intro', scale: 'full', figures: 'auto' };
  const file = path.join(os.homedir(), 'Documents', 'Tabula', 'preferences.json');
  try { return { ...defaults, ...JSON.parse(fs.readFileSync(file, 'utf-8')) }; } catch (_) { return defaults; }
}

const py = (script, args) => execFileSync('python3', [path.join(SCRIPTS, script), ...args], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const log = (...m) => console.log('[harness]', ...m);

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
    meta: { title: book.title, subtitle: '', author: book.author },
    regions, figures: [], nodes,
    edges: nodes.slice(1).map((n, i) => ({ from: nodes[i].id, to: n.id, strength: 'strong', relation: 'mock' })),
    chapters: nodes.map((n, i) => ({ section_files: [n.section_file], label: `Ch. ${i + 1}`, title: notes[i].title, subtitle: '', group: '', summary: n.gist, primary_node_ids: [n.id], referenced_node_ids: [] })),
  };
};

// ---------------------------------------------------------------- assemble + deterministic repairs

function assemble({ id, prefs, design, written, bios, notes, corpus, repairs }) {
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
    const numbered = /^Ch\.\s/.test(c.label);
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
  const meta = { id, mode: 'source', title: design.meta.title, author: design.meta.author, source_type: 'book', language: prefs.content_language };
  if (design.meta.subtitle) meta.subtitle = design.meta.subtitle;
  return { schema_version: '1.0', meta, regions, nodes, edges, chapters, figures };
}

// ---------------------------------------------------------------- main

async function main() {
  const args = parseArgs(process.argv);
  const envFile = path.join(HERE, '.env.local');
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  if (!args.mock) {
    for (const provider of new Set([args.readModel, args.designModel, args.writeModel].map(providerOf))) {
      if (!process.env[KEY_ENV[provider]]) throw new Error(`${KEY_ENV[provider]} is not set (environment or harness/.env.local). Use --mock to test the pipeline without it.`);
    }
  }

  const prefs = loadPrefs();
  const runDir = path.join(HERE, 'runs', `${stamp()}-${args.id}-${args.label}${args.mock ? '-mock' : ''}`);
  const sourceDir = path.join(runDir, 'source');
  fs.mkdirSync(runDir, { recursive: true });
  const llm = new LLM({ cacheDir: path.join(HERE, '.cache'), mock: args.mock, useCache: args.cache });
  const t0 = Date.now();
  const save = (name, data) => fs.writeFileSync(path.join(runDir, name), typeof data === 'string' ? data : JSON.stringify(data, null, 2));

  // 1. extract (PDF in JS via pdf.js, as the desktop app will; EPUB still through the skill's Python script)
  if (args.source.toLowerCase().endsWith('.pdf')) await extractPdf(args.source, sourceDir);
  else py('extract_source.py', [args.source, sourceDir]);
  const index = JSON.parse(fs.readFileSync(path.join(sourceDir, 'index.json'), 'utf-8'));
  const book = { title: index.title || args.id, author: index.author || 'Unknown' };
  let body = index.sections.filter(isBody).map((s) => ({ ...s, text: fs.readFileSync(path.join(sourceDir, s.file), 'utf-8') }));
  if (args.maxSections) body = body.slice(0, args.maxSections);
  const corpus = loadCorpus(sourceDir);
  const sectionsById = new Map(body.map((s) => [s.file, s]));
  log(`extract: ${index.sections.length} sections, ${body.length} body sections, prefs=${JSON.stringify(prefs)}`);

  // 2. read (map). Quotes come back as first/last-word anchors and are cut from the text locally.
  // A content-filtered section is retried without quotes, then skipped, instead of failing the run.
  const filtered = [];
  let quoteSeq = 0;
  const notes = await pool(body, 4, async (s) => {
    const call = (withQuotes) => {
      const { system, user } = readPrompt({ book, section: s, withQuotes });
      return llm.json({ stage: 'read', label: `${s.file}${withQuotes ? '' : ' (no quotes)'}`, model: args.readModel, effort: args.effort, system, user, schema: READ_SCHEMA, maxTokens: 16000, mockFn: () => mockRead(s) });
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
    return { file: s.file, title: s.title, quotes_asked: asked, ...n };
  });
  save('notes.json', notes);
  const asked = notes.reduce((a, n) => a + n.quotes_asked, 0);
  const located = notes.reduce((a, n) => a + n.quotes.length, 0);
  log(`read: ${notes.length} sections, ${located}/${asked} quote anchors located verbatim${filtered.length ? `, content filter: ${filtered.join('; ')}` : ''}`);

  // 3. design (reduce)
  const rules = formatRules(SKILL);
  const dp = designPrompt({ book, sections: body, notes, prefs, rules });
  const design = await llm.json({ stage: 'design', label: 'design', model: args.designModel, effort: args.effort, ...dp, schema: DESIGN_SCHEMA, maxTokens: 64000, mockFn: () => mockDesign(book, notes) });
  save('design.json', design);
  log(`design: ${design.regions.length} regions, ${design.nodes.length} nodes, ${design.edges.length} edges, ${design.chapters.length} chapters, ${design.figures.length} figures`);

  // 4. write (batched prose; shared system prefix is cached)
  const batches = [];
  for (const n of design.nodes) {
    const last = batches[batches.length - 1];
    if (last && last.length < 5) last.push(n); else batches.push([n]);
  }
  const system = writeSystem({ rules, prefs, design });
  const quotesBySection = new Map(notes.map((n) => [n.file, n.quotes]));
  const quoteById = new Map(notes.flatMap((n) => n.quotes.map((q) => [q.id, q.text])));
  const writtenBatches = await pool(batches, 3, async (batch, i) => {
    const candidates = [...new Set(batch.map((n) => n.section_file))].flatMap((f) => (quotesBySection.get(f) || []).map((q) => ({ ...q, file: f })));
    const request = () => llm.json({
      stage: 'write', label: `batch-${i + 1}`, model: args.writeModel, effort: args.effort, system,
      user: writeUser({ batch, sectionsById, design, candidates }), schema: WRITE_SCHEMA, maxTokens: 32000,
      mockFn: () => ({ nodes: batch.map((n) => ({ id: n.id, content_md: n.gist, excerpt_quote_id: quotesBySection.get(n.section_file)?.[0]?.id || '', excerpt_attribution: book.author })) }),
    });
    try {
      return await request();
    } catch (err) {
      if (!(err instanceof StageError) || err.kind !== 'content_filter') throw err;
      filtered.push(`write batch-${i + 1}: filtered, nodes fall back to their gist`);
      return { nodes: [] };
    }
  });
  const written = new Map(writtenBatches.flatMap((b) => b.nodes).map((n) => [n.id, { ...n, excerpt_text: quoteById.get(n.excerpt_quote_id) || '' }]));
  let bios = new Map();
  if (design.figures.length) {
    const f = await llm.json({ stage: 'write', label: 'figures', model: args.writeModel, effort: args.effort, system, user: figuresUser({ design, notes }), schema: FIGURES_SCHEMA, maxTokens: 32000, mockFn: () => ({ figures: [] }) });
    bios = new Map(f.figures.map((x) => [x.id, x.bio_md]));
  }
  save('written.json', Object.fromEntries(written));

  // 5. assemble, lay out, validate
  const repairs = {};
  const atlas = assemble({ id: args.id, prefs, design, written, bios, notes, corpus, repairs });
  const atlasPath = path.join(runDir, 'atlas.json');
  save('atlas.json', atlas);
  const layoutOut = py('layout_atlas.py', [atlasPath, '--all']);
  let validateOut;
  let valid = true;
  try { validateOut = py('validate_atlas.py', [atlasPath, sourceDir]); } catch (e) { valid = false; validateOut = `${e.stdout || ''}${e.stderr || ''}`; }
  save('validate.txt', `${layoutOut}\n${validateOut}`);

  // metrics
  const stages = llm.summary();
  const total = Object.values(stages).reduce((a, s) => ({ cost: a.cost + s.cost, input: a.input + s.input + s.cacheWrite + s.cacheRead, output: a.output + s.output }), { cost: 0, input: 0, output: 0 });
  const final = JSON.parse(fs.readFileSync(atlasPath, 'utf-8'));
  const excerpts = final.nodes.filter((n) => n.excerpt).length;
  const metrics = {
    run: path.basename(runDir), source: path.basename(args.source), mock: Boolean(args.mock), prefs,
    models: { read: args.readModel, design: args.designModel, write: args.writeModel }, effort: args.effort,
    wall_seconds: Math.round((Date.now() - t0) / 1000), cost_usd: Number(total.cost.toFixed(4)), tokens: total, stages,
    result: { valid, nodes: final.nodes.length, edges: final.edges.length, regions: final.regions.length, chapters: final.chapters.length, figures: final.figures.length, excerpts, quote_anchors_located: `${located}/${asked}` },
    content_filter: filtered, repairs, validator: validateOut.trim().split('\n').slice(0, 12),
  };
  save('metrics.json', metrics);
  log(`done in ${metrics.wall_seconds}s, $${metrics.cost_usd}, valid=${valid}, ${excerpts} excerpts, repairs=${JSON.stringify(repairs)}`);
  log(validateOut.trim().split('\n')[0]);
  log(`run dir: ${runDir}`);

  if (args.install && valid) {
    const dir = process.env.TABULA_ARCHIVE_DIR || path.join(os.homedir(), 'Documents', 'Tabula', 'atlases');
    const installed = { ...final, meta: { ...final.meta, id: `${args.id}-harness` } };
    const tmp = path.join(dir, `${args.id}-harness.atlas.json.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(installed, null, 2));
    fs.renameSync(tmp, path.join(dir, `${args.id}-harness.atlas.json`));
    log(`installed as ${args.id}-harness`);
  }
}

main().catch((err) => {
  console.error(`[harness] ${err instanceof StageError ? 'stage failed' : 'error'}: ${err.message}`);
  process.exit(1);
});
