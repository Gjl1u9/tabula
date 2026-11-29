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
  // Google: aistudio.google.com/docs/models/gemini-4-neon, read 2026-11-29 (standard tier; caching is implicit).
  'gemini-4-neon': { input: 3.0, output: 15.0, cacheRead: 0.15, cacheWrite: 3.0 },
};

// USD per web search call, on top of tokens (search results are billed as input tokens).
// Anthropic: platform.claude.com web-search-tool page; web fetch has no extra charge. OpenAI:
// developers.openai.com pricing, `web_search` tool. Google: ai.google.dev google-search page, after
// 5,000 free queries a month; the response lists fewer queries than are billed, so this undercounts.
// All read 2026-11-29.
export const SEARCH_USD = { anthropic: 0.01, openai: 0.01, google: 0.014 };

export const providerOf = (model) => (model.startsWith('gpt-') ? 'openai' : model.startsWith('gemini-') ? 'google' : 'anthropic');
export const KEY_ENV = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', google: 'GEMINI_API_KEY' };
const GEMINI_INTERACTIONS = 'https://generativelanguage.googleapis.com/v1beta/interactions';

export function costOf(model, usage) {
  const p = PRICES[model];
  if (!p || !usage) return 0;
  const m = 1e-6;
  return (
    (usage.web_searches || 0) * SEARCH_USD[providerOf(model)] +
    (usage.input_tokens || 0) * p.input * m +
    (usage.cache_creation_input_tokens || 0) * p.cacheWrite * m +
    (usage.cache_read_input_tokens || 0) * p.cacheRead * m +
    (usage.output_tokens || 0) * p.output * m
  );
}

export class StageError extends Error {
  constructor(message, kind = 'error') {
    super(message);
    // 'content_filter' | 'refusal' | 'truncated' | 'auth' | 'quota' | 'budget' | 'aborted' | 'error'
    this.kind = kind;
  }
}

/** Map a provider API error to a StageError kind the app can explain to the reader. */
function apiErrorKind(status, message = '') {
  const m = String(message).toLowerCase();
  if (status === 401 || status === 403) return 'auth';
  if (status === 402 || /quota|credit balance|billing|insufficient/.test(m)) return 'quota';
  return 'error';
}

export class LLM {
  /**
   * keys: { openai, anthropic } API keys (the CLI falls back to the environment);
   * signal: AbortSignal that cancels in-flight calls; maxCostUsd: stop once spending reaches it;
   * onCall: called after every call with the call record and the running total.
   */
  constructor({ cacheDir, mock = false, mockDelayMs = 0, useCache = true, keys = {}, signal = null, maxCostUsd = null, onCall = null }) {
    this.cacheDir = cacheDir;
    this.mock = mock;
    this.mockDelayMs = mockDelayMs; // lets UI tests watch a mock run progress
    // Mock responses depend on the harness code, not only on the request, so they are never cached.
    this.useCache = useCache && !mock;
    this.keys = keys;
    this.signal = signal;
    this.maxCostUsd = maxCostUsd;
    this.onCall = onCall;
    this.clients = {};
    this.calls = [];
    fs.mkdirSync(cacheDir, { recursive: true });
  }

  spent() {
    return this.calls.reduce((a, c) => a + c.cost, 0);
  }

  /** Throws when the run was stopped or has reached its spending limit. */
  checkpoint() {
    if (this.signal?.aborted) throw new StageError('Stopped', 'aborted');
    if (this.maxCostUsd != null && this.spent() >= this.maxCostUsd) {
      throw new StageError(`Spending limit of $${this.maxCostUsd.toFixed(2)} reached`, 'budget');
    }
  }

  record(call) {
    this.calls.push(call);
    if (this.onCall) this.onCall(call, this.spent());
  }

  /**
   * One structured call. `system` is a string or an array of text blocks (put cache_control on the
   * shared prefix). Returns the parsed JSON object. `mockFn` builds a fake response in --mock mode.
   */
  async json({ stage, label, model, effort, system, user, schema, maxTokens = 32000, mockFn }) {
    const provider = providerOf(model);
    const systemText = typeof system === 'string' ? system : system.map((b) => b.text).join('\n\n');
    const params = provider === 'google'
      ? {
          // Gemini Interactions API (aistudio.google.com/api-reference/interactions-api). Implicit caching
          // covers the stable system prefix.
          model,
          system_instruction: systemText,
          input: user,
          generation_config: { max_output_tokens: maxTokens, thinking_level: effort },
          response_format: { type: 'text', mime_type: 'application/json', schema },
          store: false,
        }
      : provider === 'openai'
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
      this.record({ stage, label, model, effort, usage: hit.usage, cost: 0, ms: 0, cached: true, stop: hit.stop_reason });
      return hit.data;
    }
    this.checkpoint();

