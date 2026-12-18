import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
assert.ok(!fs.readFileSync('lib.js','utf8').includes('legacyFormat'));
assert.equal(execFileSync(process.execPath,['main.mjs'],{encoding:'utf8'}).trim(), '42');
