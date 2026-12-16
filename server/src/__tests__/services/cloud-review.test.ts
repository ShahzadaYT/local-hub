import { describe, it, expect } from 'vitest';
import { runHubMode, type HubDeps } from '../../services/hub-modes.js';

const resp = (t: string) => ({ id: 'x', object: 'chat.completion', created: 1, model: 'm', choices: [{ index: 0, message: { role: 'assistant', content: t }, finish_reason: 'stop' }] }) as any;
const msgs = [{ role: 'user' as const, content: 'q' }];

/** Cloud and local answer from their own queues; a null or an Error entry means unavailable. */
function deps(cloud: (string | null)[], local: (string | Error)[]) {
  const c = [...cloud], l = [...local];
  const d: any = { cloudCalls: [] as any[], localCalls: [] as any[] };
  d.cloud = async (m: any) => { d.cloudCalls.push(m); const t = c.shift(); return t == null ? null : { text: t, response: resp(t) }; };
  d.local = async (m: any) => { d.localCalls.push(m); const t = l.shift()!; if (t instanceof Error) throw t; return { text: t, response: resp(t) }; };
  return d as HubDeps & { cloudCalls: any[]; localCalls: any[] };
}

describe('cloud-review: the cloud answers, the local model checks', () => {
  it('keeps the cloud answer when the local check says LGTM', async () => {
    const d = deps(['cloud answer'], ['LGTM']);
    const out = await runHubMode('cloud-review', msgs, d);
    expect(out).toMatchObject({ text: 'cloud answer', review: 'lgtm', steps: ['cloud', 'local'] });
    expect(d.cloudCalls).toHaveLength(1);
  });

  it('has the cloud fix what the local check found', async () => {
    const d = deps(['first', 'fixed'], ['- the date is wrong']);
    const out = await runHubMode('cloud-review', msgs, d);
    expect(out).toMatchObject({ text: 'fixed', review: 'applied', steps: ['cloud', 'local', 'cloud'] });
    expect(d.cloudCalls[1].at(-1).content).toContain('- the date is wrong');
    expect(d.cloudCalls[1].at(-2)).toEqual({ role: 'assistant', content: 'first' });
  });

  it('answers with the local model alone when the cloud is unavailable', async () => {
    const d = deps([null], ['local only']);
    const out = await runHubMode('cloud-review', msgs, d);
    expect(out.text).toBe('local only');
    expect(out.steps).toEqual(['cloud-unavailable', 'local']);
  });

  it('keeps the cloud answer when the local model cannot check', async () => {
    const d = deps(['cloud answer'], [new Error('engine stopped')]);
    const out = await runHubMode('cloud-review', msgs, d);
    expect(out).toMatchObject({ text: 'cloud answer', steps: ['cloud', 'local-unavailable'] });
  });

  it('keeps the first cloud answer when the fix fails', async () => {
    const d = deps(['first', null], ['- wrong']);
    const out = await runHubMode('cloud-review', msgs, d);
    expect(out).toMatchObject({ text: 'first', steps: ['cloud', 'local', 'revision-failed'] });
  });
});
