import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb, getUnifiedApiKey } from '../../db/index.js';
import { mintDashboardToken } from '../helpers/auth.js';
import { setAgentChatForTests } from '../../routes/agent.js';
import { parseSkillMd, skillsPrompt, MAX_SKILL_PROMPT } from '../../services/skills.js';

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

describe('/api/skills and the agent', () => {
  let app: Express; let token: string; let tmp: string; let work: string; let skillSrc: string;
  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-test-'));
    process.env.LOCALHUB_DATA_DIR = path.join(tmp, 'data');
    initDb(':memory:'); app = createApp(); token = mintDashboardToken('skills@example.com');
    work = path.join(tmp, 'work'); fs.mkdirSync(work);
    skillSrc = path.join(tmp, 'my-skill'); fs.mkdirSync(path.join(skillSrc, 'refs'), { recursive: true }); fs.mkdirSync(path.join(skillSrc, 'node_modules'));
    fs.writeFileSync(path.join(skillSrc, 'SKILL.md'), '---\nname: Commit style\ndescription: How to write commit messages\n---\n# Commit style\nAlways start with a verb.\n');
    fs.writeFileSync(path.join(skillSrc, 'refs', 'examples.txt'), 'Add login page');
    fs.writeFileSync(path.join(skillSrc, 'node_modules', 'junk.txt'), 'x');
    fs.writeFileSync(path.join(tmp, 'secret.txt'), 'outside');
  });
  afterAll(() => { setAgentChatForTests(null); delete process.env.LOCALHUB_DATA_DIR; fs.rmSync(tmp, { recursive: true, force: true }); });

  it('needs a dashboard session', async () => {
    expect((await request(app, 'GET', '/api/skills')).status).toBe(401);
    expect((await request(app, 'GET', '/api/skills', { token: getUnifiedApiKey() })).status).toBe(401);
  });

  it('parses front matter, with fallbacks', () => {
    expect(parseSkillMd('---\nname: "X"\ndescription: Y\n---\nBody', 'dir')).toEqual({ name: 'X', description: 'Y', body: 'Body' });
    expect(parseSkillMd('# Title\nFirst real line\nmore', 'dir')).toMatchObject({ name: 'dir', description: 'First real line' });
  });

  it('adds from a folder (copied, junk skipped), starts OFF, previews, toggles, deletes', async () => {
    expect((await request(app, 'POST', '/api/skills', { token, body: { path: 'relative' } })).status).toBe(400);
    expect((await request(app, 'POST', '/api/skills', { token, body: { path: tmp } })).body.error.message).toMatch(/No SKILL.md/);
    const add = await request(app, 'POST', '/api/skills', { token, body: { path: skillSrc } });
    expect(add.status).toBe(201);
    expect(add.body).toMatchObject({ id: 'commit-style', name: 'Commit style', enabled: false, files: 2 });
    expect((await request(app, 'POST', '/api/skills', { token, body: { path: skillSrc } })).status).toBe(400); // duplicate
    fs.rmSync(skillSrc, { recursive: true, force: true }); // original moved away: the copy still works
    const doc = (await request(app, 'GET', '/api/skills/commit-style', { token })).body;
    expect(doc.body).toContain('Always start with a verb');
    expect(doc.fileList.sort()).toEqual(['SKILL.md', 'refs/examples.txt']);
    expect((await request(app, 'POST', '/api/skills/commit-style/enabled', { token, body: { enabled: true } })).body.enabled).toBe(true);
    expect((await request(app, 'POST', '/api/skills/nope/enabled', { token, body: { enabled: true } })).status).toBe(404);
  });

  const runAgent = async (body: Record<string, unknown>, script: (n: number, sys: string) => any) => {
    let n = 0; let system = ''; const toolNames: string[][] = [];
    setAgentChatForTests(async (messages: any[], tools: any[]) => { system = messages[0].content; toolNames.push(tools.map(t => t.function.name)); return script(n++, system); });
    const start = await request(app, 'POST', '/api/agent/runs', { token, body: { task: 't', folder: work, ...body } });
    expect(start.status).toBe(201);
    let r: any; for (let i = 0; i < 150; i++) { r = (await request(app, 'GET', `/api/agent/runs/${start.body.id}`, { token })).body; if (r.status !== 'running') break; await new Promise(x => setTimeout(x, 20)); }
    return { run: r, system, toolNames };
  };

  it('a globally enabled skill reaches the agent prompt and read_skill_file reads inside it only', async () => {
    const { run, system, toolNames } = await runAgent({}, n => (n === 0
      ? { content: null, toolCalls: [{ name: 'read_skill_file', args: { skill: 'commit-style', path: 'refs/examples.txt' } }, ], model: 'f' }
      : n === 1 ? { content: null, toolCalls: [{ name: 'read_skill_file', args: { skill: 'commit-style', path: '../../secret.txt' } }], model: 'f' }
      : { content: 'done', toolCalls: [], model: 'f' }));
    expect(system).toContain('Skill: Commit style');
    expect(system).toContain('Always start with a verb');
    expect(system).toContain('refs/examples.txt');
    expect(toolNames[0]).toContain('read_skill_file');
    expect(run.skills).toEqual(['Commit style']);
    const reads = run.steps.filter((s: any) => s.tool === 'read_skill_file');
    expect(reads[0].result).toBe('Add login page');
    expect(reads[1].status).toBe('failed');
    expect(reads[1].result).toMatch(/outside/);
    expect(run.steps.some((s: any) => s.needsApproval)).toBe(false); // reading needs no approval; writes still do (other tests)
  });

  it('a run can pick its own skills (empty list = none) and then has no skill tool', async () => {
    const { system, toolNames, run } = await runAgent({ skills: [] }, () => ({ content: 'ok', toolCalls: [], model: 'f' }));
    expect(system).not.toContain('Skill:');
    expect(toolNames[0]).not.toContain('read_skill_file');
    expect(run.skills).toEqual([]);
  });

  it('a switched-off skill is not used unless the run asks for it by id', async () => {
    await request(app, 'POST', '/api/skills/commit-style/enabled', { token, body: { enabled: false } });
    expect((await runAgent({}, () => ({ content: 'ok', toolCalls: [], model: 'f' }))).system).not.toContain('Skill:');
    expect((await runAgent({ skills: ['commit-style', 'ghost'] }, () => ({ content: 'ok', toolCalls: [], model: 'f' }))).system).toContain('Skill: Commit style');
  });

  it('long skills are cut in the prompt and total size is bounded', () => {
    const big = { id: 'big', name: 'Big', description: '', enabled: true, files: 1, bytes: 1, body: 'x'.repeat(MAX_SKILL_PROMPT * 2), fileList: ['SKILL.md'] };
    const out = skillsPrompt([big, { ...big, id: 'b2' }, { ...big, id: 'b3' }, { ...big, id: 'b4' }]);
    expect(out.length).toBeLessThan(26000);
    expect(out).toContain('read the rest with read_skill_file');
  });

  it('deleting removes the files', async () => {
    expect((await request(app, 'DELETE', '/api/skills/commit-style', { token })).status).toBe(200);
    expect(fs.existsSync(path.join(tmp, 'data', 'skills', 'commit-style'))).toBe(false);
    expect((await request(app, 'GET', '/api/skills/commit-style', { token })).status).toBe(404);
  });
});
