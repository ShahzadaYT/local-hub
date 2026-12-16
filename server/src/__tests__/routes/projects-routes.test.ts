import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { createApp } from '../../app.js';
import { initDb } from '../../db/index.js';
import { mintDashboardToken } from '../helpers/auth.js';
import { answerApproval, startRun, type ChatFn } from '../../services/agent.js';

describe('/api/projects', () => {
  let server: Server; let base: string; let token: string; let work: string;
  const call = async (method: string, p: string, body?: unknown, auth = token) => {
    const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) as any };
  };
  const until = async (ok: () => boolean) => { for (let i = 0; i < 300 && !ok(); i++) await new Promise(r => setTimeout(r, 20)); expect(ok()).toBe(true); };

  beforeAll(async () => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:'); token = mintDashboardToken('projects@example.com');
    work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'projects-test-')));
    fs.writeFileSync(path.join(work, 'brief.md'), 'x');
    server = createApp().listen(0, '127.0.0.1');
    await new Promise<void>(r => server.once('listening', () => r()));
    base = `http://127.0.0.1:${(server.address() as any).port}/api/projects`;
  });
  afterAll(() => { server.close(); fs.rmSync(work, { recursive: true, force: true }); });

  it('needs a dashboard session', async () => {
    expect((await call('GET', '', undefined, 'nope')).status).toBe(401);
  });

  it('a project shows its files, gives its instructions to agent runs in that folder, and deleting it leaves the files', async () => {
    expect((await call('POST', '', { name: 'X', folder: path.join(work, 'gone') })).status).toBe(400);
    const made = await call('POST', '', { name: 'Channel', folder: work, instructions: 'Write in British English.' });
    expect(made.status).toBe(201);
    expect(made.body.files).toEqual(['brief.md']);
    expect((await call('POST', '', { name: 'Again', folder: work })).status).toBe(409);
    let system = '';
    const run = startRun({ task: 't', folder: work }, async (m) => { system = String(m[0]!.content); return { content: 'ok', toolCalls: [] }; });
    await until(() => run.status === 'done');
    expect(system).toContain('project "Channel"');
    expect(system).toContain('Write in British English.');
    expect((await call('DELETE', `/${made.body.id}`)).status).toBe(200);
    expect(fs.existsSync(path.join(work, 'brief.md'))).toBe(true);
  });

  it('a command the agent runs cannot see the app\'s keys and tokens', async () => {
    process.env.FAKE_PROVIDER_API_KEY = 'sk-should-not-leak';
    process.env.HARMLESS_SETTING = 'visible';
    let n = 0;
    const chat: ChatFn = async () => (n++ === 0
      ? { content: null, toolCalls: [{ name: 'run_command', args: { command: 'node -e "console.log(String(process.env.FAKE_PROVIDER_API_KEY), String(process.env.ENCRYPTION_KEY), process.env.HARMLESS_SETTING)"' } }] }
      : { content: 'done', toolCalls: [] });
    try {
      const run = startRun({ task: 't', folder: work }, chat);
      await until(() => run.status === 'waiting');
      expect(answerApproval(run.id, run.steps.find(s => s.status === 'pending')!.id, true)).toBe(true);
      await until(() => run.status === 'done');
      const out = run.steps.find(s => s.tool === 'run_command')!.result!;
      expect(out).toContain('undefined undefined visible');
      expect(out).not.toContain('sk-should-not-leak');
    } finally { delete process.env.FAKE_PROVIDER_API_KEY; delete process.env.HARMLESS_SETTING; }
  });
});
