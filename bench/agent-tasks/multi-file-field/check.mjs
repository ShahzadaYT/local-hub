import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
assert.equal(execFileSync(process.execPath,['main.mjs'],{encoding:'utf8'}).trim(), 'ann <a@b.c>');
