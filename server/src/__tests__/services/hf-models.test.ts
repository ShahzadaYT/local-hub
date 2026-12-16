import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-hf-'));
vi.hoisted(() => { process.env.LOCALHUB_ENGINE_PORT = '31487'; });

import { downloadSet, groupVariants, listVariants, localName, parseRepo, searchModels, setDownloadState, variantDir, verifiedManifest } from '../../services/hf-models.js';

const GiB = 2 ** 30;
const f = (p: string, size: number) => ({ type: 'file', path: p, size, lfs: { oid: crypto.createHash('sha256').update(p).digest('hex'), size } });
const gpu16 = { name: 'x', totalMiB: 16384, freeMiB: 14000 };

describe('parseRepo', () => {
  it('takes a name or a link', () => {
    expect(parseRepo('unsloth/Qwen3.5-9B-GGUF')).toBe('unsloth/Qwen3.5-9B-GGUF');
    expect(parseRepo('https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/blob/main/x.gguf?download=true')).toBe('unsloth/Qwen3.5-9B-GGUF');
    expect(parseRepo('just words')).toBeNull();
  });
});

describe('groupVariants', () => {
  it('lists single files and shard sets once, with the projector as an option and companions left out', () => {
    const v = groupVariants([
      f('Model-Q4_K_M.gguf', 5 * GiB), f('Model-Q8_0.gguf', 9 * GiB),
      f('UD-Q6_K/Model-UD-Q6_K-00001-of-00002.gguf', 8 * GiB), f('UD-Q6_K/Model-UD-Q6_K-00002-of-00002.gguf', 4 * GiB),
      f('mmproj-F16.gguf', 0.9 * GiB), f('mmproj-BF16.gguf', 0.9 * GiB), f('mtp-Model-Q4_K.gguf', GiB), f('imatrix_unsloth.gguf', GiB),
      { type: 'directory', path: 'UD-Q6_K' }, f('README.md', 100),
    ], gpu16, 32768);
    expect(v.map(x => x.id)).toEqual(['Model-Q4_K_M', 'Model-Q8_0', 'UD-Q6_K/Model-UD-Q6_K']);
    expect(v[2]!.files).toHaveLength(2);
    expect(v[2]!.totalBytes).toBe(12 * GiB);
    expect(v[0]!.projector?.path).toBe('mmproj-F16.gguf');
    expect(v.every(x => !x.files.some(file => /mmproj|mtp|imatrix/i.test(file.path)))).toBe(true);
  });

  it('adds the n-gram table (smallest) to a model that ships without its last shard, and rates fit', () => {
    const v = groupVariants([
      f('Q4-GSQ-IQ3_XXS-00001-of-00002.gguf', 14.5 * GiB),
      f('ngram/Q4-ngram-BF16.gguf', 38 * GiB), f('ngram/Q4-ngram-Q8_0.gguf', 20 * GiB),
    ], gpu16, 32768);
    expect(v).toHaveLength(1);
    expect(v[0]!.files.map(x => x.path)).toEqual(['Q4-GSQ-IQ3_XXS-00001-of-00002.gguf', 'ngram/Q4-ngram-Q8_0.gguf']);
    expect(localName(v[0]!.files[1]!)).toBe('ngram/Q4-ngram-Q8_0.gguf');
    expect(v[0]!.fit).toBe('partial'); // 14.5 GB of weights do not fit 16 GB with room for the cache
    expect(groupVariants([f('Q4-GSQ-IQ3_XXS-00001-of-00002.gguf', 14.5 * GiB)], gpu16, 32768)).toEqual([]); // incomplete upload
  });

  it('rates a small model as fitting the GPU and an enormous one as too big', () => {
    const v = groupVariants([f('Small-Q4.gguf', 2 * GiB), f('Huge-Q8.gguf', 200 * GiB)], gpu16, 32768);
    expect(Object.fromEntries(v.map(x => [x.id, x.fit]))).toEqual({ 'Small-Q4': 'gpu', 'Huge-Q8': 'no' });
  });
});

