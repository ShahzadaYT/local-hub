import type { Db } from '../db/types.js';
import { getSetting, setSetting } from '../db/index.js';
import { assertProviderUrlAllowed, isLoopbackOrPrivateUrl } from '../lib/url-guard.js';
import { normalizeBaseUrl } from '../lib/endpoint-scope.js';
import { registerCustomModels } from './custom-model-register.js';
import { routePref } from './route-pref.js';
import { setRoutePref } from './local-lane.js';
import { FREE_PROVIDERS_SNAPSHOT } from './free-providers-snapshot.js';

// A list of free cloud providers you can add with one key. It ships with the app, and
// "Update list" downloads a newer one when YOU press it; nothing is fetched on its own.
// The format is the open Free-LLM catalog (MIT, github.com/nejib1/Free-LLM, data/providers.json).

export interface FreeModel { id: string; name: string; contextTokens: number | null; vision: boolean }
export interface FreeProvider {
  slug: string;
  name: string;
  website: string;
  /** Where to get a key. */
  keyUrl: string;
  baseUrl: string;
  free: 'free' | 'trial';
  signup: 'none' | 'account' | 'card' | 'phone';
  rateLimit: string;
  dailyLimit: string;
  verified: boolean;
  models: FreeModel[];
}
export interface FreeFeed { generatedAt: string; source: string; providers: FreeProvider[] }

const SETTING_FEED = 'free_providers_feed';
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_MODELS = 25;
const MIN_PROVIDERS = 10;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export class FeedError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

/** Keep only what the app can use: https, public, OpenAI-compatible providers with at least one chat model. Throws when the file is not a feed. */
export function normalizeFeed(raw: unknown): FreeFeed {
  const o = raw as { schema_version?: unknown; providers?: unknown; generated_at?: unknown; source?: unknown } | null;
  if (!o || typeof o !== 'object' || !Array.isArray(o.providers)) throw new FeedError('that is not a provider list');
  if (o.schema_version !== 2) throw new FeedError(`unsupported list version (${String(o.schema_version)}); this app reads version 2`);
  const seen = new Set<string>();
  const providers: FreeProvider[] = [];
  for (const p of o.providers.slice(0, 300) as Record<string, unknown>[]) {
    const slug = str(p?.slug, 60);
    const baseUrl = normalizeBaseUrl(str(p?.openai_base_url, 300));
    if (!slug || seen.has(slug) || p.openai_compatible !== true || p.type === 'Local') continue;
    let url: URL;
    try { url = new URL(baseUrl); } catch { continue; }
    if (url.protocol !== 'https:' || isLoopbackOrPrivateUrl(baseUrl)) continue;
    const models: FreeModel[] = (Array.isArray(p.models) ? p.models as Record<string, unknown>[] : [])
      .filter(m => m?.kind === 'chat' && str(m.id, 120))
      .slice(0, MAX_MODELS)
      .map(m => ({ id: str(m.id, 120), name: str(m.name, 120) || str(m.id, 120), contextTokens: Number.isFinite(Number(m.context_tokens)) && Number(m.context_tokens) > 0 ? Number(m.context_tokens) : null, vision: m.vision === true }));
    if (models.length === 0) continue;
    const signup = p.signup_requirement === 'credit_card' ? 'card' : p.signup_requirement === 'phone_verification' ? 'phone' : p.signup_requirement === 'no' ? 'none' : 'account';
    seen.add(slug);
    providers.push({
      slug, name: str(p.name, 80) || slug, website: str(p.website, 200), keyUrl: str(p.website, 200) || str(p.key_help_url, 300), baseUrl,
      free: p.free_tier === 'trial_credits' ? 'trial' : 'free', signup,
      rateLimit: str(p.rate_limit, 200), dailyLimit: str(p.daily_limit, 240), verified: p.verified === true, models,
    });
  }
  if (providers.length < MIN_PROVIDERS) throw new FeedError(`only ${providers.length} usable providers in that list; not using it`);
  return { generatedAt: str(o.generated_at, 40), source: str(o.source, 120) || 'unknown', providers };
}

function stored(): FreeFeed | null {
  try {
    const raw = getSetting(SETTING_FEED);
    return raw ? normalizeFeedStored(JSON.parse(raw)) : null;
  } catch { return null; }
}
// A stored feed was normalised before it was saved; check its shape again, cheaply, in case the setting was edited.
function normalizeFeedStored(f: FreeFeed): FreeFeed | null {
  return Array.isArray(f?.providers) && f.providers.length >= MIN_PROVIDERS && f.providers.every(p => typeof p.slug === 'string' && typeof p.baseUrl === 'string' && Array.isArray(p.models)) ? f : null;
}

export function currentFeed(): { feed: FreeFeed; source: 'bundled' | 'downloaded' } {
  const s = stored();
  return s ? { feed: s, source: 'downloaded' } : { feed: FREE_PROVIDERS_SNAPSHOT, source: 'bundled' };
}

export interface ListedProvider extends FreeProvider { added: boolean }

