import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

vi.hoisted(() => { process.env.LOCALHUB_ENGINE_PORT = '31485'; });

import { getDb, initDb } from '../../db/index.js';
import { engineState, ensureLoaded, loadModel, measuredFor, normalizeSettings, planLoad, readGgufMeta, scanModels, setExtraFolders, suggestSettings, unloadModel, type GgufModel } from '../../services/engine.js';

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const str = (s: string) => Buffer.concat([u64(s.length), Buffer.from(s)]);
const num = (k: string, v: number) => Buffer.concat([str(k), u32(4), u32(v)]);
function gguf(experts = 0): Buffer {
  const kv = [Buffer.concat([str('general.architecture'), u32(8), str('llama')]), num('llama.context_length', 65536), num('llama.block_count', 40),
    num('llama.attention.head_count', 32), num('llama.attention.head_count_kv', 8), num('llama.embedding_length', 4096)];
  if (experts) kv.push(num('llama.expert_count', experts));
  return Buffer.concat([Buffer.from('GGUF'), u32(3), u64(0), u64(kv.length), ...kv]);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-set-'));
const dense = path.join(dir, 'Dense-Chat.gguf');
const moe = path.join(dir, 'Moe-Chat.gguf');
const bigMoe = path.join(dir, 'Bigger-Moe.gguf');
const argsLog = path.join(dir, 'args.txt');
const log = path.join(dir, 'engine.log');
const args = () => (fs.existsSync(argsLog) ? fs.readFileSync(argsLog, 'utf8').trim().split('\n').filter(Boolean) : []);
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 100)); };

// A 40-layer mixture-of-experts model of 14.8 GB, like Qwen4 35B-A3B.
const big: GgufModel = { path: moe, id: 'moe-chat', name: 'Moe-Chat', arch: 'llama', sizeMiB: 14818, layers: 40, maxContext: 65536, kvBytesPerToken: 20992, moe: true };
const denseBig: GgufModel = { ...big, id: 'dense', moe: undefined, sizeMiB: 20000 };

beforeAll(() => {
  process.env.LOCALHUB_ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/fake-llama-server.mjs');
  process.env.LOCALHUB_VRAM_FREE_MIB = '24000';
  process.env.FAKE_ARGS_LOG = argsLog;
  process.env.ENCRYPTION_KEY = '0'.repeat(64);
  fs.writeFileSync(dense, gguf());
  fs.writeFileSync(moe, gguf(128));
  fs.writeFileSync(bigMoe, Buffer.concat([gguf(128), Buffer.alloc(300 * 1048576)])); // 300 MiB, so the parts kept in RAM have a size
  initDb(':memory:');
  setExtraFolders([dir]);
});
afterEach(async () => { await unloadModel(getDb()); fs.rmSync(argsLog, { force: true }); delete process.env.LOCALHUB_RAM_FREE_MIB; process.env.LOCALHUB_VRAM_FREE_MIB = '24000'; });
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('memory estimate with settings', () => {
  it('reads the expert count from the header', () => {
    expect(readGgufMeta(moe)).toMatchObject({ expertCount: 128 });
    expect(readGgufMeta(dense)?.expertCount).toBeUndefined();
    expect(scanModels([dir]).find(m => m.name === 'Moe-Chat')?.moe).toBe(true);
  });

  it('an 8-bit cache needs less than the full one', () => {
    const full = planLoad(big, 40960, 16000);
    const q8 = planLoad(big, 40960, 16000, undefined, { kv: 'q8_0' });
    const q4 = planLoad(big, 40960, 16000, undefined, { kv: 'q4_0' });
    expect(q8.neededMiB).toBeLessThan(full.neededMiB);
    expect(q4.neededMiB).toBeLessThan(q8.neededMiB);
    expect(full.neededMiB - q8.neededMiB).toBe(Math.ceil(20992 * 40960 / 1048576) - Math.ceil(20992 * 40960 * 0.53 / 1048576));
  });

  it('experts kept in RAM take that much off the GPU and put it on RAM', () => {
    const a = planLoad(big, 8192, 16000);
    const b = planLoad(big, 8192, 16000, undefined, { moeCpuLayers: 10 });
    const per = (14818 * 0.8) / 40;
    expect(a.neededMiB - b.neededMiB).toBeCloseTo(10 * per, -1);
    expect(b.ramMiB).toBe(Math.round(10 * per));
    expect(planLoad(denseBig, 8192, 30000, undefined, { moeCpuLayers: 10 }).ramMiB).toBe(0); // not a MoE model: ignored (it fits, so nothing stays on the CPU)
  });

  it('a layer count chosen by the person is used as given', () => {
    const p = planLoad(denseBig, 8192, 16000, undefined, { gpuLayers: 20 });
    expect(p.gpuLayers).toBe(20);
    expect(p.ramMiB).toBeGreaterThan(5000);
  });

  it('keeps measurements apart per setting', () => {
    expect(measuredFor({ path: 'x', sizeMiB: 100 }, 4096, { kv: 'q8_0' })).toBeUndefined();
    expect(normalizeSettings({ kv: 'f16', moeCpuLayers: 0, threads: 8 })).toEqual({ threads: 8 });
  });
});

