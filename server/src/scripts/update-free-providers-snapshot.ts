// Regenerate the bundled provider list: `npx tsx src/scripts/update-free-providers-snapshot.ts`.
// Fetches the open Free-LLM catalog, keeps what the app can use, and rewrites free-providers-snapshot.ts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { feedUrl, normalizeFeed } from '../services/free-providers.js';

const res = await fetch(feedUrl(), { headers: { 'user-agent': 'localhub' } });
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const feed = normalizeFeed(await res.json());
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../services/free-providers-snapshot.ts');
fs.writeFileSync(out, `import type { FreeFeed } from './free-providers.js';

// Bundled list of free cloud providers, from the open Free-LLM catalog (MIT, github.com/nejib1/Free-LLM).
// Regenerate with: npx tsx src/scripts/update-free-providers-snapshot.ts
export const FREE_PROVIDERS_SNAPSHOT: FreeFeed = ${JSON.stringify(feed, null, 1)};
`);
console.log(`wrote ${feed.providers.length} providers, ${feed.providers.reduce((n, p) => n + p.models.length, 0)} models`);
