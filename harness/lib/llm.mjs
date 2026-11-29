// Thin wrapper over the Anthropic Messages API for structured (JSON-schema) stage calls.
// Every response is cached on disk by request hash so later stages can be re-run without
// paying for earlier ones; usage and cost are recorded per call for the experiment log.
import Anthropic from '@anthropic-ai/sdk';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// USD per 1M tokens, from the claude-api skill's model table (cached 2026-11-03).
// Cache writes are billed at 1.25x input. Haiku's cache-read rate is assumed at 0.1x input.
export const PRICES = {
  'claude-opus-5-5': { input: 4.0, output: 20.0, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2.0, output: 10.0, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

export function costOf(model, usage) {
  const p = PRICES[model];
  if (!p || !usage) return 0;
  const m = 1e-6;
  return (
    (usage.input_tokens || 0) * p.input * m +
    (usage.cache_creation_input_tokens || 0) * p.input * 1.25 * m +
    (usage.cache_read_input_tokens || 0) * p.cacheRead * m +
    (usage.output_tokens || 0) * p.output * m
  );
}

export class StageError extends Error {}

export class LLM {
  constructor({ cacheDir, mock = false, useCache = true }) {
    this.cacheDir = cacheDir;
    this.mock = mock;
    this.useCache = useCache;
    this.client = mock ? null : new Anthropic({ maxRetries: 4 });
    this.calls = [];
    fs.mkdirSync(cacheDir, { recursive: true });
  }

  /**
   * One structured call. `system` is a string or an array of text blocks (put cache_control on the
   * shared prefix). Returns the parsed JSON object. `mockFn` builds a fake response in --mock mode.
   */
  async json({ stage, label, model, effort, system, user, schema, maxTokens = 32000, mockFn }) {
    const params = {
      model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: user }],
      output_config: { effort, format: { type: 'json_schema', schema } },
    };
    const key = crypto.createHash('sha256').update(JSON.stringify({ params, mock: this.mock })).digest('hex').slice(0, 24);
    const cacheFile = path.join(this.cacheDir, `${key}.json`);
    const t0 = Date.now();

    if (this.useCache && fs.existsSync(cacheFile)) {
      const hit = JSON.parse(fs.readFileSync(cacheFile, 'utf-8'));
      this.calls.push({ stage, label, model, effort, usage: hit.usage, cost: 0, ms: 0, cached: true, stop: hit.stop_reason });
      return hit.data;
    }

    let data;
    let usage = null;
    let stop = 'end_turn';
    if (this.mock) {
      data = mockFn ? mockFn() : {};
    } else {
      let message;
      try {
        message = await this.client.messages.stream(params).finalMessage();
      } catch (err) {
        if (err instanceof Anthropic.APIError) throw new StageError(`${stage}/${label}: API ${err.status} ${err.message}`);
        throw err;
      }
      usage = message.usage;
      stop = message.stop_reason;
      if (stop === 'refusal') throw new StageError(`${stage}/${label}: refused (${message.stop_details?.category ?? 'unknown'})`);
      if (stop === 'max_tokens') throw new StageError(`${stage}/${label}: output truncated at max_tokens=${maxTokens}`);
      const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
      try {
        data = JSON.parse(text);
      } catch (_) {
        throw new StageError(`${stage}/${label}: response is not valid JSON`);
      }
    }

    const ms = Date.now() - t0;
    fs.writeFileSync(cacheFile, JSON.stringify({ stage, label, usage, stop_reason: stop, data }, null, 1));
    this.calls.push({ stage, label, model, effort, usage, cost: costOf(model, usage), ms, cached: false, stop });
    return data;
  }

  summary() {
    const byStage = {};
    for (const c of this.calls) {
      const s = (byStage[c.stage] ||= { calls: 0, cached: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, cost: 0, ms: 0 });
      s.calls += 1;
      if (c.cached) s.cached += 1;
      s.input += c.usage?.input_tokens || 0;
      s.cacheWrite += c.usage?.cache_creation_input_tokens || 0;
      s.cacheRead += c.usage?.cache_read_input_tokens || 0;
      s.output += c.usage?.output_tokens || 0;
      s.cost += c.cost;
      s.ms = Math.max(s.ms, c.ms);
    }
    return byStage;
  }
}

/** Run async tasks with a concurrency cap, preserving input order in the results. */
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}