    let data;
    let usage = null;
    let stop = 'end_turn';
    if (this.mock) {
      if (this.mockDelayMs) await new Promise((r) => setTimeout(r, this.mockDelayMs));
      data = mockFn ? mockFn() : {};
    } else {
      const out = provider === 'openai'
        ? await this.callOpenAI(params, stage, label, maxTokens)
        : provider === 'google'
          ? await this.callGoogle(params, stage, label, maxTokens)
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
    this.record({ stage, label, model, effort, usage, cost: costOf(model, usage), ms, cached: false, stop });
    return data;
  }

  /**
   * One research call with the provider's own web search tool (and, on Anthropic, web fetch).
   * Free text out, not JSON: a separate structured call turns the findings into verdicts, which
   * keeps citations and schemas from clashing on any provider. Returns { text, sources, searches }.
   */
  async research({ stage, label, model, effort, system, user, maxSearches = 8, maxTokens = 32000, mockFn }) {
    const provider = providerOf(model);
    const request = { provider, model, effort, system, user, maxSearches, maxTokens };
    const key = crypto.createHash('sha256').update(JSON.stringify({ research: request, mock: this.mock })).digest('hex').slice(0, 24);
    const cacheFile = path.join(this.cacheDir, `${key}.json`);
    const t0 = Date.now();
    if (this.useCache && fs.existsSync(cacheFile)) {
      const hit = JSON.parse(fs.readFileSync(cacheFile, 'utf-8'));
      this.record({ stage, label, model, effort, usage: hit.usage, cost: 0, ms: 0, cached: true, stop: hit.stop_reason });
      return hit.data;
    }
    this.checkpoint();
    let out;
    if (this.mock) {
      if (this.mockDelayMs) await new Promise((r) => setTimeout(r, this.mockDelayMs));
      out = { data: mockFn ? mockFn() : { text: '', sources: [], searches: 0 }, usage: null, stop: 'mock' };
    } else {
      out = provider === 'openai'
        ? await this.researchOpenAI(request, stage, label)
        : provider === 'google'
          ? await this.researchGoogle(request, stage, label)
          : await this.researchAnthropic(request, stage, label);
    }
    const ms = Date.now() - t0;
    if (!this.mock) fs.writeFileSync(cacheFile, JSON.stringify({ stage, label, usage: out.usage, stop_reason: out.stop, data: out.data }, null, 1));
    this.record({ stage, label, model, effort, usage: out.usage, cost: costOf(model, out.usage), ms, cached: false, stop: out.stop });
    return out.data;
  }

