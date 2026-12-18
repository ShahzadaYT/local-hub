import os from 'node:os';
import path from 'node:path';
import { routePref } from '../services/route-pref.js';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { getDb, getUnifiedApiKey, getSetting } from '../db/index.js';
import { loadConfig } from '../lib/config.js';
import { extractApiToken, timingSafeStringEqual } from './proxy.js';
import { runSearch, searchStatus } from '../services/search.js';
import { buildModelListing } from '../services/model-listing.js';
import { supportedParametersForPlatforms } from '../lib/sampling-params.js';
import { getRoutingScores, getRoutingStrategy, setRoutingStrategy } from '../services/router.js';
import type { RoutingStrategy } from '../services/scoring.js';
import { getCacheStats, clearCache } from '../services/cache.js';
import { getCompressionStats } from '../services/compression/stats.js';
import { getQuotaOutlook } from '../services/quota-outlook.js';
import { sanitizeProviderErrorMessage } from '../lib/error-redaction.js';
import { launchRun } from './agent.js';
import { getRun, listRuns, stopRun } from '../services/agent.js';
import { engineState, freeRamMiB, readGpuCached, scanModelsCached, switchTo, unloadModel } from '../services/engine.js';
import { z } from 'zod';

// ─────────────────────────────────────────────────────────────────────────
// MCP server for the gateway (POST /mcp) — Model Context Protocol over
// Streamable HTTP, stateless mode.
//
// Lets MCP-speaking agents (Claude Code, Cursor, Cline…) ask the router
// questions mid-session: which free models are usable right now and with
// which parameters, how healthy the provider pool is, what the routing
// strategy is, and how much quota the cache has saved — plus one control
// knob (switching the routing strategy). The ask_local_hub tool also lets
// ChatGPT and other MCP clients run a non-streaming inference through the same
// /v1/chat/completions path as every OpenAI-compatible client.
//
// Hand-rolled JSON-RPC instead of the MCP SDK for the same reason the
// OpenAPI viewer is dependency-free (#482): the desktop bundle and the
// Node-20 CI matrix punish heavy/new dependencies, and a tools-only
// stateless MCP server is ~five methods of plain JSON-RPC. No sessions, no
// server-initiated streams (GET → 405), single JSON responses.
//
// Auth mirrors /v1: the unified API key as a Bearer token (or x-api-key).
// ─────────────────────────────────────────────────────────────────────────

export const mcpRouter = Router();

// Always negotiated to 2025-06-18: this transport rejects JSON-RPC batches,
// which the 2025-03-26 and 2024-11-05 revisions still allowed — echoing an
// older requested version while enforcing the newer transport rule promised
// clients batching they'd never get. Per the MCP spec the server answers with
// the latest version it supports; clients that can't speak it disconnect.
const PROTOCOL_VERSION = '2025-06-18';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: Record<string, unknown>;
}

function rpcResult(id: number | string | null, result: unknown) {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id: number | string | null, code: number, message: string) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

// One text block carrying pretty-printed JSON — the standard shape for
// machine-readable MCP tool output.
function toolJson(data: unknown) {
  const structuredContent = data && typeof data === 'object' && !Array.isArray(data)
    ? data as Record<string, unknown>
    : { result: data };
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent,
  };
}

function toolError(message: string) {
  return { content: [{ type: 'text', text: message }], isError: true };
}

// ── Tool implementations ─────────────────────────────────────────────────

function listModels(args: Record<string, unknown>): unknown {
  const availableOnly = args.available_only !== false; // default true: agents want what they can use
  const { models, autoContextWindow } = buildModelListing();
  const rows = (availableOnly ? models.filter(m => m.available === 1) : models).map(m => ({
    id: m.id,
    name: m.name,
    context_window: m.contextWindow,
    available: m.available === 1,
    platforms: m.platforms,
    supports_tools: m.supportsTools,
    supported_parameters: supportedParametersForPlatforms(m.platforms, { tools: m.supportsTools }),
  }));
  return {
    auto: { id: 'auto', description: 'router picks the best available model', context_window: autoContextWindow },
    count: rows.length,
    models: rows,
  };
}

