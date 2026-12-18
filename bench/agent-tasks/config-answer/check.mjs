import assert from 'node:assert/strict';
import fs from 'node:fs';
assert.equal(fs.readFileSync('answer.txt','utf8').trim(), '8443');
