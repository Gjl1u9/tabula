// Domain atlases: a field across time, drafted from the model's knowledge and then fact-checked
// in a second, separate layer before it ships (AGENTS.md Invariant #4):
//   draft -> write (prose) -> fact-check -> revise -> portraits -> lay out and validate.
// Fact-check: Tabula looks every reading and figure up in open databases (factcheck.mjs), the
// model researches each region's claims with its provider's web search and the findings become
// structured verdicts, Tabula opens every proposed reading URL, and the verdicts are applied in code.
import fs from 'node:fs';
import path from 'node:path';
import { LLM, pool, StageError } from './llm.mjs';
import { slug } from './text.mjs';
import { findPortraits, modelPicker, applyPortraits } from './portraits.mjs';
import { formatRules, prefsText } from './stages.mjs';
import { gatherEvidence, confirmUrl, applyVerdicts, doiLookup } from './factcheck.mjs';
import { SKILL_DIR, layoutAndValidate } from './common.mjs';

export const DOMAIN_STAGES = ['draft', 'write', 'factcheck', 'portraits', 'check'];

const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const str = { type: 'string' };
const int = { type: 'integer' };
const arr = (items) => ({ type: 'array', items });
const KIND = { type: 'string', enum: ['book', 'paper', 'essay', 'report', 'article'] };

// ---------------------------------------------------------------- draft

export const DRAFT_SCHEMA = obj({
  meta: obj({ title: str, subtitle: str, axis: { type: 'string', enum: ['history', 'concepts'] }, span_label: str }),
  eras: arr(obj({ id: str, label: str, start_year: int, end_year: int })),
  regions: arr(obj({ id: str, title: str, short_label: str, subtitle: str, latin_title: str })),
  figures: arr(obj({ id: str, name: str, role: str, summary_role: str })),
  nodes: arr(obj({ id: str, title: str, region_id: str, year: int, year_end: int, figure_ids: arr(str), gist: str })),
  edges: arr(obj({ from: str, to: str, strength: { type: 'string', enum: ['strong', 'weak'] }, relation: str })),
  readings: arr(obj({
    title: str, authors: str, year: int, kind: KIND, source: str, title_translated: str, group: str, summary: str,
    primary_node_ids: arr(str), referenced_node_ids: arr(str),
  })),
});

/** The Draft section of the skill's domain-mode reference (its fact-check section is this file's job). */
function draftRules(skillDir) {
  const text = fs.readFileSync(path.join(skillDir, 'references', 'domain-mode.md'), 'utf-8');
  const start = text.indexOf('## 2. Draft');
  const end = text.indexOf('## 3.');
  return start >= 0 ? text.slice(start, end > start ? end : undefined).trim() : text;
}

/** The reader's reading choices for the draft: none, or which kinds and publication years. */
function readingsRule(prefs, scope) {
  if (prefs.readings === 'no') return '- readings: return []; the reader asked for no recommended readings. Ignore the readings rules below.\n';
  const kinds = prefs.reading_kinds && prefs.reading_kinds.length ? prefs.reading_kinds : null;
  const years = scope.reading_years;
  if (!kinds && !years) return '';
  return `- readings are limited by the reader: ${kinds ? `only these kinds: ${kinds.join(', ')}` : 'any kind'}${years ? `; published ${years[0]}–${years[1]}` : ''}. ` +
    'List fewer than 10 when few canonical works fit; a landmark whose works fall outside the limits is primary in no reading.\n';
}

export function draftPrompt({ scope, prefs, rules, domainRules }) {
  const system =
    'You design Tabula reading atlases of knowledge fields. Follow the format reference and the domain rules exactly; they are the contract the output is validated against. ' +
    'Draft from established scholarship only: every year, attribution and reading must be one you are confident a fact-checker will confirm. A separate pass checks everything against authoritative sources and removes what it cannot confirm.\n\n' +
    `<format_reference>\n${rules}\n</format_reference>\n\n<domain_rules>\n${domainRules}\n</domain_rules>`;
  const span = scope.years ? `${scope.years[0]}–${scope.years[1]}` : 'not given';
  const shape = scope.axis === 'history' ? 'The reader chose a timeline: axis must be `history`.\n'
    : scope.axis === 'concepts' ? 'The reader chose a map of concepts: axis must be `concepts`, with no eras and no node years.\n' : '';
  const user =
    `Field: ${scope.field}\nFocus: ${scope.focus || 'its core ideas and how they lead to one another'}\nSpan of years: ${span}\n${shape}${prefsText(prefs)}\n\n` +
    'Draft the atlas structure, without node prose:\n' +
    '- meta: title (the field, in the content language), subtitle (the angle, in the content language), axis, span_label.\n' +
    '  axis `history` maps how the field developed over time: choose it when a span of years is given, or when the field is best understood through its development (a science, a school of thought, a technology). ' +
    'axis `concepts` maps how its ideas depend on one another, from foundations to advanced topics, with no timeline: choose it when the angle asks to leave history out, or when the field is a body of knowledge learned by prerequisites (the branches of mathematics, a programming discipline). ' +
    'span_label: the years for `history` (such as `1776–2020s`), "" for `concepts`.\n' +
    '- eras (2-6, `history` only; [] for `concepts`): consecutive, non-overlapping integer ranges covering the span, cut where the field\'s character changes; labels in English.\n' +
    '- regions (2-6): subfields, branches or schools. For `history`, the region whose landmarks are most recent goes last; every era is drawn at the same width, so a region holds about three landmarks per era: spread a busy period across regions, or cut the eras so it gets more than one. For `concepts`, order regions from the most foundational to the most advanced, and keep each to about seven landmarks.\n' +
    '- nodes: the landmarks, each with figure_ids and a one-sentence gist in the content language. For `history`: year (the publication the field dates the idea by: usually the journal article or book scholars cite, not an earlier working paper, technical report or draft) and year_end (0 when it has none). For `concepts`: year 0 and year_end 0; the map places each landmark by the prerequisites leading to it.\n' +
    '- edges: from = what the target builds on (for `concepts`, a prerequisite). Every node has at least one edge; 1.5-2 edges per node.\n' +
    `${readingsRule(prefs, scope)}` +
    '- readings (10-20): canonical works a newcomer should know: title in its original language, authors as printed, year of the version listed (the journal article\'s year, the book\'s first edition), kind, source (publisher, journal or institution), title_translated (the title in the content language, or "" when it is the same), group ("" or a short label grouping readings), summary (1-2 sentences in the content language), primary_node_ids (landmarks it establishes) and referenced_node_ids (landmarks it engages). Every node is primary in at least one reading. An `article` must meet the authority policy. No URLs.\n' +
    '- figures: by the figures preference; under auto, the people behind the landmarks, each summary_role starting with life years.';
  return { system, user };
}