function providerHealth(): unknown {
  const db = getDb();
  const now = Date.now();
  const keys = db.prepare(`
    SELECT platform, status, COUNT(*) AS n
    FROM api_keys WHERE enabled = 1
    GROUP BY platform, status
  `).all() as Array<{ platform: string; status: string; n: number }>;
  const cooldowns = db.prepare(`
    SELECT platform, COUNT(*) AS n
    FROM rate_limit_cooldowns WHERE expires_at_ms > ?
    GROUP BY platform
  `).all(now) as Array<{ platform: string; n: number }>;
  const availableModels = db.prepare(`
    SELECT m.platform, COUNT(*) AS n
    FROM models m
    WHERE m.enabled = 1 AND EXISTS (
      SELECT 1 FROM api_keys k
      WHERE k.platform = m.platform AND k.enabled = 1
        AND (m.key_id IS NULL OR k.id = m.key_id)
    )
    GROUP BY m.platform
  `).all() as Array<{ platform: string; n: number }>;

  const byPlatform = new Map<string, { keys: Record<string, number>; active_cooldowns: number; available_models: number }>();
  const entry = (p: string) => {
    let e = byPlatform.get(p);
    if (!e) { e = { keys: {}, active_cooldowns: 0, available_models: 0 }; byPlatform.set(p, e); }
    return e;
  };
  for (const k of keys) entry(k.platform).keys[k.status] = k.n;
  for (const c of cooldowns) entry(c.platform).active_cooldowns = c.n;
  for (const m of availableModels) entry(m.platform).available_models = m.n;
  return Object.fromEntries([...byPlatform.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

function providerList(): unknown {
  const db = getDb();
  const keys = db.prepare(`
    SELECT platform, COUNT(*) AS n,
      SUM(CASE WHEN status = 'healthy' THEN 1 ELSE 0 END) AS healthy,
      SUM(CASE WHEN status = 'rate_limited' THEN 1 ELSE 0 END) AS rate_limited,
      SUM(CASE WHEN status = 'invalid' THEN 1 ELSE 0 END) AS invalid,
      SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS error
    FROM api_keys WHERE enabled = 1
    GROUP BY platform
    ORDER BY platform
  `).all() as Array<{ platform: string; n: number; healthy: number; rate_limited: number; invalid: number; error: number }>;
  return keys.map(k => ({
    platform: k.platform,
    total_keys: k.n,
    healthy: k.healthy,
    rate_limited: k.rate_limited,
    invalid: k.invalid,
    error: k.error,
  }));
}

function clearCacheTool(): unknown {
  const n = clearCache();
  return { cleared_entries: n };
}

// Forecasting which free pools are about to run dry is the single most useful
// thing an agent can ask before committing to a long task on the free tier.
function quotaOutlook(): unknown {
  return getQuotaOutlook();
}

const USAGE_RANGES: Record<string, number> = { '24h': 24, '7d': 24 * 7, '30d': 24 * 30 };

function usageSummary(args: Record<string, unknown>): unknown {
  // Object.hasOwn: a prototype key ('constructor', 'toString') is truthy via
  // the prototype chain but multiplies to NaN below — fall back to 24h.
  const range = typeof args.range === 'string' && Object.hasOwn(USAGE_RANGES, args.range) ? args.range : '24h';
  const db = getDb();
  // SQLite datetime('now') format (space separator, no ms/Z) — an ISO 'T'
  // string compares GREATER than every same-day stored row (space < 'T'
  // lexicographically), which silently dropped the window's boundary day:
  // "24h" effectively meant "since UTC midnight". Same conversion as
  // routes/analytics.ts.
  const since = new Date(Date.now() - USAGE_RANGES[range] * 3600_000)
    .toISOString().slice(0, 19).replace('T', ' ');
  const totals = db.prepare(`
    SELECT COALESCE(SUM(total_requests), 0) AS requests,
           COALESCE(SUM(success_count), 0) AS successes,
           COALESCE(SUM(error_count), 0) AS errors,
           COALESCE(SUM(input_tokens), 0) AS input_tokens,
           COALESCE(SUM(output_tokens), 0) AS output_tokens
    FROM request_hourly WHERE hour >= ?
  `).get(since.slice(0, 13) + ':00:00') as { requests: number; successes: number; errors: number; input_tokens: number; output_tokens: number };
  const topModels = db.prepare(`
    SELECT platform, model_id, COUNT(*) AS requests,
           SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) AS successes
    FROM requests WHERE created_at >= ?
    GROUP BY platform, model_id ORDER BY requests DESC LIMIT 5
  `).all(since) as Array<{ platform: string; model_id: string; requests: number; successes: number }>;
  return {
    range,
    requests: totals.requests,
    // Over success+error only: 'canceled' rows (#752) are neither.
    success_rate: totals.successes + totals.errors > 0 ? Math.round((totals.successes / (totals.successes + totals.errors)) * 1000) / 10 : null,
    input_tokens: totals.input_tokens,
    output_tokens: totals.output_tokens,
    top_models: topModels,
  };
}

function routingInfo(): unknown {
  const scores = getRoutingScores();
  return {
    strategy: scores.strategy,
    // Which key of a platform requests are steered to (#919) — a separate knob
    // from the model strategy, so it has to be reported separately too.
    key_selection: scores.keySelectionStrategy,
    top_models: scores.scores
      .filter(s => s.enabled)
      .slice(0, 10)
      .map(s => ({ model: s.modelId, platform: s.platform, score: Math.round(s.score * 1000) / 1000 })),
  };
}

const ROUTING_STRATEGIES = ['priority', 'balanced', 'smartest', 'fastest', 'reliable', 'custom', 'decision'] as const;

function setStrategy(args: Record<string, unknown>): unknown {
  const strategy = args.strategy;
  if (typeof strategy !== 'string' || !(ROUTING_STRATEGIES as readonly string[]).includes(strategy)) {
    throw new Error(`strategy must be one of: ${ROUTING_STRATEGIES.join(', ')}`);
  }
  setRoutingStrategy(strategy as RoutingStrategy);
  return { strategy: getRoutingStrategy() };
}

const DEFAULT_MCP_INFERENCE_TIMEOUT_MS = 120_000;
const MAX_MCP_INFERENCE_TIMEOUT_MS = 300_000;

const MCP_MODES = ['auto', 'local', 'private', 'cloud', 'fusion', 'draft-review', 'escalate'] as const;

const askFreeLlmApiSchema = z.object({
  prompt: z.string().min(1).max(400_000),
  system: z.string().min(1).max(50_000).optional(),
  model: z.string().min(1).max(256).optional(),
  mode: z.enum(MCP_MODES).optional(),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().min(1).max(32_768).optional(),
  timeout_ms: z.number().int().min(1_000).max(MAX_MCP_INFERENCE_TIMEOUT_MS).optional(),
}).strict();

function engineLogFile(): string {
  const dbPath = loadConfig().dbPath;
  return path.join(dbPath ? path.dirname(dbPath) : os.tmpdir(), 'engine.log');
}

function hubModeHeaderFor(mode?: (typeof MCP_MODES)[number]): string | undefined {
  if (mode === 'local' || mode === 'private') return 'private';
  if (mode === 'cloud') return 'cloud';
  if (mode === 'draft-review' || mode === 'escalate') return mode;
  return undefined;
}

function mcpDefaultModel(): string {
  const configured = process.env.MCP_INFERENCE_DEFAULT_MODEL?.trim();
  if (!configured) return 'auto';
  if (configured.length > 256) {
    throw new Error('MCP_INFERENCE_DEFAULT_MODEL must be at most 256 characters');
  }
  return configured;
}

function mcpInferenceTimeoutMs(): number {
  const raw = process.env.MCP_INFERENCE_TIMEOUT_MS?.trim();
  if (!raw) return DEFAULT_MCP_INFERENCE_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1_000 || parsed > MAX_MCP_INFERENCE_TIMEOUT_MS) {
    return DEFAULT_MCP_INFERENCE_TIMEOUT_MS;
  }
  return parsed;
}

function loopbackChatCompletionsUrl(req: Request): string {
  const port = req.socket.localPort;
  if (!port) throw new Error('Cannot determine the local Tandemind port for inference');

  let address = (req.socket.localAddress || '127.0.0.1').split('%')[0];
  if (address === '0.0.0.0') address = '127.0.0.1';
  if (address === '::') address = '::1';
  if (address.startsWith('::ffff:')) address = address.slice('::ffff:'.length);
  const host = address.includes(':') ? `[${address}]` : address;
  return `http://${host}:${port}/v1/chat/completions`;
}

function assistantText(payload: any): string {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part: any) => typeof part === 'string' ? part : (typeof part?.text === 'string' ? part.text : ''))
    .join('');
}