export function listFreeProviders(db: Db): { source: 'bundled' | 'downloaded'; generatedAt: string; providers: ListedProvider[] } {
  const { feed, source } = currentFeed();
  const have = new Set((db.prepare("SELECT base_url FROM api_keys WHERE platform = 'custom' AND base_url IS NOT NULL").all() as { base_url: string }[]).map(r => normalizeBaseUrl(r.base_url)));
  return { source, generatedAt: feed.generatedAt, providers: feed.providers.map(p => ({ ...p, added: have.has(p.baseUrl) })) };
}

export const feedUrl = () => process.env.LOCALHUB_FEED_URL ?? 'https://raw.githubusercontent.com/nejib1/Free-LLM/main/data/providers.json';

/** Download a newer list. Only ever called from the Update button. A bad download leaves the current list in place. */
export async function updateFeed(): Promise<{ source: 'downloaded'; generatedAt: string; count: number; added: string[]; removed: string[]; heldBack: string[] }> {
  let res: Response;
  try {
    res = await fetch(feedUrl(), { headers: { 'user-agent': 'localhub' }, signal: AbortSignal.timeout(20_000) });
  } catch (err) { throw new FeedError(`could not reach ${new URL(feedUrl()).host}: ${(err as Error).message}`, 502); }
  if (!res.ok) throw new FeedError(`the list server answered HTTP ${res.status}`, 502);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new FeedError('the downloaded list is too large; not using it', 502);
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new FeedError('the downloaded file is not valid JSON', 502); }
  const next = normalizeFeed(json);
  // A key is sent to the address in the list. For a provider that shipped with the app, a downloaded list may not
  // move it to another host: keep the address it came with (a bad edit to the list must not redirect pasted keys).
  const shipped = new Map(FREE_PROVIDERS_SNAPSHOT.providers.map(p => [p.slug, p]));
  const heldBack: string[] = [];
  for (const p of next.providers) {
    const known = shipped.get(p.slug);
    if (known && new URL(known.baseUrl).host !== new URL(p.baseUrl).host) { p.baseUrl = known.baseUrl; heldBack.push(p.name); }
  }
  const before = new Set(currentFeed().feed.providers.map(p => p.slug));
  const after = new Set(next.providers.map(p => p.slug));
  setSetting(SETTING_FEED, JSON.stringify(next));
  return {
    source: 'downloaded', generatedAt: next.generatedAt, count: next.providers.length,
    added: next.providers.filter(p => !before.has(p.slug)).map(p => p.name),
    removed: [...before].filter(s => !after.has(s)),
    heldBack,
  };
}

export interface AddResult { keyId: number; models: number; verified: boolean; message: string }

/** One tiny request to the provider with the key. */
async function tryKey(p: FreeProvider, apiKey: string): Promise<{ verdict: 'ok' | 'rejected' | 'failed' | 'unreachable'; detail: string }> {
  try {
    const res = await fetch(`${p.baseUrl}/chat/completions`, {
      method: 'POST', headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(25_000),
      body: JSON.stringify({ model: p.models[0]!.id, messages: [{ role: 'user', content: 'hi' }], max_tokens: 16 }),
    });
    if (res.ok || res.status === 429) return { verdict: 'ok', detail: res.ok ? 'answered' : 'the key works but is rate-limited right now' };
    if (res.status === 401 || res.status === 403) return { verdict: 'rejected', detail: `${p.name} rejected this key (HTTP ${res.status})` };
    const raw = (await res.text().catch(() => '')).replace(/\s+/g, ' ');
    let said = raw;
    try { const j = JSON.parse(raw) as { error?: { message?: string } | string }; said = typeof j.error === 'string' ? j.error : (j.error?.message ?? raw); } catch { /* not JSON: use the text */ }
    said = said.slice(0, 200);
    return { verdict: 'failed', detail: `${p.name} answered HTTP ${res.status} to the test request${said ? `: ${said}` : ''}` };
  } catch (err) {
    return { verdict: 'unreachable', detail: `could not reach ${p.name}: ${(err as Error).message}` };
  }
}

/** Test the key, then register the provider's models as a custom endpoint behind the local model. */
export async function addProvider(db: Db, p: FreeProvider, apiKey: string, opts: { force?: boolean } = {}): Promise<AddResult> {
  const key = apiKey.trim();
  if (key.length < 8) throw new FeedError('paste the API key you got from the provider');
  try { await assertProviderUrlAllowed(p.baseUrl); } catch (err) { throw new FeedError((err as Error).message); }
  const test = await tryKey(p, key);
  if (test.verdict === 'rejected') throw new FeedError(test.detail, 400);
  // The provider did not say yes: a wrong key often shows up as a 400, 404 or 500, so ask before saving it.
  if (test.verdict !== 'ok' && !opts.force) throw new FeedError(`${test.detail}. If you are sure the key is right, add it anyway.`, 409);
  const reg = registerCustomModels(db, p.baseUrl, key, p.name, undefined, p.models.map(m => ({ modelId: m.id, displayName: m.name, supportsVision: m.vision })));
  setRoutePref(db, routePref()); // keep the local model where the switch says, now that cloud rows exist
  return {
    keyId: reg.keyId, models: reg.registered.length, verified: test.verdict === 'ok',
    message: test.verdict === 'ok' ? `${p.name} added: ${test.detail}.` : `${p.name} added, but the key was not confirmed: ${test.detail}.`,
  };
}

export const findProvider = (slug: string): FreeProvider | undefined => currentFeed().feed.providers.find(p => p.slug === slug);
