import type { Db } from '../db/types.js';
import { isLoopbackOrPrivateUrl } from '../lib/url-guard.js';
import { discoverEndpointModels } from './model-discovery.js';
import { registerCustomModels } from './custom-model-register.js';
import { ensureModelInProfiles } from './profile-models.js';
import { getRoutingStrategy, invalidateRouterSettingsCache, setRoutingStrategy } from './router.js';
import { getSetting, setSetting } from '../db/index.js';
import { customEndpointSecrets, NO_KEY } from './custom-endpoint.js';
import { pickReviewModel, reviewCandidates } from './hub-modes.js';
import { routePref, storeRoutePref, type RoutePref } from './route-pref.js';

// Local lane (Tandemind step 1): register a local OpenAI-compatible backend
// (Unsloth, llama.cpp, vLLM) as a custom endpoint and put its models FIRST in
// the fallback chain, so local answers and the cloud providers only follow.
// Everything else (key storage, discovery, routing) is the existing custom
// provider path; this adds no table and no new request path.

export class LocalLaneError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export interface LocalConnectResult {
  baseUrl: string;
  keyId: number;
  /** The router strategy before this call; 'priority' is what makes the order below take effect. */
  previousStrategy: string;
  models: { id: string; modelDbId: number }[];
}

/** Local lane only talks to this machine or the LAN; a public URL is a cloud provider. */
export function normalizeLocalBaseUrl(raw: string): string {
  const url = raw.trim().replace(/\/+$/, '');
  if (!isLoopbackOrPrivateUrl(url)) {
    throw new LocalLaneError('local backend must be on localhost or a private LAN address');
  }
  return url;
}

export async function connectLocalBackend(
  db: Db,
  input: { baseUrl: string; apiKey?: string; models?: string[] },
): Promise<LocalConnectResult> {
  const baseUrl = normalizeLocalBaseUrl(input.baseUrl);
  const apiKey = input.apiKey?.trim() || undefined;

  let ids = input.models?.map(m => m.trim()).filter(Boolean) ?? [];
  if (ids.length === 0) {
    try {
      ids = (await discoverEndpointModels(baseUrl, apiKey ?? 'no-key')).map(m => m.id);
    } catch (err: any) {
      throw new LocalLaneError(`could not list models at ${baseUrl}: ${err?.message ?? 'unknown error'}`, 502);
    }
  }
  if (ids.length === 0) throw new LocalLaneError('the local backend lists no models; load one first', 409);

  const reg = registerCustomModels(db, baseUrl, apiKey, 'Local', undefined,
    ids.map(modelId => ({ modelId, displayName: null })));

  db.transaction(() => {
    const addFallback = db.prepare('INSERT OR IGNORE INTO fallback_config (model_db_id, priority, enabled) VALUES (?, 0, 1)');
    for (const r of reg.registered) {
      addFallback.run(r.modelDbId);
      ensureModelInProfiles(db, r.modelDbId);
    }
    placeLocal(db, reg.registered.map(r => r.modelDbId), routePref());
  })();

  // The default bandit strategies score by rank and would ignore this order;
  // 'priority' honours it, with cloud models as failover after the local ones.
  const previousStrategy = getRoutingStrategy();
  if (previousStrategy !== 'priority') setRoutingStrategy('priority');

  return {
    baseUrl,
    keyId: reg.keyId,
    previousStrategy,
    models: reg.registered.map(r => ({ id: r.model, modelDbId: r.modelDbId })),
  };
}

/**
 * Put the local models first (or last, for cloud-first) in the fallback chain and every
 * profile. Priority is unique per row only by model_db_id, so stepping past the other
 * rows' range needs no renumbering.
 */
function placeLocal(db: Db, ids: number[], pref: RoutePref): void {
  if (ids.length === 0) return;
  const marks = ids.map(() => '?').join(',');
  for (const table of ['fallback_config', 'profile_models'] as const) {
    const { lo, hi } = db.prepare(`SELECT COALESCE(MIN(priority), 0) AS lo, COALESCE(MAX(priority), 0) AS hi FROM ${table} WHERE model_db_id NOT IN (${marks})`).get(...ids) as { lo: number; hi: number };
    const upd = db.prepare(`UPDATE ${table} SET priority = ? WHERE model_db_id = ?`);
    ids.forEach((id, i) => upd.run(pref === 'cloud-first' ? hi + 1 + i : lo - ids.length + i, id));
  }
}

