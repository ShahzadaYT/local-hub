import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { listTasks, scoreRun, summarize, table, TASKS_DIR } from './agent.mjs';

test('scoreRun counts tool calls and failures, and passes only on exit 0', () => {
  const run = { status: 'done', modelCalls: 4, steps: [
    { kind: 'model' }, { kind: 'tool', status: 'done' }, { kind: 'tool', status: 'failed' }, { kind: 'tool', status: 'denied' }, { kind: 'final' },
  ] };
  assert.deepEqual(scoreRun(run, 0, 1500), { pass: true, status: 'done', modelCalls: 4, toolCalls: 3, failedTools: 2, promptTokens: null, completionTokens: null, ms: 1500 });
  assert.equal(scoreRun(run, 1, 0).pass, false);
  assert.equal(scoreRun(run, null, 0).pass, false); // check timed out
  assert.equal(scoreRun(null, 1, 0).status, 'missing');
});

test('summarize and table total the results', () => {
  const r = [{ name: 'a', pass: true, status: 'done', modelCalls: 2, toolCalls: 3, failedTools: 0, ms: 1000 },
             { name: 'b', pass: false, status: 'limit', modelCalls: 6, toolCalls: 5, failedTools: 1, ms: 3000 }];
  assert.deepEqual(summarize(r), { tasks: 2, passed: 1, passRate: 0.5, modelCalls: 8, toolCalls: 8, failedTools: 1, avgMs: 2000 });
  assert.deepEqual(summarize([]).passRate, 0);
  assert.match(table(r), /1\/2 passed \(50%\)/);
});

test('every fixture has task.md, files/ and check.mjs', () => {
  const names = listTasks();
  assert.ok(names.length >= 15);
  for (const n of names) for (const f of ['task.md', 'files', 'check.mjs']) assert.ok(fs.existsSync(path.join(TASKS_DIR, n, f)), `${n}/${f}`);
  assert.deepEqual(listTasks(TASKS_DIR, ['fix-json']), ['fix-json']);
});
