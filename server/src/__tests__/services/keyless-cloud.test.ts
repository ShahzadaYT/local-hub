import { describe, it, expect } from 'vitest';
import { connectFreeCloud, pickFreeModels } from '../../services/keyless-cloud.js';
import { getDb, initDb } from '../../db/index.js';

describe('pickFreeModels', () => {
  it('keeps only free chat models, known good ones first', () => {
    expect(pickFreeModels(['openai/gpt-paid', 'scaledown/toolcall:free', '~z-ai/glm-latest:free', 'z-ai/glm-5.3:free', 'meta/muse:free', 'nvidia/nemotron-3.5-lightning:free']))
      .toEqual(['nvidia/nemotron-3.5-lightning:free', 'z-ai/glm-5.3:free', 'meta/muse:free']);
  });
  it('is empty when nothing is free', () => {
    expect(pickFreeModels(['a/b', 'c/d'])).toEqual([]);
  });
});

describe('connectFreeCloud', () => {
  const list = (ids: string[]) => new Response(JSON.stringify({ data: ids.map(id => ({ id })) }));
  const down = async (): Promise<Response> => { throw new Error('offline'); };
  it('still works when the first service is down', async () => {
    initDb(':memory:');
    const r = await connectFreeCloud(getDb(), (url, p) => (p === 'kilo' ? down() : Promise.resolve(list(['gpt-oss-20b', 'something-else']))));
    expect(r.models).toEqual(['gpt-oss-20b']);
  });
  it('adds both when both are up', async () => {
    initDb(':memory:');
    const r = await connectFreeCloud(getDb(), (url, p) => Promise.resolve(list(p === 'kilo' ? ['z-ai/glm-5.3:free'] : ['gpt-oss-120b'])));
    expect(r.models).toEqual(['z-ai/glm-5.3:free', 'gpt-oss-120b']);
  });
  it('says so when neither can be reached', async () => {
    initDb(':memory:');
    await expect(connectFreeCloud(getDb(), down)).rejects.toThrow(/Could not reach/);
  });
});