// ---------------------------------------------------------------- write

export const DOMAIN_WRITE_SCHEMA = obj({ nodes: arr(obj({ id: str, content_md: str })) });
export const DOMAIN_FIGURES_SCHEMA = obj({ figures: arr(obj({ id: str, bio_md: str })) });

export function domainWriteSystem({ rules, prefs, draft }) {
  return [{
    type: 'text',
    text:
      'You write the reading-guide prose for a Tabula atlas of a knowledge field whose structure is already drafted. Follow the format reference, especially Voice and Audience; in this mode the work is the field and its readings. ' +
      'State only what established scholarship supports, and keep dates and attributions to those in the draft. No quotations: domain atlases carry no excerpts. A fact-checker reviews every sentence afterwards.\n\n' +
      `<format_reference>\n${rules}\n</format_reference>\n\n${prefsText(prefs)}\n\n<atlas_draft>\n${JSON.stringify(draft)}\n</atlas_draft>`,
    cache_control: { type: 'ephemeral' },
  }];
}

export function domainWriteUser({ batch, draft }) {
  const titleOf = new Map(draft.nodes.map((n) => [n.id, n.title]));
  const specs = batch.map((n) => ({
    id: n.id, title: n.title, year: n.year, gist: n.gist,
    upstream: draft.edges.filter((e) => e.to === n.id).map((e) => `${titleOf.get(e.from)} (${e.relation})`),
    downstream: draft.edges.filter((e) => e.from === n.id).map((e) => `${titleOf.get(e.to)} (${e.relation})`),
    readings: draft.readings.filter((r) => r.primary_node_ids.includes(n.id)).map((r) => `${r.authors}, ${r.title} (${r.year})`),
  }));
  return `Write these nodes:\n${JSON.stringify(specs, null, 1)}\n\nFor each node return content_md: 2-3 paragraphs at the audience length: what the idea is, how it was argued and by whom, and what it set up downstream.`;
}

// ---------------------------------------------------------------- fact-check (model half)

export const VERDICT_SCHEMA = obj({
  verdicts: arr(obj({
    id: str,
    status: { type: 'string', enum: ['confirmed', 'corrected', 'unsupported', 'unchecked'] },
    year: int, year_end: int, title: str, authors: str, source: str, reading_kind: str, life_years: str,
    url: str, authority_ok: { type: 'boolean' }, fix_note: str, evidence_urls: arr(str),
  })),
});

const RESEARCH_SYSTEM =
  'You fact-check a draft reading atlas of a knowledge field against authoritative sources on the web: the primary works themselves, publishers, journals, DOI records, university and research-institution pages, and reference works such as the Stanford Encyclopedia of Philosophy. ' +
  'Wikipedia, content farms and generic secondary summaries do not count as evidence. Database records supplied with an item (Crossref, Open Library, Wikidata) are evidence too. ' +
  'Be exact and conservative: a claim counts as confirmed only when a source you found supports it.';

