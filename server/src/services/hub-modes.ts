import type { Request, Response } from 'express';
import type { ChatMessage, ChatCompletionResponse } from '@freellmapi/shared/types.js';
import type { Db } from '../db/types.js';
import { getDb, getSetting, getUnifiedApiKey } from '../db/index.js';
import { loadConfig } from '../lib/config.js';
import { isLoopbackOrPrivateUrl } from '../lib/url-guard.js';
import { prependSystemPrompt, type ResolvedAuth } from '../lib/system-prompt.js';
import { resolveProvider } from '../providers/index.js';
import type { CompletionOptions } from '../providers/base.js';
import { customEndpointSecrets, NO_KEY } from './custom-endpoint.js';
import { describeSteps, setRouteHeader, tagOrdinaryRoute } from './hub-route.js';

// Tandemind step 2: per-request collaboration modes on /v1/chat/completions.
// Selected by header `x-hub-mode` or body field `hub_mode`:
//   private       local backend only. Never falls back to a cloud provider.
//   draft-review  local drafts, a cloud model critiques, local revises.
//                 The prompt and the draft DO go to the cloud model.
//   race          local and a cloud model answer in parallel; first usable wins.
//   escalate      local answers; only if that answer is missing, cut off or
//                 unsure does a cloud model answer instead.
// race and escalate send the prompt to a cloud model (escalate: only when needed).
// No mode set: the request is not touched (handleHubMode returns false).

export type HubMode = 'private' | 'cloud' | 'draft-review' | 'cloud-review' | 'race' | 'escalate';
export const HUB_MODES: HubMode[] = ['private', 'cloud', 'draft-review', 'cloud-review', 'race', 'escalate'];

export class HubError extends Error {
  constructor(message: string, readonly status: number, readonly type: string) { super(message); }
}

export interface LocalTarget { baseUrl: string; modelId: string; secret: string }

/** Mode used when a request names none (Home page setting); undefined = route as usual. */
export function defaultHubMode(): HubMode | undefined {
  let v: string | undefined;
  try { v = getSetting('hub_default_mode'); } catch { return undefined; } // no database yet
  return (HUB_MODES as string[]).includes(v ?? '') ? v as HubMode : undefined;
}
const isExplicit = (req: Pick<Request, 'headers' | 'body'>) => req.headers['x-hub-mode'] !== undefined || req.body?.hub_mode !== undefined;

export function parseHubMode(req: Pick<Request, 'headers' | 'body'>): HubMode | undefined {
  const raw = req.headers['x-hub-mode'] ?? req.body?.hub_mode ?? defaultHubMode();
  const value = (Array.isArray(raw) ? raw[0] : raw);
  if (value === undefined || value === null || value === '' || value === 'off') return undefined;
  if (typeof value === 'string' && (HUB_MODES as string[]).includes(value)) return value as HubMode;
  throw new HubError(`unknown hub mode "${String(value)}"; use ${HUB_MODES.join(' | ')} or omit it`, 400, 'invalid_request_error');
}

interface ChainRow { model_id: string; base_url: string | null; platform: string; usable: number; rank: number; tools: number }

function chainRows(db: Db): ChainRow[] {
  return db.prepare(`
    SELECT m.model_id, k.base_url, m.platform, m.intelligence_rank AS rank, m.supports_tools AS tools,
           EXISTS (SELECT 1 FROM api_keys a WHERE a.enabled = 1 AND (a.id = m.key_id OR (m.key_id IS NULL AND a.platform = m.platform))) AS usable
      FROM fallback_config f
      JOIN models m ON m.id = f.model_db_id
      LEFT JOIN api_keys k ON k.id = m.key_id
     WHERE f.enabled = 1 AND m.enabled = 1
     ORDER BY f.priority, m.id
  `).all() as ChainRow[];
}

const isLocalRow = (r: ChainRow) => r.platform === 'custom' && isLoopbackOrPrivateUrl(r.base_url);

/** First enabled local model in the chain (or the one the client named). */
export function pickLocalTarget(db: Db, preferred?: string): LocalTarget | null {
  const locals = chainRows(db).filter(isLocalRow);
  const row = locals.find(r => r.model_id === preferred) ?? locals[0];
  if (!row?.base_url) return null;
  const secret = customEndpointSecrets(db, row.base_url).find(s => s.secret)?.secret ?? NO_KEY;
  return { baseUrl: row.base_url, modelId: row.model_id, secret };
}

