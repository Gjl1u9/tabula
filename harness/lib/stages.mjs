// Prompts and JSON schemas for each model stage. The format rules come from the skill's own
// references/atlas-format.md so the harness and the skill share one source of truth.
import fs from 'node:fs';
import path from 'node:path';

const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const str = { type: 'string' };
const arr = (items) => ({ type: 'array', items });

// ---------------------------------------------------------------- read (map)

export const READ_SCHEMA = obj({
  argument: str,
  landmarks: arr(obj({ name: str, gist: str })),
  people: arr(obj({ name: str, role: str })),
  back_references: arr(str),
  quotes: arr(obj({ start: str, end: str, why: str })),
});

export function readPrompt({ book, section, withQuotes = true }) {
  const system =
    `You read one section of "${book.title}" by ${book.author} to prepare a reading atlas: a map of the ideas a reader must hold to follow the work. ` +
    'Report only what the section says; add no outside knowledge. Write the notes in English.';
  const user =
    `Section file: ${section.file}\nSection title: ${section.title}\n\n<section>\n${section.text}\n</section>\n\n` +
    'Return:\n' +
    '- argument: the section\'s argument in 3-5 sentences.\n' +
    '- landmarks: candidate landmark ideas introduced or developed here, each with a name and a one-sentence gist. Usually 1-4.\n' +
    '- people: people who matter to the argument, with their role in it.\n' +
    '- back_references: ideas from earlier sections this one explicitly builds on.\n' +
    (withQuotes
      ? '- quotes: one to three representative passages (a thesis, a definition, a decisive remark) of one to three sentences each. Do not copy a passage out: give only its first 6-10 words (start) and its last 4-8 words (end), exactly as printed, so it can be located in the text; plus a short note on why it matters. Skip passages broken by footnote markers or layout artifacts.'
      : '- quotes: return an empty list.');
  return { system, user };
}

// ---------------------------------------------------------------- design (reduce)

export const DESIGN_SCHEMA = obj({
  meta: obj({ title: str, subtitle: str, author: str, source_type: { type: 'string', enum: ['book', 'paper', 'article'] } }),
  regions: arr(obj({ id: str, title: str, short_label: str, subtitle: str, latin_title: str })),
  figures: arr(obj({ id: str, name: str, role: str, summary_role: str })),
  nodes: arr(obj({ id: str, title: str, region_id: str, section_file: str, location_tag: str, figure_ids: arr(str), gist: str })),
  edges: arr(obj({ from: str, to: str, strength: { type: 'string', enum: ['strong', 'weak'] }, relation: str })),
  chapters: arr(obj({ section_files: arr(str), label: str, title: str, subtitle: str, group: str, summary: str, primary_node_ids: arr(str), referenced_node_ids: arr(str) })),
});

export function formatRules(skillDir) {
  return fs.readFileSync(path.join(skillDir, 'references', 'atlas-format.md'), 'utf-8');
}

export function prefsText(prefs) {
  const scale = prefs.scale === 'full' ? '28-35 nodes' : '18-22 nodes';
  return (
    `Preferences: content_language=${prefs.content_language}; audience=${prefs.audience}; scale=${prefs.scale} (${scale}); figures=${prefs.figures}.\n` +
    'Write node titles, prose, relations, summaries, subtitles and bios in the content language. Region titles, short labels and subtitles are in English. Excerpts stay in the source language.'
  );
}

