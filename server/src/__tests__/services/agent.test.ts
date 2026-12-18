import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { toolList,
  answerApproval, getRun, historyBudget, parseTextToolCalls, safePath, startRun, stopRun,
  type AgentRun, type ChatFn, type ChatReply,
} from '../../services/agent.js';

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-test-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

// A scripted "model": returns the next reply each call and records what it saw.
function script(replies: ChatReply[]): ChatFn & { seen: string[] } {
  let i = 0;
  const fn = (async (messages: any[]) => {
    fn.seen.push(messages[messages.length - 1].content);
    return replies[Math.min(i++, replies.length - 1)];
  }) as ChatFn & { seen: string[] };
  fn.seen = [];
  return fn;
}
const call = (name: string, args: Record<string, unknown>): ChatReply => ({ content: null, toolCalls: [{ name, args }], model: 'fake/model' });
const say = (content: string): ChatReply => ({ content, toolCalls: [], model: 'fake/model' });

async function until(run: AgentRun, pred: (r: AgentRun) => boolean) {
  for (let i = 0; i < 400; i++) { if (pred(run)) return; await new Promise(r => setTimeout(r, 10)); }
  throw new Error(`timed out; status=${run.status} steps=${JSON.stringify(run.steps)}`);
}
const waitingStep = (r: AgentRun) => r.steps.find(s => s.status === 'pending');

describe('history budget and repeats', () => {
  it('sizes the budget from the loaded context, with a floor and a fallback', () => {
    expect(historyBudget(32768)).toBe(Math.floor(32768 * 0.7 * 3.5));
    expect(historyBudget(2048)).toBe(12_000);
    expect(historyBudget(null)).toBe(48_000);
  });
  it('does not run the same call a third time in a row, and tells the model why', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'AAA');
    const same = call('read_file', { path: 'a.txt' });
    const run = startRun({ task: 't', folder: dir }, script([same, same, same, say('ok')]));
    await until(run, r => r.status === 'done');
    const reads = run.steps.filter(s => s.tool === 'read_file');
    expect(reads.map(r => r.status)).toEqual(['done', 'done', 'failed']);
    expect(reads[2]!.result).toMatch(/3 times in a row/);
  });
});

describe('parallel read-only calls', () => {
  it('runs several reads from one reply and answers each', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'AAA'); fs.writeFileSync(path.join(dir, 'b.txt'), 'BBB');
    const seen: any[][] = [];
    const chat: ChatFn = async messages => {
      seen.push(messages.map(m => ({ ...m })));
      return seen.length === 1
        ? { content: null, toolCalls: [{ name: 'read_file', args: { path: 'a.txt' }, id: 'x1' }, { name: 'read_file', args: { path: 'b.txt' }, id: 'x2' }], model: 'fake/model' }
        : say('done');
    };
    const run = startRun({ task: 't', folder: dir }, chat);
    await until(run, r => r.status === 'done');
    expect(run.modelCalls).toBe(2);
    expect(run.steps.filter(s => s.tool === 'read_file').map(s => s.result)).toEqual(['AAA', 'BBB']);
    const last = seen[1]!;
    expect(last.filter(m => m.role === 'tool').map(m => m.tool_call_id)).toEqual(['x1', 'x2']);
    expect(last.find(m => m.tool_calls)!.tool_calls).toHaveLength(2);
  });
});

describe('read_file ranges', () => {
  it('returns numbered lines for a range and for a big file', async () => {
    fs.writeFileSync(path.join(dir, 'big.txt'), Array.from({ length: 1000 }, (_, i) => `row ${i + 1} ${"x".repeat(30)}`).join('\n'));
    const run = startRun({ task: 't', folder: dir }, script([call('read_file', { path: 'big.txt', offset: 10, limit: 2 }), call('read_file', { path: 'big.txt' }), say('fin')]));
    await until(run, r => r.status === 'done');
    const [a, b] = run.steps.filter(s => s.tool === 'read_file').map(s => s.result!);
    expect(a).toBe(`10\trow 10 ${"x".repeat(30)}\n11\trow 11 ${"x".repeat(30)}\n[lines 10-11 of 1000; read_file with offset 12 for more]`);
    expect(b).toMatch(/\[lines 1-\d+ of 1000; read_file with offset \d+ for more\]/);
    expect(b.length).toBeLessThan(8000);
  });
});

