import type { Db } from '../db/types.js';
import { registerCustomModels } from './custom-model-register.js';
import { ensureModelInProfiles } from './profile-models.js';
import { setRoutePref } from './local-lane.js';
import { routePref } from './route-pref.js';
import { proxyFetch } from '../lib/proxy.js';

// "Try free cloud models": Kilo's gateway serves its `:free` models with no key
// or account. Which models are free changes week to week, so the list is read
// from the gateway when the person presses the button, never shipped.

export const FREE_CLOUD_BASE_URL = 'https://api.kilo.ai/api/gateway/v1';
const MODELS_URL = 'https://api.kilo.ai/api/gateway/models';
const MAX_MODELS = 6;
/** General chat models first; tool-call specialists and floating aliases are not chat models to offer. */
const PREFERRED = [/nemotron.*lightning/, /nemotron.*ultra/, /nemotron.*super/, /glm/];
const SKIP = /toolcall|^~|flint/;

export function pickFreeModels(ids: string[]): string[] {
  const score = (id: string) => { const i = PREFERRED.findIndex(re => re.test(id)); return i < 0 ? PREFERRED.length : i; };
  return ids.filter(id => id.endsWith(':free') && !SKIP.test(id)).sort((a, b) => score(a) - score(b)).slice(0, MAX_MODELS);
}

interface Source { baseUrl: string; label: string; platformHint: string; list(ids: string[]): string[]; modelsUrl: string }

// Two services, so one being down on the day does not break a new user's first click.
// Kilo's models come first; OVH answers without a key too, at a low rate limit, and is the backup.
export const BACKUP_BASE_URL = 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1';
const BACKUP_MODELS = ['gpt-oss-120b', 'gpt-oss-20b', 'Mistral-Small-3.2-24B-Instruct-2506'];
const SOURCES: Source[] = [
  { baseUrl: FREE_CLOUD_BASE_URL, modelsUrl: MODELS_URL, label: 'Free cloud (no key)', platformHint: 'kilo', list: pickFreeModels },
  { baseUrl: BACKUP_BASE_URL, modelsUrl: `${BACKUP_BASE_URL}/models`, label: 'Free cloud backup (no key)', platformHint: 'ovh', list: ids => BACKUP_MODELS.filter(m => ids.includes(m)) },
];

type Fetch = (url: string, platform: string) => Promise<Response>;
const get: Fetch = (url, platform) => proxyFetch(url, { signal: AbortSignal.timeout(15_000) }, platform as never, undefined, 15_000);

export async function connectFreeCloud(db: Db, fetchList: Fetch = get): Promise<{ models: string[] }> {
  const found = await Promise.all(SOURCES.map(async src => {
    try {
      const res = await fetchList(src.modelsUrl, src.platformHint);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json() as { data?: { id?: unknown }[] };
      return { src, models: src.list((body.data ?? []).map(m => String(m.id ?? ''))), error: null };
    } catch (e) {
      return { src, models: [] as string[], error: e instanceof Error ? e.message : String(e) };
    }
  }));
  if (found.every(f => f.error)) throw new Error(`Could not reach the free model services (${found[0]!.error}). Check your internet connection and try again.`);
  const usable = found.filter(f => f.models.length > 0);
  if (usable.length === 0) throw new Error('The free model services list no free chat models right now. Try again later, or add a free key below.');
  for (const f of usable) {
    const reg = registerCustomModels(db, f.src.baseUrl, undefined, f.src.label, undefined,
      f.models.map(modelId => ({ modelId, displayName: null })));
    db.transaction(() => {
      const addFallback = db.prepare('INSERT OR IGNORE INTO fallback_config (model_db_id, priority, enabled) VALUES (?, 0, 1)');
      for (const r of reg.registered) { addFallback.run(r.modelDbId); ensureModelInProfiles(db, r.modelDbId); }
    })();
  }
  setRoutePref(db, routePref()); // keeps the local model where the Home switch says, now that cloud rows exist
  return { models: usable.flatMap(f => f.models) };
}
