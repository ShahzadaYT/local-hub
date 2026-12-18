import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectCheck, readCheckResult } from '../../services/agent-checks.js';
import { answerApproval, startRun, type AgentRun, type ChatFn, type ChatReply } from '../../services/agent.js';

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-checks-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
const pkg = (scripts: Record<string, string>) => fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts }));

describe('detectCheck', () => {
  it('chains the real npm scripts and ignores the default placeholder', () => {
    pkg({ test: 'echo "Error: no test specified" && exit 1', lint: 'eslint .' });
    expect(detectCheck(dir)).toBe('npm run lint --silent');
    pkg({ test: 'vitest run', typecheck: 'tsc --noEmit', lint: 'eslint .' });
    expect(detectCheck(dir)).toBe('npm test --silent && npm run typecheck --silent && npm run lint --silent');
  });
  it('knows other ecosystems, and returns null for a plain folder', () => {
    expect(detectCheck(dir)).toBeNull();
    fs.writeFileSync(path.join(dir, 'Cargo.toml'), '');
    expect(detectCheck(dir)).toBe('cargo test --quiet');
  });
});

describe('readCheckResult', () => {
  it('passes on exit 0 and keeps only the failing lines otherwise', () => {
    expect(readCheckResult('exit code 0\nall good')).toEqual({ ok: true, failing: '' });
    const r = readCheckResult(`exit code 1\n${'noise\n'.repeat(50)}AssertionError: expected 2 to be 3\nmore`);
    expect(r.ok).toBe(false);
    expect(r.failing).toContain('AssertionError: expected 2 to be 3');
    expect(r.failing).not.toContain('noise\nnoise\nnoise\nnoise');
  });
});

describe('checks before the final answer', () => {
  const call = (name: string, args: Record<string, unknown>): ChatReply => ({ content: null, toolCalls: [{ name, args }], model: 'fake/model' });
  const say = (content: string): ChatReply => ({ content, toolCalls: [], model: 'fake/model' });
  async function drive(run: AgentRun) {
    for (let i = 0; i < 600 && run.status !== 'done' && run.status !== 'error' && run.status !== 'limit'; i++) {
      const pending = run.steps.find(s => s.status === 'pending');
      if (pending) answerApproval(run.id, pending.id, true);
      await new Promise(r => setTimeout(r, 10));
    }
  }
  it('runs the project checks once after edits, sends failures back, and finishes when they pass', async () => {
    pkg({ test: `node -e "process.exit(require('fs').existsSync('ok.txt')?0:1)"` });
    const seen: string[] = [];
    const replies = [call('write_file', { path: 'a.txt', content: 'x' }), say('done'), call('write_file', { path: 'ok.txt', content: 'y' }), say('really done')];
    let i = 0;
    const chat: ChatFn = async messages => { seen.push(String(messages.at(-1)!.content)); return replies[i++]!; };
    const run = startRun({ task: 't', folder: dir }, chat);
    await drive(run);
    expect(run.status).toBe('done');
    const checks = run.steps.filter(s => s.tool === 'run_command');
    expect(checks).toHaveLength(2);
    expect(checks[0]!.result).toMatch(/^exit code 1/);
    expect(checks[1]!.result).toMatch(/^exit code 0/);
    expect(checks[1]!.needsApproval).toBe(false); // asked once per run
    expect(seen.some(m => m.includes("project's checks"))).toBe(true);
  });
  it('skips the checks, and still finishes, when the person declines', async () => {
    pkg({ test: 'exit 1' });
    const replies = [call('write_file', { path: 'a.txt', content: 'x' }), say('done')];
    let i = 0;
    const run = startRun({ task: 't', folder: dir }, async () => replies[i++]!);
    for (let n = 0; n < 600 && run.status !== 'done'; n++) {
      const p = run.steps.find(s => s.status === 'pending');
      if (p) answerApproval(run.id, p.id, p.tool === 'write_file');
      await new Promise(r => setTimeout(r, 10));
    }
    expect(run.status).toBe('done');
    expect(run.steps.find(s => s.tool === 'run_command')!.status).toBe('denied');
  });
});