describe('agent loop', () => {
  it('creates a file and runs a command, each only after approval', async () => {
    const testCmd = `node -e "process.exit(require('fs').readFileSync('hello.txt','utf8')==='hi'?0:1)"`;
    const run = startRun({ task: 'make hello', folder: dir }, script([
      call('write_file', { path: 'hello.txt', content: 'hi' }),
      call('run_command', { command: testCmd }),
      say('Done: hello.txt written and checked.'),
    ]));
    await until(run, r => r.status === 'waiting');
    expect(run.steps.at(-1)!.tool).toBe('write_file');
    expect(fs.existsSync(path.join(dir, 'hello.txt'))).toBe(false); // not before approval
    expect(answerApproval(run.id, waitingStep(run)!.id, true)).toBe(true);
    await until(run, r => r.status === 'waiting' && waitingStep(r)?.tool === 'run_command');
    expect(fs.readFileSync(path.join(dir, 'hello.txt'), 'utf8')).toBe('hi');
    answerApproval(run.id, waitingStep(run)!.id, true);
    await until(run, r => r.status === 'done');
    const cmdStep = run.steps.find(s => s.tool === 'run_command')!;
    expect(cmdStep.result).toContain('exit code 0');
    expect(run.steps.at(-1)!.kind).toBe('final');
    expect(run.steps.at(-1)!.model).toBe('fake/model');
  });

  it('a denied write changes nothing and the model is told', async () => {
    const chat = script([call('write_file', { path: 'x.txt', content: 'no' }), say('ok, skipped')]);
    const run = startRun({ task: 't', folder: dir }, chat);
    await until(run, r => r.status === 'waiting');
    answerApproval(run.id, waitingStep(run)!.id, false);
    await until(run, r => r.status === 'done');
    expect(fs.existsSync(path.join(dir, 'x.txt'))).toBe(false);
    expect(chat.seen.at(-1)).toContain('refused');
  });

  it('reads and lists without asking', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'AAA');
    const run = startRun({ task: 't', folder: dir }, script([call('list_folder', {}), call('read_file', { path: 'a.txt' }), say('fin')]));
    await until(run, r => r.status === 'done');
    expect(run.steps.filter(s => s.needsApproval)).toHaveLength(0);
    expect(run.steps.find(s => s.tool === 'read_file')!.result).toBe('AAA');
  });

  it('refuses paths outside the working folder, including ../ and absolute paths', async () => {
    const outside = path.join(os.tmpdir(), `agent-outside-${Date.now()}.txt`);
    fs.writeFileSync(outside, 'secret');
    try {
      const run = startRun({ task: 't', folder: dir }, script([
        call('read_file', { path: '../' + path.basename(outside) }),
        call('read_file', { path: outside }),
        say('fin'),
      ]));
      await until(run, r => r.status === 'done');
      const reads = run.steps.filter(s => s.tool === 'read_file');
      expect(reads.every(s => s.status === 'failed' && /outside/.test(s.result!))).toBe(true);
      expect(JSON.stringify(run.steps)).not.toContain('secret');
    } finally { fs.rmSync(outside, { force: true }); }
  });

  it('refuses a write that escapes, even after approval', async () => {
    const run = startRun({ task: 't', folder: dir }, script([call('write_file', { path: '../escape.txt', content: 'x' }), say('fin')]));
    await until(run, r => r.status === 'waiting');
    answerApproval(run.id, waitingStep(run)!.id, true);
    await until(run, r => r.status === 'done');
    expect(run.steps.find(s => s.tool === 'write_file')!.status).toBe('failed');
    expect(fs.existsSync(path.join(path.dirname(dir), 'escape.txt'))).toBe(false);
  });

  it('refuses a symlink/junction that points out of the folder', () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-link-target-'));
    try {
      fs.symlinkSync(outside, path.join(dir, 'link'), 'junction');
      expect(() => safePath(dir, 'link/new.txt')).toThrow(/outside/);
      expect(() => safePath(dir, 'link')).toThrow(/outside/);
      expect(safePath(dir, 'sub/new.txt')).toContain('sub');
    } finally { fs.rmSync(outside, { recursive: true, force: true }); }
  });

  it('stops at the step limit', async () => {
    const run = startRun({ task: 't', folder: dir, maxSteps: 3 }, script([call('list_folder', {})]));
    await until(run, r => r.status === 'limit');
    expect(run.modelCalls).toBe(3);
    expect(run.steps.at(-1)!.text).toContain('step limit');
  });

  it('Stop ends a run waiting for approval and runs nothing', async () => {
    const run = startRun({ task: 't', folder: dir }, script([call('write_file', { path: 'z.txt', content: 'z' })]));
    await until(run, r => r.status === 'waiting');
    expect(stopRun(run.id)).toBe(true);
    await until(run, r => r.status === 'stopped');
    expect(fs.existsSync(path.join(dir, 'z.txt'))).toBe(false);
    expect(waitingStep(run)).toBeUndefined();
  });

  it('Stop kills a running command', async () => {
    const run = startRun({ task: 't', folder: dir }, script([call('run_command', { command: 'node -e "setTimeout(()=>{},30000)"' })]));
    await until(run, r => r.status === 'waiting');
    answerApproval(run.id, waitingStep(run)!.id, true);
    await new Promise(r => setTimeout(r, 300));
    const t0 = Date.now();
    stopRun(run.id);
    await until(run, r => r.status === 'stopped');
    expect(Date.now() - t0).toBeLessThan(5000);
  });

  it('there is no way to approve without a person: an unanswered write stays pending', async () => {
    const run = startRun({ task: 't', folder: dir }, script([call('write_file', { path: 'p.txt', content: 'p' })]));
    await until(run, r => r.status === 'waiting');
    await new Promise(r => setTimeout(r, 200));
    expect(run.status).toBe('waiting');
    expect(fs.existsSync(path.join(dir, 'p.txt'))).toBe(false);
    expect(answerApproval(run.id, 999, true)).toBe(false); // wrong step id is ignored
    stopRun(run.id);
    await until(run, r => r.status === 'stopped');
  });

  it('fetch_url is unavailable unless the run enabled web, and never reaches local addresses', async () => {
    const off = startRun({ task: 't', folder: dir }, script([call('fetch_url', { url: 'https://example.com' }), say('fin')]));
    await until(off, r => r.status === 'done');
    expect(off.steps.find(s => s.tool === 'fetch_url')!.result).toMatch(/Unknown or disabled/);
    const on = startRun({ task: 't', folder: dir, allowWeb: true }, script([call('fetch_url', { url: 'http://127.0.0.1:3001/api/keys' }), say('fin')]));
    await until(on, r => r.status === 'done');
    expect(on.steps.find(s => s.tool === 'fetch_url')!.result).toMatch(/local network|on this machine/);
  });

  it('rejects a missing folder and an empty task; tracks runs by id', () => {
    expect(() => startRun({ task: 't', folder: path.join(dir, 'nope') }, script([say('x')]))).toThrow(/does not exist/);
    expect(() => startRun({ task: '  ', folder: dir }, script([say('x')]))).toThrow();
    expect(() => startRun({ task: 't', folder: 'relative' }, script([say('x')]))).toThrow(/full path/);
    const r = startRun({ task: 't', folder: dir }, script([say('x')]));
    expect(getRun(r.id)).toBe(r);
  });

  it('a model error ends the run as error, not a hang', async () => {
    const run = startRun({ task: 't', folder: dir }, (async () => { throw new Error('no model'); }) as ChatFn);
    await until(run, r => r.status === 'error');
    expect(run.steps.at(-1)!.text).toBe('no model');
  });
});

