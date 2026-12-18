import assert from 'node:assert/strict';
import fs from 'node:fs';
const s = JSON.parse(fs.readFileSync('settings.json','utf8'));
assert.deepEqual(s, { name: 'demo', retries: 3, tags: ['a','b'], debug: false });
