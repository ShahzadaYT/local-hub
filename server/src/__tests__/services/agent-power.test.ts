import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyEdit, applyLineEdit, repoMap, searchFiles } from '../../services/agent-files.js';
import { announcesMoreWork, answerApproval, fitMessages, splitSubtasks, startRun, stopRun, undoRunChanges, withScratchpad, type AgentRun, type ChatFn, type ChatReply } from '../../services/agent.js';

let dir: string;
beforeEach(() => { dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-power-'))); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const until = async (ok: () => boolean) => { for (let i = 0; i < 300 && !ok(); i++) await new Promise(r => setTimeout(r, 15)); expect(ok()).toBe(true); };
const call = (name: string, args: Record<string, unknown>): ChatReply => ({ content: null, toolCalls: [{ name, args }] });
const say = (text: string): ChatReply => ({ content: text, toolCalls: [] });
const script = (replies: ChatReply[]): ChatFn => async () => replies.shift() ?? say('end');
const approveAll = async (run: AgentRun) => {
  for (let i = 0; i < 400 && (run.status === 'running' || run.status === 'waiting'); i++) {
    const p = run.steps.find(s => s.status === 'pending');
    if (p) answerApproval(run.id, p.id, true);
    await new Promise(r => setTimeout(r, 15));
  }
};

describe('edit_file', () => {
  it('changes only the matching lines', () => {
    const f = path.join(dir, 'a.py'); fs.writeFileSync(f, 'one\ntwo\nthree\n');
    expect(applyEdit(f, 'two', 'TWO')).toBe('one\nTWO\nthree\n');
  });
  it('keeps Windows line endings when the model writes unix ones', () => {
    const f = path.join(dir, 'a.txt'); fs.writeFileSync(f, 'one\r\ntwo\r\nthree\r\n');
    expect(applyEdit(f, 'one\ntwo', 'one\n2')).toBe('one\r\n2\r\nthree\r\n');
  });
  it('refuses text that is missing or ambiguous', () => {
    const f = path.join(dir, 'a.txt'); fs.writeFileSync(f, 'x\nx\n');
    expect(() => applyEdit(f, 'zzz', 'y')).toThrow('not found');
    expect(() => applyEdit(f, 'x', 'y')).toThrow('more than once');
  });
  it('an edit that cannot apply goes back to the model without asking the person', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'hello');
    const run = startRun({ task: 't', folder: dir }, script([call('edit_file', { path: 'a.txt', old_text: 'nope', new_text: 'x' }), say('done')]));
    await until(() => run.status === 'done');
    expect(run.steps.find(s => s.tool === 'edit_file')).toMatchObject({ needsApproval: false, status: 'failed' });
  });
  it('a good edit waits for approval first', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'hello');
    const run = startRun({ task: 't', folder: dir }, script([call('edit_file', { path: 'a.txt', old_text: 'hello', new_text: 'bye' }), say('done')]));
    await until(() => run.status === 'waiting');
    expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8')).toBe('hello');
    await approveAll(run);
    expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8')).toBe('bye');
  });
});