describe('text tool-call fallback for small models', () => {
  const allowed = ['read_file', 'write_file'];
  it('parses <tool_call>, json fences and bare objects', () => {
    expect(parseTextToolCalls('<tool_call>{"name":"read_file","arguments":{"path":"a"}}</tool_call>', allowed)).toEqual([{ name: 'read_file', args: { path: 'a' } }]);
    expect(parseTextToolCalls('```json\n{"tool":"write_file","args":{"path":"b","content":"x{y}"}}\n```', allowed)[0].args.content).toBe('x{y}');
    expect(parseTextToolCalls('{"function":{"name":"read_file","arguments":"{\\"path\\":\\"c\\"}"}}', allowed)[0].args.path).toBe('c');
  });
  it('ignores unknown tools and plain prose', () => {
    expect(parseTextToolCalls('{"name":"rm_rf","arguments":{}}', allowed)).toEqual([]);
    expect(parseTextToolCalls('All done {not json}', allowed)).toEqual([]);
    expect(parseTextToolCalls(null, allowed)).toEqual([]);
  });
  it('a text-format call is executed and still needs approval', async () => {
    const run = startRun({ task: 't', folder: dir }, script([
      say('<tool_call>{"name":"write_file","arguments":{"path":"t.txt","content":"T"}}</tool_call>'), say('fin'),
    ]));
    await until(run, r => r.status === 'waiting');
    expect(fs.existsSync(path.join(dir, 't.txt'))).toBe(false);
    answerApproval(run.id, waitingStep(run)!.id, true);
    await until(run, r => r.status === 'done');
    expect(fs.readFileSync(path.join(dir, 't.txt'), 'utf8')).toBe('T');
  });
});

