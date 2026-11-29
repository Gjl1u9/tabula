import test from 'node:test';
import assert from 'node:assert/strict';
import { findHeadings, ligatureRepairs, isWord, outlineStarts } from '../harness/lib/extract.mjs';
import { isBody } from '../harness/lib/text.mjs';

const body = (n, text = 'Body text of an ordinary paragraph that runs across the page width.') => Array.from({ length: n }, () => ({ text, size: 10 }));

test('findHeadings splits a paper by its numbered section headings', () => {
  const pages = [
    [{ text: 'In Search of a Consensus Algorithm', size: 17 }, { text: 'Abstract', size: 12 }, ...body(5), { text: '1 Introduction', size: 12 }, ...body(8)],
    [...body(4), { text: '2 Replicated state machines', size: 12 }, ...body(6)],
    [{ text: '3 What’s wrong with Paxos?', size: 12 }, ...body(10)],
  ];
  const titles = findHeadings(pages).map((h) => h.title);
  assert.deepEqual(titles, ['In Search of a Consensus Algorithm', 'Abstract', '1 Introduction', '2 Replicated state machines', '3 What’s wrong with Paxos?']);
  assert.equal(findHeadings(pages)[3].line, 4); // mid-page start is kept
});

test('findHeadings joins a chapter number with its title and prefers chapter level', () => {
  const chapter = (n, title) => [{ text: String(n), size: 18 }, { text: title, size: 16 }, { text: `${n}.1 First section`, size: 12 }, ...body(10), { text: `${n}.2 Second section`, size: 12 }, ...body(10)];
  const pages = [];
  for (let c = 1; c <= 25; c++) pages.push(chapter(c, `Topic number ${c}`));
  const heads = findHeadings(pages);
  assert.equal(heads.length, 25); // 75 headings at section level would exceed the cap
  assert.equal(heads[0].title, '1 Topic number 1');
});

test('findHeadings ignores large math glyphs', () => {
  const pages = [
    [{ text: '1 Heat', size: 14 }, ...body(5), { text: 'λ ( )d v', size: 17 }, { text: '∑ → ∫ dx', size: 15 }, ...body(5)],
    [{ text: '2 Work', size: 14 }, ...body(5), { text: '( + 2 , becomes small', size: 17 }],
  ];
  assert.deepEqual(findHeadings(pages).map((h) => h.title), ['1 Heat', '2 Work']);
});

test('isBody skips apparatus behind numbering or an appendix prefix', () => {
  const s = (title, words = 500) => ({ title, words });
  assert.equal(isBody(s('12 Acknowledgments')), false);
  assert.equal(isBody(s('Appendix III Glossary')), false);
  assert.equal(isBody(s('Appendix V Answers to problems')), false);
  assert.equal(isBody(s('Front matter')), false);
  assert.equal(isBody(s('5 The Raft consensus algorithm')), true);
  assert.equal(isBody(s('Appendix IV Time line')), true);
  assert.equal(isBody(s('3 Entropy', 100)), false);
});

const WORDS = new Set(['first', 'definite', 'finite', 'efficiency', 'identify', 'flexible', 'floor', 'define', 'raft', 'leader', 'term', 'log', 'fluctuation', 'safety']);

test('isWord accepts inflected forms of listed words', () => {
  assert.ok(isWord('identified', WORDS));
  assert.ok(isWord('fluctuations', WORDS));
  assert.ok(isWord('defined', WORDS));
  assert.ok(!isWord('deinite', WORDS));
});

test('ligatureRepairs restores a dropped f only when the loss is widespread', () => {
  const lossy = 'The irst law gives a deinite and inite answer. Its eficiency is identiied here; a lexible rule, a loor, we deine. Irst again.';
  const map = ligatureRepairs(lossy, WORDS);
  assert.equal(map.get('deinite'), 'definite');
  assert.equal(map.get('identiied'), 'identified');
  assert.equal(map.get('Irst'), 'First');
  assert.equal(ligatureRepairs('The leader keeps a log for each term, for safety.', WORDS).size, 0);
  assert.equal(ligatureRepairs('A single irst here.', WORDS).size, 0); // under the threshold: left alone
});

test('outlineStarts opens a container entry that nests every chapter', () => {
  const ch = (n, page) => ({ page, title: `${n} Chapter ${n}`, children: [] });
  const tree = [
    { page: 6, title: 'Preface: Zero to One', children: [ch(1, 8), ch(2, 15), ch(3, 26)] },
    { page: 189, title: 'Conclusion', children: [] },
    { page: 197, title: 'Index', children: [] },
  ];
  assert.deepEqual(outlineStarts(tree, 213).map((s) => s.page), [6, 8, 15, 26, 189, 197]);
  // A short entry with sub-sections stays one section.
  const short = [{ page: 1, title: 'Ch. 1', children: [ch(1, 2), ch(2, 3)] }, { page: 20, title: 'Ch. 2', children: [] }];
  assert.deepEqual(outlineStarts(short, 200).map((s) => s.page), [1, 20]);
});
