import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

vi.hoisted(() => { process.env.LOCALHUB_ENGINE_PORT = '31490'; });

import { createApp } from '../../app.js';
import { getDb, getSetting, getUnifiedApiKey, initDb, setSetting } from '../../db/index.js';
import { engineState, loadModel, setExtraFolders, unloadModel } from '../../services/engine.js';
import { setRoutePref } from '../../services/local-lane.js';
import { clearCooldownsForKey } from '../../services/ratelimit.js';
import { mintDashboardToken } from '../helpers/auth.js';

// Failure drills for the local / cloud switch. The cloud is Groq with its API faked;
// the local model is the fake llama-server.

function gguf(): Buffer {
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const str = (s: string) => Buffer.concat([u64(s.length), Buffer.from(s)]);
  const kv = [Buffer.concat([str('general.architecture'), u32(8), str('llama')]), Buffer.concat([str('llama.context_length'), u32(4), u32(32768)]), Buffer.concat([str('llama.block_count'), u32(4), u32(8)])];
  return Buffer.concat([Buffer.from('GGUF'), u32(3), u64(0), u64(kv.length), ...kv]);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-pref-'));
const model = path.join(dir, 'Drill-Chat.gguf');
const spawns = path.join(dir, 'spawns.txt');
const spawned = () => (fs.existsSync(spawns) ? fs.readFileSync(spawns, 'utf8').trim().split('\n').filter(Boolean).length : 0);
const log = path.join(dir, 'engine.log');
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 100)); };

let cloudCalls = 0;
let cloud: 'ok' | 'rate-limited' = 'ok';
const origFetch = global.fetch;
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let base = '';

async function chat(body: Record<string, unknown> = {}) {
  const res = await origFetch(`${base}/v1/chat/completions`, {
    method: 'POST', headers: { authorization: `Bearer ${getUnifiedApiKey()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }], ...body }),
  });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, text, json, via: res.headers.get('x-routed-via') ?? '' };
}
const loadDrillModel = async () => { await loadModel(getDb(), { path: model }, log); await until(() => engineState().status !== 'loading'); };

beforeAll(async () => {
  process.env.LOCALHUB_ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/fake-llama-server.mjs');
  process.env.LOCALHUB_VRAM_FREE_MIB = '24000';
  process.env.FAKE_SPAWN_LOG = spawns;
  process.env.ENCRYPTION_KEY = '0'.repeat(64);
  fs.writeFileSync(model, gguf());
  initDb(':memory:');
  setExtraFolders([dir]);
  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  // One cloud key (Groq), added through the dashboard API like a user would.
  const add = await origFetch(`${base}/api/keys`, { method: 'POST', headers: { authorization: `Bearer ${mintDashboardToken()}`, 'content-type': 'application/json' }, body: JSON.stringify({ platform: 'groq', key: 'gsk_drill_key', label: 'drill' }) });
  expect(add.status).toBe(201);
  vi.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).includes('api.groq.com')) {
      cloudCalls++;
      if (cloud === 'rate-limited') return new Response('{"error":{"message":"rate limit"}}', { status: 429, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify({ id: 'c', object: 'chat.completion', created: 1, model: 'groq', choices: [{ index: 0, message: { role: 'assistant', content: 'answer from the cloud' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 4, total_tokens: 5 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return origFetch(url as any, init as any);
  });
});
afterEach(async () => {
  cloud = 'ok'; cloudCalls = 0;
  for (const k of getDb().prepare('SELECT id FROM api_keys').all() as { id: number }[]) clearCooldownsForKey(k.id);
  setRoutePref(getDb(), 'local-first');
  await unloadModel(getDb());
  fs.rmSync(spawns, { force: true });
});
afterAll(() => { vi.restoreAllMocks(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('local first (default): the cloud backs it up', () => {
  it('answers from the local model when it is running', async () => {
    await loadDrillModel();
    const r = await chat();
    expect(r.text).toContain('hello from the engine');
    expect(cloudCalls).toBe(0);
  });

  it('drill: the local engine is killed, and the answer still comes from the cloud', async () => {
    await loadDrillModel();
    const { pid } = JSON.parse(getSetting('hub_engine_pid')!) as { pid: number };
    process.kill(pid);
    const r = await chat();
    expect(r.status).toBe(200);
    expect(r.text).toContain('answer from the cloud');
  });

  it('drill: an idle engine is started again by a request, then answers locally', async () => {
    await loadDrillModel();
    await unloadModel(getDb()); // idle unload, not the Unload button
    expect(engineState().status).toBe('idle');
    const r = await chat();
    expect(r.text).toContain('hello from the engine');
    expect(spawned()).toBe(2);
    expect(cloudCalls).toBe(0);
  });

  it('does not bring a model back after the user pressed Unload', async () => {
    await loadDrillModel();
    await unloadModel(getDb(), true);
    const r = await chat();
    expect(r.text).toContain('answer from the cloud');
    expect(spawned()).toBe(1);
  });
});

describe('cloud first: the local model backs it up', () => {
  it('uses the cloud, and drill: when every cloud model is rate-limited the local model answers', async () => {
    await loadDrillModel();
    setRoutePref(getDb(), 'cloud-first');
    expect((await chat()).text).toContain('answer from the cloud');
    cloud = 'rate-limited';
    const r = await chat();
    expect(r.status).toBe(200);
    expect(r.text).toContain('hello from the engine');
  });
});

describe('local only', () => {
  it('never calls the cloud, even when the local model is down', async () => {
    await loadDrillModel();
    setRoutePref(getDb(), 'local-only');
    expect((await chat()).text).toContain('hello from the engine');
    await unloadModel(getDb(), true);
    const r = await chat();
    expect(r.status).toBe(503);
    expect(r.json.error.message).toContain('no local model is running');
    const named = await chat({ model: 'llama-3.3-70b-versatile' });
    expect(named.status).toBe(400);
    expect(cloudCalls).toBe(0);
  });

  it('starts the last model for a request, and still never calls the cloud', async () => {
    await loadDrillModel();
    await unloadModel(getDb());
    setRoutePref(getDb(), 'local-only');
    const r = await chat();
    expect(r.text).toContain('hello from the engine');
    expect(cloudCalls).toBe(0);
  });

  it('holds on the Anthropic and Responses APIs too', async () => {
    await loadDrillModel();
    setRoutePref(getDb(), 'local-only');
    await unloadModel(getDb(), true);
    for (const [url, body] of [
      ['/v1/messages', { max_tokens: 8, messages: [{ role: 'user', content: 'hi' }] }],
      ['/v1/responses', { input: 'hi' }],
    ] as const) {
      const res = await origFetch(`${base}${url}`, { method: 'POST', headers: { authorization: `Bearer ${getUnifiedApiKey()}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      expect(res.status, url).toBe(503);
    }
    expect(cloudCalls).toBe(0);
  });
});

