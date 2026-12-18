import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkpoint, restoreBetween } from '../../services/agent-checkpoint.js';
import { answerApproval, startRun, undoRunChanges, type AgentRun, type ChatFn, type ChatReply } from '../../services/agent.js';

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-cp-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');

describe('checkpoints', () => {
  it('restores changed files, removes created ones, and leaves files edited since alone', async () => {
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'original');
    fs.writeFileSync(path.join(dir, 'later.txt'), 'original');
    fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored.txt\n');
    const base = (await checkpoint(dir, 'base'))!;
    expect(base).toMatch(/^[0-9a-f]{40}$/);
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'by command');
    fs.writeFileSync(path.join(dir, 'later.txt'), 'by command');
    fs.writeFileSync(path.join(dir, 'new.txt'), 'new');
    fs.writeFileSync(path.join(dir, 'ignored.txt'), 'x');
    const last = (await checkpoint(dir, 'after'))!;
    fs.writeFileSync(path.join(dir, 'later.txt'), 'edited by a person afterwards');
    const r = await restoreBetween(dir, base, last);
    expect(r.restored.sort()).toEqual(['keep.txt', 'new.txt']);
    expect(r.skipped).toEqual(['later.txt']);
    expect(read('keep.txt')).toBe('original');
    expect(fs.existsSync(path.join(dir, 'new.txt'))).toBe(false);
    expect(read('later.txt')).toBe('edited by a person afterwards');
    expect(fs.existsSync(path.join(dir, 'ignored.txt'))).toBe(true); // ignored files are never touched
  });
});

describe('Undo covers run_command', () => {
  const call = (name: string, args: Record<string, unknown>): ChatReply => ({ content: null, toolCalls: [{ name, args }], model: 'fake/model' });
  it('puts back what an approved command changed', async () => {
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'original');
    const cmd = `node -e "const f=require('fs');f.writeFileSync('keep.txt','changed');f.writeFileSync('made.txt','m')"`;
    const replies: ChatReply[] = [call('run_command', { command: cmd }), { content: 'done', toolCalls: [], model: 'fake/model' }];
    let i = 0;
    const chat: ChatFn = async () => replies[i++]!;
    const run: AgentRun = startRun({ task: 't', folder: dir }, chat);
    for (let n = 0; n < 600 && run.status !== 'done'; n++) {
      const p = run.steps.find(s => s.status === 'pending');
      if (p) answerApproval(run.id, p.id, true);
      await new Promise(r => setTimeout(r, 10));
    }
    expect(run.status).toBe('done');
    expect(read('keep.txt')).toBe('changed');
    const undone = await undoRunChanges(run.id);
    expect(undone.restored.sort()).toEqual(['keep.txt', 'made.txt']);
    expect(read('keep.txt')).toBe('original');
    expect(fs.existsSync(path.join(dir, 'made.txt'))).toBe(false);
  });
});