export function designPrompt({ book, sections, notes, prefs, rules }) {
  const system =
    'You design Tabula reading atlases. Follow the format reference below exactly; it is the contract the output is validated against.\n\n' +
    `<format_reference>\n${rules}\n</format_reference>`;
  const toc = sections.map((s) => `- ${s.file} | ${s.title} | ${s.words} words`).join('\n');
  const user =
    `Source metadata (from the file; often missing or wrong, so check it against the text): title="${book.title}", author="${book.author}".\n${prefsText(prefs)}\n\n` +
    `Body sections in reading order:\n${toc}\n\nReader notes per section (JSON):\n${JSON.stringify(notes)}\n\n` +
    'Design the atlas structure, without node prose:\n' +
    '- meta: the work\'s own title, subtitle (or ""), author(s) as printed in the work, and source_type: `paper` for a research paper (abstract, numbered sections, references), `article` for an essay or magazine piece, otherwise `book`.\n' +
    '- regions (2-6): the work\'s thematic axes; parts become regions only when each part is a theme.\n' +
    '- nodes: the landmarks, merged across sections, each with the section_file that introduces it, location_tag equal to the label of the chapter containing that section, figure_ids, and a one-sentence gist in the content language.\n' +
    '- edges: from = what the target builds on. Every node has at least one edge; 1.5-2 edges per node.\n' +
    '- chapters: one per chapter of the work, in reading order. section_files lists every body section the chapter spans; a section that only continues the previous chapter (a table or figure page, a layout spill-over, a page whose title is just "TABLE n") goes under that chapter, never into a chapter of its own. ' +
    'label: `Ch. ` plus the work\'s own numeral (`Ch. VII`; a lettered subsection of chapter VII is `Ch. VII-A`); in a paper, `Sec. ` plus the section number (`Sec. 5`); or the work\'s own short name for unnumbered sections (`Foreword`, `Preface`, `Abstract`, `Epilogue`). A timeline, chronology, cast list or other list before the first chapter is front matter, not a chapter: leave it out. ' +
    'title: the work\'s chapter title, untranslated, without its numeral or letter. Then a subtitle and summary in the content language, group ("" if none; a lettered subsection\'s group is its parent chapter\'s title), primary_node_ids (landmarks introduced there) and referenced_node_ids (earlier landmarks it leans on). Every node is primary in at least one chapter.\n' +
    '- figures: by the figures preference; under auto, the people the argument turns on, or none.';
  return { system, user };
}

// ---------------------------------------------------------------- write

export const WRITE_SCHEMA = obj({
  nodes: arr(obj({ id: str, content_md: str, excerpt_quote_id: str, excerpt_attribution: str })),
});

export function writeSystem({ rules, prefs, design }) {
  // Identical for every write batch, so it is the cached prefix.
  return [
    {
      type: 'text',
      text:
        'You write the reading-guide prose for a Tabula atlas whose structure is already designed. Follow the format reference, especially Voice and Audience. ' +
        'Ground every sentence in the section text you are given; add no outside facts.\n\n' +
        `<format_reference>\n${rules}\n</format_reference>\n\n${prefsText(prefs)}\n\n<atlas_design>\n${JSON.stringify(design)}\n</atlas_design>`,
      cache_control: { type: 'ephemeral' },
    },
  ];
}

export function writeUser({ batch, sectionsById, design, candidates }) {
  const titleOf = new Map(design.nodes.map((n) => [n.id, n.title]));
  const specs = batch.map((n) => {
    const up = design.edges.filter((e) => e.to === n.id).map((e) => `${titleOf.get(e.from)} (${e.relation})`);
    const down = design.edges.filter((e) => e.from === n.id).map((e) => `${titleOf.get(e.to)} (${e.relation})`);
    return { id: n.id, title: n.title, gist: n.gist, section_file: n.section_file, upstream: up, downstream: down };
  });
  const files = [...new Set(batch.map((n) => n.section_file))];
  const texts = files.map((f) => `<section file="${f}">\n${sectionsById.get(f)?.text ?? ''}\n</section>`).join('\n\n');
  const cands = candidates.map((q) => `[${q.id}] (${q.file}) ${q.text}`).join('\n');
  return (
    `${texts}\n\nCandidate excerpts (verbatim passages already located in the text):\n${cands || '(none)'}\n\nWrite these nodes:\n${JSON.stringify(specs, null, 1)}\n\n` +
    'For each node return content_md (2-3 paragraphs at the audience length: what the idea is, how the work argues it, what it sets up downstream), ' +
    'excerpt_quote_id (the id of the candidate that best represents the node, or "" when none fits; never one containing a layout artifact such as a running header, page number, or footnote marker; use each candidate at most once), ' +
    'and excerpt_attribution (the author or the speaker quoted; "" when there is no excerpt).'
  );
}

export const FIGURES_SCHEMA = obj({ figures: arr(obj({ id: str, bio_md: str })) });

export function figuresUser({ design, notes }) {
  const people = notes.flatMap((n) => n.people.map((p) => ({ section: n.file, ...p })));
  return (
    `Figures to describe:\n${JSON.stringify(design.figures)}\n\nWhat the reader notes say about people:\n${JSON.stringify(people)}\n\n` +
    'For each figure write bio_md: one or two paragraphs in the content language about the person\'s part in this work, grounded in the notes only.'
  );
}