/** Plain Automatic, a model on this PC, and somewhere else to go: only then may a slow start hand the request to the cloud. */
export function mayLeaveSlowLocal(db: Db, requested: string | undefined, modelId: string): boolean {
  if (requested && !/^(auto|claude)/i.test(requested)) return false; // a model picked by name is waited for
  if ((getSetting('hub_route_pref') || 'local-first') !== 'local-first') return false;
  return chainRows(db).some(r => isLocalRow(r) && r.model_id === modelId) && reviewCandidates(db).length > 0;
}

/** Platforms never auto-picked as reviewer: AI Horde runs prompts on volunteers' machines. */
const NEVER_REVIEWER = new Set(['aihorde']);

/** Usable cloud models, best-ranked first: the reviewer choices. */
export function reviewCandidates(db: Db, needTools = false): { id: string; platform: string }[] {
  return chainRows(db)
    .filter(r => !isLocalRow(r) && r.usable && !NEVER_REVIEWER.has(r.platform) && (!needTools || r.tools))
    .sort((a, b) => a.rank - b.rank)
    .map(r => ({ id: r.model_id, platform: r.platform }));
}

/** Reviewer: the `hub_review_model` setting, else the best-ranked usable cloud model. */
export function pickReviewModel(db: Db): string | null {
  const set = getSetting('hub_review_model')?.trim();
  if (set) return set;
  return reviewCandidates(db)[0]?.id ?? null;
}

export function messageText(m: ChatMessage): string {
  const c = m.content as unknown;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('');
  return '';
}

const REVIEW_SYSTEM =
  'You are a strict reviewer. You see a conversation and a draft answer written by a smaller model. ' +
  'List the concrete mistakes: wrong facts, wrong results, missing steps, unhandled cases. One per line, each starting with "- ". ' +
  'If the draft is correct and complete, reply with exactly LGTM. Do not rewrite the answer.';

export function reviewMessages(messages: ChatMessage[], draft: string): ChatMessage[] {
  const calls = (m: ChatMessage) => (m.tool_calls ?? []).map(c => `\n[calls ${c.function.name} ${c.function.arguments}]`).join('');
  const convo = messages.map(m => `${m.role.toUpperCase()}: ${messageText(m)}${calls(m)}`).join('\n\n');
  return [
    { role: 'system', content: REVIEW_SYSTEM },
    { role: 'user', content: `CONVERSATION:\n${convo}\n\nDRAFT ANSWER:\n${draft}` },
  ];
}

export function reviseMessages(messages: ChatMessage[], draft: string, critique: string): ChatMessage[] {
  return [
    ...messages,
    { role: 'assistant', content: draft },
    {
      role: 'user',
      content: `A reviewer found these issues with your answer:\n${critique}\n\n` +
        'Fix only what is actually wrong and keep what is right. Reply with the final answer only.',
    },
  ];
}

export const isLgtm = (critique: string): boolean => /^\s*lgtm\b/i.test(critique);

export interface CloudResult { text: string; response: ChatCompletionResponse }

export interface HubDeps {
  /** One local completion; throws on failure (never falls back to cloud). */
  local(messages: ChatMessage[], signal?: AbortSignal): Promise<{ text: string; response: ChatCompletionResponse }>;
  /** One cloud completion (review or answer); null when no cloud model is available or it fails. */
  cloud(messages: ChatMessage[], o?: { signal?: AbortSignal; answer?: boolean }): Promise<CloudResult | null>;
}

export interface HubOutcome {
  response: ChatCompletionResponse;
  text: string;
  review: 'applied' | 'lgtm' | 'skipped';
  steps: string[];
}

