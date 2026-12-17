import { getDb } from '../db/index.js';
import type { AgentRun, ChatMessage } from './agent.js';

// Saved agent conversations (table agent_runs). Saving is best effort: a run
// that cannot be written still runs, it just will not be there after a restart.

export function saveRun(run: AgentRun, messages: ChatMessage[]): void {
  if (!run.root) return;
  try {
    getDb().prepare(`
      INSERT INTO agent_runs (id, root, run_json, messages_json, created_at_ms, updated_at_ms)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET run_json = excluded.run_json, messages_json = excluded.messages_json, updated_at_ms = excluded.updated_at_ms
    `).run(run.id, run.root, JSON.stringify(run), JSON.stringify(messages), run.createdAt, Date.now());
  } catch (e) {
    console.error(`[agent] could not save the conversation: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** A row read back for a run that is not in memory: if it says it is still going, the app was closed under it. */
function revive(json: string): AgentRun {
  const run = JSON.parse(json) as AgentRun;
  if (run.status === 'running' || run.status === 'waiting') {
    run.status = 'stopped';
    // What it had read by then is unknown, so assume it had read something.
    run.readPc = true;
    for (const s of run.steps) if (s.status === 'pending') s.status = 'denied';
    run.steps.push({ id: run.steps.length + 1, at: Date.now(), kind: 'error', text: 'Tandemind was closed before this finished.' });
  }
  return run;
}

export function loadRun(id: string): { run: AgentRun; messages: ChatMessage[] } | null {
  try {
    const row = getDb().prepare('SELECT run_json, messages_json FROM agent_runs WHERE id = ?').get(id) as { run_json: string; messages_json: string } | undefined;
    return row ? { run: revive(row.run_json), messages: JSON.parse(row.messages_json) as ChatMessage[] } : null;
  } catch { return null; }
}

/** Every run of one conversation, oldest first, as stored (the caller prefers live copies). */
export function threadRuns(root: string): AgentRun[] {
  const rows = getDb().prepare('SELECT run_json FROM agent_runs WHERE root = ? ORDER BY created_at_ms, rowid').all(root) as { run_json: string }[];
  return rows.map(r => JSON.parse(r.run_json) as AgentRun);
}

export function reviveStored(run: AgentRun): AgentRun { return revive(JSON.stringify(run)); }

export function listThreads(): { id: string; title: string; folder: string; updatedAt: number }[] {
  const rows = getDb().prepare(`
    SELECT root,
           (SELECT run_json FROM agent_runs f WHERE f.id = a.root) AS first_json,
           MAX(updated_at_ms) AS updated
      FROM agent_runs a GROUP BY root ORDER BY updated DESC
  `).all() as { root: string; first_json: string | null; updated: number }[];
  return rows.flatMap(r => {
    if (!r.first_json) return [];
    const first = JSON.parse(r.first_json) as AgentRun;
    return [{ id: r.root, title: first.task.slice(0, 80), folder: first.folder, updatedAt: r.updated }];
  });
}

export function deleteThread(root: string): boolean {
  return getDb().prepare('DELETE FROM agent_runs WHERE root = ?').run(root).changes > 0;
}
