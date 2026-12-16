import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb, getDb, getUnifiedApiKey } from '../../db/index.js';
import { mintDashboardToken } from '../helpers/auth.js';
import { setAgentChatForTests } from '../../routes/agent.js';

async function request(app: Express, method: string, p: string, opts: { body?: unknown; token?: string } = {}) {
  const server = app.listen(0, '127.0.0.1');
  if (!server.listening) await new Promise<void>(r => server.once('listening', () => r()));
  const addr = server.address() as any;
  const res = await fetch(`http://127.0.0.1:${addr.port}${p}`, {
    method,
    headers: { ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const body = await res.json().catch(() => null);
  server.close();
  return { status: res.status, body };
}

describe('/api/agent', () => {
  let app: Express; let token: string; let dir: string;
  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:'); app = createApp();
    token = mintDashboardToken('agent@example.com');
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-route-'));
  });
  afterAll(() => { setAgentChatForTests(null); fs.rmSync(dir, { recursive: true, force: true }); });

  it('needs a dashboard session (the API key is not enough)', async () => {
    expect((await request(app, 'GET', '/api/agent/runs')).status).toBe(401);
    expect((await request(app, 'POST', '/api/agent/runs', { token: getUnifiedApiKey(), body: { task: 'x', folder: dir } })).status).toBe(401);
  });

  it('runs end to end with approval over HTTP', async () => {
    let n = 0;
    setAgentChatForTests(async () => (n++ === 0
      ? { content: null, toolCalls: [{ name: 'write_file', args: { path: 'a.txt', content: 'A' } }], model: 'fake' }
      : { content: 'finished', toolCalls: [], model: 'fake' }));
    const start = await request(app, 'POST', '/api/agent/runs', { token, body: { task: 'write a', folder: dir } });
    expect(start.status).toBe(201);
    const id = start.body.id;
    let run: any;
    for (let i = 0; i < 100; i++) { run = (await request(app, 'GET', `/api/agent/runs/${id}`, { token })).body; if (run.status === 'waiting') break; await new Promise(r => setTimeout(r, 20)); }
    expect(run.status).toBe('waiting');
    expect(fs.existsSync(path.join(dir, 'a.txt'))).toBe(false);
    const step = run.steps.find((s: any) => s.status === 'pending');
    expect((await request(app, 'POST', `/api/agent/runs/${id}/approve`, { token, body: { stepId: 999, approve: true } })).status).toBe(409);
    expect((await request(app, 'POST', `/api/agent/runs/${id}/approve`, { token, body: { stepId: step.id, approve: true } })).status).toBe(200);
    for (let i = 0; i < 100; i++) { run = (await request(app, 'GET', `/api/agent/runs/${id}`, { token })).body; if (run.status === 'done') break; await new Promise(r => setTimeout(r, 20)); }
    expect(run.status).toBe('done');
    expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8')).toBe('A');
  });

  it('validates input and 404s unknown runs', async () => {
    expect((await request(app, 'POST', '/api/agent/runs', { token, body: { task: 'x', folder: 'relative' } })).status).toBe(400);
    expect((await request(app, 'POST', '/api/agent/runs', { token, body: { task: 'x', folder: dir, autoApprove: true } })).status).toBe(400); // no such switch
    expect((await request(app, 'POST', '/api/agent/runs/nope/stop', { token })).status).toBe(404);
  });
});

describe('/api/conversations/search (History)', () => {
  let app: Express; let token: string;
  beforeAll(() => { process.env.ENCRYPTION_KEY = '0'.repeat(64); initDb(':memory:'); app = createApp(); token = mintDashboardToken('hist@example.com'); });

  it('searches titles and message text, lists the models that answered', async () => {
    const mk = (title: string, messages: unknown[]) => request(app, 'POST', '/api/conversations', { token, body: { title, messages } });
    await mk('Pasta recipe', [{ role: 'user', content: 'how to boil spaghetti' }, { role: 'assistant', content: 'Salt the water.', meta: { model: 'qwen-local' } }, { role: 'assistant', content: 'More.', meta: { model: 'groq/llama' } }]);
    await mk('Taxes', [{ role: 'user', content: 'deductions?' }]);
    const all = await request(app, 'GET', '/api/conversations/search', { token });
    expect(all.body).toHaveLength(2);
    expect(all.body.find((c: any) => c.title === 'Pasta recipe').models).toEqual(['qwen-local', 'groq/llama']);
    const byBody = await request(app, 'GET', '/api/conversations/search?q=SPAGHETTI', { token });
    expect(byBody.body.map((c: any) => c.title)).toEqual(['Pasta recipe']);
    expect(byBody.body[0].snippet.toLowerCase()).toContain('spaghetti');
    expect((await request(app, 'GET', '/api/conversations/search?q=taxes', { token })).body).toHaveLength(1);
    expect((await request(app, 'GET', '/api/conversations/search?q=zzz', { token })).body).toHaveLength(0);
    expect((await request(app, 'GET', '/api/conversations/search')).status).toBe(401);
  });
});
