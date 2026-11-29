import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { searchName, yearsOf, isFreeLicense, plainText, matchByYears, applyPortraits } from '../harness/lib/portraits.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CASES = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'portrait_cases.json'), 'utf8'));

test('searchName takes the original-language name in parentheses', () => {
  for (const [name, want] of CASES.search_name) assert.equal(searchName(name), want);
});

test('yearsOf reads life years, not single work years', () => {
  for (const [role, want] of CASES.years_of) assert.deepEqual(yearsOf(role), want && { birth: want[0], death: want[1] });
});

test('isFreeLicense accepts PD, CC0, CC BY, CC BY-SA only', () => {
  for (const [code, short, want] of CASES.is_free_license) assert.equal(isFreeLicense(code, short), want, `${code} / ${short}`);
});

test('plainText strips Commons HTML and doubled names', () => {
  for (const [html, want] of CASES.plain_text) assert.equal(plainText(html), want);
});

test('matchByYears prefers exact years and allows one year of slack', () => {
  const { candidates, cases } = CASES.match_by_years;
  for (const [years, want] of cases) {
    const got = matchByYears(candidates, years && { birth: years[0], death: years[1] }).map((c) => c.qid);
    assert.deepEqual(got, want, JSON.stringify(years));
  }
});

test('applyPortraits writes portrait and credit only for found figures', () => {
  const atlas = { figures: [{ id: 'a' }, { id: 'b' }] };
  const n = applyPortraits(atlas, new Map([['a', { portrait: 'data:image/png;base64,AA==', portrait_credit: { license: 'CC0', source_url: 'https://x' } }]]));
  assert.equal(n, 1);
  assert.equal(atlas.figures[0].portrait_credit.license, 'CC0');
  assert.equal(atlas.figures[1].portrait, undefined);
});
