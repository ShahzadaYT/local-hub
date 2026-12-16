import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getDb, initDb } from '../../db/index.js';
import { connectLocalBackend, LocalLaneError, localStatus, setReviewModel } from '../../services/local-lane.js';
import { getRoutingStrategy } from '../../services/router.js';
import { discoverEndpointModels } from '../../services/model-discovery.js';

vi.mock('../../services/model-discovery.js', async () => {
  const actual = await vi.importActual('../../services/model-discovery.js');
  return { ...actual, discoverEndpointModels: vi.fn() };
});

const discover = discoverEndpointModels as unknown as ReturnType<typeof vi.fn>;

describe('local lane', () => {
  beforeEach(() => {
    process.env.DEV_MODE = 'true';
    process.env.NODE_ENV = 'test';
    initDb(':memory:');
    vi.clearAllMocks();
  });

  it('registers discovered local models and ranks them before every cloud model', async () => {
    discover.mockResolvedValue([{ id: 'local-a', ownedBy: null }, { id: 'local-b', ownedBy: null }]);
    const db = getDb();
    const cloudMin = (db.prepare('SELECT MIN(priority) AS m FROM fallback_config').get() as { m: number }).m;

    const res = await connectLocalBackend(db, { baseUrl: 'http://127.0.0.1:8888/v1/' });

    expect(res.baseUrl).toBe('http://127.0.0.1:8888/v1');
    expect(res.models.map(m => m.id).sort()).toEqual(['local-a', 'local-b']);
    const rows = db.prepare(`
      SELECT m.model_id, f.priority FROM fallback_config f JOIN models m ON m.id = f.model_db_id
      WHERE m.platform = 'custom' ORDER BY f.priority`).all() as { model_id: string; priority: number }[];
    expect(rows.map(r => r.model_id)).toEqual(['local-a', 'local-b']);
    expect(Math.max(...rows.map(r => r.priority))).toBeLessThan(cloudMin);
    expect(getRoutingStrategy()).toBe('priority');
  });

  it('is idempotent: connecting twice does not duplicate models', async () => {
    discover.mockResolvedValue([{ id: 'local-a', ownedBy: null }]);
    const db = getDb();
    await connectLocalBackend(db, { baseUrl: 'http://127.0.0.1:8888/v1' });
    await connectLocalBackend(db, { baseUrl: 'http://127.0.0.1:8888/v1' });
    const n = db.prepare("SELECT COUNT(*) AS n FROM models WHERE platform = 'custom'").get() as { n: number };
    expect(n.n).toBe(1);
  });

  it('refuses a public URL (that is a cloud provider, not the local lane)', async () => {
    await expect(connectLocalBackend(getDb(), { baseUrl: 'https://api.example.com/v1' }))
      .rejects.toBeInstanceOf(LocalLaneError);
    expect(discover).not.toHaveBeenCalled();
  });

  it('fails clearly when the backend has no model loaded', async () => {
    discover.mockResolvedValue([]);
    await expect(connectLocalBackend(getDb(), { baseUrl: 'http://127.0.0.1:8888/v1' }))
      .rejects.toMatchObject({ status: 409 });
  });

  it('status reports reachable and unreachable local backends', async () => {
    const db = getDb();
    discover.mockResolvedValue([{ id: 'local-a', ownedBy: null }]);
    await connectLocalBackend(db, { baseUrl: 'http://127.0.0.1:8888/v1' });

    const up = await localStatus(db);
    expect(up.endpoints).toHaveLength(1);
    expect(up.endpoints[0]).toMatchObject({ baseUrl: 'http://127.0.0.1:8888/v1', reachable: true, registered: ['local-a'], live: ['local-a'] });

    discover.mockRejectedValue(new Error('ECONNREFUSED'));
    const down = await localStatus(db);
    expect(down.endpoints[0]).toMatchObject({ reachable: false, live: [], registered: ['local-a'] });
    expect(down.endpoints[0].error).toContain('ECONNREFUSED');
  });

  it('review model: set, clear, reject unknown', async () => {
    const db = getDb();
    const anyModel = (db.prepare("SELECT model_id FROM models WHERE platform != 'custom' LIMIT 1").get() as { model_id: string }).model_id;
    setReviewModel(db, anyModel);
    expect((await localStatus(db)).reviewModel).toBe(anyModel);
    setReviewModel(db, null);
    expect((await localStatus(db)).reviewModel).toBeNull();
    expect(() => setReviewModel(db, 'no-such-model')).toThrow(LocalLaneError);
  });
});

describe('a brand-new install', () => {
  it('does not count the built-in web search as a cloud model to chat with', async () => {
    const { initDb, getDb } = await import('../../db/index.js');
    const { ensureBuiltInSearch } = await import('../../services/search.js');
    const { localStatus } = await import('../../services/local-lane.js');
    initDb(':memory:');
    ensureBuiltInSearch();
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM api_keys WHERE enabled = 1').get()).toEqual({ n: 1 });
    expect((await localStatus(getDb())).cloudKeys).toBe(0);
  });
});
