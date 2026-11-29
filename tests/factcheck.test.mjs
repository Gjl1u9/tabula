import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  titleCoverage, surnames, bestMatch, urlAllowed, confirmUrl, withLifeYears, applyVerdicts, doiIn,
} from '../harness/lib/factcheck.mjs';
import { makeDomainAtlas, checkBatches, assembleDomain, prerequisiteDepth } from '../harness/lib/domain.mjs';
import { layoutAndValidate } from '../harness/lib/common.mjs';

test('titleCoverage ignores case, accents, punctuation and stopwords', () => {
  assert.equal(titleCoverage('Prospect Theory: An Analysis of Decision under Risk', 'prospect theory. an analysis of decision under risk'), 1);
  assert.ok(titleCoverage('The Wealth of Nations', 'An Inquiry into the Nature and Causes of the Wealth of Nations') === 1);
  assert.ok(titleCoverage('Thinking, Fast and Slow', 'Nudge') < 0.5);
});

test('surnames reads "and", commas and CJK separators', () => {
  assert.deepEqual(surnames('Daniel Kahneman and Amos Tversky'), ['kahneman', 'tversky']);
  assert.deepEqual(surnames('Smith, Adam'), ['smith']);
  assert.deepEqual(surnames('Richard H. Thaler & Cass R. Sunstein'), ['thaler', 'sunstein']);
});

test('bestMatch needs title, author and year to agree', () => {
  const reading = { title: 'Prospect Theory: An Analysis of Decision under Risk', authors: 'Daniel Kahneman and Amos Tversky', year: 1979 };
  const report = { title: 'Prospect Theory. An Analysis of Decision Making Under Risk', surnames: ['kahneman', 'tversky'], year: 1977, doi: '10.21236/ada045771' };
  const paper = { title: 'Prospect Theory: An Analysis of Decision under Risk', surnames: ['kahneman', 'tversky'], year: 1979, doi: '10.2307/1914185' };
  const other = { title: 'Prospect Theory: An Analysis of Decision under Risk', surnames: ['someone'], year: 1979 };
  assert.equal(bestMatch(reading, [report, other, paper]), paper);
  assert.equal(bestMatch(reading, [report, other]), null);
});

test('urlAllowed refuses private hosts, credentials and excluded sources', () => {
  assert.ok(urlAllowed('https://www.econometricsociety.org/publications/econometrica/1979/03/01/prospect-theory'));
  assert.ok(urlAllowed('https://doi.org/10.2307/1914185'));
  for (const u of ['http://localhost:3000/x', 'http://127.0.0.1/', 'http://192.168.1.4/', 'http://[::1]/', 'file:///etc/passwd',
    'https://user:pw@example.org/', 'https://en.wikipedia.org/wiki/Prospect_theory', 'https://intranet/', 'https://example.local/']) {
    assert.equal(urlAllowed(u), false, u);
  }
});

const fakeFetch = (pages) => async (url) => {
  const p = pages[url];
  if (!p) throw new Error('unreachable');
  return { ok: p.status === 200, status: p.status, url: p.url || url, headers: new Map([['content-type', p.type || 'text/html']]), arrayBuffer: async () => Buffer.from(p.body || '') };
};

test('confirmUrl keeps a page only when it is the work', async () => {
  const reading = { title: 'Judgment under Uncertainty: Heuristics and Biases', authors: 'Amos Tversky and Daniel Kahneman' };
  const fetchImpl = fakeFetch({
    'https://www.science.org/doi/10.1126/science.185.4157.1124': { status: 200, body: '<title>Judgment under Uncertainty: Heuristics and Biases | Science</title>' },
    'https://example.org/blog': { status: 200, body: '<title>10 cognitive biases you should know</title><p>Kahneman</p>' },
    'https://publisher.example.com/blocked': { status: 403 },
  });
  assert.equal((await confirmUrl('https://www.science.org/doi/10.1126/science.185.4157.1124', reading, { fetchImpl })).ok, true);
  assert.equal((await confirmUrl('https://example.org/blog', reading, { fetchImpl })).ok, false);
  assert.equal((await confirmUrl('https://publisher.example.com/blocked', reading, { fetchImpl })).ok, false);
  // A DOI that a confident Crossref match supplied needs no page fetch (publishers often block clients).
  const doi = await confirmUrl('https://doi.org/10.1126/science.185.4157.1124', reading, { fetchImpl, matchDoi: '10.1126/science.185.4157.1124' });
  assert.deepEqual([doi.ok, doi.how], [true, 'doi_match']);
});

