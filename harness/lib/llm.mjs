// Thin provider wrapper for structured (JSON-schema) stage calls: Anthropic Messages API for
// `claude-*` models, OpenAI Responses API for `gpt-*` models (BYOK, AGENTS.md Invariant #7).
// Every response is cached on disk by request hash so later stages can be re-run without
// paying for earlier ones; usage and cost are recorded per call for the experiment log.
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// USD per 1M tokens. Claude: the claude-api skill's model table (cached 2026-11-03); cache writes
// at 1.25x input; Haiku's cache-read rate assumed at 0.1x input. OpenAI: developers.openai.com
// pricing page, read 2026-11-29 (standard tier, <=272K input; cache writes at the 30-minute rate).
export const PRICES = {
  'claude-opus-5-5': { input: 4.0, output: 20.0, cacheRead: 0.2, cacheWrite: 5.0 },
  'claude-sonnet-5-5': { input: 2.0, output: 10.0, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  'gpt-6.1-terra': { input: 1.0, output: 5.0, cacheRead: 0.05, cacheWrite: 1.25 },
};

export const providerOf = (model) => (model.startsWith('gpt-') ? 'openai' : 'anthropic');
export const KEY_ENV = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY' };

export function costOf(model, usage) {
  const p = PRICES[model];
  if (!p || !usage) return 0;
  const m = 1e-6;
  return (
    (usage.input_tokens || 0) * p.input * m +
    (usage.cache_creation_input_tokens || 0) * p.cacheWrite * m +
    (usage.cache_read_input_tokens || 0) * p.cacheRead * m +
    (usage.output_tokens || 0) * p.output * m
  );
}

export class StageError extends Error {
  constructor(message, kind = 'error') {
    super(message);
    this.kind = kind; // 'content_filter' | 'refusal' | 'truncated' | 'error'
  }
}

export class LLM {
  constructor({ cacheDir, mock = false, useCache = true }) {
    this.cacheDir = cacheDir;
    this.mock = mock;
    // Mock responses depend on the harness code, not only on the request, so they are never cached.
    this.useCache = useCache && !mock;
    this.clients = {};
    this.calls = [];
    fs.mkdirSync(cacheDir, { recursive: true });
  }

  /**
   * One structured call. `system` is a string or an array of text blocks (put cache_control on the
   * shared prefix). Returns the parsed JSON object. `mockFn` builds a fake response in --mock mode.
   */
  async json({ stage, label, model, effort, system, user, schema, maxTokens = 32000, mockFn }) {
    const provider = providerOf(model);
    const params = provider === 'openai'
      ? {
          model,
          // OpenAI caches stable prefixes automatically; the cached system block simply comes first.
          instructions: typeof system === 'string' ? system : system.map((b) => b.text).join('\n\n'),
          input: user,
          max_output_tokens: maxTokens,
          reasoning: { effort },
          text: { format: { type: 'json_schema', name: stage, schema, strict: true } },
          store: false,
        }
      : {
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
      const out = provider === 'openai'
        ? await this.callOpenAI(params, stage, label, maxTokens)
        : await this.callAnthropic(params, stage, label, maxTokens);
      usage = out.usage;
      stop = out.stop;
      const text = out.text;
      try {
        data = JSON.parse(text);
      } catch (_) {
        throw new StageError(`${stage}/${label}: response is not valid JSON`);
      }
    }

    const ms = Date.now() - t0;
    if (!this.mock) fs.writeFileSync(cacheFile, JSON.stringify({ stage, label, usage, stop_reason: stop, data }, null, 1));
    this.calls.push({ stage, label, model, effort, usage, cost: costOf(model, usage), ms, cached: false, stop });
    return data;
  }

  client(provider) {
    if (!this.clients[provider]) {
      this.clients[provider] = provider === 'openai' ? new OpenAI({ maxRetries: 4 }) : new Anthropic({ maxRetries: 4 });
    }
    return this.clients[provider];
  }

  async callAnthropic(params, stage, label, maxTokens) {
    let message;
    try {
      message = await this.client('anthropic').messages.stream(params).finalMessage();
    } catch (err) {
      if (err instanceof Anthropic.APIError) throw new StageError(`${stage}/${label}: API ${err.status} ${err.message}`);
      throw err;
    }
    if (message.stop_reason === 'refusal') throw new StageError(`${stage}/${label}: refused (${message.stop_details?.category ?? 'unknown'})`, 'refusal');
    if (message.stop_reason === 'max_tokens') throw new StageError(`${stage}/${label}: output truncated at max_tokens=${maxTokens}`, 'truncated');
    const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    return { text, usage: message.usage, stop: message.stop_reason };
  }

  async callOpenAI(params, stage, label, maxTokens) {
    let response;
    try {
      response = await this.client('openai').responses.stream(params).finalResponse();
    } catch (err) {
      if (err instanceof OpenAI.APIError) throw new StageError(`${stage}/${label}: API ${err.status} ${err.message}`);
      throw err;
    }
    const refusal = response.output?.flatMap((o) => o.content || []).find((c) => c.type === 'refusal');
    if (refusal) throw new StageError(`${stage}/${label}: refused (${refusal.refusal})`, 'refusal');
    if (response.status === 'incomplete') {
      const reason = response.incomplete_details?.reason ?? 'unknown';
      throw new StageError(`${stage}/${label}: incomplete (${reason}, max_output_tokens=${maxTokens})`, reason === 'content_filter' ? 'content_filter' : reason === 'max_output_tokens' ? 'truncated' : 'error');
    }
    if (response.status !== 'completed') throw new StageError(`${stage}/${label}: status ${response.status} ${response.error?.message ?? ''}`);
    // Normalize to the Anthropic-style usage fields the metrics use. OpenAI's input_tokens includes
    // cached reads and cache writes; output_tokens includes reasoning tokens.
    const u = response.usage || {};
    const cached = u.input_tokens_details?.cached_tokens || 0;
    const written = u.input_tokens_details?.cache_write_tokens || 0;
    const usage = {
      input_tokens: Math.max(0, (u.input_tokens || 0) - cached - written),
      cache_creation_input_tokens: written,
      cache_read_input_tokens: cached,
      output_tokens: u.output_tokens || 0,
      reasoning_tokens: u.output_tokens_details?.reasoning_tokens || 0,
    };
    return { text: response.output_text, usage, stop: response.status };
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
