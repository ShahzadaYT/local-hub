import { getSetting, setSetting } from '../db/index.js';

// Where answers come from, in one switch for every API (chat, messages, responses,
// Gemini, Ollama): the local model first with cloud behind it, only the local model,
// or cloud first with the local model behind it.
export type RoutePref = 'local-first' | 'local-only' | 'cloud-first';
export const ROUTE_PREFS: RoutePref[] = ['local-first', 'local-only', 'cloud-first'];

export function routePref(): RoutePref {
  try {
    const v = getSetting('hub_route_pref');
    return (ROUTE_PREFS as string[]).includes(v ?? '') ? v as RoutePref : 'local-first';
  } catch { return 'local-first'; } // no database yet
}
export const storeRoutePref = (p: RoutePref): void => setSetting('hub_route_pref', p);
