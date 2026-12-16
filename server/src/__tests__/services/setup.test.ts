import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-setup-'));
vi.hoisted(() => {
  process.env.LOCALHUB_ENGINE_PORT = '31492';
  process.env.LOCALHUB_ENGINE_TAG = 'btest';
  process.env.LOCALHUB_ENGINE_VARIANT = 'cpu';
});

import { getDb, initDb } from '../../db/index.js';
import { chooseVariant, engineDir, installEngine, installState, installedEngine } from '../../services/engine-install.js';
import { findEngine, modelFolders, scanModels, testChat, unloadModel } from '../../services/engine.js';
import { downloadModel, downloadState, modelPath, RECOMMENDED, rate } from '../../services/model-setup.js';

const win = process.platform === 'win32';
const files = new Map<string, Buffer>();
let server: http.Server; let base = '';
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const until = async (ok: () => boolean, ms = 20_000) => { for (let t = 0; t < ms && !ok(); t += 100) await new Promise(r => setTimeout(r, 100)); };

function gguf(): Buffer {
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const str = (s: string) => Buffer.concat([u64(s.length), Buffer.from(s)]);
  const kv = [Buffer.concat([str('general.architecture'), u32(8), str('llama')]), Buffer.concat([str('llama.context_length'), u32(4), u32(32768)]), Buffer.concat([str('llama.block_count'), u32(4), u32(8)])];
  return Buffer.concat([Buffer.from('GGUF'), u32(3), u64(0), u64(kv.length), ...kv]);
}

beforeAll(async () => {
  process.env.LOCALHUB_DATA_DIR = root;
  process.env.LOCALHUB_VRAM_FREE_MIB = '24000';
  process.env.ENCRYPTION_KEY = '0'.repeat(64);
  const model = gguf();
  files.set('/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf', model);
  if (win) { // a zip holding a program that answers --version: the real tar.exe stands in for llama-server
    const stage = path.join(root, 'stage'); fs.mkdirSync(stage);
    fs.copyFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), path.join(stage, 'llama-server.exe'));
    execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-cf', path.join(root, 'engine.zip'), '-C', stage, 'llama-server.exe']);
    files.set('/dl/llama-btest-bin-win-cpu-x64.zip', fs.readFileSync(path.join(root, 'engine.zip')));
  }
  server = http.createServer((req, res) => {
    const url = req.url ?? '';
    if (url === '/releases/tags/btest') {
      const zip = files.get('/dl/llama-btest-bin-win-cpu-x64.zip');
      return res.end(JSON.stringify({ assets: zip ? [{ name: 'llama-btest-bin-win-cpu-x64.zip', size: zip.length, digest: `sha256:${process.env.BAD_DIGEST ? '0'.repeat(64) : sha(zip)}`, browser_download_url: `${base}/dl/llama-btest-bin-win-cpu-x64.zip` }] : [] }));
    }
    if (url === '/api/models/unsloth/Qwen3.5-2B-GGUF/tree/main') {
      return res.end(JSON.stringify([{ path: 'Qwen3.5-2B-Q4_K_M.gguf', size: model.length, lfs: { oid: sha(model) } }]));
    }
    const f = files.get(url);
    if (!f) { res.statusCode = 404; return res.end(); }
    res.setHeader('content-length', f.length); res.end(f);
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  process.env.LOCALHUB_RELEASE_API = `${base}/releases/tags`;
  process.env.LOCALHUB_HF_BASE = base;
  initDb(':memory:');
});
afterAll(async () => { await unloadModel(getDb()); server.close(); fs.rmSync(root, { recursive: true, force: true }); });

describe('which engine build', () => {
  it('chooses by driver and card', () => {
    expect(chooseVariant(621.4, true)).toBe('cuda-13.5');
    expect(chooseVariant(560, true)).toBe('cuda-12.4');
    expect(chooseVariant(400, true)).toBe('vulkan');
    expect(chooseVariant(null, false)).toBe('vulkan');
  });
});

describe.skipIf(!win)('engine install', () => {
  it('rejects a download whose checksum does not match the published one', async () => {
    process.env.BAD_DIGEST = '1';
    await installEngine();
    await until(() => installState().status === 'error' || installState().status === 'done');
    delete process.env.BAD_DIGEST;
    expect(installState()).toMatchObject({ status: 'error' });
    expect(installState().error).toContain('checksum');
    expect(installedEngine()).toBeNull();
  });

  it('downloads, unpacks, starts it once, and makes it the engine', async () => {
    await installEngine();
    await until(() => installState().status === 'done' || installState().status === 'error');
    expect(installState().error).toBeUndefined();
    expect(installState().status).toBe('done');
    expect(installedEngine()).toContain(engineDir());
    expect(findEngine()).toBe(installedEngine());
  });
});

describe('starter model', () => {
  it('rates what fits this card and marks one as the pick', () => {
    const r = rate(RECOMMENDED, { name: 'x', totalMiB: 16384, freeMiB: 12000 });
    expect(r.filter(m => m.recommended)).toHaveLength(1);
    expect(r.find(m => m.recommended)!.id).toBe('gpt-oss-20b');
    const small = rate(RECOMMENDED, { name: 'x', totalMiB: 4096, freeMiB: 3000 });
    expect(small.filter(m => m.fits).map(m => m.id)).toEqual(['qwen3.5-2b']);
    expect(small.find(m => m.recommended)!.id).toBe('qwen3.5-2b');
  });

  it('downloads a model into the hub folder, where the scanner finds it', async () => {
    const m = RECOMMENDED[0]!;
    downloadModel(m);
    await until(() => downloadState(m.id)?.status !== 'downloading');
    expect(downloadState(m.id)).toMatchObject({ status: 'done' });
    expect(fs.existsSync(modelPath(m))).toBe(true);
    expect(modelFolders()).toContain(path.join(root, 'models'));
    expect(scanModels(modelFolders()).map(x => x.name)).toContain('Qwen3.5-2B-Q4_K_M');
  });

  it('answers a test question through the engine', async () => {
    process.env.LOCALHUB_ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/fake-llama-server.mjs');
    const out = await testChat(getDb(), 'qwen3.5-2b-q4_k_m');
    expect(out).toMatchObject({ ok: true, answer: 'hello from the engine' });
    delete process.env.LOCALHUB_ENGINE;
  });
});