const UNSURE = /\b(i(?:'m| am) not (?:sure|certain)|i (?:do not|don't|cannot|can't) (?:know|answer|determine)|unable to (?:answer|determine)|as an ai)\b/i;

/** A tool call is an answer in its own right: it has no text, and the client runs it. */
const hasToolCalls = (r: { response: ChatCompletionResponse }) =>
  (r.response.choices?.[0]?.message?.tool_calls?.length ?? 0) > 0;

/** A local answer that should be handed to the cloud: empty, cut off, or unsure. */
export function needsEscalation(r: { text: string; response: ChatCompletionResponse }): boolean {
  if (r.response.choices?.[0]?.finish_reason === 'length') return true;
  if (hasToolCalls(r)) return false;
  if (!r.text.trim()) return true;
  return UNSURE.test(r.text);
}

const isUsable = (r: { text: string; response: ChatCompletionResponse }) =>
  (r.text.trim() !== '' || hasToolCalls(r)) && r.response.choices?.[0]?.finish_reason !== 'length';

const done = (r: { text: string; response: ChatCompletionResponse }, steps: string[], review: HubOutcome['review'] = 'skipped'): HubOutcome =>
  ({ response: r.response, text: r.text, review, steps });

export async function runHubMode(mode: HubMode, messages: ChatMessage[], deps: HubDeps): Promise<HubOutcome> {
  if (mode === 'race') return race(messages, deps);
  if (mode === 'cloud-review') return cloudReview(messages, deps);
  if (mode === 'cloud') {
    // Cloud only: the local model is never asked, not even as a fallback.
    const answer = await deps.cloud(messages, { answer: true });
    if (!answer || !isUsable(answer)) throw new HubError('No cloud model could answer just now. Free ones are often busy or rate-limited: wait a minute and try again, add another provider under Models > Cloud keys, or use a model on your PC.', 503, 'hub_cloud_unavailable');
    return done(answer, ['cloud']);
  }

  if (mode === 'escalate') {
    try {
      const draft = await deps.local(messages);
      if (!needsEscalation(draft)) return done(draft, ['local']);
      const cloud = await deps.cloud(messages, { answer: true });
      if (cloud && isUsable(cloud)) return done(cloud, ['local', 'escalated-to-cloud']);
      return done(draft, ['local', 'escalation-failed']);
    } catch (localErr) {
      const cloud = await deps.cloud(messages, { answer: true });
      if (cloud && isUsable(cloud)) return done(cloud, ['local-unavailable', 'cloud']);
      throw localErr;
    }
  }

  const draft = await deps.local(messages);
  if (mode === 'private') return done(draft, ['local']);

  // Only finished text is reviewed: a tool step is judged by what the tool returns.
  if (hasToolCalls(draft)) return done(draft, ['local', 'tool-call']);

  const critique = (await deps.cloud(reviewMessages(messages, draft.text)))?.text ?? null;
  if (critique === null || critique.trim() === '') return done(draft, ['local', 'cloud-unavailable']);
  if (isLgtm(critique)) return done(draft, ['local', 'cloud'], 'lgtm');
  const final = await deps.local(reviseMessages(messages, draft.text, critique.trim()));
  return done(final, ['local', 'cloud', 'local'], 'applied');
}

/**
 * The cloud answers, the local model checks it, the cloud fixes what the check found. If the cloud is
 * unavailable the local model answers alone; if the local model cannot check, the cloud answer stands.
 */
async function cloudReview(messages: ChatMessage[], deps: HubDeps): Promise<HubOutcome> {
  const draft = await deps.cloud(messages, { answer: true });
  if (!draft || !isUsable(draft)) return done(await deps.local(messages), ['cloud-unavailable', 'local']);
  if (hasToolCalls(draft)) return done(draft, ['cloud', 'tool-call']);
  let critique: string;
  try { critique = (await deps.local(reviewMessages(messages, draft.text))).text; }
  catch { return done(draft, ['cloud', 'local-unavailable']); }
  if (critique.trim() === '') return done(draft, ['cloud', 'local-unavailable']);
  if (isLgtm(critique)) return done(draft, ['cloud', 'local'], 'lgtm');
  const final = await deps.cloud(reviseMessages(messages, draft.text, critique.trim()), { answer: true });
  return final && isUsable(final) ? done(final, ['cloud', 'local', 'cloud'], 'applied') : done(draft, ['cloud', 'local', 'revision-failed']);
}

/** Local and cloud in parallel; the first usable answer wins and the other is cancelled. */
async function race(messages: ChatMessage[], deps: HubDeps): Promise<HubOutcome> {
  const stop = new AbortController();
  const lanes: Promise<{ who: 'local' | 'cloud'; text: string; response: ChatCompletionResponse }>[] = [
    deps.local(messages, stop.signal).then(r => ({ who: 'local' as const, ...r })),
    deps.cloud(messages, { signal: stop.signal, answer: true }).then(r => {
      if (!r) throw new HubError('cloud unavailable', 503, 'hub_cloud_unavailable');
      return { who: 'cloud' as const, ...r };
    }),
  ];
  const usable = lanes.map(p => p.then(r => {
    if (!isUsable(r)) throw new HubError(`${r.who} gave no usable answer`, 502, 'hub_unusable');
    return r;
  }));
  try {
    const win = await Promise.any(usable);
    stop.abort();
    return done(win, [`race:${win.who}`]);
  } catch {
    stop.abort();
    // Both lanes failed: surface the local failure (the lane the caller can fix).
    await lanes[0];
    throw new HubError('race: neither the local backend nor the cloud gave a usable answer', 502, 'hub_race_failed');
  }
}

// ── glue: real backends ─────────────────────────────────────────────────────

/** The request's knobs that must reach the answering model, tools included. */
export function requestOptions(body: any): CompletionOptions {
  const tools = Array.isArray(body.tools) && body.tools.length > 0
    ? body.tools.map((t: any) => ({ ...t, type: 'function' })) : undefined;
  const options: CompletionOptions = {
    temperature: body.temperature,
    top_p: body.top_p,
    stop: body.stop ?? undefined,
    max_tokens: body.max_tokens ?? body.max_completion_tokens ?? undefined,
    tools,
    tool_choice: tools ? (body.tool_choice === 'any' ? 'required' : body.tool_choice ?? undefined) : undefined,
    parallel_tool_calls: tools ? body.parallel_tool_calls ?? undefined : undefined,
  };
  return Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
}

function textOf(r: ChatCompletionResponse): string {
  const content = (r.choices?.[0]?.message as { content?: unknown } | undefined)?.content;
  return typeof content === 'string' ? content : '';
}

function localDeps(target: LocalTarget, sampling: CompletionOptions): HubDeps['local'] {
  const provider = resolveProvider('custom', target.baseUrl);
  if (!provider) throw new HubError('local backend is not configured', 503, 'hub_private_unavailable');
  return async (messages, signal) => {
    try {
      const response = await provider.chatCompletion(target.secret, messages, target.modelId, { ...sampling, signal });
      return { text: textOf(response), response };
    } catch (err: any) {
      throw new HubError(`local backend failed: ${err?.message ?? 'unknown error'}`, 502, 'hub_local_failed');
    }
  };
}

/** How many cloud models one request may try before giving up: free models go away without notice. */
const CLOUD_TRIES = 4;

/**
 * Cloud calls through this gateway's own router, pinned to one model at a time, best first.
 * `port` is the port this request arrived on: the desktop app does not listen on the configured default.
 */
export function cloudViaGateway(models: string[], sampling: CompletionOptions, port: number, localModels: ReadonlySet<string> = new Set()): HubDeps['cloud'] {
  return async (messages, o) => {
    // An answer is worth trying every model for: free ones are rate-limited in bunches, and
    // stopping after a few fails while others work. A review is optional, so it stays short.
    const deadline = Date.now() + (o?.answer ? 180_000 : 120_000);
    for (const model of o?.answer ? models : models.slice(0, CLOUD_TRIES)) {
      if (o?.signal?.aborted || Date.now() > deadline) return null;
      const body = o?.answer
        ? { ...sampling, model, messages, max_tokens: sampling.max_tokens ?? 2500 }
        : { model, messages, temperature: 0, max_tokens: 2500 };
      try {
        const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
          method: 'POST',
          // 'off': this inner call must route as usual, not re-enter the Home page's mode.
          headers: { 'content-type': 'application/json', authorization: `Bearer ${getUnifiedApiKey()}`, 'x-hub-mode': 'off' },
          body: JSON.stringify(body),
          signal: o?.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000),
        });
        if (!res.ok) {
          console.warn(`[hub] cloud ${model} answered ${res.status}: ${(await res.text()).slice(0, 160)}`);
          continue;
        }
        // The router fails over by itself; an answer from the local model is not a cloud answer.
        const via = res.headers.get('x-routed-via') ?? '';
        if (via.startsWith('custom/') && localModels.has(via.slice('custom/'.length))) {
          console.warn(`[hub] cloud ${model} was unavailable and the router fell back to the local model`);
          continue;
        }
        const response = (await res.json()) as ChatCompletionResponse;
        const text = textOf(response);
        if (!text.trim() && !hasToolCalls({ response })) {
          console.warn(`[hub] cloud ${model} returned no content (reasoning model out of tokens?)`);
          continue;
        }
        return { text, response };
      } catch (err: any) {
        if (!o?.signal?.aborted) console.warn(`[hub] cloud ${model} failed: ${err?.message ?? err}`);
      }
    }
    return null;
  };
}

