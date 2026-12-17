import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getDb, initDb } from '../../db/index.js';
import { cloudViaGateway,
  HubError, isLgtm, needsEscalation, requestOptions, streamChunks, parseHubMode, pickLocalTarget, pickReviewModel, reviseMessages, runHubMode, type HubDeps,
} from '../../services/hub-modes.js';
import { connectLocalBackend } from '../../services/local-lane.js';
import { discoverEndpointModels } from '../../services/model-discovery.js';

vi.mock('../../services/model-discovery.js', async () => {
  const actual = await vi.importActual('../../services/model-discovery.js');
  return { ...actual, discoverEndpointModels: vi.fn() };
});

const resp = (content: string) => ({
  id: 'x', object: 'chat.completion' as const, created: 1, model: 'm',
  choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
}) as any;

const msgs = [{ role: 'user' as const, content: 'q' }];

function deps(local: string[], cloud: string | null): HubDeps & { localCalls: any[]; cloudCalls: any[] } {
  const queue = [...local];
  const d: any = { localCalls: [], cloudCalls: [] };
  d.local = async (m: any) => { d.localCalls.push(m); const t = queue.shift()!; return { text: t, response: resp(t) }; };
  d.cloud = async (m: any) => { d.cloudCalls.push(m); return cloud === null ? null : { text: cloud, response: resp(cloud) }; };
  return d;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
/** Lane that answers after `ms` (or fails), and records whether it was aborted. */
function lane(text: string | Error, ms: number, aborted: { v: boolean }, finish = 'stop') {
  return async (_m: any, o?: any) => {
    const signal: AbortSignal | undefined = o instanceof AbortSignal ? o : o?.signal;
    signal?.addEventListener('abort', () => { aborted.v = true; });
    await sleep(ms);
    if (text instanceof Error) throw text;
    const r = resp(text); r.choices[0].finish_reason = finish;
    return { text, response: r };
  };
}

describe('parseHubMode', () => {
  it('reads header or body, ignores off/absent, rejects unknown', () => {
    expect(parseHubMode({ headers: { 'x-hub-mode': 'private' }, body: {} })).toBe('private');
    expect(parseHubMode({ headers: {}, body: { hub_mode: 'draft-review' } })).toBe('draft-review');
    expect(parseHubMode({ headers: {}, body: {} })).toBeUndefined();
    expect(parseHubMode({ headers: { 'x-hub-mode': 'off' }, body: {} })).toBeUndefined();
    expect(parseHubMode({ headers: { 'x-hub-mode': 'race' }, body: {} })).toBe('race');
    expect(parseHubMode({ headers: {}, body: { hub_mode: 'escalate' } })).toBe('escalate');
    expect(() => parseHubMode({ headers: { 'x-hub-mode': 'turbo' }, body: {} })).toThrow(HubError);
  });
});

describe('runHubMode', () => {
  it('private never calls the cloud', async () => {
    const d = deps(['draft'], 'should not be used');
    const out = await runHubMode('private', msgs, d);
    expect(out.text).toBe('draft');
    expect(d.cloudCalls).toHaveLength(0);
    expect(out.steps).toEqual(['local']);
  });

  it('draft-review revises with the critique', async () => {
    const d = deps(['draft', 'final'], '- the sum is wrong');
    const out = await runHubMode('draft-review', msgs, d);
    expect(out.text).toBe('final');
    expect(out.review).toBe('applied');
    expect(d.localCalls[1].at(-1).content).toContain('- the sum is wrong');
    expect(d.localCalls[1].at(-2)).toEqual({ role: 'assistant', content: 'draft' });
  });

  it('LGTM keeps the draft and skips the second local call', async () => {
    const d = deps(['draft'], 'LGTM');
    const out = await runHubMode('draft-review', msgs, d);
    expect(out.text).toBe('draft');
    expect(out.review).toBe('lgtm');
    expect(d.localCalls).toHaveLength(1);
  });

  it('unavailable cloud degrades to the draft', async () => {
    const out = await runHubMode('draft-review', msgs, deps(['draft'], null));
    expect(out.text).toBe('draft');
    expect(out.review).toBe('skipped');
  });

  it('a local failure is an error, never a silent cloud answer', async () => {
    const d = deps([], 'x');
    d.local = async () => { throw new HubError('local backend failed', 502, 'hub_local_failed'); };
    await expect(runHubMode('private', msgs, d)).rejects.toMatchObject({ status: 502 });
    expect(d.cloudCalls).toHaveLength(0);
  });
});

describe('escalate', () => {
  it('keeps a confident local answer and never calls the cloud', async () => {
    const d = deps(['42'], 'cloud answer');
    const out = await runHubMode('escalate', msgs, d);
    expect(out.text).toBe('42');
    expect(d.cloudCalls).toHaveLength(0);
  });

  it('hands an unsure local answer to the cloud', async () => {
    const d = deps(["I'm not sure about that."], 'cloud answer');
    const out = await runHubMode('escalate', msgs, d);
    expect(out.text).toBe('cloud answer');
    expect(out.steps).toEqual(['local', 'escalated-to-cloud']);
  });

  it('keeps the local answer when escalation fails', async () => {
    const out = await runHubMode('escalate', msgs, deps(["I don't know."], null));
    expect(out.text).toBe("I don't know.");
    expect(out.steps).toEqual(['local', 'escalation-failed']);
  });

  it('needsEscalation: empty, truncated and unsure; not a normal answer', () => {
    const r = (t: string, f = 'stop') => { const x = resp(t); x.choices[0].finish_reason = f; return { text: t, response: x }; };
    expect(needsEscalation(r(''))).toBe(true);
    expect(needsEscalation(r('partial', 'length'))).toBe(true);
    expect(needsEscalation(r('I cannot determine that.'))).toBe(true);
    expect(needsEscalation(r('The answer is 5.'))).toBe(false);
  });
});

describe('race', () => {
  it('the faster lane wins and the other is aborted', async () => {
    const la = { v: false }, ca = { v: false };
    const out = await runHubMode('race', msgs, { local: lane('local', 120, la) as any, cloud: lane('cloud', 10, ca) as any });
    expect(out.text).toBe('cloud');
    expect(out.steps).toEqual(['race:cloud']);
    expect(la.v).toBe(true);
  });

  it('a faster but unusable lane (truncated) does not win', async () => {
    const out = await runHubMode('race', msgs, {
      local: lane('good local', 40, { v: false }) as any,
      cloud: lane('cut off', 5, { v: false }, 'length') as any,
    });
    expect(out.text).toBe('good local');
  });

  it('a failing cloud lane leaves the local answer', async () => {
    const out = await runHubMode('race', msgs, {
      local: lane('local', 20, { v: false }) as any,
      cloud: (async () => null) as any,
    });
    expect(out.steps).toEqual(['race:local']);
  });

  it('errors when neither lane is usable', async () => {
    await expect(runHubMode('race', msgs, {
      local: lane(new HubError('local backend failed', 502, 'hub_local_failed'), 5, { v: false }) as any,
      cloud: (async () => null) as any,
    })).rejects.toMatchObject({ status: 502 });
  });
});

describe('helpers', () => {
  it('isLgtm', () => {
    expect(isLgtm(' lgtm.')).toBe(true);
    expect(isLgtm('- wrong')).toBe(false);
  });
  it('reviseMessages appends draft then critique', () => {
    const r = reviseMessages(msgs, 'd', 'c');
    expect(r).toHaveLength(3);
    expect(r[1].role).toBe('assistant');
  });
});

describe('chain lookups', () => {
  beforeEach(() => {
    process.env.DEV_MODE = 'true';
    process.env.NODE_ENV = 'test';
    initDb(':memory:');
  });

  it('picks the connected local model and a non-local reviewer', async () => {
    (discoverEndpointModels as any).mockResolvedValue([{ id: 'loc-1', ownedBy: null }]);
    const db = getDb();
    expect(pickLocalTarget(db)).toBeNull();
    await connectLocalBackend(db, { baseUrl: 'http://127.0.0.1:8888/v1' });
    expect(pickLocalTarget(db)).toMatchObject({ baseUrl: 'http://127.0.0.1:8888/v1', modelId: 'loc-1' });
    // No cloud key yet: no usable reviewer (a provider without an enabled key is never picked).
    expect(pickReviewModel(db)).toBeNull();
    const cloud = db.prepare(`
      SELECT m.model_id, m.platform FROM fallback_config f JOIN models m ON m.id = f.model_db_id
       WHERE m.platform != 'custom' AND f.enabled = 1 AND m.enabled = 1 ORDER BY m.intelligence_rank LIMIT 1`).get() as { model_id: string; platform: string };
    db.prepare(`INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled)
                VALUES (?, 'k', 'enc', 'iv', 'tag', 'healthy', 1)`).run(cloud.platform);
    expect(pickReviewModel(db)).toBe(cloud.model_id);
  });
});

describe('tool calls', () => {
  const call = { id: 'c1', type: 'function', function: { name: 'write', arguments: '{"path":"a"}' } };
  const toolResp = () => { const r = resp(''); r.choices[0].message.tool_calls = [call]; r.choices[0].finish_reason = 'tool_calls'; return r; };
  const toolLocal = () => {
    const d = deps([], 'cloud answer');
    d.local = async () => ({ text: '', response: toolResp() });
    return d;
  };

  it.each(['private', 'escalate', 'draft-review'] as const)('%s returns the local tool call without asking the cloud', async mode => {
    const d = toolLocal();
    const out = await runHubMode(mode, msgs, d);
    expect(out.response.choices[0].message.tool_calls).toEqual([call]);
    expect(d.cloudCalls).toHaveLength(0);
  });

  it('race accepts a tool call as a usable answer', async () => {
    const out = await runHubMode('race', msgs, { local: async () => ({ text: '', response: toolResp() }), cloud: async () => null });
    expect(out.steps).toEqual(['race:local']);
  });

  it('passes tools through and drops them from tool-less requests', () => {
    const tools = [{ function: { name: 'write', parameters: {} } }];
    expect(requestOptions({ tools, tool_choice: 'any', max_completion_tokens: 50 }))
      .toEqual({ tools: [{ type: 'function', function: { name: 'write', parameters: {} } }], tool_choice: 'required', max_tokens: 50 });
    expect(requestOptions({ tool_choice: 'auto' })).toEqual({});
  });

  it('streams tool calls with an index, the real finish reason and usage', () => {
    const chunks = streamChunks({ response: toolResp(), text: '', review: 'skipped', steps: ['local'] }, true) as any[];
    expect(chunks[0].choices[0].delta.tool_calls).toEqual([{ index: 0, ...call }]);
    expect(chunks[1].choices[0].finish_reason).toBe('tool_calls');
    expect(chunks[2].usage.total_tokens).toBe(2);
  });
});

describe('default mode setting', () => {
  it('applies when a request names none, and an explicit header or off wins', async () => {
    const { setSetting } = await import('../../db/index.js');
    const { parseHubMode } = await import('../../services/hub-modes.js');
    setSetting('hub_default_mode', 'escalate');
    expect(parseHubMode({ headers: {}, body: {} } as any)).toBe('escalate');
    expect(parseHubMode({ headers: { 'x-hub-mode': 'race' }, body: {} } as any)).toBe('race');
    expect(parseHubMode({ headers: { 'x-hub-mode': 'off' }, body: {} } as any)).toBeUndefined();
    setSetting('hub_default_mode', '');
    expect(parseHubMode({ headers: {}, body: {} } as any)).toBeUndefined();
  });
});

describe('cloud only', () => {
  const never = async () => { throw new Error('local must not be called'); };
  const ok = { text: 'hi', response: { choices: [{ message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }] } as any };
  it('answers from the cloud without touching the local model', async () => {
    const out = await runHubMode('cloud', [{ role: 'user', content: 'q' }] as any, { local: never as any, cloud: async () => ok });
    expect(out).toMatchObject({ text: 'hi', steps: ['cloud'] });
  });
  it('fails instead of falling back to local when no cloud model answers', async () => {
    await expect(runHubMode('cloud', [{ role: 'user', content: 'q' }] as any, { local: never as any, cloud: async () => null }))
      .rejects.toMatchObject({ status: 503, type: 'hub_cloud_unavailable' });
  });
});

describe('cloudViaGateway', () => {
  const answer = (text: string, via: string) => new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }] }), { status: 200, headers: { 'x-routed-via': via } });
  it('calls the port the app is really on, and moves to the next model when one is gone or fell back to local', async () => {
    initDb(':memory:');
    const seen: { url: string; model: string; mode: string | null }[] = [];
    const replies = [new Response('retired', { status: 404 }), answer('from qwen', 'custom/qwen'), answer('from cloud', 'kilo/c')];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      seen.push({ url, model: JSON.parse(init.body as string).model, mode: new Headers(init.headers).get('x-hub-mode') });
      return replies.shift()!;
    });
    try {
      const out = await cloudViaGateway(['a', 'b', 'c'], {}, 31416, new Set(['qwen']))([{ role: 'user', content: 'q' }] as any, { answer: true });
      expect(out?.text).toBe('from cloud');
      expect(seen.map(s => s.model)).toEqual(['a', 'b', 'c']);
      expect(seen.every(s => s.url === 'http://127.0.0.1:31416/v1/chat/completions' && s.mode === 'off')).toBe(true);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe('cloudViaGateway when the best models are rate-limited', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  async function tried(answer: boolean) {
    initDb(':memory:');
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const model = JSON.parse(init.body as string).model as string;
      seen.push(model);
      return model === 'g'
        ? new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'finally' }, finish_reason: 'stop' }] }), { headers: { 'x-routed-via': 'kilo/g' } })
        : new Response('rate limited', { status: 429 });
    });
    try {
      const out = await cloudViaGateway(ids, {}, 31416)([{ role: 'user', content: 'q' }] as any, { answer });
      return { seen, text: out?.text ?? null };
    } finally { vi.unstubAllGlobals(); }
  }
  it('keeps going until one answers', async () => {
    expect(await tried(true)).toEqual({ seen: ids, text: 'finally' });
  });
  it('still keeps an optional review short', async () => {
    expect(await tried(false)).toEqual({ seen: ids.slice(0, 4), text: null });
  });
});
