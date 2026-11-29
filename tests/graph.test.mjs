import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const G = require('../app/graph.js');
const S = require('../app/storage.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXAMPLE_ATLAS_PATH = path.resolve(__dirname, '../examples/what-is-real/atlas.json');
const EXAMPLE_ATLAS = JSON.parse(fs.readFileSync(EXAMPLE_ATLAS_PATH, 'utf8'));
const ECONOMICS_ATLAS_PATH = path.resolve(__dirname, '../examples/economics/atlas.json');
const ECONOMICS_ATLAS = JSON.parse(fs.readFileSync(ECONOMICS_ATLAS_PATH, 'utf8'));

function makeSyntheticAtlas(regionCount = 3) {
  const regions = Array.from({ length: regionCount }, (_, i) => ({
    id: `r${i + 1}`,
    title: `Region ${i + 1}`,
    order: i + 1,
  }));
  const nodes = [
    { id: 'a', order: 1, title: 'Node A', region_id: 'r1', location_tag: 'Ch. 1', figure_ids: ['f1'], content_md: 'A' },
    { id: 'b', order: 2, title: 'Node B', region_id: 'r2', location_tag: 'Ch. 2', figure_ids: ['f1', 'f2'], content_md: 'B' },
    { id: 'c', order: 3, title: 'Node C', region_id: `r${regionCount}`, location_tag: 'Ch. 3', figure_ids: ['f2'], content_md: 'C' },
  ];
  const edges = [
    { from: 'a', to: 'b', strength: 'strong', relation: 'A implies B' },
    { from: 'b', to: 'c', strength: 'weak', relation: 'B echoes C' },
    { from: 'c', to: 'a', strength: 'weak', relation: 'Cycle edge for BFS safety' },
  ];
  const chapters = [
    { id: 'ch1', order: 1, group: 'Part I: Foundations', label: 'Chapter 1', title: 'First', summary: 'Intro', primary_node_ids: ['a'], referenced_node_ids: ['c'] },
    { id: 'ch2', order: 2, group: 'Part II: Critique', label: 'Chapter 2', title: 'Second', summary: 'Mid', primary_node_ids: ['b'], referenced_node_ids: ['a'] },
    { id: 'ch3', order: 3, group: 'Part III: Synthesis', label: 'Chapter 3', title: 'Third', summary: 'End', primary_node_ids: ['c'], referenced_node_ids: [] },
  ];
  const figures = [
    { id: 'f1', order: 1, name: 'Figure One', role: 'Author', bio_md: 'Bio 1' },
    { id: 'f2', order: 2, name: 'Figure Two', role: 'Critic', bio_md: 'Bio 2' },
  ];
  return { schema_version: '1.0', meta: { id: 'synth', mode: 'source', title: 'Synth', author: 'Test', source_type: 'book' }, regions, nodes, edges, chapters, figures };
}

test('resolveVisualContext enforces single-mode exclusivity and hover isolation', () => {
  const idx = G.buildGraphIndex(makeSyntheticAtlas(3));

  // Overview without hover
  assert.deepEqual(G.resolveVisualContext(idx, { type: 'overview' }, null, false), { kind: 'overview' });

  // Overview WITH hover previews 1-hop lineage
  const hoverCtx = G.resolveVisualContext(idx, { type: 'overview' }, 'b', false);
  assert.equal(hoverCtx.kind, 'hover');
  assert.equal(hoverCtx.focusId, 'b');
  assert.equal(hoverCtx.lin.directUp.has('a'), true);
  assert.equal(hoverCtx.lin.directDown.has('c'), true);

  // Concept mode ignores hoveredId so hover never hijacks active selection
  const conceptCtx = G.resolveVisualContext(idx, { type: 'concept', id: 'a' }, 'c', false);
  assert.equal(conceptCtx.kind, 'concept');
  assert.equal(conceptCtx.focusId, 'a');

  // Chapter mode ignores hoveredId and separates primary vs referenced
  const chapCtx = G.resolveVisualContext(idx, { type: 'chapter', id: 'ch1' }, 'b', false);
  assert.equal(chapCtx.kind, 'chapter');
  assert.deepEqual([...chapCtx.primary], ['a']);
  assert.deepEqual([...chapCtx.referenced], ['c']);

  // Figure mode ignores hoveredId
  const figCtx = G.resolveVisualContext(idx, { type: 'figure', id: 'f1' }, 'c', false);
  assert.equal(figCtx.kind, 'figure');
  assert.deepEqual([...figCtx.set].sort(), ['a', 'b']);
});

test('computeLineage handles direct 1-hop vs deep multi-hop safely with cycles', () => {
  const idx = G.buildGraphIndex(makeSyntheticAtlas(3));
  const direct = G.computeLineage(idx, 'a', false);
  assert.deepEqual([...direct.directDown], ['b']);
  assert.equal(direct.allDown.has('c'), false);

  const deep = G.computeLineage(idx, 'a', true);
  assert.equal(deep.allDown.has('b'), true);
  assert.equal(deep.allDown.has('c'), true);
  assert.equal(deep.allDown.has('a'), false);
});

test('deriveNodeChapters and deriveFigureChapters compute reverse indices accurately', () => {
  const idx = G.buildGraphIndex(makeSyntheticAtlas(3));
  const chapsForA = G.deriveNodeChapters(idx, 'a');
  assert.deepEqual(
    chapsForA.map((x) => [x.ch.id, x.level]),
    [
      ['ch1', 'primary'],
      ['ch2', 'referenced'],
    ]
  );

  const fig1Chaps = G.deriveFigureChapters(idx, 'f1');
  assert.deepEqual(fig1Chaps.map((c) => c.id), ['ch1', 'ch2']);
});

test('filterChapters uses exact group match and avoids Roman numeral prefix collision', () => {
  const idx = G.buildGraphIndex(makeSyntheticAtlas(3));
  const part1 = G.filterChapters(idx.chapters, 'Part I: Foundations', '');
  assert.deepEqual(part1.map((c) => c.id), ['ch1']);

  const all = G.filterChapters(idx.chapters, 'all', '');
  assert.equal(all.length, 3);

  const search = G.filterChapters(idx.chapters, 'all', 'second');
  assert.deepEqual(search.map((c) => c.id), ['ch2']);
});

test('ensureNodeCoords and computeRegionBoxes work dynamically for 2..6 regions', () => {
  for (const count of [2, 4, 6]) {
    const idx = G.buildGraphIndex(makeSyntheticAtlas(count));
    G.ensureNodeCoords(idx);
    for (const n of idx.nodes) {
      assert.equal(Array.isArray(n.coords), true);
      assert.equal(n.coords.length, 2);
      assert.equal(Number.isFinite(n.coords[0]) && Number.isFinite(n.coords[1]), true);
    }
    const boxes = G.computeRegionBoxes(idx);
    assert.equal(boxes.length, count);
    const byY = [...boxes].sort((a, b) => a.y - b.y);
    for (let i = 1; i < byY.length; i++) {
      assert.ok(byY[i].y >= byY[i - 1].y + byY[i - 1].h - 1, `Regions ${i - 1} and ${i} overlapped`);
    }
  }
});

test('example What Is Real? atlas indexes cleanly through TabulaGraph', () => {
  const idx = G.buildGraphIndex(EXAMPLE_ATLAS);
  assert.equal(idx.regions.length, 4);
  assert.equal(idx.nodes.length, 30);
  assert.equal(idx.edges.length, 58);
  assert.equal(idx.chapters.length, 14);
  assert.equal(idx.figures.length, 18);

  const bellLinks = G.getDirectLinks(idx, 'bells-theorem');
  assert.equal(bellLinks.up.length, 2);
  assert.equal(bellLinks.down.length, 4);

  const bellChaps = G.deriveNodeChapters(idx, 'bells-theorem');
  assert.equal(bellChaps.length, 5);
  assert.equal(bellChaps.filter((x) => x.level === 'primary').length, 1);
  assert.equal(bellChaps.filter((x) => x.level === 'referenced').length, 4);
});

test('domain mode Economics atlas maps readings, timeline eras, and yearToX monotonically', () => {
  const idx = G.buildGraphIndex(ECONOMICS_ATLAS);
  assert.equal(idx.mode, 'domain');
  assert.equal(idx.regions.length, 4);
  assert.equal(idx.nodes.length, 25);
  assert.equal(idx.chapters.length, 14); // readings normalized into collections (including 2 articles)
  assert.equal(idx.figures.length, 21);

  const segs = G.computeEraSegments(idx.timeline, 110, 2090);
  assert.equal(segs.length, 4);
  assert.equal(segs[0].x0, 110);
  assert.equal(segs[3].x1, 2090);

  const x1776 = G.yearToX(idx.timeline, 1776, 110, 2090);
  const x1890 = G.yearToX(idx.timeline, 1890, 110, 2090);
  const x1936 = G.yearToX(idx.timeline, 1936, 110, 2090);
  const x2013 = G.yearToX(idx.timeline, 2013, 110, 2090);
  assert.ok(x1776 < x1890 && x1890 < x1936 && x1936 < x2013);

  const keynesReadings = G.deriveNodeChapters(idx, 'keynes-effective-demand');
  assert.ok(keynesReadings.some((r) => r.ch.id === 'general-theory' && r.level === 'primary'));
});

test('findDirectionalNode navigates 2D spatial neighbors across and within regions', () => {
  const atlas = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'examples', 'six-math-essentials', 'atlas.json'), 'utf8'));
  const idx = TabulaGraph.buildGraphIndex(atlas);

  const right = TabulaGraph.findDirectionalNode(idx.nodes, 'quant-infinity', 'right');
  assert.equal(right && right.id, 'representations-singularities');

  const left = TabulaGraph.findDirectionalNode(idx.nodes, 'representations-singularities', 'left');
  assert.equal(left && left.id, 'quant-infinity');

  const down = TabulaGraph.findDirectionalNode(idx.nodes, 'quant-infinity', 'down');
  assert.equal(down && down.id, 'symbolic-abstraction');

  const up = TabulaGraph.findDirectionalNode(idx.nodes, 'symbolic-abstraction', 'up');
  assert.equal(up && up.id, 'quant-infinity');
});

test('TabulaStorage validates client imports and exports Notion-compatible CSV', () => {
  assert.deepEqual(S.validateAtlasClient(EXAMPLE_ATLAS), []);
  assert.deepEqual(S.validateAtlasClient(ECONOMICS_ATLAS), []);
  assert.ok(S.validateAtlasClient({ schema_version: '2.0' }).length > 0);

  const csv = S.atlasToCsv(ECONOMICS_ATLAS, new Set(['keynes-effective-demand']));
  assert.ok(csv.startsWith('\uFEFFOrder,Title,Region,Location / Year,Status,Figures,Upstream,Downstream,Summary'));
  assert.ok(csv.includes('凱因斯革命與有效需求原理'));
  assert.ok(csv.includes(',Read,'));
});