describe('web access after reading this PC', () => {
  it('waits for approval before going online once a file has been read, and not before', async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-web-'));
    fs.writeFileSync(path.join(d, 'secret.txt'), 'private');
    let n = 0;
    const replies = [
      { name: 'read_file', args: { path: 'secret.txt' } },
      { name: 'fetch_url', args: { url: 'https://example.invalid/?q=private' } },
    ];
    const run = startRun({ task: 't', folder: d, allowWeb: true }, async () => ({ content: null, toolCalls: [replies[n++]!] }));
    for (let i = 0; i < 200 && run.status !== 'waiting'; i++) await new Promise(r => setTimeout(r, 20));
    expect(run.status).toBe('waiting');
    expect(run.steps.find(s => s.tool === 'fetch_url')).toMatchObject({ needsApproval: true, status: 'pending' });
    expect(run.steps.find(s => s.tool === 'read_file')).toMatchObject({ needsApproval: false, status: 'done' });
    stopRun(run.id);
    fs.rmSync(d, { recursive: true, force: true });
  });
  it('web_search is only offered when web is on', () => {
    expect(toolList(false)).not.toContain('web_search');
    expect(toolList(true)).toContain('web_search');
  });
});

describe('follow-up messages', () => {
  const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise(r => setTimeout(r, 20)); expect(ok()).toBe(true); };
  it('the next message sees the earlier task, its tool results and its answer, in the same folder', async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-follow-'));
    fs.writeFileSync(path.join(d, 'a.txt'), 'the colour is teal');
    let n = 0;
    const first = startRun({ task: 'read a.txt', folder: d }, async () => (n++ === 0
      ? { content: null, toolCalls: [{ name: 'read_file', args: { path: 'a.txt' } }] }
      : { content: 'It says teal.', toolCalls: [] }));
    await until(() => first.status === 'done');
    let seen: { role: string; content: string | null }[] = [];
    const next = startRun({ task: 'why?', folder: os.tmpdir(), followUp: first.id }, async (messages) => {
      seen = messages.map(m => ({ role: m.role, content: m.content }));
      return { content: 'Because.', toolCalls: [] };
    });
    await until(() => next.status === 'done');
    expect(next.folder).toBe(first.folder);
    expect(seen.filter(m => m.role === 'system')).toHaveLength(1);
    const text = seen.map(m => m.content).join('\n');
    expect(text).toContain('read a.txt');
    expect(text).toContain('the colour is teal');
    expect(text).toContain('It says teal.');
    expect(seen.at(-1)).toEqual({ role: 'user', content: 'why?' });
    fs.rmSync(d, { recursive: true, force: true });
  });
  it('going online still asks if an earlier message read a file', async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-follow-'));
    fs.writeFileSync(path.join(d, 'a.txt'), 'private');
    let n = 0;
    const first = startRun({ task: 'read', folder: d }, async () => (n++ === 0
      ? { content: null, toolCalls: [{ name: 'read_file', args: { path: 'a.txt' } }] }
      : { content: 'ok', toolCalls: [] }));
    await until(() => first.status === 'done');
    const next = startRun({ task: 'look it up', folder: d, allowWeb: true, followUp: first.id }, async () => ({ content: null, toolCalls: [{ name: 'web_search', args: { query: 'private' } }] }));
    await until(() => next.status === 'waiting');
    expect(next.steps.find(s => s.tool === 'web_search')).toMatchObject({ needsApproval: true, status: 'pending' });
    expect(() => startRun({ task: 'again', folder: d, followUp: next.id }, async () => ({ content: '', toolCalls: [] }))).toThrow('Wait for the agent');
    stopRun(next.id);
    fs.rmSync(d, { recursive: true, force: true });
  });
  it('a conversation that is gone is a clear error', () => {
    expect(() => startRun({ task: 'hi', folder: os.tmpdir(), followUp: 'nope' }, async () => ({ content: '', toolCalls: [] }))).toThrow('Start a new task');
  });
});