// ── against a fake Hugging Face ─────────────────────────────────────────────
const bodies = new Map<string, Buffer>();
let server: http.Server;
beforeAll(async () => {
  process.env.LOCALHUB_DATA_DIR = root;
  const shard1 = crypto.randomBytes(50_000), table = crypto.randomBytes(20_000); // the last shard is replaced by the table
  bodies.set('/o/r/resolve/main/UD-Q4/M-UD-Q4-00001-of-00002.gguf', shard1);
  bodies.set('/o/r/resolve/main/ngram/M-ngram-Q8.gguf', table);
  const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
  const entry = (p: string, b: Buffer) => ({ type: 'file', path: p, size: b.length, lfs: { oid: sha(b), size: b.length } });
  server = http.createServer((req, res) => {
    const url = req.url ?? '';
    if (url.startsWith('/api/models/o/r/tree/main')) {
      return res.end(JSON.stringify([entry('UD-Q4/M-UD-Q4-00001-of-00002.gguf', shard1), entry('ngram/M-ngram-Q8.gguf', table)]));
    }
    if (url.startsWith('/api/models?search=')) return res.end(JSON.stringify([{ id: 'o/r', downloads: 10, likes: 2 }]));
    if (url.startsWith('/api/models/o/missing')) { res.statusCode = 404; return res.end(); }
    const b = bodies.get(url);
    if (!b) { res.statusCode = 404; return res.end(); }
    res.setHeader('content-length', b.length); res.end(b);
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  process.env.LOCALHUB_HF_BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => { server.close(); fs.rmSync(root, { recursive: true, force: true }); });
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 100)); };

describe('Hugging Face set download', () => {
  it('searches, lists variants, and reports a missing repo', async () => {
    expect((await searchModels('qwen'))[0]).toMatchObject({ repo: 'o/r', downloads: 10 });
    const v = await listVariants('o/r', gpu16);
    expect(v.map(x => x.id)).toEqual(['UD-Q4/M-UD-Q4']);
    await expect(listVariants('o/missing', gpu16)).rejects.toThrow('not found');
  });

  it('downloads every file of a set into one folder, checks each, and writes a manifest that proves it complete', async () => {
    const [v] = await listVariants('o/r', gpu16);
    downloadSet('o/r|x', 'o/r', v!.id, v!.files);
    await until(() => setDownloadState('o/r|x')?.status !== 'downloading');
    expect(setDownloadState('o/r|x')).toMatchObject({ status: 'done', bytes: 70_000 });
    const dir = variantDir('o/r', v!.id);
    expect(fs.readdirSync(dir).sort()).toEqual(['.localhub.json', 'M-UD-Q4-00001-of-00002.gguf', 'ngram']);
    expect(verifiedManifest(dir)).toMatchObject({ repo: 'o/r' });
    fs.rmSync(path.join(dir, 'ngram', 'M-ngram-Q8.gguf'));
    expect(verifiedManifest(dir)).toBeNull(); // a file went missing: no longer verified
  });

  it('reports a file that fails its checksum', async () => {
    const [v] = await listVariants('o/r', gpu16);
    bodies.set('/o/r/resolve/main/ngram/M-ngram-Q8.gguf', crypto.randomBytes(20_000)); // same size, other bytes
    fs.rmSync(variantDir('o/r', v!.id), { recursive: true, force: true });
    downloadSet('o/r|bad', 'o/r', v!.id, v!.files);
    await until(() => setDownloadState('o/r|bad')?.status !== 'downloading');
    expect(setDownloadState('o/r|bad')).toMatchObject({ status: 'error' });
    expect(setDownloadState('o/r|bad')!.error).toContain('checksum');
    expect(fs.existsSync(path.join(variantDir('o/r', v!.id), '.localhub.json'))).toBe(false);
  });
});
