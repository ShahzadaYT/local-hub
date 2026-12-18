import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
execFileSync(process.execPath, ['test.mjs']);
assert.match(fs.readFileSync('test.mjs','utf8'), /sumTo\(4\), 10/);