async function askFreeLlmApi(args: Record<string, unknown>, req: Request, res: Response): Promise<unknown> {
  const parsed = askFreeLlmApiSchema.safeParse(args);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map(error => `${error.path.join('.') || 'arguments'}: ${error.message}`)
      .slice(0, 5)
      .join(', ');
    throw new Error(`Invalid ask_local_hub arguments: ${detail}`);
  }

  const input = parsed.data;
  if (input.mode === 'cloud' || input.mode === 'fusion') refuseCloudOnPrivate();
  const model = input.model?.trim() || (input.mode === 'fusion' ? 'fusion' : mcpDefaultModel());
  const hubModeHeader = hubModeHeaderFor(input.mode);
  const timeoutMs = input.timeout_ms ?? mcpInferenceTimeoutMs();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const abortOnDisconnect = () => controller.abort();
  req.once('aborted', abortOnDisconnect);
  res.once('close', abortOnDisconnect);

  try {
    const messages = [
      ...(input.system ? [{ role: 'system', content: input.system }] : []),
      { role: 'user', content: input.prompt },
    ];
    const response = await fetch(loopbackChatCompletionsUrl(req), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${getUnifiedApiKey()}`,
        ...(hubModeHeader ? { 'x-hub-mode': hubModeHeader } : {}),
      },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
        ...(input.max_tokens === undefined ? {} : { max_tokens: input.max_tokens }),
      }),
      signal: controller.signal,
    });

    const raw = await response.text();
    let payload: any;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      throw new Error(`Tandemind inference returned non-JSON data (HTTP ${response.status})`);
    }

    if (!response.ok) {
      const upstreamMessage = payload?.error?.message ?? payload?.message ?? `HTTP ${response.status}`;
      throw new Error(`Tandemind inference failed (${response.status}): ${sanitizeProviderErrorMessage(upstreamMessage)}`);
    }

    const answer = assistantText(payload);
    if (!answer) {
      throw new Error(`Tandemind inference returned no assistant text (finish_reason: ${payload?.choices?.[0]?.finish_reason ?? 'unknown'})`);
    }

    return {
      answer,
      requested_model: model,
      model: typeof payload?.model === 'string' ? payload.model : null,
      finish_reason: typeof payload?.choices?.[0]?.finish_reason === 'string'
        ? payload.choices[0].finish_reason
        : null,
      usage: payload?.usage && typeof payload.usage === 'object' ? payload.usage : null,
      routed_via: response.headers.get('x-routed-via'),
      fallback_trail: response.headers.get('x-fallback-trail'),
      cache: response.headers.get('x-freellm-cache'),
      compression: response.headers.get('x-freellm-compress'),
      execution_id: typeof payload?.execution_id === 'string'
        ? payload.execution_id
        : response.headers.get('x-request-id'),
    };
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw new Error(`Tandemind inference timed out or was cancelled after ${timeoutMs}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    req.off('aborted', abortOnDisconnect);
    res.off('close', abortOnDisconnect);
  }
}

