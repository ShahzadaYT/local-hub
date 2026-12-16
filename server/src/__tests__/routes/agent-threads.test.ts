import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { createApp } from '../../app.js';
import { initDb, getDb } from '../../db/index.js';
import { mintDashboardToken } from '../helpers/auth.js';
import { setAgentChatForTests } from '../../routes/agent.js';
import { loadRun, saveRun } from '../../services/agent-store.js';
import { startRun, type AgentRun, type ChatMessage } from '../../services/agent.js';

describe('saved agent conversations', () => {
  let server: Server; let base: string; let token: string; let work: string;
  const call = async (method: string, p: string, body?: unknown) => {
    const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) as any };
  };
  const until = async (ok: () => Promise<boolean>) => { for (let i = 0; i < 200; i++) { if (await ok()) return; await new Promise(r => setTimeout(r, 20)); } throw new Error('timed out'); };

  beforeAll(async () => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:'); token = mintDashboardToken('threads@example.com');
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-threads-'));
    server = createApp().listen(0, '127.0.0.1');
    await new Promise<void>(r => server.once('listening', () => r()));
    base = `http://127.0.0.1:${(server.address() as any).port}/api/agent`;
  });
  afterAll(() => { server.close(); setAgentChatForTests(null); fs.rmSync(work, { recursive: true, force: true }); });

  it('a run started from the page is listed, reopens with its follow-up, and can be deleted', async () => {
    setAgentChatForTests(async () => ({ content: 'first answer', toolCalls: [] }));
    const a = (await call('POST', '/runs', { task: 'first task', folder: work })).body;
    expect(a.root).toBe(a.id);
    await until(async () => (await call('GET', `/runs/${a.id}`)).body.status === 'done');
    const b = (await call('POST', '/runs', { task: 'second task', folder: work, followUp: a.id })).body;
    expect(b.root).toBe(a.id);
    await until(async () => (await call('GET', `/runs/${b.id}`)).body.status === 'done');
    expect((await call('GET', '/threads')).body).toMatchObject([{ id: a.id, title: 'first task' }]);
    expect((await call('GET', `/threads/${a.id}`)).body.runs.map((r: any) => r.task)).toEqual(['first task', 'second task']);
    expect((await call('DELETE', `/threads/${a.id}`)).status).toBe(200);
    expect((await call('GET', '/threads')).body).toEqual([]);
  });

  it('after a restart (nothing in memory) a follow-up still sees the earlier messages', async () => {
    const old: AgentRun = { id: 'before-restart', root: 'before-restart', task: 'read it', folder: fs.realpathSync(work), status: 'done', maxSteps: 12, modelCalls: 1, allowWeb: false, extensionTools: [], skills: [], createdAt: 1, steps: [] };
    saveRun(old, [{ role: 'system', content: 's' }, { role: 'user', content: 'read it' }, { role: 'assistant', content: 'the colour is teal' }]);
    let seen: ChatMessage[] = [];
    const next = startRun({ task: 'which colour?', folder: work, followUp: 'before-restart' }, async (m) => { seen = [...m]; return { content: 'teal', toolCalls: [] }; }, undefined, { save: true });
    await until(async () => next.status === 'done');
    expect(next.root).toBe('before-restart');
    expect(seen.map(m => m.content)).toEqual(expect.arrayContaining(['read it', 'the colour is teal', 'which colour?']));
  });

  it('a run the app was closed under comes back as stopped, its approval refused, and web stays gated', () => {
    saveRun({ id: 'cut', root: 'cut', task: 't', folder: work, status: 'waiting', maxSteps: 12, modelCalls: 1, allowWeb: true, extensionTools: [], skills: [], createdAt: 1,
      steps: [{ id: 1, kind: 'tool', at: 1, tool: 'write_file', status: 'pending', needsApproval: true }] }, []);
    const back = loadRun('cut')!.run;
    expect(back).toMatchObject({ status: 'stopped', readPc: true });
    expect(back.steps[0]!.status).toBe('denied');
    expect(back.steps.at(-1)!.text).toContain('closed before this finished');
  });

  it('runs not started from the page (recipes, schedules) are not saved as conversations', async () => {
    getDb().prepare('DELETE FROM agent_runs').run();
    const run = startRun({ task: 'x', folder: work }, async () => ({ content: 'ok', toolCalls: [] }));
    await until(async () => run.status === 'done');
    expect((await call('GET', '/threads')).body).toEqual([]);
  });
});
