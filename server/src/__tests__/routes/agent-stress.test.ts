import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { getUnifiedApiKey, initDb, setSetting } from '../../db/index.js';
import { mintDashboardToken } from '../helpers/auth.js';
import { setAgentChatForTests } from '../../routes/agent.js';
import { runHubMode } from '../../services/hub-modes.js';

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

describe('agent & probe stress tests', () => {
  let app: Express; let token: string; let dir: string;
  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
    token = mintDashboardToken('stress@example.com');
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-stress-'));
  });
  afterAll(() => { setAgentChatForTests(null); fs.rmSync(dir, { recursive: true, force: true }); });

  it('handles concurrent double-approve on the same step (one 200, one 409) and finishes cleanly', async () => {
    let n = 0;
    setAgentChatForTests(async () => (n++ === 0
      ? { content: null, toolCalls: [{ name: 'write_file', args: { path: 'race.txt', content: 'ok' } }], model: 'fake' }
      : { content: 'done', toolCalls: [], model: 'fake' }));
    const start = await request(app, 'POST', '/api/agent/runs', { token, body: { task: 'race', folder: dir } });
    const id = start.body.id;
    let run: any;
    for (let i = 0; i < 100; i++) {
      run = (await request(app, 'GET', `/api/agent/runs/${id}`, { token })).body;
      if (run.status === 'waiting') break;
      await new Promise(r => setTimeout(r, 20));
    }
    const step = run.steps.find((s: any) => s.status === 'pending');
    const [r1, r2] = await Promise.all([
      request(app, 'POST', `/api/agent/runs/${id}/approve`, { token, body: { stepId: step.id, approve: true } }),
      request(app, 'POST', `/api/agent/runs/${id}/approve`, { token, body: { stepId: step.id, approve: true } }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    for (let i = 0; i < 100; i++) {
      run = (await request(app, 'GET', `/api/agent/runs/${id}`, { token })).body;
      if (run.status === 'done') break;
      await new Promise(r => setTimeout(r, 20));
    }
    expect(run.status).toBe('done');
  });

  it('rejects malformed approve payloads with 400', async () => {
    const r1 = await request(app, 'POST', '/api/agent/runs/any/approve', { token, body: { stepId: '1', approve: true } });
    const r2 = await request(app, 'POST', '/api/agent/runs/any/approve', { token, body: { stepId: 1, approve: true, extra: 1 } });
    expect(r1.status).toBe(400);
    expect(r2.status).toBe(400);
  });

  it('stops cleanly while waiting and rejects late approval with 409', async () => {
    setAgentChatForTests(async () => ({ content: null, toolCalls: [{ name: 'write_file', args: { path: 'never.txt', content: 'x' } }], model: 'fake' }));
    const start = await request(app, 'POST', '/api/agent/runs', { token, body: { task: 'stop-wait', folder: dir } });
    const id = start.body.id;
    let run: any;
    for (let i = 0; i < 100; i++) {
      run = (await request(app, 'GET', `/api/agent/runs/${id}`, { token })).body;
      if (run.status === 'waiting') break;
      await new Promise(r => setTimeout(r, 20));
    }
    const step = run.steps.find((s: any) => s.status === 'pending');
    expect((await request(app, 'POST', `/api/agent/runs/${id}/stop`, { token })).status).toBe(200);
    for (let i = 0; i < 100; i++) {
      run = (await request(app, 'GET', `/api/agent/runs/${id}`, { token })).body;
      if (run.status === 'stopped') break;
      await new Promise(r => setTimeout(r, 20));
    }
    expect(run.status).toBe('stopped');
    expect((await request(app, 'POST', `/api/agent/runs/${id}/approve`, { token, body: { stepId: step.id, approve: true } })).status).toBe(409);
  });

  it('enforces MAX_ACTIVE_RUNS=2 cleanly', async () => {
    setAgentChatForTests(async () => ({ content: null, toolCalls: [{ name: 'write_file', args: { path: 'cap.txt', content: 'x' } }], model: 'fake' }));
    const s1 = await request(app, 'POST', '/api/agent/runs', { token, body: { task: 'c1', folder: dir } });
    const s2 = await request(app, 'POST', '/api/agent/runs', { token, body: { task: 'c2', folder: dir } });
    const s3 = await request(app, 'POST', '/api/agent/runs', { token, body: { task: 'c3', folder: dir } });
    expect(s1.status).toBe(201);
    expect(s2.status).toBe(201);
    expect(s3.status).toBe(400);
    await request(app, 'POST', `/api/agent/runs/${s1.body.id}/stop`, { token });
    await request(app, 'POST', `/api/agent/runs/${s2.body.id}/stop`, { token });
    for (let i = 0; i < 100; i++) {
      const r1 = (await request(app, 'GET', `/api/agent/runs/${s1.body.id}`, { token })).body;
      const r2 = (await request(app, 'GET', `/api/agent/runs/${s2.body.id}`, { token })).body;
      if (r1.status === 'stopped' && r2.status === 'stopped') break;
      await new Promise(r => setTimeout(r, 20));
    }
  });

  it('handles adversarial probe-models payloads safely without SQL injection or crash', async () => {
    const r1 = await request(app, 'POST', '/api/health/probe-models', { token, body: { all: true, maxProbes: 999999 } });
    const r2 = await request(app, 'POST', '/api/health/probe-models', { token, body: { platform: "'; DROP TABLE models; --", maxProbes: -5 } });
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(Array.isArray(r2.body.outcomes)).toBe(true);
  });

  it('escalate falls back to cloud when local backend throws (no local model loaded)', async () => {
    const fakeResponse = { id: '1', object: 'chat.completion', created: 0, model: 'cloud/m', choices: [{ index: 0, message: { role: 'assistant', content: 'from cloud' }, finish_reason: 'stop' }] } as any;
    const out = await runHubMode('escalate', [{ role: 'user', content: 'hi' }], {
      local: async () => { throw new Error('no local model'); },
      cloud: async () => ({ text: 'from cloud', response: fakeResponse }),
    });
    expect(out.text).toBe('from cloud');
    expect(out.steps).toEqual(['local-unavailable', 'cloud']);
  });

  it('delegates a task via MCP delegate_task and checks it via agent_run_status', async () => {
    setSetting('enable_mcp', '1');
    setAgentChatForTests(async () => ({ content: 'delegated done', toolCalls: [], model: 'fake' }));
    const mcpKey = getUnifiedApiKey();
    const del = await request(app, 'POST', '/mcp', {
      token: mcpKey,
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'delegate_task', arguments: { task: 'inspect repo', folder: dir } } },
    });
    expect(del.status).toBe(200);
    const runId = del.body?.result?.structuredContent?.run_id;
    expect(typeof runId).toBe('string');
    let st: any;
    for (let i = 0; i < 100; i++) {
      const r = await request(app, 'POST', '/mcp', {
        token: mcpKey,
        body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'agent_run_status', arguments: { run_id: runId } } },
      });
      st = r.body?.result?.structuredContent;
      if (st?.status === 'done') break;
      await new Promise(r => setTimeout(r, 20));
    }
    expect(st.status).toBe('done');
    expect(st.final_answer).toBe('delegated done');
  });
});
