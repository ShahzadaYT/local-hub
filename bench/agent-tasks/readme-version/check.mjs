import assert from 'node:assert/strict';
import fs from 'node:fs';
const r = fs.readFileSync('README.md','utf8');
assert.match(r, /Version: 2\.4\.1/);
assert.match(r, /A small tool\./);