export function researchUser({ items, maxSearches }) {
  return (
    `Items to check (JSON):\n${JSON.stringify(items, null, 1)}\n\n` +
    `You have about ${maxSearches} web searches for this batch; use the database records first and search where they leave a doubt. ` +
    'A database match confirms a work\'s identity, not its first-publication year: Open Library years and DOI records can belong to a later edition or reprint.\n' +
    '- node: check the year, the attribution, and every factual claim in its prose. The year is that of the publication the field dates the idea by (usually the journal article or book scholars cite); an earlier working paper, technical report or draft does not make the year wrong: mention it, but do not correct the year to it.\n' +
    '- node without a year (a map of concepts): check its definitions, the prerequisites its prose names, and its claims.\n' +
    '- figure: check the name, life years and role.\n' +
    '- reading: check author, title, year, kind and source. The year is that of the version listed (the journal article\'s publication year, the book\'s first edition); a working-paper or preprint year is not a correction. For an `article`, say whether its source meets the authority policy (primary originator or lecture; academic review or research institution; vetted editorial science or technology publication). Find the work\'s canonical public page (publisher, journal, DOI, institution, or the author\'s own page), and give its exact URL only when you opened or saw that page and it is this work.\n\n' +
    'Verdicts: confirmed; corrected (a wrong year, name, title or source, or a sentence that is wrong, overstated or that you cannot confirm: say what to fix, remove or qualify); unsupported only when the item itself is wrong at its core (the idea, work or person does not exist as described, or is misattributed) or nothing confirms it exists. One unconfirmed sentence never makes a landmark unsupported.\n' +
    'Report on every item under a heading `### <id>`: the verdict, each correction with the source that supports it, the URL for a reading, and the source URLs you relied on.'
  );
}

export function verdictUser({ items, report }) {
  return (
    `Items (JSON):\n${JSON.stringify(items.map(({ id, kind, title, name, year }) => ({ id, kind, title: title || name, year })))}\n\nFact-check report:\n<report>\n${report}\n</report>\n\n` +
    'Return one verdict per item id, from the report only. status: confirmed, corrected (give only the fields that change; 0 or "" for the rest; a sentence to remove or qualify is a correction with a fix_note), unsupported (only when the report finds the item wrong at its core or cannot confirm it exists), or unchecked (the report does not address the item). ' +
    'year / year_end: corrected years, only when the report shows the listed year is wrong for the listed publication; an earlier working paper, report or draft is never a year correction.  title: corrected node title, reading title, or figure name. authors, source, reading_kind: corrected reading fields. life_years: a figure\'s corrected life years as `1723–1790` or `1955–`. ' +
    'url: the reading URL the report gives, else "". authority_ok: false only for an article whose source fails the authority policy. fix_note: for a node or figure whose prose states something the report corrects, what to change, in one or two sentences; else "". evidence_urls: the sources the report cites for the item.'
  );
}

export const REVISE_SCHEMA = obj({ items: arr(obj({ id: str, text: str })) });

export function reviseUser({ items }) {
  return (
    `Revise these texts so they agree with the fact-check notes. Change only what the notes require; keep the length, voice and everything else.\n${JSON.stringify(items, null, 1)}\n\n` +
    'Return each item\'s id and its revised text.'
  );
}

// ---------------------------------------------------------------- crowded layout repair

export const REPLAN_SCHEMA = obj({
  eras: arr(obj({ id: str, label: str, start_year: int, end_year: int })),
  regions: arr(obj({ id: str, title: str, short_label: str, subtitle: str, latin_title: str })),
  node_regions: arr(obj({ id: str, region_id: str })),
});

/** Landmarks per region and era, the layout's capacity unit. */
export function crowding(atlas) {
  if (!atlas.timeline) {
    const cells = {};
    for (const n of atlas.nodes) cells[n.region_id] = (cells[n.region_id] || 0) + 1;
    return cells;
  }
  const eras = atlas.timeline.eras;
  const eraOf = (y) => (eras.find((e) => y >= e.start_year && y <= e.end_year) || (y < eras[0].start_year ? eras[0] : eras.at(-1))).id;
  const cells = {};
  for (const n of atlas.nodes) {
    const k = `${n.region_id} / ${eraOf(n.year)}`;
    cells[k] = (cells[k] || 0) + 1;
  }
  return cells;
}

export function replanUser({ atlas, problems }) {
  if (!atlas.timeline) {
    return (
      `The map is too crowded to lay out: a region holds about seven landmarks, placed left to right by prerequisite depth.\n\nLayout report:\n${problems}\n\n` +
      `Landmarks per region:\n${JSON.stringify(crowding(atlas))}\nCurrent regions:\n${JSON.stringify(atlas.regions.map(({ id, title, short_label, subtitle, latin_title }) => ({ id, title, short_label, subtitle, latin_title: latin_title || '' })))}\n` +
      `Landmarks:\n${JSON.stringify(atlas.nodes.map(({ id, title, region_id }) => ({ id, title, region_id })))}\n\n` +
      'Rework the regions so none is crowded: split a crowded region into two (2-6 regions in all; keep existing ids, give a new region an id, English title, short_label of 14 characters or fewer, subtitle and latin_title) and move landmarks between regions where the subject allows. Keep regions ordered from foundational to advanced. Do not add, remove or rename landmarks. Return eras as [], regions, and node_regions for every landmark.'
    );
  }
  return (
    `The map is too crowded to lay out. Every era is drawn at the same width, and a region holds about three landmarks per era.\n\nLayout report:\n${problems}\n\n` +
    `Landmarks per region / era:\n${JSON.stringify(crowding(atlas))}\n\nCurrent eras:\n${JSON.stringify(atlas.timeline.eras)}\nCurrent regions:\n${JSON.stringify(atlas.regions.map(({ id, title, short_label, subtitle, latin_title }) => ({ id, title, short_label, subtitle, latin_title: latin_title || '' })))}\n` +
    `Landmarks:\n${JSON.stringify(atlas.nodes.map(({ id, title, year, region_id }) => ({ id, title, year, region_id })))}\n\n` +
    'Rework the eras and regions so no region holds more than three landmarks in one era. You may move era boundaries, add eras (2-6 in all, consecutive, covering every landmark year), split a crowded region into two (2-6 regions in all; keep existing ids, give a new region an id, English title, short_label of 14 characters or fewer, subtitle and latin_title), and move landmarks between regions where the subject allows. ' +
    'Keep the region with the most recent landmarks last. Do not add, remove or rename landmarks. Return eras, regions, and node_regions for every landmark.'
  );
}