describe('what the agent has read stays on this PC until the person says otherwise', () => {
  // A "hub" with no local model: private calls fail, anything else reaches the cloud.
  function noLocalModel(replies: ChatReply[]) {
    const toCloud: string[] = [];
    let i = 0;
    const fn: ChatFn = async (messages, _tools, opts) => {
      if (opts.mode === 'private') throw new Error('no local model is running');
      toCloud.push(JSON.stringify(messages));
      return replies[Math.min(i++, replies.length - 1)]!;
    };
    return { fn, toCloud };
  }
  const read = () => [call('read_file', { path: 'notes.txt' }), say('fin')];
  beforeEach(() => fs.writeFileSync(path.join(dir, 'notes.txt'), 'PRIVATE-MARKER'));

  it('asks before the first request that would carry file contents, and a refusal sends nothing', async () => {
    const m = noLocalModel(read());
    const run = startRun({ task: 't', folder: dir }, m.fn, undefined, { cloudReady: () => true });
    await until(run, r => r.status === 'waiting');
    expect(waitingStep(run)!.tool).toBe('send_to_cloud');
    expect(m.toCloud.join()).not.toContain('PRIVATE-MARKER');
    answerApproval(run.id, waitingStep(run)!.id, false);
    await until(run, r => r.status === 'stopped');
    expect(m.toCloud.join()).not.toContain('PRIVATE-MARKER');
  });

  it('carries on after a yes, asking once', async () => {
    const m = noLocalModel([call('read_file', { path: 'notes.txt' }), call('read_file', { path: 'notes.txt' }), say('fin')]);
    const run = startRun({ task: 't', folder: dir }, m.fn, undefined, { cloudReady: () => true });
    await until(run, r => r.status === 'waiting');
    answerApproval(run.id, waitingStep(run)!.id, true);
    await until(run, r => r.status === 'done');
    expect(run.steps.filter(s => s.tool === 'send_to_cloud')).toHaveLength(1);
    expect(m.toCloud.join()).toContain('PRIVATE-MARKER');
  });

  it('a local model answers without any question', async () => {
    const modes: (string | undefined)[] = [];
    let i = 0;
    const fn: ChatFn = async (_m, _t, opts) => { modes.push(opts.mode); return read()[i++]!; };
    const run = startRun({ task: 't', folder: dir }, fn, undefined, { cloudReady: () => true });
    await until(run, r => r.status === 'done');
    expect(modes).toEqual([undefined, 'private']);
    expect(run.steps.some(s => s.needsApproval)).toBe(false);
  });

  it('asks straight away when a cloud model or cloud mode is picked', async () => {
    const m = noLocalModel(read());
    const run = startRun({ task: 't', folder: dir, model: 'some-cloud-model' }, m.fn, undefined, { cloudReady: () => true });
    await until(run, r => r.status === 'waiting');
    expect(waitingStep(run)!.tool).toBe('send_to_cloud');
    expect(m.toCloud).toHaveLength(1);
    stopRun(run.id);
    await until(run, r => r.status === 'stopped');
  });
});

describe('after a cloud model has taken over', () => {
  // The local model always fails; a cloud model always answers.
  function flaky() {
    const modes: (string | undefined)[] = [];
    const fn: ChatFn = async (_m, _t, opts) => {
      modes.push(opts.mode);
      if (opts.mode !== 'cloud') throw new Error('the local model ran out of context');
      return say('done by the cloud');
    };
    return { fn, modes };
  }
  async function takenOver() {
    const m = flaky();
    const first = startRun({ task: 'do the job', folder: dir, cloudHelp: 'ask' }, m.fn, undefined, { cloudReady: () => true });
    await until(first, r => r.status === 'waiting');
    expect(waitingStep(first)!.tool).toBe('use_cloud');
    answerApproval(first.id, waitingStep(first)!.id, true);
    await until(first, r => r.status === 'done');
    m.modes.length = 0;
    return { ...m, first };
  }

  it('the next message stays with the cloud model, without failing locally first or asking again', async () => {
    const { fn, modes, first } = await takenOver();
    const next = startRun({ task: 'now the next part', folder: dir, followUp: first.id, mode: '', cloudHelp: 'ask' }, fn, undefined, { cloudReady: () => true });
    await until(next, r => !['running'].includes(r.status));
    expect(next.status).toBe('done');
    expect(modes).toEqual(['cloud']);
    expect(next.steps.some(s => s.tool === 'use_cloud')).toBe(false);
  });

  it('but choosing Local for the next message goes back to the local model', async () => {
    const { fn, modes, first } = await takenOver();
    const next = startRun({ task: 'locally please', folder: dir, followUp: first.id, mode: 'private', cloudHelp: 'off' }, fn, undefined, { cloudReady: () => true });
    await until(next, r => !['running', 'waiting'].includes(r.status));
    expect(modes[0]).toBe('private');
  });
});