test('doiIn reads doi.org links and publisher /doi/ paths', () => {
  assert.equal(doiIn('https://doi.org/10.2307/1914185'), '10.2307/1914185');
  assert.equal(doiIn('https://www.journals.uchicago.edu/doi/abs/10.1086/260971'), '10.1086/260971');
  assert.equal(doiIn('https://pubsonline.informs.org/doi/10.1287/mksc.4.3.199'), '10.1287/mksc.4.3.199');
  assert.equal(doiIn('https://academic.oup.com/qje/article-abstract/114/3/817/1848113'), null);
});

test('a DOI link is settled by its registry record, not by the publisher page', async () => {
  const reading = { title: 'An Economic Theory of Self-Control', authors: 'Richard H. Thaler and H. M. Shefrin', year: 1981 };
  const blocked = fakeFetch({});
  const lookupDoi = async (doi) => (doi === '10.1086/260971'
    ? { title: 'An Economic Theory of Self-Control', surnames: ['thaler', 'shefrin'], year: 1981 }
    : { title: 'Something else', surnames: ['other'], year: 1990 });
  const ok = await confirmUrl('https://www.journals.uchicago.edu/doi/abs/10.1086/260971', reading, { lookupDoi, fetchImpl: blocked });
  assert.deepEqual([ok.ok, ok.how, ok.url], [true, 'doi_record', 'https://doi.org/10.1086/260971']);
  const wrong = await confirmUrl('https://doi.org/10.1000/xyz', reading, { lookupDoi, fetchImpl: blocked });
  assert.deepEqual([wrong.ok, wrong.how], [false, 'doi_other_work']);
});

test('withLifeYears replaces or adds the leading years', () => {
  assert.equal(withLifeYears('1723–1791 · Classical', '1723–1790'), '1723–1790 · Classical');
  assert.equal(withLifeYears('Classical', '1723–1790'), '1723–1790 · Classical');
  assert.equal(withLifeYears('1955– · Modern', ''), '1955– · Modern');
});

function tinyAtlas() {
  return {
    nodes: [
      { id: 'a', title: 'A', year: 1950, location_tag: '1950', figure_ids: ['p'], content_md: 'a' },
      { id: 'b', title: 'B', year: 1960, location_tag: '1960', figure_ids: [], content_md: 'b' },
      { id: 'c', title: 'C', year: 1970, location_tag: '1970', figure_ids: ['q'], content_md: 'c' },
    ],
    edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
    figures: [{ id: 'p', name: 'P', summary_role: '1900–1980 · X', bio_md: 'p' }, { id: 'q', name: 'Q', summary_role: '1910–1990 · X', bio_md: 'q' }],
    readings: [
      { id: 'r1', title: 'R1', year: 1950, kind: 'book', source: 'S', label: '1950 · Book', subtitle: 'P', _authors: 'P', primary_node_ids: ['a'], referenced_node_ids: [] },
      { id: 'r2', title: 'R2', year: 1971, kind: 'article', source: 'Blog', label: '1971 · Article', subtitle: 'Q', _authors: 'Q', primary_node_ids: ['c'], referenced_node_ids: [] },
      { id: 'r3', title: 'R3', year: 1961, kind: 'paper', source: 'J', label: '1961 · Paper', subtitle: 'X', _authors: 'X', primary_node_ids: ['b'], referenced_node_ids: ['a'] },
    ],
  };
}

test('applyVerdicts corrects, removes and keeps only confirmed URLs', () => {
  const atlas = tinyAtlas();
  const v = (id, status, extra = {}) => [id, { id, status, year: 0, year_end: 0, title: '', authors: '', source: '', reading_kind: '', life_years: '', url: '', authority_ok: true, fix_note: '', ...extra }];
  const verdicts = new Map([
    v('a', 'corrected', { year: 1952, fix_note: 'First formulated in 1952.' }),
    v('b', 'confirmed'),
    v('c', 'unsupported', { fix_note: 'No source attributes C to Q.' }),
    v('p', 'corrected', { life_years: '1901–1980' }),
    v('r1', 'corrected', { year: 1951 }),
    v('r2', 'confirmed', { authority_ok: false }),
    // r3 and q have no verdict: unconfirmed, so they go
  ]);
  const report = applyVerdicts(atlas, verdicts, new Map([['r1', 'https://example.org/r1']]));
  assert.deepEqual(atlas.nodes.map((n) => [n.id, n.year, n.location_tag]), [['a', 1952, '1952'], ['b', 1960, '1960']]);
  assert.deepEqual(atlas.edges, [{ from: 'a', to: 'b' }]);
  assert.deepEqual(atlas.figures.map((f) => [f.id, f.summary_role]), [['p', '1901–1980 · X']]);
  assert.deepEqual(atlas.readings.map((r) => [r.id, r.label, r.url]), [['r1', '1951 · Book', 'https://example.org/r1']]);
  assert.deepEqual(report.needs_rewrite, ['a']);
  assert.equal(report.urls_added, 1);
  assert.deepEqual(report.removed.map((x) => x.id).sort(), ['c', 'q', 'r2', 'r3']);
});

