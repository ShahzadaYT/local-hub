import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
for (const f of ['users.js','api.js','main.mjs']) assert.ok(!fs.readFileSync(f,'utf8').includes('getUsr'), f);
assert.equal(execFileSync(process.execPath,['main.mjs'],{encoding:'utf8'}).trim(), '1 u2');