/** Change the switch and re-rank the local models already registered. */
export function setRoutePref(db: Db, pref: RoutePref): void {
  storeRoutePref(pref);
  invalidateRouterSettingsCache(); // local-only must apply to the very next request
  const ids = (db.prepare(`SELECT m.id, k.base_url FROM models m JOIN api_keys k ON k.id = m.key_id WHERE m.platform = 'custom'`).all() as { id: number; base_url: string | null }[])
    .filter(r => isLoopbackOrPrivateUrl(r.base_url ?? '')).map(r => r.id);
  db.transaction(() => placeLocal(db, ids, pref))();
  if (getRoutingStrategy() !== 'priority') setRoutingStrategy('priority'); // only that strategy honours the order set above
}

export interface LocalEndpointStatus {
  baseUrl: string;
  keyId: number;
  reachable: boolean;
  /** Models registered in the hub for this endpoint. */
  registered: string[];
  /** Models the backend lists right now (empty when unreachable). */
  live: string[];
  error?: string;
}

export interface LocalStatus {
  endpoints: LocalEndpointStatus[];
  reviewModel: string | null;
  reviewModelEffective: string | null;
  reviewCandidates: { id: string; platform: string }[];
  routePref: RoutePref;
  /** Enabled cloud provider keys: what backs the local model up. */
  cloudKeys: number;
}

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`no answer in ${ms / 1000}s`)), ms))]);

/** Local backends the hub knows, whether each answers now, and the collab reviewer settings. */
export async function localStatus(db: Db, probeMs = 4000): Promise<LocalStatus> {
  const rows = db.prepare("SELECT id, base_url FROM api_keys WHERE platform = 'custom' AND enabled = 1 AND base_url IS NOT NULL ORDER BY id").all() as { id: number; base_url: string }[];
  const seen = new Set<string>();
  const locals = rows.filter(r => isLoopbackOrPrivateUrl(r.base_url) && !seen.has(r.base_url) && !!seen.add(r.base_url));
  const endpoints = await Promise.all(locals.map(async (r): Promise<LocalEndpointStatus> => {
    const registered = (db.prepare("SELECT model_id FROM models WHERE platform = 'custom' AND enabled = 1 AND key_id IN (SELECT id FROM api_keys WHERE base_url = ?) ORDER BY model_id").all(r.base_url) as { model_id: string }[]).map(m => m.model_id);
    const secret = customEndpointSecrets(db, r.base_url).find(s => s.secret)?.secret ?? NO_KEY;
    try {
      const live = (await withTimeout(discoverEndpointModels(r.base_url, secret), probeMs)).map(m => m.id);
      return { baseUrl: r.base_url, keyId: r.id, reachable: true, registered, live };
    } catch (err: any) {
      return { baseUrl: r.base_url, keyId: r.id, reachable: false, registered, live: [], error: String(err?.message ?? err).slice(0, 160) };
    }
  }));
  return {
    endpoints,
    reviewModel: getSetting('hub_review_model')?.trim() || null,
    reviewModelEffective: pickReviewModel(db),
    reviewCandidates: reviewCandidates(db).slice(0, 40),
    routePref: routePref(),
    // A custom endpoint on the internet (the no-key free cloud models) is cloud too; one on this PC or LAN is not.
    // Only keys that can answer a chat: the built-in web search has a key row and no models.
    cloudKeys: (db.prepare(`SELECT platform, base_url FROM api_keys k WHERE k.enabled = 1
        AND (k.platform = 'custom' OR EXISTS (SELECT 1 FROM models m WHERE m.platform = k.platform AND m.enabled = 1))`).all() as { platform: string; base_url: string | null }[])
      .filter(k => k.platform !== 'custom' || (!!k.base_url && !isLoopbackOrPrivateUrl(k.base_url))).length,
  };
}

export function setReviewModel(db: Db, model: string | null): void {
  const id = model?.trim() ?? '';
  if (id && !db.prepare('SELECT 1 FROM models WHERE model_id = ? LIMIT 1').get(id)) {
    throw new LocalLaneError(`unknown model "${id}"`, 400);
  }
  setSetting('hub_review_model', id);
}
