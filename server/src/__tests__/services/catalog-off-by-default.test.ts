import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb } from '../../db/index.js';
import { catalogEnabled, catalogFetch, refreshLicenseStatus, startCatalogSync, stopCatalogSync, syncCatalog, validateLicenseKey } from '../../services/catalog-sync.js';
import { mintDashboardToken } from '../helpers/auth.js';

// Tandemind must not phone home: no catalog sync, no license check, no Wrapped upload,
// unless someone points a setting at a server on purpose.

let app: Express;
let fetchSpy: ReturnType<typeof vi.spyOn>;
const origFetch = global.fetch;

beforeAll(() => {
  process.env.ENCRYPTION_KEY = '0'.repeat(64);
  initDb(':memory:');
  app = createApp();
});
afterEach(() => { vi.unstubAllEnvs(); fetchSpy?.mockRestore(); stopCatalogSync(); });
afterAll(() => { vi.restoreAllMocks(); });

function withDefaults() {
  vi.stubEnv('LOCALHUB_CATALOG', '');
  vi.stubEnv('CATALOG_BASE_URL', undefined as unknown as string);
  vi.stubEnv('WRAPPED_SERVICE_URL', undefined as unknown as string);
  fetchSpy = vi.spyOn(global, 'fetch').mockImplementation((url, init) => origFetch(url as any, init as any));
}
const outbound = () => fetchSpy.mock.calls.map(c => String(c[0])).filter(u => /freellmapi\.co/.test(u));

describe('no calls home by default', () => {
  it('is off unless a catalog server is named', () => {
    withDefaults();
    expect(catalogEnabled()).toBe(false);
    vi.stubEnv('CATALOG_BASE_URL', 'http://127.0.0.1:9');
    expect(catalogEnabled()).toBe(true);
  });

  it('catalog sync, license check and activation make no request', async () => {
    withDefaults();
    expect((await syncCatalog(true)).ok).toBe(true);
    expect(await validateLicenseKey('LICENSE-KEY-123')).toBeNull();
    expect(await refreshLicenseStatus()).toBeNull();
    await expect(catalogFetch('https://api.freellmapi.co/v1/latest')).rejects.toThrow('switched off');
    expect(outbound()).toEqual([]);
  });

  it('does not schedule polling at start-up', () => {
    withDefaults();
    const scheduled: string[] = [];
    startCatalogSync({ after: () => { scheduled.push('after'); return () => {}; }, every: () => { scheduled.push('every'); return () => {}; } } as never);
    expect(scheduled).toEqual([]);
  });

  it('Wrapped reports inactive and refuses to upload usage', async () => {
    withDefaults();
    const server = app.listen(0, '127.0.0.1');
    await new Promise(r => server.once('listening', r));
    try {
      const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const headers = { authorization: `Bearer ${mintDashboardToken()}`, 'content-type': 'application/json' };
      const state = await (await origFetch(`${base}/api/analytics/wrapped/status`, { headers })).json() as { active: boolean };
      expect(state.active).toBe(false);
      const make = await origFetch(`${base}/api/analytics/wrapped/video`, { method: 'POST', headers, body: '{}' });
      expect(make.status).toBe(404);
      expect((await origFetch(`${base}/api/premium`, { headers })).status).toBe(404); // the Premium page's API is gone
      expect(outbound()).toEqual([]);
    } finally { server.close(); }
  });
});