/**
 * Lay out and validate; while the map is too crowded, one low-effort call reworks the eras and
 * regions (prose untouched) and the layout runs again, at most twice. Mutates `atlas`.
 */
export async function layoutWithRepair({ atlas, llm, model, workDir, skillDir = SKILL_DIR, save }) {
  let laid = layoutAndValidate({ workDir, skillDir });
  const replans = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const problems = [...laid.layoutOut.split('\n').filter((l) => /no free spot|too many/.test(l)), ...laid.validateOut.split('\n').filter((l) => /closer than/.test(l))];
    if (!problems.length) break;
    const cur = laid.atlas;
    const plan = await llm.json({
      stage: 'check', label: `relayout-${attempt}`, model: model, effort: 'low', schema: REPLAN_SCHEMA, maxTokens: 16000,
      system: 'You adjust the eras and regions of a Tabula atlas of a knowledge field so its map can be laid out. Region titles, short labels and subtitles are in English.',
      user: replanUser({ atlas: cur, problems: problems.join('\n') }),
      mockFn: () => ({ eras: cur.timeline.eras, regions: cur.regions, node_regions: cur.nodes.map((n) => ({ id: n.id, region_id: n.region_id })) }),
    });
    const eras = [...plan.eras].sort((a, b) => a.start_year - b.start_year);
    const okEras = !atlas.timeline || (eras.length >= 2 && eras.length <= 6 && eras.every((e, i) => e.start_year < e.end_year && (i === 0 || e.start_year >= eras[i - 1].end_year)));
    const regionIds = new Set(plan.regions.map((r) => r.id));
    const okRegions = plan.regions.length >= 2 && plan.regions.length <= 6 && regionIds.size === plan.regions.length;
    if (!okEras || !okRegions) { replans.push({ attempt, applied: false, problems: problems.length }); break; }
    const moveTo = new Map(plan.node_regions.filter((x) => regionIds.has(x.region_id)).map((x) => [x.id, x.region_id]));
    if (atlas.timeline) atlas.timeline = { eras: eras.map(({ id, label, start_year, end_year }) => ({ id, label, start_year, end_year })) };
    atlas.regions = plan.regions.map((r, i) => {
      const out = { id: r.id, title: r.title, order: i + 1 };
      for (const k of ['short_label', 'subtitle', 'latin_title']) if (r[k]) out[k] = r[k];
      return out;
    });
    for (const n of atlas.nodes) { n.region_id = moveTo.get(n.id) || (regionIds.has(n.region_id) ? n.region_id : atlas.regions[0].id); delete n.coords; }
    atlas.regions = atlas.regions.filter((r) => atlas.nodes.some((n) => n.region_id === r.id)).map((r, i) => ({ ...r, order: i + 1 }));
    save('atlas.json', atlas);
    laid = layoutAndValidate({ workDir, skillDir });
    replans.push({ attempt, applied: true, problems: problems.length, valid: laid.valid });
  }
  return { laid, replans };
}

// ---------------------------------------------------------------- mocks (plumbing tests)

function mockDraft(scope) {
  const regions = [1, 2, 3].map((i) => ({ id: `region-${i}`, title: `Region ${i}`, short_label: `R${i}`, subtitle: 'Mock region', latin_title: '' }));
  const nodes = Array.from({ length: 9 }, (_, i) => ({
    id: `idea-${i + 1}`, title: `${scope.field} idea ${i + 1}`, region_id: regions[i % 3].id, year: 1900 + i * 12, year_end: 0, figure_ids: i < 2 ? [`person-${i + 1}`] : [], gist: `Mock gist ${i + 1}.`,
  }));
  return {
    meta: { title: scope.field, subtitle: scope.focus || 'Mock', axis: 'history', span_label: '1900–2000s' },
    eras: [{ id: 'early', label: 'Early', start_year: 1890, end_year: 1940 }, { id: 'middle', label: 'Middle', start_year: 1940, end_year: 1980 }, { id: 'late', label: 'Late', start_year: 1980, end_year: 2025 }],
    regions,
    figures: [{ id: 'person-1', name: 'Person One', role: 'Mock', summary_role: '1850–1920 · Mock' }, { id: 'person-2', name: 'Person Two', role: 'Mock', summary_role: '1870–1950 · Mock' }],
    nodes,
    edges: nodes.slice(1).map((n, i) => ({ from: nodes[i].id, to: n.id, strength: 'strong', relation: 'mock' })),
    readings: [0, 3, 6].map((k) => ({
      title: `Mock Reading ${k}`, authors: 'Person One', year: nodes[k].year, kind: 'book', source: 'Mock Press', title_translated: '', group: '', summary: 'Mock.',
      primary_node_ids: nodes.slice(k, k + 3).map((n) => n.id), referenced_node_ids: [],
    })),
  };
}

// ---------------------------------------------------------------- assemble

