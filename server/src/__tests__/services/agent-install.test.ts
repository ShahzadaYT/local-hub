import { it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { answerApproval, startRun, type ChatFn } from '../../services/agent.js';
import { recoverFolders } from '../../services/agent-sandbox.js';

// The commands here are fixed by the test; only the approval click is scripted.
async function runApproved(command: string, setup: (dir: string) => void = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-install-'));
  setup(dir);
  let n = 0;
  const chat: ChatFn = async () => (n++ === 0
    ? { content: null, toolCalls: [{ name: 'run_command', args: { command } }] }
    : { content: 'finished', toolCalls: [] });
  const run = startRun({ task: 't', folder: dir }, chat);
  try {
    while (run.status === 'running' || run.status === 'waiting') {
      const p = run.steps.find(s => s.status === 'pending');
      if (p) answerApproval(run.id, p.id, true);
      await new Promise(r => setTimeout(r, 50));
    }
    return run.steps.find(s => s.tool === 'run_command')!.result!;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

it('a command that asks a question gets end-of-input instead of hanging', async () => {
  const out = await runApproved(`node -e "process.stdin.resume();process.stdin.on('end',()=>console.log('no input'))"`);
  expect(out).toContain('exit code 0');
  expect(out).toContain('no input');
}, 15_000);

it.runIf(process.env.SLOW)('an install that takes longer than a minute finishes', async () => {
  const out = await runApproved('npm install', dir => fs.writeFileSync(path.join(dir, 'package.json'),
    JSON.stringify({ name: 'x', version: '1.0.0', scripts: { preinstall: 'node -e "setTimeout(()=>{},75000)"' } })));
  expect(out).toContain('exit code 0');
}, 180_000);

// Real Windows check of protected mode. The folder must not be under the home
// folder's parents, and os.tmpdir() is inside the home folder, which is allowed.
it.runIf(process.platform === 'win32')('a protected command can write in the folder and nowhere else', async () => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-outside-'));
  try {
    const out = await runApproved(`echo in> inside.txt && type inside.txt && echo out> "${path.join(outside, 'bad.txt')}"`);
    expect(out).toContain('in');
    expect(out).toMatch(/Access is denied/);
    expect(out).toContain('protected mode');
    expect(fs.existsSync(path.join(outside, 'bad.txt'))).toBe(false);
  } finally { fs.rmSync(outside, { recursive: true, force: true }); }
}, 60_000);

it.runIf(process.platform === 'win32')('a folder left open by a crash is locked again on the next start', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-crash-'));
  const store = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-journal-'));
  const label = () => spawnSync('icacls', [dir], { encoding: 'utf8' }).stdout;
  process.env.LOCALHUB_SANDBOX_DIR = store;
  try {
    expect(spawnSync('icacls', [dir, '/setintegritylevel', '(OI)(CI)L']).status).toBe(0);
    expect(label()).toContain('Low Mandatory Level');
    const dead = spawnSync(process.execPath, ['-e', '']).pid;
    fs.writeFileSync(path.join(store, 'open-folders.json'), JSON.stringify([{ folder: dir, pid: dead, at: Date.now() }]));
    expect(recoverFolders()).toEqual([dir]);
    expect(label()).not.toContain('Low Mandatory Level');
    expect(recoverFolders()).toEqual([]);
  } finally {
    delete process.env.LOCALHUB_SANDBOX_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(store, { recursive: true, force: true });
  }
});
