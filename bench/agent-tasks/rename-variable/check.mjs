import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync('calc.js','utf8');
assert.ok(/let total = 0/.test(src) && !/\bx\b/.test(src));
assert.ok(src.includes('xs2'));
const { addAll } = await import('file://' + process.cwd() + '/calc.js');
assert.equal(addAll([1,2,3]), 6);
