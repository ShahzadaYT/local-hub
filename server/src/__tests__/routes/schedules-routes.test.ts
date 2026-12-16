import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import type { Server } from 'node:http';
import { createApp } from '../../app.js';
import { initDb, getDb, getUnifiedApiKey } from '../../db/index.js';
import { mintDashboardToken } from '../helpers/auth.js';
import { setAgentChatForTests } from '../../routes/agent.js';
import { answerApproval, getRun, onApprovalNeeded, stopRun } from '../../services/agent.js';
import { GRACE_MS, MAX_RUN_MS, loadSchedules, nextAfter, resetSchedulesForTests, tick } from '../../services/schedules.js';

describe('nextAfter', () => {
  const at = (d: number, h: number, m = 0) => new Date(2026, 5, d, h, m).getTime();
  it('every N hours', () => {
    expect(nextAfter({ every: 'hours', hours: 6 }, at(10, 8))).toBe(at(10, 14));
  });
  it('daily: later today, otherwise tomorrow (also at the exact minute)', () => {
    expect(nextAfter({ every: 'day', time: '09:30' }, at(10, 8))).toBe(at(10, 9, 30));
    expect(nextAfter({ every: 'day', time: '09:30' }, at(10, 9, 30))).toBe(at(11, 9, 30));
  });
  it('weekly: the next such weekday', () => {
    // 10 June 2026 is a Wednesday (3).
    expect(nextAfter({ every: 'week', time: '09:00', day: 3 }, at(10, 8))).toBe(at(10, 9));
    expect(nextAfter({ every: 'week', time: '09:00', day: 3 }, at(10, 10))).toBe(at(17, 9));
    expect(nextAfter({ every: 'week', time: '09:00', day: 1 }, at(10, 10))).toBe(at(15, 9));
  });
});

