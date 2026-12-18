import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyEdit, EditError } from '../../services/agent-files.js';

let dir: string, f: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edit-')); f = path.join(dir, 'a.ts'); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('applyEdit whitespace tolerance', () => {
  it('matches a unique block despite wrong indentation and keeps the file indentation', () => {
    fs.writeFileSync(f, 'function a() {\n    const x = 1;\n    return x;\n}\n');
    const out = applyEdit(f, 'const x = 1;\nreturn x;', 'const x = 2;\n    return x;');
    expect(out).toBe('function a() {\n    const x = 2;\n    return x;\n}\n');
  });
  it('refuses an ambiguous loose match', () => {
    fs.writeFileSync(f, '  a();\n    a();\n');
    expect(() => applyEdit(f, 'a();', 'b();')).toThrow(/more than once/);
  });
  it('shows the closest lines with numbers when nothing matches', () => {
    fs.writeFileSync(f, 'one\nconst total = compute(items);\nthree\n');
    try { applyEdit(f, 'const totals = compute(item, 2);', 'x'); expect.unreachable(); }
    catch (e) { expect(e).toBeInstanceOf(EditError); expect((e as Error).message).toMatch(/Closest lines[\s\S]*2\tconst total = compute\(items\);/); }
  });
});
