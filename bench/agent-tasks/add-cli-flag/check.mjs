import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const r = (...a) => execFileSync(process.execPath,['cli.mjs',...a],{encoding:'utf8'}).trim();
assert.equal(r('bob'), 'hello bob');
assert.equal(r('bob','--shout'), 'HELLO BOB');
assert.equal(r('--shout'), 'HELLO WORLD');
