import { randomUUID } from 'node:crypto';
import { getDb, getSetting, setSetting } from '../db/index.js';
import { launchRun } from '../routes/agent.js';
import { getRun, stopRun, type AgentRun } from './agent.js';
import { fillPrompt, loadRecipes } from './recipes.js';
import type { Scheduler } from '../lib/scheduler.js';

// Scheduler: runs a recipe daily, weekly or every N hours, in this PC's local
// time. A scheduled run is an ordinary agent run, so writes and commands still
// wait for a person; nothing here can approve anything. The server files the
// finished run in History itself, because no page may be open to do it.

export type When =
  | { every: 'hours'; hours: number }
  | { every: 'day'; time: string }
  | { every: 'week'; time: string; day: number };

export type LastStatus = AgentRun['status'] | 'missed' | 'interrupted';

export interface Schedule {
  id: string;
  recipeId: string;
  values: Record<string, string>;
  when: When;
  enabled: boolean;
  nextAt: number;
  lastAt?: number;
  lastStatus?: LastStatus;
  lastMessage?: string;
  runId?: string;
}

/** A due time older than this was slept or closed through: it is reported, not run late. */
export const GRACE_MS = 10 * 60_000;
/** An unanswered approval holds the single scheduled slot; give it up after this. */
export const MAX_RUN_MS = 6 * 3600_000;
export const MAX_SCHEDULES = 50;
const TICK_MS = 30_000;
const KEY = 'schedules';

export function loadSchedules(): Schedule[] {
  try { const v = JSON.parse(getSetting(KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
const save = (list: Schedule[]) => setSetting(KEY, JSON.stringify(list));
function patch(id: string, p: Partial<Schedule>): void {
  save(loadSchedules().map(s => (s.id === id ? { ...s, ...p } : s)));
}

/** The first due time strictly after `from`. Calendar maths, so 09:00 stays 09:00 across DST. */
export function nextAfter(when: When, from: number): number {
  if (when.every === 'hours') return from + when.hours * 3600_000;
  const [h, m] = when.time.split(':').map(Number);
  const d = new Date(from);
  d.setHours(h, m, 0, 0);
  while (d.getTime() <= from || (when.every === 'week' && d.getDay() !== when.day)) {
    d.setDate(d.getDate() + 1);
    d.setHours(h, m, 0, 0);
  }
  return d.getTime();
}

export function addSchedule(input: { recipeId: string; values: Record<string, string>; when: When }): Schedule {
  const s: Schedule = { id: randomUUID(), ...input, enabled: true, nextAt: nextAfter(input.when, Date.now()) };
  save([...loadSchedules(), s]);
  return s;
}

export function removeSchedule(id: string): boolean {
  const list = loadSchedules();
  const s = list.find(x => x.id === id);
  if (!s) return false;
  if (s.runId) stopRun(s.runId);
  save(list.filter(x => x.id !== id));
  return true;
}

export function setScheduleEnabled(id: string, enabled: boolean): boolean {
  const s = loadSchedules().find(x => x.id === id);
  if (!s) return false;
  patch(id, enabled ? { enabled, nextAt: nextAfter(s.when, Date.now()) } : { enabled });
  return true;
}

function fileInHistory(name: string, run: AgentRun): void {
  const lines = [`**Working folder:** \`${run.folder}\``, ''];
  for (const s of run.steps) {
    if (s.kind === 'tool') lines.push(`- ${s.tool} ${JSON.stringify(s.args ?? {}).slice(0, 400)} — ${s.status === 'denied' ? 'refused' : s.status === 'failed' ? 'failed' : 'ok'}`);
    else if (s.kind === 'error') lines.push('', `_${s.text}_`);
    else if (s.kind === 'final' && s.text) lines.push('', s.text);
  }
  const model = [...run.steps].reverse().find(s => s.model)?.model;
  const messages = [
    { role: 'user', content: run.task },
    { role: 'assistant', content: lines.join('\n'), ...(model ? { meta: { model } } : {}) },
  ];
  const now = Date.now();
  getDb().prepare(`
    INSERT INTO playground_conversations (title, messages_json, model, system_prompt, created_at_ms, updated_at_ms)
    VALUES (?, ?, NULL, NULL, ?, ?)
  `).run(`Scheduled: ${name}`.slice(0, 80), JSON.stringify(messages), now, now);
}

/** The run each schedule has going, so the next tick can see it end. In memory, like the runs. */
const live = new Map<string, { run: AgentRun; name: string; startedAt: number }>();

/** Start one schedule's recipe now. Throws with a plain message if it cannot. */
export function fire(id: string, port: number, now = Date.now()): AgentRun {
  const s = loadSchedules().find(x => x.id === id);
  if (!s) throw new Error('Schedule not found');
  if (live.size > 0) throw new Error(live.has(id) ? 'This one is already running' : 'Another scheduled run is still going');
  const recipe = loadRecipes().find(r => r.id === s.recipeId);
  if (!recipe) throw new Error('Its recipe was deleted');
  const run = launchRun(port, {
    task: fillPrompt(recipe.prompt, s.values), folder: recipe.folder, mode: recipe.mode, maxSteps: recipe.maxSteps,
    allowWeb: recipe.allowWeb, skills: recipe.skills, extensions: recipe.extensions, cloudHelp: 'ask',
  }, { scheduled: true });
  live.set(id, { run, name: recipe.name, startedAt: now });
  patch(id, { runId: run.id, lastAt: now, lastStatus: 'running', lastMessage: undefined });
  return run;
}

/** One pass of the timer: file what finished, start what is due, report what was missed. */
export function tick(port: number, now = Date.now()): void {
  for (const [id, l] of live) {
    if (l.run.status === 'running' || l.run.status === 'waiting') {
      if (now - l.startedAt > MAX_RUN_MS) stopRun(l.run.id);
      continue;
    }
    live.delete(id);
    fileInHistory(l.name, l.run);
    patch(id, { runId: undefined, lastStatus: l.run.status });
  }
  for (const s of loadSchedules()) {
    // Left over from before a restart: the run lived in memory and is gone.
    if (s.runId && !live.has(s.id) && !getRun(s.runId)) patch(s.id, { runId: undefined, lastStatus: 'interrupted', lastMessage: 'Tandemind was closed before it finished' });
    if (!s.enabled || s.nextAt > now) continue;
    if (now - s.nextAt > GRACE_MS) {
      patch(s.id, { nextAt: nextAfter(s.when, now), lastStatus: 'missed', lastMessage: 'This PC was asleep, Tandemind was closed, or another scheduled run was still going' });
      continue;
    }
    if (live.size > 0) continue; // stays due and is retried until the grace period ends
    patch(s.id, { nextAt: nextAfter(s.when, now) });
    try { fire(s.id, port, now); } catch (e) {
      patch(s.id, { lastAt: now, lastStatus: 'error', lastMessage: e instanceof Error ? e.message : String(e) });
    }
  }
}

export function startSchedules(scheduler: Scheduler, port: number): () => void {
  return scheduler.every(TICK_MS, () => {
    try { tick(port); } catch (e) { console.error(`[schedules] ${e instanceof Error ? e.message : String(e)}`); }
  }, { name: 'recipe-schedules' });
}

export function resetSchedulesForTests(): void { live.clear(); }
