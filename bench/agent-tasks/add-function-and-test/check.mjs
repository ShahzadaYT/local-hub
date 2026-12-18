import assert from 'node:assert/strict';
import fs from 'node:fs';
const { slugify } = await import(new URL('file://' + process.cwd() + '/str.js'));
assert.equal(slugify('  Hello, World!  '), 'hello-world');
assert.equal(slugify('A--B__c'), 'a-b-c');
assert.ok(fs.existsSync('slugify.test.mjs'));
