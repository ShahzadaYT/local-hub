import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initDb } from '../../db/index.js';
import { explainLoadFailure, normalizeSettings, readGgufMeta, recommendSettings, type GgufModel } from '../../services/engine.js';

const model = (sizeMiB: number, extra: Partial<GgufModel> = {}): GgufModel => ({ path: '/m.gguf', id: 'm', name: 'm', arch: 'llama', sizeMiB, layers: 32, maxContext: 262144, kvBytesPerToken: 65536, ...extra });

describe('recommendSettings', () => {
  beforeEach(() => { initDb(':memory:'); });
  it('a small model on a big card gets the full agent context', () => {
    expect(recommendSettings(model(2600), 'agent', 14000)).toMatchObject({ context: 32768, fits: true, allowPartial: false });
  });
  it('agents use the compact (q8) cache, chat keeps full precision when it fits', () => {
    expect(recommendSettings(model(2600), 'agent', 14000).settings.kv).toBe('q8_0');
    expect(recommendSettings(model(2600), 'chat', 14000).settings.kv).toBeUndefined();
  });
  it('chat asks for less context than the agent', () => {
    expect(recommendSettings(model(2600), 'chat', 14000).context).toBe(16384);
  });
  it('a tighter fit uses a smaller context or a compact cache, and still fits', () => {
    const r = recommendSettings(model(11500), "agent", 13500);
    expect(r.fits).toBe(true);
    expect(r.context < 32768 || r.settings.kv === 'q8_0').toBe(true);
  });
  it('a model bigger than the card is allowed to run partly on the CPU, and says so', () => {
    const r = recommendSettings(model(30000), 'agent', 13500);
    expect(r).toMatchObject({ fits: false, allowPartial: true });
    expect(r.why).toContain('processor');
  });
  it('never suggests more context than the model supports', () => {
    expect(recommendSettings(model(2600, { maxContext: 4096 }), 'agent', 14000).context).toBe(4096);
  });
});

describe('thinking and built-in sampling', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gguf-sampling-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  it('keeps a thinking choice and drops anything else', () => {
    expect(normalizeSettings({ thinking: 'off' })).toEqual({ thinking: 'off' });
    expect(normalizeSettings({ thinking: 'loud' as never })).toEqual({});
  });
  it('reads the maker\'s recommended sampling out of the file header', () => {
    const str = (s: string) => { const b = Buffer.from(s); const n = Buffer.alloc(8); n.writeBigUInt64LE(BigInt(b.length)); return Buffer.concat([n, b]); };
    const u32 = (v: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };
    const f32 = (v: number) => { const b = Buffer.alloc(4); b.writeFloatLE(v); return b; };
    const u64 = (v: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };
    const file = path.join(dir, 'x.gguf');
    fs.writeFileSync(file, Buffer.concat([
      Buffer.from('GGUF'), u32(3), u64(0), u64(6),
      str('general.architecture'), u32(8), str('llama'),
      str('general.sampling.temp'), u32(6), f32(1),
      str('general.sampling.top_p'), u32(6), f32(0.95),
      str('general.sampling.top_k'), u32(5), u32(20),
      str('llama.block_count'), u32(4), u32(2),
      str('llama.context_length'), u32(4), u32(4096),
    ]));
    expect(readGgufMeta(file)?.sampling).toEqual({ temp: 1, top_p: 0.95, top_k: 20 });
  });
});

describe('explainLoadFailure', () => {
  it('says what is wrong instead of showing a log', () => {
    expect(explainLoadFailure("gguf_init_from_reader: tensor 'output.weight' has invalid ggml type 143. should be in [0, 67)")).toContain('custom format');
    expect(explainLoadFailure("error loading model architecture: unknown model architecture: 'foo'")).toContain('too new');
    expect(explainLoadFailure('ggml_cuda: cudaMalloc failed: out of memory')).toContain('not enough memory');
    expect(explainLoadFailure('something else entirely')).toBeNull();
  });
});