describe('local only closes the cloud-only features', () => {
  it('refuses embeddings, search, images and audio, and allows them again in the other modes', async () => {
    setRoutePref(getDb(), 'local-only');
    for (const url of ['/v1/embeddings', '/v1/search', '/v1/images/generations', '/v1/audio/speech', '/v1/rerank']) {
      const res = await origFetch(`${base}${url}`, { method: 'POST', headers: { authorization: `Bearer ${getUnifiedApiKey()}`, 'content-type': 'application/json' }, body: '{}' });
      expect(res.status, url).toBe(403);
    }
    setRoutePref(getDb(), 'local-first');
    const open = await origFetch(`${base}/v1/embeddings`, { method: 'POST', headers: { authorization: `Bearer ${getUnifiedApiKey()}`, 'content-type': 'application/json' }, body: '{}' });
    expect(open.status).not.toBe(403);
    expect(cloudCalls).toBe(0);
  });
});

describe('the switch', () => {
  it('re-ranks the registered local model: first for local-first, last for cloud-first', async () => {
    await loadDrillModel();
    const rank = () => (getDb().prepare(`SELECT f.priority AS p, (SELECT MAX(priority) FROM fallback_config) AS hi, (SELECT MIN(priority) FROM fallback_config) AS lo FROM fallback_config f JOIN models m ON m.id = f.model_db_id WHERE m.platform = 'custom'`).get() as { p: number; hi: number; lo: number });
    expect(rank().p).toBe(rank().lo);
    setRoutePref(getDb(), 'cloud-first');
    expect(rank().p).toBe(rank().hi);
    setRoutePref(getDb(), 'local-first');
    expect(rank().p).toBe(rank().lo);
    void setSetting;
  });
});