  async researchAnthropic({ model, effort, system, user, maxSearches, maxTokens }, stage, label) {
    // Dynamic-filtering tool versions where the model has them; Haiku keeps the basic ones.
    const basic = model.startsWith('claude-haiku');
    const tools = [
      { type: basic ? 'web_search_20250305' : 'web_search_20260209', name: 'web_search', max_uses: maxSearches },
      { type: basic ? 'web_fetch_20250910' : 'web_fetch_20260209', name: 'web_fetch', max_uses: maxSearches },
    ];
    const messages = [{ role: 'user', content: user }];
    const usage = { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0, web_searches: 0 };
    const blocks = [];
    let message;
    // The server-side tool loop pauses after its iteration limit; resume a few times, then stop.
    for (let turn = 0; turn < 4; turn++) {
      this.checkpoint();
      try {
        message = await this.client('anthropic').messages.stream({ model, max_tokens: maxTokens, system, messages, tools, output_config: { effort } }, { signal: this.signal ?? undefined }).finalMessage();
      } catch (err) {
        if (this.signal?.aborted) throw new StageError('Stopped', 'aborted');
        if (err instanceof Anthropic.APIError) throw new StageError(`${stage}/${label}: API ${err.status ?? 'error'} ${err.message}`, apiErrorKind(err.status, err.message));
        throw err;
      }
      const u = message.usage || {};
      usage.input_tokens += u.input_tokens || 0;
      usage.cache_creation_input_tokens += u.cache_creation_input_tokens || 0;
      usage.cache_read_input_tokens += u.cache_read_input_tokens || 0;
      usage.output_tokens += u.output_tokens || 0;
      usage.web_searches += u.server_tool_use?.web_search_requests || 0;
      blocks.push(...message.content);
      if (message.stop_reason !== 'pause_turn') break;
      if (turn === 0) messages.push({ role: 'assistant', content: [] });
      messages[1].content = [...blocks];
    }
    if (message.stop_reason === 'refusal') throw new StageError(`${stage}/${label}: refused (${message.stop_details?.category ?? 'unknown'})`, 'refusal');
    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const sources = new Set();
    for (const b of blocks) {
      for (const c of b.citations || []) if (c.url) sources.add(c.url);
      if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content) if (r.url) sources.add(r.url);
      if (b.type === 'web_fetch_tool_result' && b.content?.url) sources.add(b.content.url);
    }
    return { data: { text, sources: [...sources], searches: usage.web_searches }, usage, stop: message.stop_reason };
  }

  async researchOpenAI({ model, effort, system, user, maxTokens }, stage, label) {
    let response;
    try {
      response = await this.client('openai').responses.stream({
        model, instructions: system, input: user, max_output_tokens: maxTokens, reasoning: { effort },
        tools: [{ type: 'web_search' }], include: ['web_search_call.action.sources'], store: false,
      }, { signal: this.signal ?? undefined }).finalResponse();
    } catch (err) {
      if (this.signal?.aborted) throw new StageError('Stopped', 'aborted');
      if (err instanceof OpenAI.APIError) throw new StageError(`${stage}/${label}: API ${err.status ?? 'error'} ${err.message}`, apiErrorKind(err.status, err.message));
      throw err;
    }
    if (response.status === 'incomplete' && response.incomplete_details?.reason === 'content_filter') throw new StageError(`${stage}/${label}: filtered`, 'content_filter');
    const calls = (response.output || []).filter((o) => o.type === 'web_search_call');
    const sources = new Set();
    for (const c of calls) for (const s of c.action?.sources || []) if (s.url) sources.add(s.url);
    for (const o of response.output || []) for (const c of o.content || []) for (const a of c.annotations || []) if (a.url) sources.add(a.url);
    const u = response.usage || {};
    const cached = u.input_tokens_details?.cached_tokens || 0;
    const searches = calls.filter((c) => (c.action?.type || 'search') === 'search').length;
    const usage = {
      input_tokens: Math.max(0, (u.input_tokens || 0) - cached), cache_creation_input_tokens: 0, cache_read_input_tokens: cached,
      output_tokens: u.output_tokens || 0, web_searches: searches,
    };
    return { data: { text: response.output_text || '', sources: [...sources], searches }, usage, stop: response.status };
  }

  async researchGoogle({ model, effort, system, user, maxTokens }, stage, label) {
    const params = {
      model, system_instruction: system, input: user, tools: [{ type: 'google_search' }],
      generation_config: { max_output_tokens: maxTokens, thinking_level: effort }, store: false,
    };
    const { body } = await this.postGoogle(params, stage, label, maxTokens);
    const steps = body.steps || [];
    const searches = steps.filter((s) => s.type === 'google_search_call').reduce((a, s) => a + Math.max(1, (s.arguments?.queries || []).length), 0);
    const texts = steps.filter((s) => s.type === 'model_output').flatMap((s) => s.content || []).filter((c) => c.type === 'text');
    const sources = new Set(texts.flatMap((c) => (c.annotations || []).map((a) => a.url).filter(Boolean)));
    const u = body.usage || {};
    const cached = u.total_cached_tokens || 0;
    const usage = {
      input_tokens: Math.max(0, (u.total_input_tokens || 0) - cached), cache_creation_input_tokens: 0, cache_read_input_tokens: cached,
      output_tokens: (u.total_output_tokens || 0) + (u.total_thought_tokens || 0), web_searches: searches,
    };
    return { data: { text: texts.map((c) => c.text).join(''), sources: [...sources], searches }, usage, stop: body.status };
  }

  client(provider) {
    if (!this.clients[provider]) {
      const apiKey = this.keys[provider] || undefined; // undefined: the SDK reads its environment variable
      this.clients[provider] = provider === 'openai' ? new OpenAI({ apiKey, maxRetries: 4 }) : new Anthropic({ apiKey, maxRetries: 4 });
    }
    return this.clients[provider];
  }

  async callAnthropic(params, stage, label, maxTokens) {
    let message;
    try {
      message = await this.client('anthropic').messages.stream(params, { signal: this.signal ?? undefined }).finalMessage();
    } catch (err) {
      if (this.signal?.aborted) throw new StageError('Stopped', 'aborted');
      if (err instanceof Anthropic.APIError) throw new StageError(`${stage}/${label}: API ${err.status ?? 'error'} ${err.message}`, apiErrorKind(err.status, err.message));
      throw err;
    }
    if (message.stop_reason === 'refusal') throw new StageError(`${stage}/${label}: refused (${message.stop_details?.category ?? 'unknown'})`, 'refusal');
    if (message.stop_reason === 'max_tokens') throw new StageError(`${stage}/${label}: output truncated at max_tokens=${maxTokens}`, 'truncated');
    const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    return { text, usage: message.usage, stop: message.stop_reason };
  }

  /** Gemini over plain fetch: there is no Google SDK dependency in the app. Retries 429 and 5xx. */
  async callGoogle(params, stage, label, maxTokens) {
    const { body } = await this.postGoogle(params, stage, label, maxTokens);
    const text = (body.steps || []).filter((s) => s.type === 'model_output')
      .flatMap((s) => s.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    // Thinking is billed as output; it is added here in case total_output_tokens leaves it out
    // (an overestimate keeps the spending limit on the safe side).
    const u = body.usage || {};
    const cached = u.total_cached_tokens || 0;
    const usage = {
      input_tokens: Math.max(0, (u.total_input_tokens || 0) - cached),
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: cached,
      output_tokens: (u.total_output_tokens || 0) + (u.total_thought_tokens || 0),
      reasoning_tokens: u.total_thought_tokens || 0,
    };
    return { text, usage, stop: body.status };
  }

  /** POST to the Interactions API with retries; returns the completed interaction body. */
  async postGoogle(params, stage, label, maxTokens) {
    const apiKey = this.keys.google || process.env.GEMINI_API_KEY;
    let res;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(GEMINI_INTERACTIONS, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey || '' },
          body: JSON.stringify(params),
          signal: this.signal ?? undefined,
        });
      } catch (err) {
        if (this.signal?.aborted) throw new StageError('Stopped', 'aborted');
        if (attempt < 3) { await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt)); continue; }
        throw new StageError(`${stage}/${label}: network error ${err.message}`);
      }
      if ((res.status === 429 || res.status >= 500) && attempt < 4) {
        const peek = await res.clone().json().catch(() => ({}));
        // A zero allowance (the model is not on the key's tier) never clears: stop instead of waiting.
        if (/limit: 0|free tier|quota/i.test(peek.error?.message || '')) break;
        await new Promise((r) => setTimeout(r, Math.min(30000, Math.max(Number(res.headers.get('retry-after')) * 1000 || 0, 2000 * 2 ** attempt))));
        continue;
      }
      break;
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = body.error?.message || res.statusText;
      const kind = res.status === 429 && /limit: 0|free tier|quota/i.test(msg) ? 'quota' : apiErrorKind(res.status, msg);
      throw new StageError(`${stage}/${label}: API ${res.status} ${msg}`, kind);
    }
    if (body.status === 'incomplete') throw new StageError(`${stage}/${label}: output truncated at max_output_tokens=${maxTokens}`, 'truncated');
    if (body.status !== 'completed') {
      const msg = (body.errors || []).map((e) => e.message).join('; ');
      throw new StageError(`${stage}/${label}: status ${body.status} ${msg}`, /safety|block/i.test(msg) ? 'content_filter' : 'error');
    }
    return { body };
  }

  async callOpenAI(params, stage, label, maxTokens) {
    let response;
    try {
      response = await this.client('openai').responses.stream(params, { signal: this.signal ?? undefined }).finalResponse();
    } catch (err) {
      if (this.signal?.aborted) throw new StageError('Stopped', 'aborted');
      if (err instanceof OpenAI.APIError) throw new StageError(`${stage}/${label}: API ${err.status ?? 'error'} ${err.message}`, apiErrorKind(err.status, err.message));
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
      const s = (byStage[c.stage] ||= { calls: 0, cached: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, searches: 0, cost: 0, ms: 0 });
      s.calls += 1;
      if (c.cached) s.cached += 1;
      s.input += c.usage?.input_tokens || 0;
      s.cacheWrite += c.usage?.cache_creation_input_tokens || 0;
      s.cacheRead += c.usage?.cache_read_input_tokens || 0;
      s.output += c.usage?.output_tokens || 0;
      s.searches += c.usage?.web_searches || 0;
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
