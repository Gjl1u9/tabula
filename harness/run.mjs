#!/usr/bin/env node
// Tabula generation harness (experimental CLI). The pipeline itself lives in lib/pipeline.mjs and
// is shared with the desktop app's Make Atlas:
//   extract -> read (map, per section) -> design (reduce) -> write (batched prose) -> assemble.
// Domain atlases (lib/domain.mjs): draft -> write -> fact-check (databases + web search) -> revise.
// Usage:
//   node harness/run.mjs --source <book.epub> --id <atlas-id> [--label exp1] [--mock]
//   node harness/run.mjs --domain "Behavioral economics" [--focus "..."] [--axis auto|history|concepts] [--years 1950-2020] --id <atlas-id> [...]
//        [--readings no] [--reading-kinds book,article] [--reading-years 1990-2025]
//        [--model claude-opus-5-5 | gpt-6.1-terra] [--read-model M] [--design-model M] [--write-model M]
//        [--effort medium] [--max-sections N] [--no-cache] [--no-portraits] [--max-cost 1.00] [--install]
// API keys: ANTHROPIC_API_KEY (claude-*) / OPENAI_API_KEY (gpt-*), in the environment or in
// harness/.env.local (gitignored).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StageError, providerOf, KEY_ENV } from './lib/llm.mjs';
import { makeAtlas, makeDomainAtlas } from './lib/pipeline.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const a = { model: 'claude-opus-5-5', effort: 'medium', label: 'run', cache: true, portraits: true };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === '--source') a.source = v();
    else if (k === '--domain') a.domain = v();
    else if (k === '--focus') a.focus = v();
    else if (k === '--axis') a.axis = v();
    else if (k === '--readings') a.readings = v();
    else if (k === '--reading-kinds') a.readingKinds = v().split(',');
    else if (k === '--reading-years') a.readingYears = v().split(/[-–]/).map(Number);
    else if (k === '--years') a.years = v().split(/[-–]/).map(Number);
    else if (k === '--id') a.id = v();
    else if (k === '--label') a.label = v();
    else if (k === '--model') a.model = v();
    else if (k === '--read-model') a.readModel = v();
    else if (k === '--design-model') a.designModel = v();
    else if (k === '--write-model') a.writeModel = v();
    else if (k === '--effort') a.effort = v();
    else if (k === '--max-sections') a.maxSections = Number(v());
    else if (k === '--max-cost') a.maxCost = Number(v());
    else if (k === '--mock') a.mock = true;
    else if (k === '--no-cache') a.cache = false;
    else if (k === '--install') a.install = true;
    else if (k === '--no-portraits') a.portraits = false;
    else throw new Error(`Unknown argument ${k}`);
  }
  if (!(a.source || a.domain) || !a.id) throw new Error('Usage: node harness/run.mjs (--source <book.epub> | --domain <field>) --id <atlas-id> [options]');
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

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const log = (...m) => console.log('[harness]', ...m);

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
  const workDir = path.join(HERE, 'runs', `${stamp()}-${args.id}-${args.label}${args.mock ? '-mock' : ''}`);
  let last = '';
  const common = {
    id: args.id, workDir, cacheDir: path.join(HERE, '.cache'), prefs, effort: args.effort,
    mock: args.mock, useCache: args.cache, portraits: args.portraits,
    maxCostUsd: Number.isFinite(args.maxCost) ? args.maxCost : null,
    onProgress: (p) => {
      const line = `${p.stage} ${p.done}/${p.total}`;
      if (line !== last) { last = line; log(`${line}  $${p.spent.toFixed(3)}`); }
    },
  };
  const { atlas, valid, validateOut, metrics } = args.domain
    ? await makeDomainAtlas({ ...common, prefs: { ...prefs, ...(args.readings ? { readings: args.readings } : {}), ...(args.readingKinds ? { reading_kinds: args.readingKinds } : {}) }, scope: { field: args.domain, focus: args.focus, axis: args.axis || 'auto', years: args.years, reading_years: args.readingYears || null }, models: { draft: args.designModel, write: args.writeModel, check: args.readModel } })
    : await makeAtlas({ ...common, source: args.source, maxSections: args.maxSections, models: { read: args.readModel, design: args.designModel, write: args.writeModel } });
  if (args.domain) {
    const fc = metrics.factcheck;
    log(`done in ${metrics.wall_seconds}s, $${metrics.cost_usd}, valid=${valid}, ${metrics.web_searches} searches, ${fc.corrected.length} corrected, ${fc.removed.length} removed, ${metrics.result.readings_with_url}/${metrics.result.readings} reading URLs, repairs=${JSON.stringify(metrics.repairs)}`);
  } else log(`done in ${metrics.wall_seconds}s, $${metrics.cost_usd}, valid=${valid}, ${metrics.result.excerpts} excerpts, repairs=${JSON.stringify(metrics.repairs)}`);
  if (metrics.portraits) log(`portraits: ${metrics.portraits.added}/${metrics.portraits.of}`);
  log(validateOut.trim().split('\n')[0]);
  log(`run dir: ${workDir}`);

  if (args.install && valid) {
    const dir = process.env.TABULA_ARCHIVE_DIR || path.join(os.homedir(), 'Documents', 'Tabula', 'atlases');
    const installed = { ...atlas, meta: { ...atlas.meta, id: `${args.id}-harness` } };
    const tmp = path.join(dir, `${args.id}-harness.atlas.json.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(installed, null, 2));
    fs.renameSync(tmp, path.join(dir, `${args.id}-harness.atlas.json`));
    log(`installed as ${args.id}-harness`);
  }
}

main().catch((err) => {
  console.error(`[harness] ${err instanceof StageError ? `stage failed (${err.kind})` : 'error'}: ${err.message}`);
  process.exit(1);
});
