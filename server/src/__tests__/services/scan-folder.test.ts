import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initDb } from '../../db/index.js';
import { modelFolders, scanFolder } from '../../services/engine.js';

// The smallest file the scanner accepts as a chat model: a GGUF header naming an architecture and a layer count.
function gguf(file: string): void {
  const str = (s: string) => { const b = Buffer.from(s); const n = Buffer.alloc(8); n.writeBigUInt64LE(BigInt(b.length)); return Buffer.concat([n, b]); };
  const u32 = (v: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };
  const u64 = (v: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([
    Buffer.from('GGUF'), u32(3), u64(0), u64(3),
    str('general.architecture'), u32(8), str('llama'),
    str('llama.block_count'), u32(4), u32(2),
    str('llama.context_length'), u32(4), u32(4096),
  ]));
}

describe('scanFolder', () => {
  let root: string;
  beforeEach(() => {
    initDb(':memory:');
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'scan-folder-')));
    process.env.LOCALHUB_DATA_DIR = path.join(root, 'data');
  });
  afterEach(() => { delete process.env.LOCALHUB_DATA_DIR; fs.rmSync(root, { recursive: true, force: true }); });
  const env = {} as NodeJS.ProcessEnv;

  it('finds models in a Hugging Face style cache and remembers the cache folder, not the big parent', () => {
    gguf(path.join(root, 'anywhere', 'hub', 'models--a--b', 'snapshots', '1', 'alpha-7b.gguf'));
    expect(scanFolder(path.join(root, 'anywhere')).found.map(m => m.name)).toEqual(['alpha-7b']);
    expect(modelFolders(env)).toContain(path.join(root, 'anywhere', 'hub'));
    expect(modelFolders(env)).not.toContain(path.join(root, 'anywhere'));
  });
  it('finds a loose file in an ordinary folder, and keeps folders from earlier scans', () => {
    gguf(path.join(root, 'one', 'beta.gguf'));
    gguf(path.join(root, 'two', 'deeper', 'gamma.gguf'));
    scanFolder(path.join(root, 'one'));
    scanFolder(path.join(root, 'two'));
    expect(modelFolders(env)).toEqual(expect.arrayContaining([path.join(root, 'one'), path.join(root, 'two', 'deeper')]));
  });
  it('scanning twice does not add the folder twice', () => {
    gguf(path.join(root, 'one', 'beta.gguf'));
    scanFolder(path.join(root, 'one'));
    scanFolder(path.join(root, 'one'));
    expect(modelFolders(env).filter(d => d === path.join(root, 'one'))).toHaveLength(1);
  });
  it('a folder with no models finds nothing and saves nothing', () => {
    fs.mkdirSync(path.join(root, 'photos'));
    expect(scanFolder(path.join(root, 'photos')).found).toEqual([]);
    expect(modelFolders(env)).not.toContain(path.join(root, 'photos'));
  });
  it('a missing folder and a whole drive are refused in plain words', () => {
    expect(() => scanFolder(path.join(root, 'nope'))).toThrow('folder not found');
    expect(() => scanFolder(path.parse(root).root)).toThrow('whole drive');
  });
});
