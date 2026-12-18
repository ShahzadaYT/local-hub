// Agent benchmark: run each fixture task through the real agent API and grade it with its check script.
// Usage: HUB_URL=http://127.0.0.1:3001 HUB_TOKEN=<dashboard session token> [MODEL=..] [MODE=..] [ONLY=name,name]
//        node bench/agent.mjs [out.json]
// HUB_TOKEN is the dashboard session (POST /api/auth/login returns it), not the HUB_KEY API key.
// Each task lives in bench/agent-tasks/<name>/: task.md (the prompt), files/ (copied to a temp folder the
// agent works in) and check.mjs (run with that temp folder as cwd; exit 0 = pass). The check stays outside
// the agent's folder so the agent cannot edit it.
// Approvals: the runner answers every pending step through POST /runs/:id/approve, the same call the UI
// makes. No server change and no auto-approve flag exist, so nothing new is reachable from the UI.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TASKS_DIR = path.join(HERE, 'agent-tasks');
const FINISHED = new Set(['done', 'stopped', 'limit', 'error']);

export function listTasks(dir = TASKS_DIR, only = null) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(d => d.isDirectory() && (!only || only.includes(d.name)))
    .map(d => d.name).sort();
}

/** Numbers for one finished run. Token counts are not on the run object yet, so they are left null. */
export function scoreRun(run, checkExit, ms) {
  const tools = (run?.steps ?? []).filter(s => s.kind === 'tool');
  return {
    pass: checkExit === 0,
    status: run?.status ?? 'missing',
    modelCalls: run?.modelCalls ?? 0,
    toolCalls: tools.length,
    failedTools: tools.filter(s => s.status === 'failed' || s.status === 'denied').length,
    promptTokens: null,
    completionTokens: null,
    ms,
  };
}

export function summarize(results) {
  const n = results.length;
  const sum = k => results.reduce((a, r) => a + (r[k] ?? 0), 0);
  const passed = results.filter(r => r.pass).length;
  return {
    tasks: n, passed, passRate: n ? passed / n : 0,
    modelCalls: sum('modelCalls'), toolCalls: sum('toolCalls'), failedTools: sum('failedTools'),
    avgMs: n ? Math.round(sum('ms') / n) : 0,
  };
}

export function table(results) {
  const rows = results.map(r => `${r.pass ? 'PASS' : 'FAIL'}  ${r.name.padEnd(24)} ${String(r.status).padEnd(8)} calls ${String(r.modelCalls).padStart(3)}  tools ${String(r.toolCalls).padStart(3)}  failed ${String(r.failedTools).padStart(2)}  ${(r.ms / 1000).toFixed(1)}s`);
  const s = summarize(results);
  rows.push(`${s.passed}/${s.tasks} passed (${Math.round(s.passRate * 100)}%), ${s.modelCalls} model calls, ${s.toolCalls} tool calls, ${s.failedTools} failed, ${(s.avgMs / 1000).toFixed(1)}s avg`);
  return rows.join('\n');
}

async function api(method, p, body) {
  const res = await fetch(`${process.env.HUB_URL ?? 'http://127.0.0.1:3001'}/api/agent${p}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.HUB_TOKEN}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${p}: ${res.status} ${json?.error?.message ?? ''}`);
  return json;
}

async function runTask(name, timeoutMs) {
  const src = path.join(TASKS_DIR, name);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), `agentbench-${name}-`));
  fs.cpSync(path.join(src, 'files'), work, { recursive: true });
  const t0 = Date.now();
  let run = await api('POST', '/runs', {
    task: fs.readFileSync(path.join(src, 'task.md'), 'utf8'), folder: work, maxSteps: 40, cloudHelp: 'off',
    ...(process.env.MODEL ? { model: process.env.MODEL } : {}), ...(process.env.MODE ? { mode: process.env.MODE } : {}),
  });
  while (!FINISHED.has(run.status) && Date.now() - t0 < timeoutMs) {
    await new Promise(r => setTimeout(r, 1000));
    run = await api('GET', `/runs/${run.id}`);
    for (const s of run.steps.filter(s => s.status === 'pending')) {
      await api('POST', `/runs/${run.id}/approve`, { stepId: s.id, approve: true }).catch(() => {});
    }
  }
  if (!FINISHED.has(run.status)) await api('POST', `/runs/${run.id}/stop`).catch(() => {});
  const ms = Date.now() - t0;
  const check = spawnSync(process.execPath, [path.join(src, 'check.mjs')], { cwd: work, encoding: 'utf8', timeout: 60_000 });
  fs.rmSync(work, { recursive: true, force: true });
  return { name, ...scoreRun(run, check.status, ms), checkOutput: (check.stdout + check.stderr).slice(-500) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.env.HUB_TOKEN) { console.error('set HUB_TOKEN (dashboard session token)'); process.exit(1); }
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  const timeoutMs = Number(process.env.TASK_TIMEOUT_MS ?? 15 * 60_000);
  const results = [];
  // One at a time: the agent allows two active runs and the local engine has one slot.
  for (const name of listTasks(TASKS_DIR, only)) {
    try { results.push(await runTask(name, timeoutMs)); }
    catch (e) { results.push({ name, ...scoreRun(null, 1, 0), error: String(e?.message ?? e) }); }
    console.log(table(results.slice(-1)).split('\n')[0]);
  }
  console.log('\n' + table(results));
  const out = process.argv[2];
  if (out) fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), model: process.env.MODEL ?? 'auto', mode: process.env.MODE ?? null, summary: summarize(results), results }, null, 2));
}
