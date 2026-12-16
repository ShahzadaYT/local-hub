import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb, getUnifiedApiKey } from '../../db/index.js';
import { mintDashboardToken } from '../helpers/auth.js';
import { setAgentChatForTests } from '../../routes/agent.js';

const mock = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/mock-mcp-server.mjs');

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

describe('/api/extensions', () => {
  let app: Express; let token: string; let dir: string;
  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:'); app = createApp(); token = mintDashboardToken('ext@example.com');
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-route-'));
  });
  afterAll(() => { setAgentChatForTests(null); fs.rmSync(dir, { recursive: true, force: true }); });

  it('needs a dashboard session', async () => {
    expect((await request(app, 'GET', '/api/extensions')).status).toBe(401);
    expect((await request(app, 'GET', '/api/extensions', { token: getUnifiedApiKey() })).status).toBe(401);
  });

  it('validates, adds switched OFF, masks secrets, tests, enables, edits and deletes', async () => {
    expect((await request(app, 'POST', '/api/extensions', { token, body: { name: 'x', transport: 'stdio' } })).status).toBe(400);
    expect((await request(app, 'POST', '/api/extensions', { token, body: { name: 'x', transport: 'http', url: 'ftp://nope' } })).status).toBe(400);
    const add = await request(app, 'POST', '/api/extensions', { token, body: { name: 'Mock', transport: 'stdio', command: process.execPath, args: [mock], env: { API_KEY: 'sekrit' } } });
    expect(add.status).toBe(201);
    expect(add.body.enabled).toBe(false);
    expect(JSON.stringify(add.body)).not.toContain('sekrit');
    const id = add.body.id;
    const test = await request(app, 'POST', `/api/extensions/${id}/test`, { token });
    expect(test.body.ok).toBe(true);
    expect(test.body.tools.map((t: any) => t.name)).toContain('echo');
    // edit keeping the masked secret, then the secret is still the stored one
    const put = await request(app, 'PUT', `/api/extensions/${id}`, { token, body: { name: 'Mock 2', transport: 'stdio', command: process.execPath, args: [mock], env: { API_KEY: add.body.env.API_KEY } } });
    expect(put.body.name).toBe('Mock 2');
    expect((await request(app, 'POST', `/api/extensions/${id}/enabled`, { token, body: { enabled: true } })).body.enabled).toBe(true);
    expect((await request(app, 'GET', '/api/extensions', { token })).body).toHaveLength(1);
    expect((await request(app, 'DELETE', `/api/extensions/${id}`, { token })).status).toBe(200);
    expect((await request(app, 'POST', `/api/extensions/${id}/test`, { token })).status).toBe(404);
  });

  it('an agent run uses an enabled extension tool, but only after approval', async () => {
    const add = await request(app, 'POST', '/api/extensions', { token, body: { name: 'Mock', transport: 'stdio', command: process.execPath, args: [mock] } });
    await request(app, 'POST', `/api/extensions/${add.body.id}/enabled`, { token, body: { enabled: true } });
    let n = 0; let sawTools: string[] = [];
    setAgentChatForTests(async (_m, tools) => {
      sawTools = (tools as any[]).map(t => t.function.name);
      return n++ === 0 ? { content: null, toolCalls: [{ name: 'ext_mock_add', args: { a: 20, b: 22 } }], model: 'fake' } : { content: 'it is 42', toolCalls: [], model: 'fake' };
    });
    const start = await request(app, 'POST', '/api/agent/runs', { token, body: { task: 'add', folder: dir } });
    const id = start.body.id;
    const poll = async (st: string) => { let r: any; for (let i = 0; i < 150; i++) { r = (await request(app, 'GET', `/api/agent/runs/${id}`, { token })).body; if (r.status === st) return r; await new Promise(x => setTimeout(x, 30)); } throw new Error(`never ${st}: ${JSON.stringify(r)}`); };
    const waiting = await poll('waiting');
    expect(sawTools).toContain('ext_mock_add');
    expect(waiting.steps.at(-1).result ?? '').toBe(''); // not executed yet
    const step = waiting.steps.find((s: any) => s.status === 'pending');
    expect(step.tool).toBe('ext_mock_add');
    await request(app, 'POST', `/api/agent/runs/${id}/approve`, { token, body: { stepId: step.id, approve: true } });
    const done = await poll('done');
    expect(done.steps.find((s: any) => s.tool === 'ext_mock_add').result).toBe('42');
  });

  it('a disabled extension adds no tools to the run', async () => {
    const list = (await request(app, 'GET', '/api/extensions', { token })).body;
    for (const e of list) await request(app, 'POST', `/api/extensions/${e.id}/enabled`, { token, body: { enabled: false } });
    let sawTools: string[] = [];
    setAgentChatForTests(async (_m, tools) => { sawTools = (tools as any[]).map(t => t.function.name); return { content: 'ok', toolCalls: [], model: 'fake' }; });
    const start = await request(app, 'POST', '/api/agent/runs', { token, body: { task: 't', folder: dir } });
    for (let i = 0; i < 100; i++) { const r = (await request(app, 'GET', `/api/agent/runs/${start.body.id}`, { token })).body; if (r.status === 'done') break; await new Promise(x => setTimeout(x, 30)); }
    expect(sawTools.some(n => n.startsWith('ext_'))).toBe(false);
  });
});
