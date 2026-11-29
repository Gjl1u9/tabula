import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LLM, StageError, providerOf } from '../harness/lib/llm.mjs';
import { normalizeLanguage } from '../harness/lib/pipeline.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tabula-llm-'));
const call = (llm) => llm.json({ stage: 't', label: 't', model: 'gpt-6.1-terra', effort: 'low', system: 's', user: 'u', schema: { type: 'object' }, mockFn: () => ({ ok: true }) });

test('providerOf routes gpt, gemini and claude models', () => {
  assert.equal(providerOf('gpt-6.1-terra'), 'openai');
  assert.equal(providerOf('gemini-4-neon'), 'google');
  assert.equal(providerOf('claude-sonnet-5-5'), 'anthropic');
});

test('a spending limit stops the next uncached call', async () => {
  const llm = new LLM({ cacheDir: tmp(), mock: true, maxCostUsd: 0 });
  await assert.rejects(call(llm), (e) => e instanceof StageError && e.kind === 'budget');
});

test('an aborted signal stops the run before it calls the model', async () => {
  const ac = new AbortController();
  ac.abort();
  const llm = new LLM({ cacheDir: tmp(), mock: true, signal: ac.signal });
  await assert.rejects(call(llm), (e) => e instanceof StageError && e.kind === 'aborted');
});

test('onCall reports each call with the running total', async () => {
  const seen = [];
  const llm = new LLM({ cacheDir: tmp(), mock: true, onCall: (c, spent) => seen.push([c.stage, spent]) });
  assert.deepEqual(await call(llm), { ok: true });
  assert.deepEqual(seen, [['t', 0]]);
});

test('normalizeLanguage maps file language tags to guide language codes', () => {
  assert.equal(normalizeLanguage('en-US'), 'en');
  assert.equal(normalizeLanguage('zh-TW'), 'zh-Hant');
  assert.equal(normalizeLanguage('zh_CN'), 'zh-Hans');
  assert.equal(normalizeLanguage(null), 'en');
});