/** Replays a finished completion as SSE, tool calls included. */
export function streamChunks(out: HubOutcome, includeUsage: boolean): object[] {
  const base = { id: out.response.id, object: 'chat.completion.chunk', created: out.response.created, model: out.response.model };
  const choice = out.response.choices?.[0];
  const message = choice?.message as { tool_calls?: object[]; reasoning_content?: string } | undefined;
  const delta: Record<string, unknown> = { role: 'assistant', content: out.text };
  if (message?.reasoning_content) delta.reasoning_content = message.reasoning_content;
  if (message?.tool_calls?.length) delta.tool_calls = message.tool_calls.map((c, index) => ({ index, ...c }));
  const chunks: object[] = [
    { ...base, choices: [{ index: 0, delta, finish_reason: null }] },
    { ...base, choices: [{ index: 0, delta: {}, finish_reason: choice?.finish_reason ?? 'stop' }] },
  ];
  if (includeUsage && out.response.usage) chunks.push({ ...base, choices: [], usage: out.response.usage });
  return chunks;
}

function sendFakeStream(res: Response, out: HubOutcome, includeUsage: boolean): void {
  res.status(200).set({ 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  for (const chunk of streamChunks(out, includeUsage)) res.write(`data: ${JSON.stringify(chunk)}\n\n`);
  res.end('data: [DONE]\n\n');
}

/** Returns true when it handled the request (caller must stop), false to carry on as normal. */
export async function handleHubMode(req: Request, res: Response, auth: ResolvedAuth): Promise<boolean> {
  let mode: HubMode | undefined;
  try {
    mode = parseHubMode(req);
  } catch (err) {
    const e = err as HubError;
    res.status(e.status).json({ error: { message: e.message, type: e.type } });
    return true;
  }
  const localIds = () => new Set(chainRows(getDb()).filter(isLocalRow).map(r => r.model_id));
  if (!mode) { tagOrdinaryRoute(res, id => localIds().has(id)); return false; }

  try {
    const body = req.body ?? {};
    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      throw new HubError('messages is required', 400, 'invalid_request_error');
    }
    const db = getDb();
    const target = pickLocalTarget(db, typeof body.model === 'string' ? body.model : undefined);
    // A default mode with no local model running: route as usual instead of failing every request.
    if (!target && !isExplicit(req)) {
      // Routed as usual, so a check the person asked for will not happen: say so under the answer.
      tagOrdinaryRoute(res, id => localIds().has(id), mode === 'draft-review' || mode === 'cloud-review' ? 'no-local-check' : undefined);
      return false;
    }
    if (!target && mode !== 'cloud') throw new HubError('no local backend connected (POST /api/local/connect first)', 503, 'hub_private_unavailable');

    const options = requestOptions(body);
    let cloud: HubDeps['cloud'] = async () => null;
    if (mode !== 'private') {
      // A request with tools (the agent) goes only to models that can call them.
      const needTools = Array.isArray(body.tools) && body.tools.length > 0;
      const candidates = reviewCandidates(db, needTools).map(c => c.id);
      const reviewer = pickReviewModel(db);
      const first = reviewer && (!needTools || candidates.includes(reviewer)) ? [reviewer] : [];
      const models = [...new Set([...first, ...candidates])];
      if (models.length) cloud = cloudViaGateway(models, options, req.socket.localPort ?? Number(loadConfig().port), new Set(chainRows(db).filter(isLocalRow).map(r => r.model_id)));
      else console.warn(`[hub] ${mode}: no usable cloud model (add a provider key or set hub_review_model)`);
    }
    // Local servers do not all know OpenAI's `developer` role.
    const sent = (body.messages as any[]).map(m => (m?.role === 'developer' ? { ...m, role: 'system' } : m));
    const messages = prependSystemPrompt(sent as ChatMessage[], auth.systemPrompt);
    const cloudModels: string[] = [];
    const cloudDep = cloud;
    const out = await runHubMode(mode, messages, {
      local: target ? localDeps(target, options) : async () => { throw new HubError('no local backend connected', 503, 'hub_private_unavailable'); },
      cloud: async (m, o) => {
        const r = await cloudDep(m, o);
        if (r) cloudModels.push(r.response.model ?? '');
        return r;
      },
    });
    setRouteHeader(res, describeSteps(out.steps, target?.modelId ?? '', cloudModels));

    const tools = out.response.choices?.[0]?.message?.tool_calls?.map(c => c.function.name).join(',');
    console.log(`[hub] ${mode}: ${out.steps.join('>')}${tools ? ` tools=${tools}` : ''}`);
    res.setHeader('X-Hub-Mode', mode);
    res.setHeader('X-Hub-Steps', out.steps.join(','));
    res.setHeader('X-Hub-Review', out.review);
    if (body.stream === true) {
      sendFakeStream(res, out, body.stream_options?.include_usage === true);
    } else {
      res.json({ ...out.response, hub: { mode, steps: out.steps, review: out.review } });
    }
  } catch (err) {
    const e = err instanceof HubError ? err : new HubError((err as Error)?.message ?? 'hub mode failed', 500, 'hub_error');
    if (!res.headersSent) res.status(e.status).json({ error: { message: e.message, type: e.type } });
  }
  return true;
}