/** Longest chain of edges leading to each node (0 for foundations); cycles are cut. */
export function prerequisiteDepth(nodes, edges) {
  const ids = new Set(nodes.map((n) => n.id));
  const ups = new Map([...ids].map((i) => [i, []]));
  for (const e of edges) if (ids.has(e.from) && ids.has(e.to)) ups.get(e.to).push(e.from);
  const memo = new Map();
  const walk = (id, seen) => {
    if (memo.has(id)) return memo.get(id);
    const d = Math.max(0, ...ups.get(id).filter((u) => !seen.has(u)).map((u) => walk(u, new Set([...seen, id])) + 1));
    memo.set(id, d);
    return d;
  };
  return new Map([...ids].map((i) => [i, walk(i, new Set())]));
}

/** The drafted and written atlas before the fact-check; readings keep `_authors` until saved. */
export function assembleDomain({ id, prefs, draft, written, bios, repairs, scope = null }) {
  const bump = (k, n = 1) => { repairs[k] = (repairs[k] || 0) + n; };
  // `concepts`: no timeline; landmarks are ordered by prerequisites and tagged with their region.
  // The reader's choice wins over the draft's; a timeline needs at least two eras to draw.
  const axis = scope?.axis === 'history' || scope?.axis === 'concepts' ? scope.axis : draft.meta.axis;
  const history = axis !== 'concepts' && draft.eras.length >= 2;
  const eras = [...(history ? draft.eras : [])].sort((a, b) => a.start_year - b.start_year)
    .map((e, i) => ({ id: e.id || `era-${i + 1}`, label: e.label, start_year: e.start_year, end_year: e.end_year }));
  for (let i = 1; i < eras.length; i++) if (eras[i].start_year < eras[i - 1].end_year) { eras[i].start_year = eras[i - 1].end_year; bump('era_overlap_fixed'); }
  const regions = draft.regions.map((r, i) => {
    const out = { id: r.id, title: r.title, order: i + 1 };
    for (const k of ['short_label', 'subtitle', 'latin_title']) if (r[k]) out[k] = r[k];
    return out;
  });
  const regionIds = new Set(regions.map((r) => r.id));
  const figures = draft.figures.map((f, i) => {
    const out = { id: f.id, order: i + 1, name: f.name, role: f.role, bio_md: bios.get(f.id) || f.role };
    if (f.summary_role) out.summary_role = f.summary_role;
    return out;
  });
  const figureIds = new Set(figures.map((f) => f.id));

  const seen = new Set();
  const nodes = [];
  const shortOf = new Map(regions.map((r) => [r.id, r.short_label || r.title]));
  const depth = prerequisiteDepth(draft.nodes, draft.edges);
  const ordered = history ? [...draft.nodes].sort((a, b) => a.year - b.year) : [...draft.nodes].sort((a, b) => depth.get(a.id) - depth.get(b.id));
  for (const n of ordered) {
    if (seen.has(n.id)) { bump('duplicate_node_dropped'); continue; }
    seen.add(n.id);
    const node = {
      id: n.id, order: nodes.length + 1, title: n.title,
      region_id: regionIds.has(n.region_id) ? n.region_id : (bump('unknown_region_fixed'), regions[0].id),
      location_tag: history ? String(n.year) : shortOf.get(n.region_id) || regions[0].short_label || regions[0].title,
      figure_ids: n.figure_ids.filter((f) => figureIds.has(f) || (bump('unknown_figure_dropped'), false)),
      content_md: written.get(n.id) || (bump('node_prose_missing'), n.gist),
    };
    if (history) {
      node.year = n.year;
      if (n.year_end && n.year_end > n.year) node.year_end = n.year_end;
    }
    nodes.push(node);
  }
  const nodeIds = new Set(nodes.map((n) => n.id));

  const pairs = new Set();
  const edges = [];
  for (const e of draft.edges) {
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to) || e.from === e.to || pairs.has(`${e.from}>${e.to}`)) { bump('edge_dropped'); continue; }
    pairs.add(`${e.from}>${e.to}`);
    edges.push({ from: e.from, to: e.to, strength: e.strength, relation: e.relation });
  }

  const usedIds = new Set();
  const kinds = prefs.reading_kinds && prefs.reading_kinds.length ? new Set(prefs.reading_kinds) : null;
  const ry = scope?.reading_years;
  const wanted = prefs.readings === 'no' ? [] : draft.readings.filter((r) => {
    const ok = (!kinds || kinds.has(r.kind)) && (!ry || (r.year >= ry[0] && r.year <= ry[1]));
    if (!ok) bump('reading_outside_choices_dropped');
    return ok;
  });
  const readings = [...wanted].sort((a, b) => a.year - b.year).map((r, i) => {
    let rid = slug(r.title, `reading-${i + 1}`).slice(0, 48);
    while (usedIds.has(rid)) rid = `${rid}-${i + 1}`;
    usedIds.add(rid);
    const primary = [...new Set(r.primary_node_ids.filter((x) => nodeIds.has(x)))];
    const out = {
      id: rid, order: i + 1, label: `${r.year} · ${r.kind[0].toUpperCase()}${r.kind.slice(1)}`, title: r.title,
      subtitle: r.title_translated && r.title_translated !== r.title ? `${r.authors} — ${r.title_translated}` : r.authors,
      year: r.year, kind: r.kind, source: r.source || 'Unknown', summary: r.summary,
      primary_node_ids: primary,
      referenced_node_ids: [...new Set(r.referenced_node_ids.filter((x) => nodeIds.has(x) && !primary.includes(x)))],
      _authors: r.authors,
    };
    if (r.group) out.group = r.group;
    return out;
  });

  const meta = { id, mode: 'domain', title: draft.meta.title, author: history && draft.meta.span_label ? `Domain Exploration · ${draft.meta.span_label}` : 'Domain Exploration', source_type: 'domain', language: prefs.content_language };
  if (draft.meta.subtitle) meta.subtitle = draft.meta.subtitle;
  return { schema_version: '1.0', meta, ...(history ? { timeline: { eras } } : {}), regions, nodes, edges, readings, figures };
}