function healthcheck(): unknown {
  const { models } = buildModelListing();
  const availableModels = models.filter(model => model.available === 1).length;
  const providers = providerHealth() as Record<string, {
    keys: Record<string, number>;
    active_cooldowns: number;
    available_models: number;
  }>;
  const providerRows = Object.values(providers);
  const healthyProviders = providerRows.filter(provider =>
    (provider.keys.healthy ?? 0) > 0 && provider.available_models > 0,
  ).length;
  return {
    status: availableModels > 0 ? 'ready' : 'needs_configuration',
    mcp_enabled: isMcpServerEnabled(),
    default_model: mcpDefaultModel(),
    available_models: availableModels,
    configured_providers: providerRows.length,
    healthy_providers: healthyProviders,
    // Separate from inference readiness: models can be ready while search
    // has nothing to run on. Local state only, so no search quota is spent.
    search: searchStatus(),
    checked_at: new Date().toISOString(),
  };
}

async function webSearch(args: Record<string, unknown>): Promise<unknown> {
  const query = typeof args.query === 'string' ? args.query.trim() : '';
  if (!query) throw new Error('query is required');
  const maxResults = typeof args.max_results === 'number' && Number.isFinite(args.max_results)
    ? Math.min(Math.max(Math.floor(args.max_results), 1), 20)
    : 5;
  const topic = args.topic === 'news' ? 'news' : 'general';
  const result = await runSearch(query, { maxResults, topic });
  return {
    query: result.query,
    provider: result.provider,
    ...((result as { engine?: unknown }).engine ? { engine: (result as { engine?: unknown }).engine } : {}),
    ...(result.answer ? { answer: result.answer } : {}),
    results: result.results.map(r => ({ title: r.title, url: r.url, content: r.content })),
  };
}

// ── Tool registry ────────────────────────────────────────────────────────

interface McpTool {
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    openWorldHint: boolean;
  };
  run: (args: Record<string, unknown>, req: Request, res: Response) => unknown | Promise<unknown>;
}

const READ_ONLY_LOCAL = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

// ── Tandemind's own tools: who answers, and who checks ──────────────────────

/** Tools that change Tandemind itself. Hidden and refused unless the owner switches them on. */
const ADMIN_TOOLS: ReadonlySet<string> = new Set(['set_routing_strategy', 'clear_cache']);
export const MCP_ADMIN_SETTING = 'mcp_admin_tools';
const adminAllowed = () => getSetting(MCP_ADMIN_SETTING) === 'on';
const visible = (name: string) => !ADMIN_TOOLS.has(name) || adminAllowed();

function refuseCloudOnPrivate(): void {
  if (routePref() === 'local-only') throw new Error('Tandemind is set to Private, so nothing may go to a cloud model. Use ask_local, or ask the user to switch Tandemind to Automatic on its Home page.');
}

/** One question to the hub in a given mode. Returns the text and who produced or checked it. */
async function askInMode(mode: string, messages: { role: string; content: string }[], req: Request, res: Response): Promise<{ answer: string; answered_by: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 240_000);
  const abort = () => controller.abort();
  res.once('close', abort);
  try {
    const response = await fetch(loopbackChatCompletionsUrl(req), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getUnifiedApiKey()}`, 'x-hub-mode': mode },
      body: JSON.stringify({ model: 'auto', messages, stream: false }),
      signal: controller.signal,
    });
    const payload: any = await response.json().catch(() => null);
    if (!response.ok) {
      const why = sanitizeProviderErrorMessage(payload?.error?.message ?? `HTTP ${response.status}`);
      if (/no local|local model|local backend/i.test(why)) throw new Error(`No model is running on the user's PC (${why}). Ask them to open Tandemind > Models and press Load.`);
      throw new Error(why);
    }
    const answer = assistantText(payload).trim();
    if (!answer) throw new Error('The model returned an empty answer. Try again.');
    let by = typeof payload?.model === 'string' ? payload.model : 'unknown';
    try {
      const raw = response.headers.get('x-hub-route');
      const route = raw ? JSON.parse(decodeURIComponent(raw)) as { hops: { where: string; model: string; did: string }[] } : null;
      if (route?.hops?.length) by = route.hops.map(h => `${h.did} by ${h.where === 'pc' ? "the user's PC" : 'cloud'} (${h.model})`).join(', then ');
    } catch { /* keep the model name */ }
    return { answer, answered_by: by };
  } catch (e) {
    if (controller.signal.aborted) throw new Error('Tandemind did not get an answer within 4 minutes.');
    throw e;
  } finally {
    clearTimeout(timeout);
    res.off('close', abort);
  }
}

const promptSchema = z.object({ prompt: z.string().min(1).max(400_000), system: z.string().min(1).max(50_000).optional() }).strict();
const opinionSchema = z.object({
  question: z.string().min(1).max(200_000),
  answer: z.string().min(1).max(200_000).optional(),
  checker: z.enum(['local', 'cloud']).default('local'),
}).strict();
function parseArgs<T>(schema: z.ZodType<T>, args: unknown): T {
  const r = schema.safeParse(args);
  if (!r.success) throw new Error(`Invalid arguments: ${r.error.issues.map(i => `${i.path.join('.') || 'arguments'}: ${i.message}`).slice(0, 5).join(', ')}`);
  return r.data;
}
const chatMessages = (a: { prompt: string; system?: string }) => [...(a.system ? [{ role: 'system', content: a.system }] : []), { role: 'user', content: a.prompt }];
const promptInput = {
  type: 'object', additionalProperties: false, required: ['prompt'],
  properties: {
    prompt: { type: 'string', description: 'The complete question or task, including any text it needs. The model sees nothing else.' },
    system: { type: 'string', description: 'Optional instructions for how to answer.' },
  },
};