describe('/api/schedules', () => {
  let app: Express; let server: Server; let port: number; let token: string; let tmp: string; let work: string; let recipeId: string;
  const call = async (method: string, p: string, body?: unknown, auth = token) => {
    const res = await fetch(`http://127.0.0.1:${port}${p}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) as any };
  };
  const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise(r => setTimeout(r, 20)); expect(ok()).toBe(true); };
  const create = () => call('POST', '/api/schedules', { recipeId, values: { topic: 'cats' }, when: { every: 'hours', hours: 1 } });
  const one = (id: string) => loadSchedules().find(s => s.id === id)!;
  const history = () => getDb().prepare("SELECT title, messages_json FROM playground_conversations WHERE title LIKE 'Scheduled:%'").all() as { title: string; messages_json: string }[];

  beforeAll(async () => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'schedules-test-'));
    process.env.LOCALHUB_DATA_DIR = path.join(tmp, 'data');
    initDb(':memory:'); app = createApp(); token = mintDashboardToken('schedules@example.com');
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(r => server.once('listening', () => r()));
    port = (server.address() as any).port;
    work = path.join(tmp, 'work'); fs.mkdirSync(work);
    recipeId = (await call('POST', '/api/recipes', { name: 'Notes', prompt: 'Notes about {topic}', folder: work })).body.id;
  });
  afterEach(() => {
    for (const s of loadSchedules()) { if (s.runId) stopRun(s.runId); }
    getDb().prepare("DELETE FROM settings WHERE key = 'schedules'").run();
    getDb().prepare('DELETE FROM playground_conversations').run();
    resetSchedulesForTests();
  });
  afterAll(() => { server.close(); setAgentChatForTests(null); delete process.env.LOCALHUB_DATA_DIR; fs.rmSync(tmp, { recursive: true, force: true }); });

  it('needs a dashboard session', async () => {
    expect((await call('GET', '/api/schedules', undefined, getUnifiedApiKey())).status).toBe(401);
  });

  it('checks the recipe, its parameters and the time', async () => {
    expect((await call('POST', '/api/schedules', { recipeId: 'nope', when: { every: 'day', time: '09:00' } })).status).toBe(404);
    expect((await call('POST', '/api/schedules', { recipeId, when: { every: 'day', time: '09:00' } })).body.error.message).toBe('Fill in: topic');
    expect((await call('POST', '/api/schedules', { recipeId, values: { topic: 'x' }, when: { every: 'day', time: '25:00' } })).status).toBe(400);
    expect((await call('POST', '/api/schedules', { recipeId, values: { topic: 'x' }, when: { every: 'day', time: '09:00' }, autoApprove: true })).status).toBe(400);
  });

  it('nothing runs before it is due; when due it runs once and the server files it in History', async () => {
    let calls = 0;
    setAgentChatForTests(async () => { calls++; return { content: 'all good', toolCalls: [], model: 'f' }; });
    const { body } = await create();
    tick(port, body.nextAt - 1000);
    expect(one(body.id).runId).toBeUndefined();
    tick(port, body.nextAt + 1000);
    const runId = one(body.id).runId!;
    expect(runId).toBeTruthy();
    expect(one(body.id).nextAt).toBeGreaterThan(body.nextAt);
    await until(() => getRun(runId)!.status === 'done');
    tick(port, body.nextAt + 2000);
    tick(port, body.nextAt + 3000);
    expect(one(body.id).lastStatus).toBe('done');
    expect(history().map(h => h.title)).toEqual(['Scheduled: Notes']);
    expect(history()[0].messages_json).toContain('all good');
    expect(calls).toBe(1);
  });

  it('a due time slept through is shown as missed and not run late', async () => {
    let calls = 0;
    setAgentChatForTests(async () => { calls++; return { content: 'x', toolCalls: [] }; });
    const { body } = await create();
    const woke = body.nextAt + GRACE_MS + 1;
    tick(port, woke);
    expect(one(body.id)).toMatchObject({ lastStatus: 'missed' });
    expect(one(body.id).nextAt).toBeGreaterThan(woke);
    expect(calls).toBe(0);
  });

  it('a write still waits for a person, and an unanswered run is stopped after the limit', async () => {
    setAgentChatForTests(async () => ({ content: null, toolCalls: [{ name: 'write_file', args: { path: 'n.md', content: 'x' } }] }));
    const { body } = await create();
    tick(port, body.nextAt);
    const runId = one(body.id).runId!;
    await until(() => getRun(runId)!.status === 'waiting');
    expect(fs.existsSync(path.join(work, 'n.md'))).toBe(false);
    tick(port, body.nextAt + MAX_RUN_MS + 1);
    await until(() => getRun(runId)!.status === 'stopped');
    expect(answerApproval(runId, 1, true)).toBe(false);
    expect(fs.existsSync(path.join(work, 'n.md'))).toBe(false);
  });

  it('only one scheduled run at a time, and it does not use up the Chat agent slots', async () => {
    setAgentChatForTests(async () => ({ content: null, toolCalls: [{ name: 'run_command', args: { command: 'echo hi' } }] }));
    const a = (await create()).body, b = (await create()).body;
    expect((await call('POST', `/api/schedules/${a.id}/run`)).status).toBe(201);
    expect((await call('POST', `/api/schedules/${b.id}/run`)).body.error.message).toBe('Another scheduled run is still going');
    const chat = [];
    for (let i = 0; i < 2; i++) chat.push(await call('POST', '/api/agent/runs', { task: 't', folder: work }));
    expect(chat.map(r => r.status)).toEqual([201, 201]);
    chat.forEach(r => stopRun(r.body.id));
  });

  it('announces a scheduled run that stops for approval, once, and not a Chat agent run', async () => {
    setAgentChatForTests(async () => ({ content: null, toolCalls: [{ name: 'write_file', args: { path: 'n.md', content: 'x' } }] }));
    const told: string[] = [];
    const off = onApprovalNeeded(r => { told.push(r.task); });
    try {
      const chat = (await call('POST', '/api/agent/runs', { task: 'chat task', folder: work })).body;
      await until(() => getRun(chat.id)!.status === 'waiting');
      expect(told).toEqual([]);
      stopRun(chat.id);
      const { body } = await create();
      const run = (await call('POST', `/api/schedules/${body.id}/run`)).body;
      await until(() => getRun(run.id)!.status === 'waiting');
      expect(told).toEqual(['Notes about cats']);
      expect((await call('GET', '/api/schedules')).body[0].waiting).toBe(true);
      stopRun(run.id);
      await until(() => getRun(run.id)!.status === 'stopped');
      expect((await call('GET', '/api/schedules')).body[0].waiting).toBe(false);
    } finally { off(); }
  });

  it('a run lost to a restart is reported as interrupted', async () => {
    const { body } = await create();
    getDb().prepare("UPDATE settings SET value = ? WHERE key = 'schedules'").run(JSON.stringify([{ ...one(body.id), runId: 'gone', lastStatus: 'running' }]));
    tick(port, body.nextAt - 1000);
    expect(one(body.id)).toMatchObject({ lastStatus: 'interrupted' });
  });

  it('pause stops it firing; delete removes it; a deleted recipe is reported', async () => {
    const { body } = await create();
    expect((await call('POST', `/api/schedules/${body.id}/enabled`, { enabled: false })).status).toBe(200);
    tick(port, body.nextAt);
    expect(one(body.id).lastStatus).toBeUndefined();
    expect((await call('DELETE', `/api/schedules/${body.id}`)).status).toBe(200);
    expect(loadSchedules()).toEqual([]);
    const next = (await create()).body;
    await call('DELETE', `/api/recipes/${recipeId}`);
    tick(port, next.nextAt);
    expect(one(next.id)).toMatchObject({ lastStatus: 'error', lastMessage: 'Its recipe was deleted' });
  });
});
