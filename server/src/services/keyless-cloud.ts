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

export async function connectFreeCloud(db: Db): Promise<{ models: string[] }> {
  let ids: string[];
  try {
    const res = await proxyFetch(MODELS_URL, { signal: AbortSignal.timeout(15_000) }, 'kilo', undefined, 15_000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json() as { data?: { id?: unknown }[] };
    ids = (body.data ?? []).map(m => String(m.id ?? ''));
  } catch (e) {
    throw new Error(`Could not reach the free model service (${e instanceof Error ? e.message : String(e)}). Check your internet connection and try again.`);
  }
  const models = pickFreeModels(ids);
  if (models.length === 0) throw new Error('The free model service lists no free chat models right now. Try again later, or add a free key below.');
  const reg = registerCustomModels(db, FREE_CLOUD_BASE_URL, undefined, 'Free cloud (no key)', undefined,
    models.map(modelId => ({ modelId, displayName: null })));
  db.transaction(() => {
    const addFallback = db.prepare('INSERT OR IGNORE INTO fallback_config (model_db_id, priority, enabled) VALUES (?, 0, 1)');
    for (const r of reg.registered) { addFallback.run(r.modelDbId); ensureModelInProfiles(db, r.modelDbId); }
  })();
  setRoutePref(db, routePref()); // keeps the local model where the Home switch says, now that cloud rows exist
  return { models };
}
