// Migration: the hub's API key is shown as localhub-… instead of the upstream prefix
// Created: 2026-12-16
//
// DOWN: reversible (puts the old prefix back)
//
// Only the prefix changes; the random part stays. An app already configured with
// the old value has to copy the new one from Connect apps.

import type { Db } from '../types.js';

const swap = (db: Db, from: string, to: string) =>
  db.prepare(`UPDATE settings SET value = ? || substr(value, ?) WHERE key = 'unified_api_key' AND value LIKE ? || '%'`)
    .run(to, from.length + 1, from);

export function up(db: Db): void { swap(db, 'freellmapi-', 'localhub-'); }
export function down(db: Db): void { swap(db, 'localhub-', 'freellmapi-'); }
