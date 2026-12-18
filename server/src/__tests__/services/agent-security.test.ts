import { describe, it, expect } from 'vitest';
import { commandEnv, publicOnlyLookup } from '../../services/agent.js';

describe('commandEnv', () => {
  it('passes only allowlisted names', () => {
    const out = commandEnv({ PATH: '/bin', HOME: '/h', DATABASE_URL: 'postgres://u:p@h/db', GH_PAT: 'x', AWS_ACCESS_KEY_ID: 'k', API_TOKEN: 't', Path: 'C:\\' });
    expect(Object.keys(out).sort()).toEqual(['HOME', 'PATH', 'Path']);
  });
});

describe('publicOnlyLookup', () => {
  const run = (host: string) => new Promise<unknown>(res => publicOnlyLookup(host, { all: true }, (e: unknown, r: unknown) => res(e ?? r)));
  it('refuses a host that resolves to loopback', async () => {
    expect(String(await run('localhost'))).toMatch(/Refused/);
  });
});