/** Batches for the fact-check: one per region, with the readings and figures attached to it. */
export function checkBatches(atlas) {
  const taken = new Set();
  const batches = atlas.regions.map((region) => {
    const nodes = atlas.nodes.filter((n) => n.region_id === region.id);
    const ids = new Set(nodes.map((n) => n.id));
    const readings = atlas.readings.filter((r) => !taken.has(r.id) && [...r.primary_node_ids, ...r.referenced_node_ids].some((x) => ids.has(x)) && r.primary_node_ids.some((x) => ids.has(x)));
    readings.forEach((r) => taken.add(r.id));
    const figures = atlas.figures.filter((f) => !taken.has(f.id) && nodes.some((n) => n.figure_ids.includes(f.id)));
    figures.forEach((f) => taken.add(f.id));
    return { region: region.id, nodes, readings, figures };
  });
  const restR = atlas.readings.filter((r) => !taken.has(r.id));
  const restF = atlas.figures.filter((f) => !taken.has(f.id));
  if (restR.length || restF.length) batches.push({ region: 'other', nodes: [], readings: restR, figures: restF });
  return batches.filter((b) => b.nodes.length || b.readings.length || b.figures.length);
}

/** Drop nodes that lost every edge when the fact-check removed their neighbours. */
function dropIsolated(atlas, report) {
  for (;;) {
    const linked = new Set(atlas.edges.flatMap((e) => [e.from, e.to]));
    const lone = atlas.nodes.filter((n) => !linked.has(n.id));
    if (!lone.length || atlas.nodes.length - lone.length < 2) return;
    const ids = new Set(lone.map((n) => n.id));
    for (const n of lone) report.removed.push({ kind: 'node', id: n.id, what: 'lost its links when a neighbour was removed' });
    atlas.nodes = atlas.nodes.filter((n) => !ids.has(n.id));
    for (const r of atlas.readings) {
      r.primary_node_ids = r.primary_node_ids.filter((x) => !ids.has(x));
      r.referenced_node_ids = r.referenced_node_ids.filter((x) => !ids.has(x));
    }
    atlas.readings = atlas.readings.filter((r) => r.primary_node_ids.length || r.referenced_node_ids.length);
  }
}

// ---------------------------------------------------------------- the run

/**
 * Generate a domain atlas. Options as makeAtlas (pipeline.mjs), with `scope` { field, focus?,
 * years?: [start, end] } instead of `source`, and models { draft, write, check }.
 * Returns { atlas, valid, validateOut, metrics }; metrics.factcheck holds what was corrected and removed.
 */