describe('suggestSettings', () => {
  it('leaves a model alone when it fits', () => {
    expect(suggestSettings(big, 8192, 24000, 32000)).toMatchObject({ settings: {}, context: 8192 });
  });

  it('uses an 8-bit cache first when that is enough', () => {
    const need = planLoad(big, 40960, 99999).neededMiB;
    const s = suggestSettings(big, 40960, need - 100, 32000);
    expect(s.settings).toEqual({ kv: 'q8_0' });
  });

  it('keeps experts in RAM for a mixture-of-experts model that is too big, and says how many', () => {
    const s = suggestSettings(big, 40960, 12000, 32000); // 16 GB card with other programs using some
    expect(s.settings.kv).toBe('q8_0');
    expect(s.settings.moeCpuLayers).toBeGreaterThan(0);
    expect(s.plan.fits).toBe(true);
    expect(s.ramOk).toBe(true);
    expect(s.notes.join(' ')).toContain('stay in RAM');
  });

  it('warns when the RAM for that is not free', () => {
    const s = suggestSettings(big, 40960, 12000, 3000);
    expect(s.ramOk).toBe(false);
    expect(s.notes.join(' ')).toContain('RAM');
  });

  it('a dense model that is too big gets a smaller context, then part on the CPU', () => {
    const lower = suggestSettings({ ...denseBig, sizeMiB: 11000 }, 65536, 12500, 32000);
    expect(lower.context).toBeLessThan(65536);
    expect(lower.plan.fits).toBe(true);
    const part = suggestSettings(denseBig, 8192, 6000, 32000);
    expect(part.settings.gpuLayers).toBeGreaterThan(0);
    expect(part.notes.join(' ')).toContain('CPU');
  });
});

describe('loading with settings', () => {
  it('passes them to the engine, remembers them, and uses them again when a request loads the model', async () => {
    await loadModel(getDb(), { path: moe, context: 8192, settings: { kv: 'q8_0', moeCpuLayers: 6, threads: 4 } }, log);
    await until(() => engineState().status !== 'loading');
    expect(engineState().status).toBe('ready');
    const line = args()[0]!;
    expect(line).toContain('-fa on -ctk q8_0 -ctv q8_0');
    expect(line).toContain('--n-cpu-moe 6');
    expect(line).toContain('-t 4');
    expect(line).toContain('-ngl 41'); // all layers on the GPU: the experts are what stay behind
    await unloadModel(getDb());
    fs.rmSync(argsLog);
    expect(await ensureLoaded(getDb(), 'moe-chat', log, 10_000)).toBe(true);
    expect(args()[0]).toContain('--n-cpu-moe 6');
  });

  it('refuses when the parts kept on the CPU need more RAM than is free', async () => {
    process.env.LOCALHUB_RAM_FREE_MIB = '50';
    await expect(loadModel(getDb(), { path: bigMoe, settings: { moeCpuLayers: 20 } }, log)).rejects.toMatchObject({ status: 409 });
    expect(args()).toHaveLength(0);
  });

  it('refuses chosen settings that still do not fit the GPU', async () => {
    process.env.LOCALHUB_VRAM_FREE_MIB = '1500';
    await expect(loadModel(getDb(), { path: dense, context: 32768, settings: { gpuLayers: 41 } }, log)).rejects.toMatchObject({ status: 409 });
  });
});