const TANDEMIND_TOOLS: Record<string, McpTool> = {
  ask_local: {
    title: 'Ask the model on this PC',
    description: "Ask the AI model running on the user's own computer through Tandemind. Nothing is sent to any cloud service. Good for private material, or to save cloud tokens on bounded tasks (summaries, rewrites, classification, simple code). Needs a model loaded in Tandemind; the first call may wait while it loads.",
    inputSchema: promptInput,
    annotations: READ_ONLY_LOCAL,
    run: (args, req, res) => askInMode('private', chatMessages(parseArgs(promptSchema, args)), req, res),
  },
  ask_cloud: {
    title: 'Ask a free cloud model',
    description: 'Ask one of the free cloud models connected to Tandemind. The prompt leaves the user\'s computer and free services may log it, so do not include private material. Refused while Tandemind is set to Private.',
    inputSchema: promptInput,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    run: (args, req, res) => { refuseCloudOnPrivate(); return askInMode('cloud', chatMessages(parseArgs(promptSchema, args)), req, res); },
  },
  second_opinion: {
    title: 'Get a second opinion',
    description: "Have a second model check work. Pass `question` and `answer` to have your own answer reviewed by the model on the user's PC (checker: local, the default) or by a free cloud model (checker: cloud). Pass only `question` to have Tandemind answer it with one side drafting and the other checking. checker: cloud sends the text off the computer and is refused while Tandemind is set to Private.",
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['question'],
      properties: {
        question: { type: 'string', description: 'What was asked or what the work is supposed to do.' },
        answer: { type: 'string', description: 'The answer, code or text to check. Omit to have Tandemind write and check an answer itself.' },
        checker: { type: 'string', enum: ['local', 'cloud'], description: "Who does the checking. local = the model on the user's PC (default), cloud = a free cloud model." },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    run: (args, req, res) => {
      const a = parseArgs(opinionSchema, args);
      if (a.answer === undefined) {
        refuseCloudOnPrivate();
        return askInMode(a.checker === 'cloud' ? 'draft-review' : 'cloud-review', [{ role: 'user', content: a.question }], req, res);
      }
      if (a.checker === 'cloud') refuseCloudOnPrivate();
      return askInMode(a.checker === 'cloud' ? 'cloud' : 'private', [
        { role: 'system', content: 'You review an answer written by someone else. Check facts, numbers, logic and code. If it is correct and complete, say so in one line. Otherwise list the concrete problems, most important first, each with the fix. Be brief.' },
        { role: 'user', content: `QUESTION:\n${a.question}\n\nANSWER TO CHECK:\n${a.answer}` },
      ], req, res);
    },
  },
};

const TOOLS: Record<string, McpTool> = {
  ...TANDEMIND_TOOLS,
  ask_local_hub: {
    title: 'Ask Tandemind',
    description: 'Use this when the user explicitly wants a Tandemind model to answer, analyze, rewrite, summarize, or generate text. Routes through the configured free-provider pool. Defaults to the server\'s MCP_INFERENCE_DEFAULT_MODEL (auto when unset). Returns the answer plus model, routing, cache, execution, and token-usage metadata.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        prompt: { type: 'string', minLength: 1, maxLength: 400_000, description: 'The complete task or question for the selected Tandemind model.' },
        system: { type: 'string', minLength: 1, maxLength: 50_000, description: 'Optional system instructions for the Tandemind model.' },
        model: { type: 'string', minLength: 1, maxLength: 256, description: 'Model id, named chain, or auto. Omit to use MCP_INFERENCE_DEFAULT_MODEL.' },
        mode: { type: 'string', enum: [...MCP_MODES], description: 'Optional routing mode: auto, local/private, cloud, fusion, draft-review, or escalate.' },
        temperature: { type: 'number', minimum: 0, maximum: 2 },
        max_tokens: { type: 'integer', minimum: 1, maximum: 32_768 },
        timeout_ms: { type: 'integer', minimum: 1_000, maximum: MAX_MCP_INFERENCE_TIMEOUT_MS, description: 'Optional request timeout. Defaults to MCP_INFERENCE_TIMEOUT_MS or 120000.' },
      },
      required: ['prompt'],
    },
    outputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        answer: { type: 'string' },
        requested_model: { type: 'string' },
        model: { type: ['string', 'null'] },
        finish_reason: { type: ['string', 'null'] },
        usage: { type: ['object', 'null'], additionalProperties: true },
        routed_via: { type: ['string', 'null'] },
        fallback_trail: { type: ['string', 'null'] },
        cache: { type: ['string', 'null'] },
        compression: { type: ['string', 'null'] },
        execution_id: { type: ['string', 'null'] },
      },
      required: ['answer', 'requested_model', 'model', 'finish_reason', 'usage', 'routed_via', 'fallback_trail', 'cache', 'compression', 'execution_id'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    run: (args, req, res) => askFreeLlmApi(args, req, res),
  },
  local_model_status: {
    title: 'Inspect local PC model engine and hardware',
    description: 'Check the local llama.cpp engine state (loaded model, status, context), GPU/RAM headroom, and all installed local GGUF models.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY_LOCAL,
    run: async () => {
      const gpu = await readGpuCached();
      return {
        engine: engineState(),
        gpu,
        ram_free_mib: freeRamMiB(),
        installed_models: scanModelsCached().map(m => ({
          id: m.id,
          name: m.name,
          size_mib: m.sizeMiB,
          max_context: m.maxContext,
        })),
      };
    },
  },
  load_local_model: {
    title: 'Load or unload a local PC model',
    description: 'Load an installed local GGUF model into the local engine (or unload the current one to free VRAM). Call local_model_status first to see installed model ids.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        model_id: { type: 'string', description: 'Installed local model id or name (required unless unload=true).' },
        unload: { type: 'boolean', description: 'Set true to unload the currently loaded local model.' },
        context: { type: 'integer', minimum: 1024, description: 'Optional context window override.' },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async (args) => {
      if (args.unload === true) {
        await unloadModel(getDb(), true);
        return { action: 'unloaded', state: engineState() };
      }
      const query = typeof args.model_id === 'string' ? args.model_id.trim().replace(/^local\//, '') : '';
      const models = scanModelsCached();
      if (!query) {
        throw new Error(`model_id is required unless unload=true. Available: ${models.map(m => m.id).join(', ') || 'none'}`);
      }
      const lower = query.toLowerCase();
      const match = models.find(m => m.id === query || m.id.toLowerCase() === lower || m.name.toLowerCase() === lower);
      if (!match) {
        throw new Error(`Local model "${query}" not found. Available: ${models.map(m => m.id).join(', ') || 'none'}`);
      }
      const context = typeof args.context === 'number' && Number.isInteger(args.context) && args.context >= 1024 ? args.context : undefined;
      await switchTo(getDb(), { path: match.path, ...(context ? { context } : {}) }, engineLogFile());
      return { action: 'loaded', model: { id: match.id, name: match.name }, state: engineState() };
    },
  },
  healthcheck: {
    title: 'Check Tandemind readiness',
    description: 'Check whether Tandemind is ready for ChatGPT calls, including MCP state, configured/healthy providers, available models, the default MCP inference model, and web search readiness per engine (search.status, search.engines, search.missing_from_catalog). This does not spend provider or search quota.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY_LOCAL,
    run: () => healthcheck(),
  },
  list_models: {
    title: 'List Tandemind models',
    description: 'List the models this Tandemind router can serve, with context windows, tool support, and the parameters each model honors (supported_parameters). Defaults to only models that are usable right now.',
    inputSchema: {
      type: 'object',
      properties: {
        available_only: { type: 'boolean', description: 'false to include models that are configured but not currently usable (no key, disabled)', default: true },
      },
    },
    annotations: READ_ONLY_LOCAL,
    run: listModels,
  },
  provider_health: {
    title: 'Inspect provider health',
    description: 'Per-provider key statuses (healthy/rate_limited/invalid/error/unknown), active cooldowns, and how many models each provider can serve right now.',
    inputSchema: { type: 'object', properties: {} },
    annotations: READ_ONLY_LOCAL,
    run: () => providerHealth(),
  },
  usage_summary: {
    title: 'Summarize Tandemind usage',
    description: 'Request/token totals, success rate, and the top models by traffic for a recent window.',
    inputSchema: {
      type: 'object',
      properties: {
        range: { type: 'string', enum: ['24h', '7d', '30d'], default: '24h' },
      },
    },
    annotations: READ_ONLY_LOCAL,
    run: usageSummary,
  },
  routing_info: {
    title: 'Inspect model routing',
    description: 'The active routing strategy and the current top-scored models in the fallback chain.',
    inputSchema: { type: 'object', properties: {} },
    annotations: READ_ONLY_LOCAL,
    run: () => routingInfo(),
  },
  set_routing_strategy: {
    title: 'Set model routing strategy',
    description: 'Switch the routing strategy (priority = manual chain order; balanced / smartest / fastest / reliable are scored presets; custom uses the saved weight vector).',
    inputSchema: {
      type: 'object',
      properties: {
        strategy: { type: 'string', enum: [...ROUTING_STRATEGIES] },
      },
      required: ['strategy'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: setStrategy,
  },
  cache_stats: {
    title: 'Inspect response-cache savings',
    description: 'Response-cache statistics: entries, total hits, and the prompt/completion tokens the cache has saved.',
    inputSchema: { type: 'object', properties: {} },
    annotations: READ_ONLY_LOCAL,
    run: () => getCacheStats(),
  },
  web_search: {
    title: 'Search the web',
    description: 'Search the web through the search providers configured in Tandemind (Parallel, Tavily, Exa, Firecrawl, Linkup, Keenable, or a custom search endpoint). Returns titles, URLs and short extracts. Spends the search provider\'s free quota, not model tokens.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 400, description: 'The search query.' },
        max_results: { type: 'integer', minimum: 1, maximum: 20, default: 5 },
        topic: { type: 'string', enum: ['general', 'news'], default: 'general' },
      },
      required: ['query'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    run: webSearch,
  },
  compression_stats: {
    title: 'Inspect prompt-compression savings',
    description: 'Prompt-compression statistics: requests compressed, estimated tokens saved, fidelity-gate discards, and per-engine savings.',
    inputSchema: { type: 'object', properties: {} },
    annotations: READ_ONLY_LOCAL,
    run: () => getCompressionStats(),
  },
  provider_list: {
    title: 'List providers and key status',
    description: 'All platforms with enabled API keys, showing total keys and per-status breakdown (healthy/rate_limited/invalid/error).',
    inputSchema: { type: 'object', properties: {} },
    annotations: READ_ONLY_LOCAL,
    run: () => providerList(),
  },
  clear_cache: {
    title: 'Clear response cache',
    description: 'Flush all cached responses. Returns the number of entries removed.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    run: () => clearCacheTool(),
  },
  quota_outlook: {
    title: 'Forecast free-tier quota',
    description: 'Per-pool free-tier quota: remaining requests, observed burn rate, estimated exhaustion time, and warnings (exhausting_soon/low_balance). Use before long or token-heavy tasks to see which providers may run dry.',
    inputSchema: { type: 'object', properties: {} },
    annotations: READ_ONLY_LOCAL,
    run: () => quotaOutlook(),
  },
  delegate_task: {
    title: 'Delegate a project task to Tandemind Agent',
    description: 'Hand off a coding or setup job in a local folder to Tandemind\'s built-in agent (supports repo_map, file edits, and protected commands with user approval). Returns a run_id; call agent_run_status to check progress.',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'What the agent should do in the folder' },
        folder: { type: 'string', description: 'Absolute path to the working folder' },
        mode: { type: 'string', enum: ['private', 'cloud', 'draft-review', 'escalate'], description: 'Optional routing mode' },
        model: { type: 'string', description: 'Optional model id (default auto)' },
        max_steps: { type: 'number', description: 'Optional max steps (1-200)' },
        allow_web: { type: 'boolean', description: 'Allow web_search / fetch_url (default true)' },
        follow_up: { type: 'string', description: 'Optional previous run_id to continue in the same folder and conversation' },
        cloud_help: { type: 'string', enum: ['ask', 'auto', 'off'], description: 'What to do if the local model gets stuck (default ask)' },
      },
      required: ['task', 'folder'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: (args, req) => {
      const task = typeof args.task === 'string' ? args.task.trim() : '';
      const folder = typeof args.folder === 'string' ? args.folder.trim() : '';
      if (!task || !folder) throw new Error('task and folder are required');
      const cloudHelp = args.cloud_help === 'ask' || args.cloud_help === 'auto' || args.cloud_help === 'off' ? args.cloud_help : undefined;
      const run = launchRun(req.socket.localPort!, {
        task,
        folder,
        ...(typeof args.mode === 'string' ? { mode: args.mode } : {}),
        ...(typeof args.model === 'string' ? { model: args.model } : {}),
        ...(typeof args.max_steps === 'number' ? { maxSteps: Math.min(200, Math.max(1, Math.floor(args.max_steps))) } : {}),
        ...(typeof args.follow_up === 'string' && args.follow_up.trim() ? { followUp: args.follow_up.trim() } : {}),
        ...(cloudHelp ? { cloudHelp } : {}),
        allowWeb: args.allow_web !== false,
      }, { save: true });
      return {
        run_id: run.id,
        status: run.status,
        folder: run.folder,
        message: 'Delegated to Tandemind agent. Guarded steps wait for user approval in Tandemind; call agent_run_status to monitor progress.',
      };
    },
  },
  list_agent_runs: {
    title: 'List recent Tandemind Agent runs',
    description: 'List recent delegated or local Tandemind Agent runs with their status, step counts, and folder.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY_LOCAL,
    run: () => listRuns().slice(0, 20).map(r => ({
      run_id: r.id,
      status: r.status,
      task: r.task,
      folder: r.folder,
      model_calls: r.modelCalls,
      max_steps: r.maxSteps,
      waiting_for_approval: r.status === 'waiting',
    })),
  },
  stop_agent_run: {
    title: 'Stop a running Tandemind Agent task',
    description: 'Cancel an active Tandemind Agent run by run_id.',
    inputSchema: {
      type: 'object',
      properties: { run_id: { type: 'string', description: 'The run_id to stop' } },
      required: ['run_id'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: (args) => {
      const id = typeof args.run_id === 'string' ? args.run_id.trim() : '';
      if (!id) throw new Error('run_id is required');
      stopRun(id);
      return { run_id: id, stopped: true };
    },
  },
  agent_run_status: {
    title: 'Check delegated Tandemind Agent run status',
    description: 'Check progress, changed files, approval state, and final answer of a delegated agent run.',
    inputSchema: {
      type: 'object',
      properties: { run_id: { type: 'string', description: 'The run_id returned by delegate_task' } },
      required: ['run_id'],
    },
    annotations: READ_ONLY_LOCAL,
    run: (args) => {
      const id = typeof args.run_id === 'string' ? args.run_id.trim() : '';
      const run = id ? getRun(id) : undefined;
      if (!run) throw new Error('Run not found');
      const finalStep = [...run.steps].reverse().find(s => s.kind === 'final');
      return {
        run_id: run.id,
        status: run.status,
        model_calls: run.modelCalls,
        max_steps: run.maxSteps,
        changed: run.changed ?? [],
        waiting_for_approval: run.status === 'waiting',
        final_answer: finalStep?.text ?? null,
        recent_steps: run.steps.slice(-5).map(s => ({ id: s.id, kind: s.kind, tool: s.tool, status: s.status })),
      };
    },
  },
};

// ── JSON-RPC dispatch ────────────────────────────────────────────────────

// Returns the JSON-RPC response for a request, or undefined for a
// notification. JSON-RPC 2.0 defines a notification as a message WITHOUT an
// `id` member (id:null is a — discouraged — request and gets a response);
// detecting notifications by the `notifications/` method prefix answered
// no-id requests and 202'd id-carrying notifications.
async function handleRpc(msg: JsonRpcRequest, req: Request, res: Response): Promise<unknown | undefined> {
  const isNotification = msg.id === undefined;
  const respond = (response: unknown) => (isNotification ? undefined : response);
  const id = msg.id ?? null;
  return respond(await dispatchRpc(msg, id, req, res));
}

async function dispatchRpc(msg: JsonRpcRequest, id: number | string | null, req: Request, res: Response): Promise<unknown> {
  switch (msg.method) {
    case 'initialize': {
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'tandemind', version: '1.3.3' },
        instructions: "Tandemind gives you models on the user's own PC and free cloud models. Use ask_local for work that should stay on their computer, ask_cloud for a free cloud model, second_opinion to check an answer, and delegate_task / agent_run_status to hand off folder work to Tandemind's built-in agent.",
      });
    }
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, {
        tools: Object.entries(TOOLS).filter(([name]) => visible(name)).map(([name, t]) => ({
          name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          ...(t.outputSchema ? { outputSchema: t.outputSchema } : {}),
          annotations: t.annotations,
        })),
      });
    case 'tools/call': {
      const name = msg.params?.name as string;
      // Object.hasOwn: a bare index lookup resolves prototype members, so
      // name:"constructor"/"toString" passed the !tool check and died inside
      // the try as a confusing tool-level error instead of -32602.
      const tool = typeof name === 'string' && Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
      if (!tool || !visible(name)) return rpcError(id, -32602, `Unknown tool: ${name}`);
      try {
        const args = (msg.params?.arguments as Record<string, unknown>) ?? {};
        return rpcResult(id, toolJson(await tool.run(args, req, res)));
      } catch (err: any) {
        // Tool-level failures are results with isError, not protocol errors.
        return rpcResult(id, toolError(err?.message ?? 'tool failed'));
      }
    }
    default:
      // Known client notifications (notifications/initialized etc.) land here;
      // handleRpc drops the response for anything sent without an id, so they
      // are acked silently without special-casing the method name.
      return rpcError(id, -32601, `Method not found: ${msg.method}`);
  }
}

