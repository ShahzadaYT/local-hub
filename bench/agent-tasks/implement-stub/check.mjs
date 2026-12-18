import assert from 'node:assert/strict';
import fs from 'node:fs';
const { isPrime } = await import('file://' + process.cwd() + '/prime.js');
assert.deepEqual([0,1,2,3,4,17,21,97].map(isPrime), [false,false,true,true,false,true,false,true]);
