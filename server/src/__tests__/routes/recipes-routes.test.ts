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
import { extractParams, fillPrompt } from '../../services/recipes.js';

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

describe('recipe helpers', () => {
  it('finds parameters in order, once each', () => {
    expect(extractParams('Summarise {topic} for {audience}, then {topic} again; {} {1x} {ok-1}')).toEqual(['topic', 'audience', 'ok-1']);
  });
  it('fills them, refuses blanks, and does not expand placeholders inside values', () => {
    expect(fillPrompt('Hi {a} and {b}', { a: ' X ', b: 'y' })).toBe('Hi X and y');
    expect(() => fillPrompt('Hi {a} {b}', { a: 'x', b: '  ' })).toThrow('Fill in: b');
    expect(fillPrompt('{a} {b}', { a: '{b}', b: 'B' })).toBe('{b} B');
    expect(fillPrompt('no params', {})).toBe('no params');
  });
});

describe('/api/recipes', () => {
  let app: Express; let token: string; let tmp: string; let work: string;
  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'recipes-test-'));
    process.env.LOCALHUB_DATA_DIR = path.join(tmp, 'data');
    initDb(':memory:'); app = createApp(); token = mintDashboardToken('recipes@example.com');
    work = path.join(tmp, 'work'); fs.mkdirSync(work);
  });
  afterAll(() => { setAgentChatForTests(null); delete process.env.LOCALHUB_DATA_DIR; fs.rmSync(tmp, { recursive: true, force: true }); });

  const create = async (over: Record<string, unknown> = {}) => (await request(app, 'POST', '/api/recipes', { token, body: { name: 'Notes', prompt: 'Write notes about {topic} into notes.md', folder: work, ...over } }));
  const finish = async (id: string, until = (s: string) => s !== 'running') => { let r: any; for (let i = 0; i < 200; i++) { r = (await request(app, 'GET', `/api/agent/runs/${id}`, { token })).body; if (until(r.status)) return r; await new Promise(x => setTimeout(x, 20)); } return r; };

  it('needs a dashboard session', async () => {
    expect((await request(app, 'GET', '/api/recipes')).status).toBe(401);
    expect((await request(app, 'POST', '/api/recipes/x/run', { token: getUnifiedApiKey(), body: {} })).status).toBe(401);
  });

  it('create, list with parameters, edit, delete', async () => {
    expect((await request(app, 'POST', '/api/recipes', { token, body: { name: 'x' } })).status).toBe(400);
    expect((await request(app, 'POST', '/api/recipes', { token, body: { name: 'x', prompt: 'p', folder: work, autoApprove: true } })).status).toBe(400); // no such switch
    const c = await create();
    expect(c.status).toBe(201);
    expect(c.body.params).toEqual(['topic']);
    expect(c.body).toMatchObject({ allowWeb: false, maxSteps: 12 });
    const put = await request(app, 'PUT', `/api/recipes/${c.body.id}`, { token, body: { name: 'Notes 2', prompt: 'Do {a} {b}', folder: work, mode: 'private', maxSteps: 5 } });
    expect(put.body).toMatchObject({ name: 'Notes 2', params: ['a', 'b'], mode: 'private', maxSteps: 5 });
    expect((await request(app, 'GET', '/api/recipes', { token })).body.map((r: any) => r.name)).toContain('Notes 2');
    expect((await request(app, 'DELETE', `/api/recipes/${c.body.id}`, { token })).status).toBe(200);
    expect((await request(app, 'DELETE', `/api/recipes/${c.body.id}`, { token })).status).toBe(404);
  });

  it('Run asks for every parameter, then starts an ordinary run: filled task, folder, mode; writes still need approval', async () => {
    const c = await create({ mode: 'private', maxSteps: 7 });
    expect((await request(app, 'POST', `/api/recipes/${c.body.id}/run`, { token, body: { values: {} } })).body.error.message).toBe('Fill in: topic');
    let seen = { user: '', mode: '' }; let n = 0;
    setAgentChatForTests(async (messages: any[], _t, opts) => {
      seen = { user: messages[1].content, mode: opts.mode ?? '' };
      return n++ === 0 ? { content: null, toolCalls: [{ name: 'write_file', args: { path: 'notes.md', content: '# Cats' } }], model: 'f' } : { content: 'done', toolCalls: [], model: 'f' };
    });
    const start = await request(app, 'POST', `/api/recipes/${c.body.id}/run`, { token, body: { values: { topic: 'cats' } } });
    expect(start.status).toBe(201);
    expect(start.body).toMatchObject({ recipe: 'Notes', task: 'Write notes about cats into notes.md', maxSteps: 7, folder: fs.realpathSync(work) });
    const waiting = await finish(start.body.id, s => s === 'waiting');
    expect(waiting.status).toBe('waiting');
    expect(fs.existsSync(path.join(work, 'notes.md'))).toBe(false); // no unattended writes
    expect(seen).toEqual({ user: 'Write notes about cats into notes.md', mode: 'private' });
    const step = waiting.steps.find((s: any) => s.status === 'pending');
    await request(app, 'POST', `/api/agent/runs/${start.body.id}/approve`, { token, body: { stepId: step.id, approve: true } });
    expect((await finish(start.body.id)).status).toBe('done');
    expect(fs.readFileSync(path.join(work, 'notes.md'), 'utf8')).toBe('# Cats');
  });

  it('a recipe that names no extensions or skills uses only what it names', async () => {
    const ext = await request(app, 'POST', '/api/extensions', { token, body: { name: 'Mock', transport: 'stdio', command: process.execPath, args: [mock] } });
    await request(app, 'POST', `/api/extensions/${ext.body.id}/enabled`, { token, body: { enabled: true } });
    const seenTools: string[][] = [];
    setAgentChatForTests(async (_m, tools: any[]) => { seenTools.push(tools.map(t => t.function.name)); return { content: 'ok', toolCalls: [], model: 'f' }; });
    const all = await create({ prompt: 'plain' });                       // extensions omitted = every switched-on one
    await finish((await request(app, 'POST', `/api/recipes/${all.body.id}/run`, { token, body: {} })).body.id);
    const none = await create({ prompt: 'plain', extensions: [], skills: [] }); // explicit empty = none
    await finish((await request(app, 'POST', `/api/recipes/${none.body.id}/run`, { token, body: {} })).body.id);
    expect(seenTools[0].some(n => n.startsWith('ext_mock_'))).toBe(true);
    expect(seenTools[1].some(n => n.startsWith('ext_'))).toBe(false);
  });

  it('a missing working folder is a clear error, not a started run', async () => {
    const c = await create({ prompt: 'plain', folder: path.join(tmp, 'gone') });
    const r = await request(app, 'POST', `/api/recipes/${c.body.id}/run`, { token, body: {} });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/does not exist/);
  });
});
