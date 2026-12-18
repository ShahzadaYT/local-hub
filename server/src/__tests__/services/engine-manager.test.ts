import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

vi.hoisted(() => { process.env.LOCALHUB_ENGINE_PORT = '31496'; });

import { createApp } from '../../app.js';
import { getDb, getSetting, getUnifiedApiKey, initDb, setSetting } from '../../db/index.js';
import { checkIdle, engineState, loadModel, setExtraFolders, setIdleMinutes, unloadModel, useLocalModel } from '../../services/engine.js';

function gguf(): Buffer {
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const str = (s: string) => Buffer.concat([u64(s.length), Buffer.from(s)]);
  const kv = [
    Buffer.concat([str('general.architecture'), u32(8), str('llama')]),
    Buffer.concat([str('llama.context_length'), u32(4), u32(32768)]),
    Buffer.concat([str('llama.block_count'), u32(4), u32(40)]),
  ];
  return Buffer.concat([Buffer.from('GGUF'), u32(3), u64(0), u64(kv.length), ...kv]);
}

const fake = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/fake-llama-server.mjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-manager-'));
const file = (name: string) => path.join(dir, `${name}.gguf`);
const log = path.join(dir, 'engine.log');
const spawns = path.join(dir, 'spawns.txt');
const spawned = () => (fs.existsSync(spawns) ? fs.readFileSync(spawns, 'utf8').trim().split('\n').filter(Boolean) : []);
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 100)); };
/** A response that stays open until .emit('close'). */
const openResponse = () => new EventEmitter() as EventEmitter & { once: EventEmitter['once'] };
const ready = async (name: string) => { await loadModel(getDb(), { path: file(name) }, log); await until(() => engineState().status !== 'loading'); };

