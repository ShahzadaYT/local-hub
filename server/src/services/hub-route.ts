import type { Response } from 'express';

// Where an answer came from, for the app to show under the reply: who answered, who
// checked it, and whether a check that was asked for did not happen. Sent as the
// X-Hub-Route response header (URL-encoded JSON); other clients can ignore it.

export interface Hop { where: 'pc' | 'cloud'; model: string; did: 'answered' | 'checked' | 'fixed' }
export type RouteNote = 'no-local-check' | 'no-cloud-check' | 'pc-busy' | 'pc-loading' | 'pc-slow';
export interface RouteInfo { hops: Hop[]; note?: RouteNote }

/** Say why the cloud is answering when the model on this PC would have. */
export function noteSwitch(res: object, note: RouteNote): void {
  (res as { hubNote?: RouteNote }).hubNote = note;
}

/** How long Automatic gives the model on this PC to produce its first word before a cloud model takes over. */
export const FIRST_WORD_MS = Number(process.env.LOCALHUB_FIRST_WORD_MS) || 25_000;

function hasWords(chunk: unknown): boolean {
  const c = chunk as { error?: unknown; choices?: { delta?: Record<string, unknown>; finish_reason?: unknown }[] };
  if (c.error || c.choices?.[0]?.finish_reason) return true;
  const d = c.choices?.[0]?.delta;
  return !!d && !!(d.content || d.reasoning || d.reasoning_content || (Array.isArray(d.tool_calls) && d.tool_calls.length));
}

/**
 * Pass a model's stream through, but fail if nothing readable arrives in time. Chunks
 * before the first word are held back, so on failure nothing has reached the client and
 * the router can hand the whole request to another model. After the first word there is
 * no limit and no switching.
 */
export async function* firstWordWithin<T>(gen: AsyncIterable<T>, ms: number, onSlow: () => void): AsyncGenerator<T> {
  const it = gen[Symbol.asyncIterator]();
  const held: T[] = [];
  const deadline = Date.now() + ms;
  let started = false;
  for (;;) {
    let step: IteratorResult<T> | null;
    if (started) step = await it.next();
    else {
      let timer: NodeJS.Timeout | undefined;
      const next = it.next();
      next.catch(() => { /* reported through the race, or irrelevant after a timeout */ });
      step = await Promise.race([next, new Promise<null>(res => { timer = setTimeout(() => res(null), Math.max(0, deadline - Date.now())); })]);
      clearTimeout(timer);
      if (step === null) {
        onSlow();
        void it.return?.(undefined as never)?.catch?.(() => {});
        throw new Error(`timeout: the model on this PC did not start answering within ${Math.round(ms / 1000)}s`);
      }
    }
    if (step.done) { yield* held.splice(0); return; }
    if (started) { yield step.value; continue; }
    held.push(step.value);
    if (hasWords(step.value)) { started = true; yield* held.splice(0); }
  }
}

/** What a hub mode's steps mean, given the models each side actually used, in call order. */
export function describeSteps(steps: string[], localModel: string, cloudModels: string[]): RouteInfo {
  const cloud = [...cloudModels];
  const pc = (did: Hop['did']): Hop => ({ where: 'pc', model: localModel, did });
  const sky = (did: Hop['did']): Hop => ({ where: 'cloud', model: cloud.shift() ?? '', did });
  switch (steps.join(',')) {
    case 'cloud': case 'cloud,tool-call': case 'race:cloud': case 'local,escalated-to-cloud': return { hops: [sky('answered')] };
    case 'local,cloud': return { hops: [pc('answered'), sky('checked')] };
    case 'local,cloud,local': return { hops: [pc('answered'), sky('checked'), pc('fixed')] };
    case 'local,cloud-unavailable': case 'cloud-unavailable,local': return { hops: [pc('answered')], note: 'no-cloud-check' };
    case 'cloud,local-unavailable': return { hops: [sky('answered')], note: 'no-local-check' };
    case 'cloud,local': case 'cloud,local,revision-failed': return { hops: [sky('answered'), pc('checked')] };
    case 'cloud,local,cloud': return { hops: [sky('answered'), pc('checked'), sky('fixed')] };
    default: return { hops: [pc('answered')] };
  }
}

export function setRouteHeader(res: Pick<Response, 'setHeader'>, info: RouteInfo): void {
  res.setHeader('X-Hub-Route', encodeURIComponent(JSON.stringify(info)));
}

/**
 * For a request that is routed the ordinary way: once the router has said which model
 * answered (X-Routed-Via), add the matching X-Hub-Route just before the headers go out.
 */
export function tagOrdinaryRoute(res: Response, isLocalModel: (id: string) => boolean, note?: RouteInfo['note']): void {
  const writeHead = res.writeHead.bind(res) as (...args: unknown[]) => Response;
  (res as { writeHead: unknown }).writeHead = (...args: unknown[]) => {
    const via = String(res.getHeader('X-Routed-Via') ?? '');
    const slash = via.indexOf('/');
    if (slash > 0 && !res.headersSent && !res.getHeader('X-Hub-Route')) {
      const model = via.slice(slash + 1);
      const local = via.startsWith('custom/') && isLocalModel(model);
      const why = note ?? (res as { hubNote?: RouteNote }).hubNote;
      setRouteHeader(res, { hops: [{ where: local ? 'pc' : 'cloud', model, did: 'answered' }], ...(why && !local ? { note: why } : {}) });
    }
    return writeHead(...args);
  };
}
