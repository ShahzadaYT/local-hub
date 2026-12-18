import assert from 'node:assert/strict';
import { sumTo } from './sum.js';
assert.equal(sumTo(4), 10);
assert.equal(sumTo(1), 1);
console.log('ok');
