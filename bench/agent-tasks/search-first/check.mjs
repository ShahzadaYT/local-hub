import assert from 'node:assert/strict';
import fs from 'node:fs';
const { taxRate } = await import('file://' + process.cwd() + '/src/b/money/tax.js');
assert.equal(taxRate(), 0.2);