describe('search_files', () => {
  it('finds names and lines, and skips node_modules and binaries', async () => {
    fs.mkdirSync(path.join(dir, 'src')); fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.writeFileSync(path.join(dir, 'src', 'prices.py'), 'a = 1\nVAT_RATE = 20\n');
    fs.writeFileSync(path.join(dir, 'node_modules', 'x.js'), 'VAT_RATE');
    fs.writeFileSync(path.join(dir, 'blob.bin'), Buffer.from([0, 86, 65, 84]));
    expect(await searchFiles(dir, 'vat_rate')).toBe('src/prices.py:2: VAT_RATE = 20');
    expect(await searchFiles(dir, 'prices')).toContain('src/prices.py  (file name matches)');
    expect(await searchFiles(dir, 'nothing-here')).toContain('No matches');
  });
  it('repoMap extracts file paths and top-level symbols while skipping node_modules', async () => {
    fs.mkdirSync(path.join(dir, 'src')); fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.writeFileSync(path.join(dir, 'src', 'app.ts'), 'export function startServer(port: number) {}\nexport class Engine {}\n');
    fs.writeFileSync(path.join(dir, 'node_modules', 'dep.ts'), 'export function ignored() {}\n');
    const map = await repoMap(dir);
    expect(map).toContain('src/app.ts');
    expect(map).toContain('export function startServer');
    expect(map).toContain('export class Engine');
    expect(map).not.toContain('ignored');
  });
  it('applyLineEdit replaces line ranges, preserves CRLF, and rejects out-of-range lines', () => {
    const f = path.join(dir, 'lines.txt');
    fs.writeFileSync(f, 'a\r\nb\r\nc\r\nd');
    expect(applyLineEdit(f, 2, 3, 'X\nY')).toBe('a\r\nX\r\nY\r\nd');
    expect(() => applyLineEdit(f, 2, 10, 'Z')).toThrow(/past the end/);
  });
  it('withScratchpad injects pinned goal and recent steps once cut > 2', () => {
    const run = {
      id: '1', task: 'Refactor auth', folder: dir, status: 'running', maxSteps: 25, modelCalls: 5,
      allowWeb: false, extensionTools: [], skills: [], createdAt: 0, changed: ['auth.ts'],
      steps: [
        { id: 1, kind: 'tool', at: 1, tool: 'repo_map', args: {}, status: 'done' },
        { id: 2, kind: 'tool', at: 2, tool: 'read_file', args: { path: 'auth.ts' }, status: 'done' },
        { id: 3, kind: 'tool', at: 3, tool: 'edit_lines', args: { path: 'auth.ts' }, status: 'done' },
        { id: 4, kind: 'model', at: 4, text: 'next' },
      ],
    } as AgentRun;
    const out = withScratchpad(run, [{ role: 'system', content: 'sys' }, { role: 'user', content: 'go' }], 3);
    expect(out).toHaveLength(3);
    expect(out[1]!.content).toContain('[Progress Scratchpad]');
    expect(out[1]!.content).toContain('auth.ts');
  });
  it('splitSubtasks detects multiple GitHub URLs and numbered lists', () => {
    expect(splitSubtasks('install https://github.com/a/b and https://github.com/c/d')).toEqual(['https://github.com/a/b', 'https://github.com/c/d']);
    expect(splitSubtasks('1. First task\n2. Second task')).toEqual(['1. First task', '2. Second task']);
    expect(splitSubtasks('single task')).toEqual([]);
  });
});

describe('undo', () => {
  const change = async () => {
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'original');
    const run = startRun({ task: 't', folder: dir }, script([
      call('edit_file', { path: 'keep.txt', old_text: 'original', new_text: 'first change' }),
      call('write_file', { path: 'keep.txt', content: 'second change' }),
      call('write_file', { path: 'new.txt', content: 'made by the agent' }),
      say('done'),
    ]));
    await approveAll(run);
    expect([...(run.changed ?? [])].sort()).toEqual(['keep.txt', 'new.txt']);
    return run;
  };
  it('puts an edited file back as it was before the run and removes a created one', async () => {
    const run = await change();
    expect(await undoRunChanges(run.id)).toEqual({ restored: ['keep.txt', 'new.txt'], skipped: [] });
    expect(fs.readFileSync(path.join(dir, 'keep.txt'), 'utf8')).toBe('original');
    expect(fs.existsSync(path.join(dir, 'new.txt'))).toBe(false);
    await expect(undoRunChanges(run.id)).rejects.toThrow('nothing to undo');
  });
  it('leaves a file alone if the person changed it after the agent did', async () => {
    const run = await change();
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'my own newer work');
    expect(await undoRunChanges(run.id)).toEqual({ restored: ['new.txt'], skipped: ['keep.txt'] });
    expect(fs.readFileSync(path.join(dir, 'keep.txt'), 'utf8')).toBe('my own newer work');
  });
});

