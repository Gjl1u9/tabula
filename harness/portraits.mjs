#!/usr/bin/env node
// Add Wikimedia Commons portraits to an existing atlas's figures (the same step run.mjs runs
// after assembly). Writes <atlas>.portraits.json next to the input unless --in-place is given.
// Usage:
//   node harness/portraits.mjs --atlas <file.atlas.json> [--model gpt-6.1-terra] [--effort low]
//        [--no-model] [--in-place]
// Ambiguous names go to --model in one call; --no-model skips them instead.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LLM, providerOf, KEY_ENV } from './lib/llm.mjs';
import { findPortraits, modelPicker, applyPortraits } from './lib/portraits.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const a = { model: 'gpt-6.1-terra', effort: 'low', useModel: true };
for (let i = 2; i < process.argv.length; i++) {
  const k = process.argv[i];
  if (k === '--atlas') a.atlas = process.argv[++i];
  else if (k === '--model') a.model = process.argv[++i];
  else if (k === '--effort') a.effort = process.argv[++i];
  else if (k === '--no-model') a.useModel = false;
  else if (k === '--in-place') a.inPlace = true;
  else throw new Error(`Unknown argument ${k}`);
}
if (!a.atlas) throw new Error('Usage: node harness/portraits.mjs --atlas <file.atlas.json> [options]');

const envFile = path.join(HERE, '.env.local');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
if (a.useModel && !process.env[KEY_ENV[providerOf(a.model)]]) throw new Error(`${KEY_ENV[providerOf(a.model)]} is not set; use --no-model to skip ambiguous names.`);

const atlas = JSON.parse(fs.readFileSync(a.atlas, 'utf-8'));
const llm = new LLM({ cacheDir: path.join(HERE, '.cache') });
const t0 = Date.now();
const { found, report, requests, throttled } = await findPortraits(atlas.figures || [], {
  cacheDir: path.join(HERE, '.cache'),
  pick: a.useModel ? modelPicker(llm, { model: a.model, effort: a.effort }) : null,
});
const added = applyPortraits(atlas, found);
for (const r of report) console.log(`[portraits] ${r.id}: ${r.status}${r.qid ? ` ${r.qid}` : ''}${r.how ? ` (${r.how})` : ''}${r.license ? ` · ${r.license}` : ''}${r.error ? ` · ${r.error}` : ''}`);
const cost = Object.values(llm.summary()).reduce((s, x) => s + x.cost, 0);
console.log(`[portraits] ${added}/${report.length} portraits, ${requests} Wikimedia requests (${throttled} throttled), $${cost.toFixed(4)}, ${Math.round((Date.now() - t0) / 1000)}s`);

const out = a.inPlace ? a.atlas : a.atlas.replace(/(\.atlas)?\.json$/, '.portraits$1.json');
fs.writeFileSync(`${out}.tmp`, JSON.stringify(atlas, null, 2));
fs.renameSync(`${out}.tmp`, out);
console.log(`[portraits] wrote ${out}`);