function authenticate(req: Request, res: Response): boolean {
  const token = extractApiToken(req);
  const unifiedKey = getUnifiedApiKey();
  if (!token || !timingSafeStringEqual(token, unifiedKey)) {
    // Echo the request id when the body carries one, so strict JSON-RPC
    // clients can correlate the auth error with their pending call.
    const body = req.body;
    const id = body && typeof body === 'object' && !Array.isArray(body) && body.id !== undefined ? body.id : null;
    res.status(401).json(rpcError(id, -32001, 'Invalid API key. Authenticate with the unified key as a Bearer token.'));
    return false;
  }
  return true;
}

// ── Lifecycle configuration (#925, MVP-1) ───────────────────────────────────
// The MCP surface exposes provider health, usage stats and routing controls to
// anything holding the unified key, so it is a configured surface rather than
// an always-on one: /api/settings/enable-mcp (and the toggle on the Keys page)
// turns it on and off. The stored default is decided once, by migration:
// installs that already had provider keys when they upgraded keep it on, fresh
// installs start with it off.
export const MCP_ENABLED_SETTING = 'enable_mcp';

export function isMcpServerEnabled(): boolean {
  return getSetting(MCP_ENABLED_SETTING) === '1';
}

// Gate every verb, not just POST: a disabled server must not answer "405, POST
// instead" on GET/DELETE either. Runs before auth so a disabled server says so
// plainly, without hinting whether the presented key would have been valid, and
// reads the setting per request so the toggle applies without a restart.
mcpRouter.use((req: Request, res: Response, next: NextFunction) => {
  if (isMcpServerEnabled()) {
    next();
    return;
  }
  const body = req.body;
  const id = body && typeof body === 'object' && !Array.isArray(body) && body.id !== undefined ? body.id : null;
  res.status(403).json(rpcError(id, -32000, 'MCP server is disabled. Turn it on from the dashboard (Keys -> Agent compatibility) or with PUT /api/settings/enable-mcp {"enabled":true}.'));
});

mcpRouter.post('/', async (req: Request, res: Response) => {
  if (!authenticate(req, res)) return;

  const body = req.body;
  // The 2025-06-18 revision removed JSON-RPC batching; a single message per
  // POST is the interoperable shape.
  if (Array.isArray(body)) {
    res.status(400).json(rpcError(null, -32600, 'Batch requests are not supported'));
    return;
  }
  if (!body || typeof body !== 'object' || typeof body.method !== 'string') {
    res.status(400).json(rpcError(null, -32600, 'Expected a JSON-RPC request object'));
    return;
  }

  const response = await handleRpc(body as JsonRpcRequest, req, res);
  if (response === undefined) {
    res.status(202).end(); // notification — accepted, nothing to say
    return;
  }
  res.json(response);
});

// Stateless server: no server-initiated stream, no sessions to delete.
mcpRouter.get('/', (_req: Request, res: Response) => {
  res.status(405).json(rpcError(null, -32000, 'This MCP server is stateless: POST JSON-RPC messages to /mcp.'));
});
mcpRouter.delete('/', (_req: Request, res: Response) => {
  res.status(405).json(rpcError(null, -32000, 'This MCP server is stateless: there is no session to delete.'));
});