export async function makeDomainAtlas(opts) {
  const {
    scope, id, workDir, cacheDir, models, effort = 'medium', keys = {}, mock = false, useCache = true,
    portraits = true, signal = null, maxCostUsd = null, onProgress = () => {}, skillDir = SKILL_DIR, maxSearches = 8,
  } = opts;
  let { prefs } = opts;
  if (!scope?.field?.trim()) throw new StageError('No field to map.');
  if (prefs.content_language === 'source') prefs = { ...prefs, content_language: 'en' };
  const t0 = Date.now();
  const progress = { stage: 'draft', done: 0, total: 1, spent: 0 };
  const emit = (patch) => { Object.assign(progress, patch); onProgress({ ...progress }); };
  const llm = new LLM({ cacheDir, mock, mockDelayMs: opts.mockDelayMs || 0, useCache, keys, signal, maxCostUsd, onCall: (_c, spent) => emit({ spent }) });
  fs.mkdirSync(workDir, { recursive: true });
  const save = (name, data) => fs.writeFileSync(path.join(workDir, name), typeof data === 'string' ? data : JSON.stringify(data, null, 2));
  const rules = formatRules(skillDir);

  // 1. draft
  emit({ stage: 'draft', done: 0, total: 1 });
  const dp = draftPrompt({ scope, prefs, rules, domainRules: draftRules(skillDir) });
  const draft = await llm.json({ stage: 'draft', label: 'draft', model: models.draft, effort, ...dp, schema: DRAFT_SCHEMA, maxTokens: 64000, mockFn: () => mockDraft(scope) });
  save('draft.json', draft);
  emit({ done: 1 });

  // 2. write (batched prose; the shared system prefix is cached)
  const system = domainWriteSystem({ rules, prefs, draft });
  const batches = [];
  for (const n of draft.nodes) { const last = batches.at(-1); if (last && last.length < 5) last.push(n); else batches.push([n]); }
  let written = 0;
  emit({ stage: 'write', done: 0, total: draft.nodes.length });
  const out = await pool(batches, 3, async (batch, i) => {
    const r = await llm.json({
      stage: 'write', label: `batch-${i + 1}`, model: models.write, effort, system, user: domainWriteUser({ batch, draft }), schema: DOMAIN_WRITE_SCHEMA, maxTokens: 32000,
      mockFn: () => ({ nodes: batch.map((n) => ({ id: n.id, content_md: `${n.gist} Mock prose.` })) }),
    });
    written += batch.length;
    emit({ done: written });
    return r.nodes;
  });
  const writtenMap = new Map(out.flat().map((n) => [n.id, n.content_md]));
  let bios = new Map();
  if (draft.figures.length) {
    const f = await llm.json({
      stage: 'write', label: 'figures', model: models.write, effort, system, schema: DOMAIN_FIGURES_SCHEMA, maxTokens: 32000,
      user: `Figures to describe:\n${JSON.stringify(draft.figures)}\n\nFor each figure write bio_md: one or two paragraphs in the content language about the person's part in the field, limited to well-established facts.`,
      mockFn: () => ({ figures: draft.figures.map((x) => ({ id: x.id, bio_md: `${x.role}.` })) }),
    });
    bios = new Map(f.figures.map((x) => [x.id, x.bio_md]));
  }
  const repairs = {};
  const atlas = assembleDomain({ id, prefs, draft, written: writtenMap, bios, repairs, scope });
  save('drafted.json', atlas);

  // 3. fact-check: database evidence, web research per region, verdicts, reading URLs
  const groups = checkBatches(atlas);
  const total = 1 + groups.length + 1;
  let step = 0;
  emit({ stage: 'factcheck', done: 0, total });
  const evidence = mock ? { readings: new Map(), figures: new Map(), requests: 0 } : await gatherEvidence({ readings: atlas.readings.map((r) => ({ ...r, authors: r._authors })), figures: atlas.figures, cacheDir });
  save('evidence.json', { readings: Object.fromEntries(evidence.readings), figures: Object.fromEntries(evidence.figures) });
  emit({ done: ++step });
  llm.checkpoint();

  const itemOf = {
    node: (n) => ({ id: n.id, kind: 'node', title: n.title, ...(n.year ? { year: n.year } : {}), ...(n.year_end ? { year_end: n.year_end } : {}), figures: n.figure_ids.map((f) => atlas.figures.find((x) => x.id === f)?.name).filter(Boolean), prose: n.content_md }),
    reading: (r) => {
      const ev = evidence.readings.get(r.id);
      return { id: r.id, kind: 'reading', title: r.title, authors: r._authors, year: r.year, reading_kind: r.kind, source: r.source, ...(ev ? { database: ev.match ? { match: ev.match } : { candidates: ev.candidates, ...(ev.error ? { error: ev.error } : {}) } } : {}) };
    },
    figure: (f) => {
      const ev = evidence.figures.get(f.id);
      return { id: f.id, kind: 'figure', name: f.name, role: f.role, summary_role: f.summary_role || '', bio: f.bio_md, ...(ev ? { wikidata: ev.match ? { match: ev.match } : { candidates: ev.candidates } } : {}) };
    },
  };
  const verdicts = new Map();
  const research = [];
  await pool(groups, 3, async (g, gi) => {
    const items = [...g.nodes.map(itemOf.node), ...g.readings.map(itemOf.reading), ...g.figures.map(itemOf.figure)];
    const found = await llm.research({
      stage: 'factcheck', label: `research-${g.region}`, model: models.check, effort, system: RESEARCH_SYSTEM, user: researchUser({ items, maxSearches }), maxSearches,
      mockFn: () => ({ text: items.map((it) => `### ${it.id}\nconfirmed (mock)`).join('\n\n'), sources: [], searches: 0 }),
    });
    research[gi] = { region: g.region, ...found };
    const v = await llm.json({
      stage: 'factcheck', label: `verdicts-${g.region}`, model: models.check, effort: 'low', schema: VERDICT_SCHEMA, maxTokens: 32000,
      system: 'You turn a fact-check report into structured verdicts. Use only what the report says.', user: verdictUser({ items, report: found.text }),
      mockFn: () => ({ verdicts: items.map((it) => ({ id: it.id, status: 'confirmed', year: 0, year_end: 0, title: '', authors: '', source: '', reading_kind: '', life_years: '', url: '', authority_ok: true, fix_note: '', evidence_urls: [] })) }),
    });
    const ids = new Set(items.map((it) => it.id));
    for (const x of v.verdicts) if (ids.has(x.id)) verdicts.set(x.id, x);
    emit({ done: ++step });
  });
  save('research.md', research.map((r) => `# ${r.region} (${r.searches} searches)\n\n${r.text}\n\nSources:\n${r.sources.map((s) => `- ${s}`).join('\n')}`).join('\n\n'));
  save('verdicts.json', Object.fromEntries(verdicts));

  // A reading with no usable verdict but a confident database match keeps its database record.
  for (const r of atlas.readings) {
    const v = verdicts.get(r.id);
    const m = evidence.readings.get(r.id)?.match;
    if ((!v || v.status === 'unchecked') && m) verdicts.set(r.id, { id: r.id, status: 'confirmed', url: '', authority_ok: true, from: 'database' });
  }
  for (const f of atlas.figures) {
    const v = verdicts.get(f.id);
    if ((!v || v.status === 'unchecked') && evidence.figures.get(f.id)?.match) verdicts.set(f.id, { id: f.id, status: 'confirmed', from: 'database' });
  }

  // Reading URLs: the one the research gave, else the DOI of a confident Crossref match, else the
  // Open Library record of a confident book match. Each is opened before it is kept.
  const urls = new Map();
  const urlReport = [];
  if (!mock) {
    const lookupDoi = doiLookup(cacheDir);
    for (const r of atlas.readings) {
      const v = verdicts.get(r.id);
      if (!v || v.status === 'unsupported' || v.status === 'unchecked') continue;
      const m = evidence.readings.get(r.id)?.match;
      const reading = { title: v.title || r.title, authors: v.authors || r._authors, year: v.year || r.year };
      const tries = [v.url, m?.doi ? `https://doi.org/${m.doi}` : '', m?.db === 'openlibrary' ? m.url : ''].filter(Boolean);
      for (const u of [...new Set(tries)]) {
        const c = await confirmUrl(u, reading, { matchDoi: m?.doi || null, lookupDoi });
        urlReport.push({ id: r.id, ...c });
        if (c.ok) { urls.set(r.id, c.url); break; }
      }
    }
  }
  emit({ done: ++step });

  const factcheck = applyVerdicts(atlas, verdicts, urls);
  dropIsolated(atlas, factcheck);

  // Rewrite prose the fact-check corrected, from its notes.
  const rewrite = factcheck.needs_rewrite.map((x) => {
    const n = atlas.nodes.find((y) => y.id === x);
    const f = atlas.figures.find((y) => y.id === x);
    const target = n || f;
    return target ? { id: x, text: n ? n.content_md : f.bio_md, note: verdicts.get(x).fix_note, target, field: n ? 'content_md' : 'bio_md' } : null;
  }).filter(Boolean);
  if (rewrite.length) {
    const chunks = [];
    for (let i = 0; i < rewrite.length; i += 6) chunks.push(rewrite.slice(i, i + 6));
    await pool(chunks, 2, async (chunk, i) => {
      const r = await llm.json({
        stage: 'factcheck', label: `revise-${i + 1}`, model: models.write, effort, system, schema: REVISE_SCHEMA, maxTokens: 32000,
        user: reviseUser({ items: chunk.map(({ id, text, note }) => ({ id, text, fact_check_note: note })) }),
        mockFn: () => ({ items: chunk.map(({ id, text }) => ({ id, text })) }),
      });
      const byId = new Map(r.items.map((x) => [x.id, x.text]));
      for (const c of chunk) if (byId.get(c.id)) c.target[c.field] = byId.get(c.id);
    });
  }
  for (const r of atlas.readings) delete r._authors;
  atlas.readings.forEach((r, i) => { r.order = i + 1; });
  atlas.nodes.forEach((n, i) => { n.order = i + 1; });
  atlas.figures.forEach((f, i) => { f.order = i + 1; });
  emit({ done: total });

  // 4. portraits
  let portraitReport = null;
  if (!mock && portraits && prefs.figures !== 'no' && atlas.figures.length) {
    emit({ stage: 'portraits', done: 0, total: atlas.figures.length });
    const r = await findPortraits(atlas.figures, { cacheDir, pick: modelPicker(llm, { model: models.check, effort: 'low' }) });
    portraitReport = { added: applyPortraits(atlas, r.found), of: atlas.figures.length, wikimedia_requests: r.requests, report: r.report };
    emit({ done: atlas.figures.length });
  }

  // 5. lay out and validate; a crowded map gets its eras and regions reworked (prose untouched)
  emit({ stage: 'check', done: 0, total: 1 });
  save('atlas.json', atlas);
  const { laid, replans } = await layoutWithRepair({ atlas, llm, model: models.draft, workDir, skillDir, save });
  const { atlas: final, valid, validateOut } = laid;
  emit({ done: 1 });

  const stages = llm.summary();
  const sum = Object.values(stages).reduce((a, s) => ({ cost: a.cost + s.cost, input: a.input + s.input + s.cacheWrite + s.cacheRead, output: a.output + s.output, searches: a.searches + s.searches }), { cost: 0, input: 0, output: 0, searches: 0 });
  const metrics = {
    run: path.basename(workDir), mode: 'domain', scope, mock: Boolean(mock), prefs, models, effort,
    wall_seconds: Math.round((Date.now() - t0) / 1000), cost_usd: Number(sum.cost.toFixed(4)), tokens: { input: sum.input, output: sum.output }, web_searches: sum.searches, stages,
    result: { valid, nodes: final.nodes.length, edges: final.edges.length, regions: final.regions.length, readings: final.readings.length, readings_with_url: final.readings.filter((r) => r.url).length, figures: final.figures.length },
    factcheck: { corrected: factcheck.corrected, removed: factcheck.removed, urls_added: factcheck.urls_added, rewritten: rewrite.length, database_requests: evidence.requests, urls: urlReport },
    repairs, relayout: replans, portraits: portraitReport, validator: validateOut.trim().split('\n').slice(0, 12),
  };
  save('metrics.json', metrics);
  return { atlas: final, valid, validateOut, metrics };
}
