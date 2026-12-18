import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { initDb } from '../../db/index.js';
import { agentRouter, feedbackFile, setAgentChatForTests } from '../../routes/agent.js';

let server: Server, base: string, dir: string;
beforeAll(async () => {
  initDb(':memory:');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-events-'));
  fs.writeFileSync(path.join(dir, 'a.txt'), 'AAA');
  const replies = [{ content: null, toolCalls: [{ name: 'read_file', args: { path: 'a.txt' } }], model: 'm' }, { content: 'all done', toolCalls: [], model: 'm' }];
  let i = 0;
  setAgentChatForTests(async () => replies[Math.min(i++, 1)]!);
  const app = express();
  app.use('/api/agent', express.json(), agentRouter);
  await new Promise<void>(r => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/agent`;
});
afterAll(() => { setAgentChatForTests(null); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('run events and feedback', () => {
  it('streams steps and the final status, then closes', async () => {
    const run = await (await fetch(`${base}/runs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task: 'read it', folder: dir }) })).json() as { id: string };
    const text = await (await fetch(`${base}/runs/${run.id}/events`)).text(); // resolves when the server ends the stream
    expect(text).toContain('event: step');
    expect(text).toMatch(/"tool":"read_file"/);
    expect(text).toMatch(/event: status\ndata: \{"status":"done"/);
    // resuming from a later step skips the earlier ones
    const resumed = await (await fetch(`${base}/runs/${run.id}/events`, { headers: { 'last-event-id': '99' } })).text();
    expect(resumed).not.toContain('event: step');

    const fb = await fetch(`${base}/runs/${run.id}/feedback`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rating: 'down', stepId: 2, note: 'wrong file' }) });
    expect(fb.status).toBe(201);
    const last = JSON.parse(fs.readFileSync(feedbackFile(), 'utf8').trim().split('\n').at(-1)!);
    expect(last).toMatchObject({ runId: run.id, rating: 'down', stepId: 2, note: 'wrong file', task: 'read it' });
    expect((await fetch(`${base}/runs/${run.id}/feedback`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rating: 'meh' }) })).status).toBe(400);
    expect((await fetch(`${base}/runs/nope/events`)).status).toBe(404);
  });
});
