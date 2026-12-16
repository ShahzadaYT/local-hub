import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

vi.hoisted(() => { process.env.LOCALHUB_ENGINE_PORT = '31497'; });

import { getDb, initDb } from '../../db/index.js';
import { engineState, loadModel, switchTo, planLoad, readGgufMeta, scanModels, setExtraFolders, unloadModel } from '../../services/engine.js';
import { pickLocalTarget } from '../../services/hub-modes.js';

/** Minimal GGUF header: architecture, context length, block count. */
function gguf(arch = 'llama', withShape = true): Buffer {
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const str = (s: string) => Buffer.concat([u64(s.length), Buffer.from(s)]);
  const kv = [Buffer.concat([str('general.architecture'), u32(8), str(arch)])];
  if (withShape) {
    kv.push(Buffer.concat([str(`${arch}.context_length`), u32(4), u32(32768)]));
    kv.push(Buffer.concat([str(`${arch}.block_count`), u32(4), u32(40)]));
  }
  return Buffer.concat([Buffer.from('GGUF'), u32(3), u64(0), u64(kv.length), ...kv]);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-engine-'));
const good = path.join(dir, 'Tiny-Chat-Q4.gguf');
const bad = path.join(dir, 'Broken-Chat.gguf');
const log = path.join(dir, 'engine.log');

const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 100)); };

beforeAll(() => {
  process.env.LOCALHUB_ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/fake-llama-server.mjs');
  process.env.LOCALHUB_VRAM_FREE_MIB = '24000';
  process.env.DEV_MODE = 'true';
  process.env.NODE_ENV = 'test';
  fs.writeFileSync(good, gguf());
  fs.writeFileSync(bad, gguf());
  fs.writeFileSync(path.join(dir, 'mmproj-F16.gguf'), gguf());
  fs.writeFileSync(path.join(dir, 'diffusion.gguf'), gguf('ltx', false));
  initDb(':memory:');
  setExtraFolders([dir]);
});
afterEach(async () => { await unloadModel(getDb()); });
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('models on disk', () => {
  it('finds a layer count written after a tokenizer table larger than 1 MB', () => {
    const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
    const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
    const str = (s: string) => Buffer.concat([u64(s.length), Buffer.from(s)]);
    const token = str('x'.repeat(100));
    const file = path.join(os.tmpdir(), `hub-late-${process.pid}.gguf`);
    fs.writeFileSync(file, Buffer.concat([
      Buffer.from('GGUF'), u32(3), u64(0), u64(4),
      str('general.architecture'), u32(8), str('qwen35'),
      str('qwen35.context_length'), u32(4), u32(262144),
      str('tokenizer.ggml.tokens'), u32(9), u32(8), u64(20000), ...Array.from({ length: 20000 }, () => token),
      str('qwen35.block_count'), u32(4), u32(65),
    ]));
    try {
      expect(readGgufMeta(file)).toEqual({ arch: 'qwen35', layers: 65, context: 262144 });
    } finally {
      fs.unlinkSync(file);
    }
  });

  it('reads the header and lists only chat models', () => {
    expect(readGgufMeta(good)).toEqual({ arch: 'llama', layers: 40, context: 32768 });
    expect(scanModels([dir]).map(m => m.name)).toEqual(['Broken-Chat', 'Tiny-Chat-Q4']);
  });
});

describe('split models', () => {
  it('lists a model missing a shard only when an n-gram table stands in for it', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-split-'));
    try {
      fs.writeFileSync(path.join(d, 'Big-00001-of-00002.gguf'), gguf());
      expect(scanModels([d])).toEqual([]);
      fs.mkdirSync(path.join(d, 'ngram'));
      fs.writeFileSync(path.join(d, 'ngram', 'Big-ngram.gguf'), gguf('ple', false));
      expect(scanModels([d]).map(m => m.name)).toEqual(['Big']);
    } finally {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });
});