beforeAll(() => {
  process.env.LOCALHUB_ENGINE = fake;
  process.env.LOCALHUB_VRAM_FREE_MIB = '24000';
  process.env.FAKE_SPAWN_LOG = spawns;
  process.env.ENCRYPTION_KEY = '0'.repeat(64);
  for (const n of ['Alpha-Chat', 'Beta-Chat', 'Mute-Chat']) fs.writeFileSync(file(n), gguf());
  initDb(':memory:');
  setSetting('ollama_emulation', 'key-required');
  setExtraFolders([dir]);
});
afterEach(async () => { await unloadModel(getDb()); fs.rmSync(spawns, { force: true }); });
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('model manager', () => {
  it('starts the engine again when it dies after it was ready, but not forever', async () => {
    await ready('Alpha-Chat');
    const kill = () => process.kill(JSON.parse(getSetting('hub_engine_pid')!).pid, 'SIGKILL');
    kill();
    await until(() => spawned().length === 2 && engineState().status === 'ready');
    expect(engineState()).toMatchObject({ status: 'ready', model: { id: 'alpha-chat' } });
    expect(spawned()).toEqual(['alpha-chat', 'alpha-chat']);
    kill();
    await until(() => spawned().length === 3 && engineState().status === 'ready');
    kill(); // third death: out of restarts
    await until(() => engineState().status === 'error');
    expect(engineState().status).toBe('error');
    expect(spawned()).toHaveLength(3);
  });

  it('starts exactly one server for 20 requests at once', async () => {
    const responses = Array.from({ length: 20 }, openResponse);
    const names = await Promise.all(responses.map(r => useLocalModel(getDb(), r, 'local/alpha-chat')));
    expect(new Set(names)).toEqual(new Set(['alpha-chat']));
    expect(spawned()).toEqual(['alpha-chat']);
    expect(engineState().busy).toBe(20);
    responses.forEach(r => r.emit('close'));
    expect(engineState().busy).toBe(0);
  });

  it('keeps the current model when the next one does not fit', async () => {
    await ready('Alpha-Chat');
    process.env.LOCALHUB_VRAM_FREE_MIB = '600';
    try {
      await expect(loadModel(getDb(), { path: file('Beta-Chat'), context: 32768 }, log)).rejects.toMatchObject({ status: 409 });
    } finally {
      process.env.LOCALHUB_VRAM_FREE_MIB = '24000';
    }
    expect(engineState()).toMatchObject({ status: 'ready', model: { id: 'alpha-chat' } });
    expect(spawned()).toEqual(['alpha-chat']);
  });

  it('waits for a running reply before swapping, and never idle-unloads during one', async () => {
    const reply = openResponse();
    await useLocalModel(getDb(), reply, 'alpha-chat');
    setIdleMinutes(5);
    expect(await checkIdle(Date.now() + 3_600_000)).toBe(false);

    const next = openResponse();
    const swap = useLocalModel(getDb(), next, 'beta-chat');
    await new Promise(r => setTimeout(r, 500));
    expect(engineState().model?.id).toBe('alpha-chat');
    reply.emit('close');
    expect(await swap).toBe('beta-chat');
    expect(engineState()).toMatchObject({ status: 'ready', model: { id: 'beta-chat' } });
    next.emit('close');
  });

  it('runs on the CPU, and says so, when GPU memory cannot be read at all', async () => {
    process.env.LOCALHUB_NVIDIA_SMI = path.join(dir, 'no-such-program');
    process.env.LOCALHUB_VRAM_FREE_MIB = '0';
    try {
      await loadModel(getDb(), { path: file('Alpha-Chat') }, log);
      await until(() => engineState().status !== 'loading');
      expect(engineState()).toMatchObject({ status: 'ready', gpuLayers: 0 });
      expect(engineState().note).toContain('CPU');
    } finally {
      delete process.env.LOCALHUB_NVIDIA_SMI;
      process.env.LOCALHUB_VRAM_FREE_MIB = '24000';
    }
  });

  it('is not ready when the model cannot answer a test prompt', async () => {
    await ready('Mute-Chat');
    expect(engineState().status).toBe('error');
    expect(engineState().error).toContain('test prompt');
  });

  it('stops a server left over from a crash', async () => {
    const orphan = spawn(process.execPath, [fake, '-m', 'x.gguf', '--alias', 'orphan', '--port', '31496'], { stdio: 'ignore' });
    const gone = new Promise(r => orphan.once('exit', r));
    await new Promise(r => setTimeout(r, 800));
    setSetting('hub_engine_pid', JSON.stringify({ pid: orphan.pid, image: path.basename(process.execPath) }));
    await ready('Alpha-Chat');
    await gone;
    expect(engineState()).toMatchObject({ status: 'ready', model: { id: 'alpha-chat' } });
  });

  it('leaves a program it did not start alone', async () => {
    const other = http.createServer((_q, r) => r.end('{}'));
    await new Promise<void>(r => other.listen(31496, '127.0.0.1', r));
    try {
      await expect(loadModel(getDb(), { path: file('Alpha-Chat') }, log)).rejects.toMatchObject({ status: 409 });
      expect(other.listening).toBe(true);
    } finally {
      await new Promise(r => other.close(r));
    }
  });
});

describe('every API loads the model it names', () => {
  const calls: [string, string, unknown][] = [
    ['OpenAI chat', '/v1/chat/completions', { model: 'local/alpha-chat', messages: [{ role: 'user', content: 'hi' }] }],
    ['OpenAI completions', '/v1/completions', { model: 'local/alpha-chat', prompt: 'hi' }],
    ['Anthropic', '/v1/messages', { model: 'local/alpha-chat', max_tokens: 16, messages: [{ role: 'user', content: 'hi' }] }],
    ['Responses', '/v1/responses', { model: 'local/alpha-chat', input: 'hi' }],
    ['Gemini', '/v1beta/models/alpha-chat:generateContent', { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }],
    ['Ollama chat', '/api/chat', { model: 'alpha-chat:latest', stream: false, messages: [{ role: 'user', content: 'hi' }] }],
    ['Ollama generate', '/api/generate', { model: 'alpha-chat', stream: false, prompt: 'hi' }],
  ];

  it.each(calls)('%s', async (_name, url, body) => {
    const server = createApp().listen(0, '127.0.0.1');
    await new Promise(r => server.once('listening', r));
    try {
      const port = (server.address() as { port: number }).port;
      const res = await fetch(`http://127.0.0.1:${port}${url}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${getUnifiedApiKey()}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      expect(res.status, text).toBe(200);
      expect(text).toContain('hello from the engine');
      expect(spawned()).toEqual(['alpha-chat']);
      await until(() => engineState().busy === 0);
      expect(engineState().busy).toBe(0);
    } finally {
      server.close();
    }
  });
});
