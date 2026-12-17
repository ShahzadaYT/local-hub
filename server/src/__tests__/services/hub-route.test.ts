import { it, expect } from 'vitest';
import express from 'express';
import { describeSteps, firstWordWithin, tagOrdinaryRoute, type RouteInfo } from '../../services/hub-route.js';

it('says who answered, who checked and who fixed', () => {
  expect(describeSteps(['local', 'cloud'], 'qwen', ['glm']).hops).toEqual([
    { where: 'pc', model: 'qwen', did: 'answered' }, { where: 'cloud', model: 'glm', did: 'checked' },
  ]);
  expect(describeSteps(['cloud', 'local', 'cloud'], 'qwen', ['glm', 'nemotron']).hops.map(h => `${h.did}:${h.model}`)).toEqual(['answered:glm', 'checked:qwen', 'fixed:nemotron']);
  expect(describeSteps(['race:cloud'], 'qwen', ['glm']).hops).toEqual([{ where: 'cloud', model: 'glm', did: 'answered' }]);
});

it('says when the check did not happen', () => {
  expect(describeSteps(['cloud', 'local-unavailable'], 'qwen', ['glm']).note).toBe('no-local-check');
  expect(describeSteps(['local', 'cloud-unavailable'], 'qwen', []).note).toBe('no-cloud-check');
});

it('tags an ordinary answer with where the router sent it', async () => {
  const app = express();
  app.get('/:where', (req, res) => {
    tagOrdinaryRoute(res, id => id === 'qwen', 'no-local-check');
    res.setHeader('X-Routed-Via', req.params.where === 'pc' ? 'custom/qwen' : 'kilo/z-ai/glm:free');
    res.json({});
  });
  const srv = app.listen(0);
  const get = async (p: string) => JSON.parse(decodeURIComponent((await fetch(`http://127.0.0.1:${(srv.address() as { port: number }).port}/${p}`)).headers.get('x-hub-route')!)) as RouteInfo;
  try {
    expect(await get('pc')).toEqual({ hops: [{ where: 'pc', model: 'qwen', did: 'answered' }] });
    expect(await get('cloud')).toEqual({ hops: [{ where: 'cloud', model: 'z-ai/glm:free', did: 'answered' }], note: 'no-local-check' });
  } finally { srv.close(); }
});

const chunk = (delta: object) => ({ choices: [{ delta }] });
async function* stream(waitMs: number, then: object[]) {
  yield chunk({ role: 'assistant' });
  await new Promise(r => setTimeout(r, waitMs));
  for (const c of then) yield c;
}

it('hands over, having sent nothing, when the first word is too slow', async () => {
  const seen: unknown[] = [];
  let slow = false;
  await expect((async () => { for await (const c of firstWordWithin(stream(500, [chunk({ content: 'late' })]), 50, () => { slow = true; })) seen.push(c); })()).rejects.toThrow(/did not start answering/);
  expect(slow).toBe(true);
  expect(seen).toEqual([]);
});

it('passes everything through once a word arrived in time, however long the rest takes', async () => {
  async function* mixed() {
    yield chunk({ role: 'assistant' });
    yield chunk({ content: 'hi' });
    await new Promise(r => setTimeout(r, 200));
    yield chunk({ content: ' there' });
  }
  const seen: unknown[] = [];
  for await (const c of firstWordWithin(mixed(), 80, () => { throw new Error('must not fire'); })) seen.push(c);
  expect(seen).toEqual([chunk({ role: 'assistant' }), chunk({ content: 'hi' }), chunk({ content: ' there' })]);
});