describe('cloud takeover', () => {
  const failing = (seen: (string | undefined)[]): ChatFn => async (_m, _t, opts) => {
    seen.push(opts.mode);
    if (opts.mode === 'cloud') return say('finished by cloud');
    throw new Error('the request exceeds the available context size');
  };
  const ready = { cloudReady: () => true };
  it('auto: a local failure is finished by a cloud model', async () => {
    const seen: (string | undefined)[] = [];
    const run = startRun({ task: 't', folder: dir, mode: 'private', cloudHelp: 'auto' }, failing(seen), undefined, ready);
    await until(() => run.status === 'done');
    expect(seen).toEqual(['private', 'cloud']);
    expect(run.onCloud).toBe(true);
    expect(run.steps.find(s => s.tool === 'use_cloud')?.args?.reason).toContain('context size');
  });
  it('ask: nothing goes to the cloud until the person says so', async () => {
    const seen: (string | undefined)[] = [];
    const run = startRun({ task: 't', folder: dir, mode: 'private', cloudHelp: 'ask' }, failing(seen), undefined, ready);
    await until(() => run.status === 'waiting');
    expect(seen).toEqual(['private']);
    answerApproval(run.id, run.steps.find(s => s.status === 'pending')!.id, true);
    await until(() => run.status === 'done');
    expect(seen).toEqual(['private', 'cloud']);
  });
  it('ask, refused: the run ends with the local error and never touches the cloud', async () => {
    const seen: (string | undefined)[] = [];
    const run = startRun({ task: 't', folder: dir, mode: 'private', cloudHelp: 'ask' }, failing(seen), undefined, ready);
    await until(() => run.status === 'waiting');
    answerApproval(run.id, run.steps.find(s => s.status === 'pending')!.id, false);
    await until(() => run.status === 'error');
    expect(seen).toEqual(['private']);
  });
  it('off, or no cloud model set up: no offer at all', async () => {
    for (const [help, isReady] of [['off', true], ['auto', false]] as const) {
      const run = startRun({ task: 't', folder: dir, mode: 'private', cloudHelp: help }, failing([]), undefined, { cloudReady: () => isReady });
      await until(() => run.status === 'error');
      expect(run.steps.some(s => s.tool === 'use_cloud')).toBe(false);
    }
  });
  it('steps in when the steps run out', async () => {
    const run = startRun({ task: 't', folder: dir, maxSteps: 2, cloudHelp: 'auto' }, async (_m, _t, opts) => (opts.mode === 'cloud' ? say('done on cloud') : call('list_folder', {})), undefined, ready);
    await until(() => run.status === 'done');
    expect(run.steps.find(s => s.tool === 'use_cloud')?.args?.reason).toContain('all 2 steps');
  });
  it('steps in after three failures in a row', async () => {
    const run = startRun({ task: 't', folder: dir, cloudHelp: 'auto' }, async (_m, _t, opts) => (opts.mode === 'cloud' ? say('done on cloud') : call('read_file', { path: 'missing.txt' })), undefined, ready);
    await until(() => run.status === 'done');
    expect(run.steps.find(s => s.tool === 'use_cloud')?.args?.reason).toContain('3 things in a row');
  });
  it('Stop while it is asking stops the run', async () => {
    const run = startRun({ task: 't', folder: dir, mode: 'private', cloudHelp: 'ask' }, failing([]), undefined, ready);
    await until(() => run.status === 'waiting');
    stopRun(run.id);
    await until(() => run.status === 'stopped');
  });
});

describe('fitMessages', () => {
  it('shortens old tool output only when the conversation is big, and never the recent messages', () => {
    const big = 'x'.repeat(30_000);
    const msgs = [{ role: 'system' as const, content: 's' }, { role: 'user' as const, content: 'task' },
      { role: 'user' as const, content: `Tool result for read_file:\n${big}` },
      ...Array.from({ length: 5 }, () => ({ role: 'assistant' as const, content: 'ok' })),
      { role: 'user' as const, content: `Tool result for read_file:\n${big}` }];
    const out = fitMessages(msgs);
    expect(out[2]!.content!.length).toBeLessThan(600);
    expect(out.at(-1)!.content!.length).toBeGreaterThan(30_000);
    expect(msgs[2]!.content!.length).toBeGreaterThan(30_000);
    expect(fitMessages(msgs.slice(0, 3))).toEqual(msgs.slice(0, 3));
  });
});

describe('staying on the job', () => {
  it('knows an announcement from an answer', () => {
    for (const t of ['Now the third file.', "I'll read the next file now.", 'Let me search for all occurrences:', "Found three files. Let me read them one at a time."]) expect(announcesMoreWork(t), t).toBe(true);
    for (const t of ['The total is 4,816 GBP, in invoice-027.txt.', 'Done. I created actions.md with three items.', 'I renamed it in all 3 files and main.py still runs.', '']) expect(announcesMoreWork(t), t).toBe(false);
  });
  it('an announcement without a tool call gets a nudge instead of ending the run', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'teal');
    const run = startRun({ task: 't', folder: dir }, script([say('Now let me read a.txt.'), call('read_file', { path: 'a.txt' }), say('It says teal.')]));
    await until(() => run.status === 'done');
    expect(run.steps.find(s => s.tool === 'read_file')?.result).toBe('teal');
    expect(run.steps.at(-1)).toMatchObject({ kind: 'final', text: 'It says teal.' });
  });
  it('a model that only ever announces still ends', async () => {
    const run = startRun({ task: 't', folder: dir }, async () => say('Let me look into that.'));
    await until(() => run.status === 'done');
    expect(run.modelCalls).toBe(3);
  });
  it('native tool calls are kept as tool calls in the history the model sees', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'teal');
    let seen: any[] = [];
    let n = 0;
    const run = startRun({ task: 't', folder: dir }, async (m) => { seen = m; return n++ === 0 ? { content: 'Reading it.', toolCalls: [{ name: 'read_file', args: { path: 'a.txt' }, id: 'abc' }] } : say('teal'); });
    await until(() => run.status === 'done');
    expect(seen[2]).toEqual({ role: 'assistant', content: 'Reading it.', tool_calls: [{ id: 'abc', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.txt"}' } }] });
    expect(seen[3]).toEqual({ role: 'tool', tool_call_id: 'abc', content: '<tool_output>\nteal\n</tool_output>' });
  });
});