describe('planLoad', () => {
  const model = { sizeMiB: 12000, layers: 40 };
  it('fits everything when there is room', () => {
    expect(planLoad(model, 8192, 16000)).toMatchObject({ fits: true, gpuLayers: 41 });
  });
  it('offers fewer layers, never negative, when there is not', () => {
    const half = planLoad(model, 8192, 8000);
    expect(half.fits).toBe(false);
    expect(half.gpuLayers).toBeGreaterThan(0);
    expect(half.gpuLayers).toBeLessThan(41);
    expect(planLoad(model, 8192, 600).gpuLayers).toBe(0);
  });
});

describe('load and unload', () => {
  it('loads, registers the model first in the local lane, and unloads it again', async () => {
    const db = getDb();
    await loadModel(db, { path: good }, log);
    await until(() => engineState().status !== 'loading');
    expect(engineState()).toMatchObject({ status: 'ready', gpuLayers: 41 });
    expect(pickLocalTarget(db)).toMatchObject({ modelId: 'tiny-chat-q4', baseUrl: 'http://127.0.0.1:31497/v1' });

    await unloadModel(db);
    expect(engineState().status).toBe('idle');
    expect(pickLocalTarget(db)).toBeNull();

    await loadModel(db, { path: good }, log); // a second load reuses the endpoint
    await until(() => engineState().status !== 'loading');
    expect(engineState().status).toBe('ready');
    expect((db.prepare("SELECT COUNT(*) AS n FROM api_keys WHERE base_url = 'http://127.0.0.1:31497/v1'").get() as { n: number }).n).toBe(1);
  });

  it('refuses when the GPU is busy, unless a partial load is allowed', async () => {
    process.env.LOCALHUB_VRAM_FREE_MIB = '600';
    try {
      const busy = await readGpuAvailable();
      if (!busy) return; // no nvidia-smi on this machine: nothing to refuse against
      await expect(loadModel(getDb(), { path: good }, log)).rejects.toMatchObject({ status: 409 });
      expect(engineState().status).toBe('idle');
    } finally {
      process.env.LOCALHUB_VRAM_FREE_MIB = '24000';
    }
  });

  it('reports why a model did not start', async () => {
    await loadModel(getDb(), { path: bad }, log);
    await until(() => engineState().status !== 'loading');
    expect(engineState().status).toBe('error');
    expect(engineState().error).toContain('bad tensor');
  });

  it('will not run a file the scan did not list', async () => {
    await expect(loadModel(getDb(), { path: path.join(dir, 'mmproj-F16.gguf') }, log)).rejects.toMatchObject({ status: 404 });
  });
});

async function readGpuAvailable() {
  const { readGpu } = await import('../../services/engine.js');
  return (await readGpu()) !== null;
}

describe('switching while a model is loading', () => {
  it('starts the first model again when the second is refused', async () => {
    const db = getDb();
    await loadModel(db, { path: good }, log);
    expect(engineState().status).toBe('loading');
    await expect(switchTo(db, { path: path.join(dir, 'not-there.gguf') }, log)).rejects.toMatchObject({ status: 404 });
    await until(() => engineState().status !== 'loading');
    expect(engineState()).toMatchObject({ status: 'ready', model: { path: good } });
  });
});

describe('idle unload and load on request', () => {
  it('a request naming a local model loads it, remembers its context, and unloads after the idle time', async () => {
    const { ensureLoaded, checkIdle, setIdleMinutes } = await import('../../services/engine.js');
    await loadModel(getDb(), { path: good, context: 4096 }, log);
    await until(() => engineState().status === 'ready');
    await unloadModel(getDb());
    expect(await ensureLoaded(getDb(), 'local/tiny-chat-q4', log, 10_000)).toBe(true);
    expect(engineState()).toMatchObject({ status: 'ready', context: 4096 });
    expect(await ensureLoaded(getDb(), 'gpt-4o', log)).toBe(false);
    setIdleMinutes(0);
    expect(await checkIdle(Date.now() + 3_600_000)).toBe(false);
    setIdleMinutes(5);
    expect(await checkIdle(Date.now() + 60_000)).toBe(false);
    expect(await checkIdle(Date.now() + 6 * 60_000)).toBe(true);
    expect(engineState().status).toBe('idle');
  });
});