test('checkBatches groups each region with its readings and figures, once each', () => {
  const atlas = tinyAtlas();
  atlas.regions = [{ id: 'x' }, { id: 'y' }];
  atlas.nodes[0].region_id = 'x'; atlas.nodes[1].region_id = 'x'; atlas.nodes[2].region_id = 'y';
  const b = checkBatches(atlas);
  assert.deepEqual(b.map((g) => [g.region, g.nodes.map((n) => n.id), g.readings.map((r) => r.id), g.figures.map((f) => f.id)]),
    [['x', ['a', 'b'], ['r1', 'r3'], ['p']], ['y', ['c'], ['r2'], ['q']]]);
});

test('a concepts map has no timeline, undated nodes ordered by prerequisites, and lays out valid', () => {
  const regions = [1, 2, 3].map((i) => ({ id: `r${i}`, title: `Branch ${i}`, short_label: `B${i}`, subtitle: 'x', latin_title: '' }));
  const ids = ['sets', 'logic', 'algebra', 'analysis', 'topology', 'measure', 'groups', 'rings', 'probability'];
  const draft = {
    meta: { title: 'Mathematics', subtitle: 'Branches', axis: 'concepts', span_label: '' }, eras: [], regions, figures: [],
    nodes: ids.map((id, i) => ({ id, title: id, region_id: regions[i % 3].id, year: 0, year_end: 0, figure_ids: [], gist: id })),
    edges: [['sets', 'algebra'], ['logic', 'sets'], ['sets', 'analysis'], ['analysis', 'topology'], ['analysis', 'measure'], ['algebra', 'groups'], ['groups', 'rings'], ['measure', 'probability']]
      .map(([from, to]) => ({ from, to, strength: 'strong', relation: 'x' })),
    readings: [{ title: 'A Book', authors: 'A Author', year: 2000, kind: 'book', source: 'P', title_translated: '', group: '', summary: 's', primary_node_ids: ids, referenced_node_ids: [] }],
  };
  assert.deepEqual([...prerequisiteDepth(draft.nodes, draft.edges)].filter(([, d]) => d === 0).map(([id]) => id), ['logic']);
  const atlas = assembleDomain({ id: 'math', prefs: { content_language: 'en' }, draft, written: new Map(), bios: new Map(), repairs: {} });
  assert.equal(atlas.timeline, undefined);
  assert.equal(atlas.meta.author, 'Domain Exploration');
  assert.ok(atlas.nodes.every((n) => n.year === undefined && /^B\d$/.test(n.location_tag)));
  assert.equal(atlas.nodes[0].id, 'logic');
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabula-concepts-'));
  for (const r of atlas.readings) delete r._authors;
  fs.writeFileSync(path.join(workDir, 'atlas.json'), JSON.stringify(atlas));
  const { atlas: laid, valid, validateOut } = layoutAndValidate({ workDir });
  assert.equal(valid, true, validateOut);
  const x = Object.fromEntries(laid.nodes.map((n) => [n.id, n.coords[0]]));
  // Each band runs in prerequisite order across the full width, not stacked by global depth.
  assert.ok(x.sets < x.analysis && x.analysis < x.groups);
  assert.ok(x.algebra < x.measure && x.measure < x.probability);
  for (const r of ['r1', 'r2', 'r3']) {
    const xs = laid.nodes.filter((n) => n.region_id === r).map((n) => n.coords[0]);
    assert.ok(Math.max(...xs) - Math.min(...xs) > 1000, `${r} spans the width`);
  }
});

test('a mock domain run produces a valid atlas with a timeline and readings', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabula-domain-'));
  const { atlas, valid, metrics } = await makeDomainAtlas({
    scope: { field: 'Behavioral economics' }, id: 'mock-domain', workDir, cacheDir: path.join(workDir, 'cache'), mock: true,
    prefs: { content_language: 'en', audience: 'intro', scale: 'concise', figures: 'auto' },
    models: { draft: 'gpt-6.1-terra', write: 'gpt-6.1-terra', check: 'gpt-6.1-terra' },
  });
  assert.equal(valid, true);
  assert.equal(atlas.meta.mode, 'domain');
  assert.ok(atlas.timeline.eras.length >= 2);
  assert.ok(atlas.readings.every((r) => !('_authors' in r)));
  assert.equal(metrics.factcheck.removed.length, 0);
});
