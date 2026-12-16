// Migration: saved agent conversations
// Created: 2026-12-16
//
// DOWN: reversible (drops saved agent conversations)
//
// One row per agent run. `root` is the id of the first run in the conversation,
// so a conversation is every row sharing a root. run_json is what the page draws
// (task, steps, status); messages_json is what the model has seen, which is what
// a follow-up after a restart needs.

import type { Db } from '../types.js';

export function up(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      root TEXT NOT NULL,
      run_json TEXT NOT NULL,
      messages_json TEXT NOT NULL DEFAULT '[]',
      created_at_ms INTEGER NOT NULL,
      updated_at_ms INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_agent_runs_root ON agent_runs(root, created_at_ms);
  `);
}

export function down(db: Db): void {
  db.exec(`
    DROP INDEX IF EXISTS idx_agent_runs_root;
    DROP TABLE IF EXISTS agent_runs;
  `);
}
