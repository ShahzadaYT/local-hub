import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

vi.hoisted(() => { process.env.LOCALHUB_ENGINE_PORT = '31494'; });

import { getDb, initDb } from '../../db/index.js';
import { engineState, loadModel, planLoad, readGgufMeta, scanModels, setExtraFolders, unloadModel } from '../../services/engine.js';

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const str = (s: string) => Buffer.concat([u64(s.length), Buffer.from(s)]);
const num = (k: string, v: number) => Buffer.concat([str(k), u32(4), u32(v)]);
function gguf(shape = true, arch = 'llama'): Buffer {
  const kv = [Buffer.concat([str('general.architecture'), u32(8), str(arch)]), num(`${arch}.context_length`, 32768), num(`${arch}.block_count`, 40)];
  if (shape) kv.push(num(`${arch}.attention.head_count`, 32), num(`${arch}.attention.head_count_kv`, 8), num(`${arch}.embedding_length`, 4096));
  return Buffer.concat([Buffer.from('GGUF'), u32(3), u64(0), u64(kv.length), ...kv]);
}

const fake = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/fake-llama-server.mjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-fit-'));
const log = path.join(root, 'engine.log');
const spawnLog = path.join(root, 'spawns.txt');
const argsLog = path.join(root, 'args.txt');
const lines = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean) : []);
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 100)); };
const put = (dir: string, name: string, data = gguf()) => { fs.mkdirSync(path.join(root, dir), { recursive: true }); const f = path.join(root, dir, name); fs.writeFileSync(f, data); return f; };

beforeAll(() => {
  process.env.LOCALHUB_ENGINE = fake;
  process.env.LOCALHUB_VRAM_FREE_MIB = '24000';
  process.env.FAKE_SPAWN_LOG = spawnLog;
  process.env.FAKE_ARGS_LOG = argsLog;
  process.env.ENCRYPTION_KEY = '0'.repeat(64);
  initDb(':memory:');
  setExtraFolders([root]);
});
afterEach(async () => { await unloadModel(getDb()); fs.rmSync(spawnLog, { force: true }); fs.rmSync(argsLog, { force: true }); });
afterAll(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('memory estimate', () => {
  it('reads the cache size per token from the header', () => {
    const f = put('shape', 'Shaped.gguf');
    // 40 layers x 8 kv heads x (128 key + 128 value) x 2 bytes
    expect(readGgufMeta(f)).toMatchObject({ layers: 40, kvBytesPerToken: 40 * 8 * 256 * 2 });
    expect(readGgufMeta(put('shape', 'Plain.gguf', gguf(false)))?.kvBytesPerToken).toBeUndefined();
  });

  it('grows with context by the model\'s own cache size, and a measurement replaces it', () => {
    const model = { sizeMiB: 4000, layers: 40, kvBytesPerToken: 163840 }; // 0.15625 MiB per token
    const small = planLoad(model, 4096, 20000);
    const large = planLoad(model, 32768, 20000);
    expect(large.neededMiB - small.neededMiB).toBe(Math.ceil(0.15625 * 32768) - Math.ceil(0.15625 * 4096));
    expect(planLoad(model, 4096, 20000, 4500).neededMiB).toBe(4500 + 600);
  });
});

describe('out of memory while starting', () => {
  it('retries once at half the context and says so', async () => {
    const f = put('oom', 'Oom-Chat.gguf');
    await loadModel(getDb(), { path: f, context: 16384 }, log);
    await until(() => engineState().status !== 'loading');
    expect(engineState()).toMatchObject({ status: 'ready', context: 8192 });
    expect(engineState().note).toContain('lowered to 8k');
    expect(lines(argsLog).map(l => l.match(/-c (\d+)/)![1])).toEqual(['16384', '8192']);
  });

  it('stops after that one retry', async () => {
    const f = put('oom', 'Oom-Always.gguf');
    await loadModel(getDb(), { path: f, context: 16384 }, log);
    await until(() => engineState().status !== 'loading');
    expect(engineState().status).toBe('error');
    expect(lines(argsLog)).toHaveLength(2);
  });

  it('does not retry below 4k', async () => {
    const f = put('oom', 'Oom-Small-Always.gguf');
    await loadModel(getDb(), { path: f, context: 4096 }, log);
    await until(() => engineState().status !== 'loading');
    expect(engineState().status).toBe('error');
    expect(lines(argsLog)).toHaveLength(1);
  });
});

describe('vision projector', () => {
  it('goes with the only model in its folder, and is counted in its size', async () => {
    const f = put('vision', 'Eyes-Q4.gguf');
    const proj = put('vision', 'mmproj-Eyes-F16.gguf', Buffer.alloc(3 << 20, 1));
    const [m] = scanModels([path.join(root, 'vision')]);
    expect(m).toMatchObject({ name: 'Eyes-Q4', mmproj: proj });
    expect(m!.sizeMiB).toBeGreaterThanOrEqual(3);
    await loadModel(getDb(), { path: f }, log);
    await until(() => engineState().status !== 'loading');
    expect(lines(argsLog)[0]).toContain(`--mmproj ${proj}`);
  });

  it('is not guessed when the folder holds several models', () => {
    put('many', 'A-Q4.gguf'); put('many', 'A-Q8.gguf'); put('many', 'mmproj-A-F16.gguf', Buffer.alloc(1024, 1));
    expect(scanModels([path.join(root, 'many')]).map(m => m.mmproj)).toEqual([undefined, undefined]);
  });
});