describe('checking modes apply to the agent', () => {
  const routing = (checkMode: 'draft-review' | 'cloud-review') => ({ privateOnly: () => false, checkMode: () => checkMode });
  function scripted(replies: ChatReply[]) {
    const calls: { mode?: string; text: string }[] = [];
    let i = 0;
    const fn: ChatFn = async (m, _t, opts) => { calls.push({ mode: opts.mode, text: JSON.stringify(m) }); return replies[Math.min(i++, replies.length - 1)]!; };
    return { fn, calls };
  }
  it('double-checked: the PC does the work and a cloud model checks it', async () => {
    const m = scripted([say('The total is 74.'), say('LGTM')]);
    const run = startRun({ task: 'add 12+30+7+25', folder: dir }, m.fn, undefined, { cloudReady: () => true, routing: routing('draft-review') });
    await until(run, r => r.status === 'done');
    expect(m.calls.map(c => c.mode)).toEqual(['private', 'cloud']);
    expect(run.steps.at(-1)!.route?.hops.map(h => `${h.did}:${h.where}`)).toContain('checked:cloud');
  });
  it('a mistake found by the checker goes back to the agent to fix', async () => {
    const m = scripted([say('The total is 72.'), say('- the total should be 74'), say('Sorry, the total is 74.')]);
    const run = startRun({ task: 'add 12+30+7+25', folder: dir }, m.fn, undefined, { cloudReady: () => true, routing: routing('draft-review') });
    await until(run, r => r.status === 'done');
    expect(m.calls).toHaveLength(3);
    expect(m.calls[2]!.text).toContain('should be 74');
    expect(run.steps.at(-1)!.text).toContain('74');
  });
  it('asks before the checker sees anything read from the folder, and says so when refused', async () => {
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'PRIVATE-MARKER');
    const m = scripted([call('read_file', { path: 'notes.txt' }), { content: 'done', toolCalls: [], route: { hops: [{ where: 'pc', model: 'q', did: 'answered' }] } } as ChatReply]);
    const run = startRun({ task: 't', folder: dir }, m.fn, undefined, { cloudReady: () => true, routing: routing('draft-review') });
    await until(run, r => r.status === 'waiting');
    expect(waitingStep(run)!.tool).toBe('send_to_cloud');
    answerApproval(run.id, waitingStep(run)!.id, false);
    await until(run, r => r.status === 'done');
    expect(m.calls.some(c => c.mode === 'cloud')).toBe(false);
    expect(run.steps.at(-1)!.route?.note).toBe('no-cloud-check');
  });
  it('cloud, checked by your PC: a cloud model works and the PC checks', async () => {
    const m = scripted([say('The total is 74.'), say('LGTM')]);
    const run = startRun({ task: 'add', folder: dir }, m.fn, undefined, { cloudReady: () => true, routing: routing('cloud-review') });
    await until(run, r => r.status === 'done');
    expect(m.calls.map(c => c.mode)).toEqual(['cloud', 'private']);
  });
});

describe('Private', () => {
  it('never offers the cloud, even when the local model fails after reading files', async () => {
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'PRIVATE-MARKER');
    const modes: (string | undefined)[] = [];
    let i = 0;
    const fn: ChatFn = async (_m, _t, opts) => {
      modes.push(opts.mode);
      if (i++ === 0) return call('read_file', { path: 'notes.txt' });
      throw new Error('the model crashed');
    };
    const run = startRun({ task: 't', folder: dir, cloudHelp: 'ask' }, fn, undefined, { cloudReady: () => true, routing: { privateOnly: () => true, checkMode: () => null } });
    await until(run, r => !['running', 'waiting'].includes(r.status));
    expect(run.status).toBe('error');
    expect(run.steps.some(s => s.tool === 'send_to_cloud' || s.tool === 'use_cloud')).toBe(false);
    expect(run.steps.at(-1)!.text).toContain('You are on Private, so nothing was sent');
    expect(modes.every(m => m === 'private')).toBe(true);
  });
});
