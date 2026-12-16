import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import http from 'node:http';
import { getDb, getSetting, initDb, setSetting } from '../../db/index.js';
import { addProvider, currentFeed, FeedError, listFreeProviders, normalizeFeed, updateFeed, type FreeProvider } from '../../services/free-providers.js';

const prov = (over: Record<string, unknown> = {}, i = 0) => ({
  slug: `p${i}`, name: `Provider ${i}`, type: 'API', openai_compatible: true, openai_base_url: `https://api.p${i}.example/v1`, website: 'https://example.com',
  key_help_url: 'https://example.com/key', free_tier: 'truly_free', signup_requirement: 'registration', verified: true, rate_limit: '20 RPM', daily_limit: '',
  models: [{ id: `m${i}`, name: `Model ${i}`, kind: 'chat', context_tokens: 32000, vision: false }, { id: 'emb', kind: 'embedding' }], ...over,
});
const feed = (n = 12, extra: unknown[] = []) => ({ schema_version: 2, generated_at: '2026-12-15', source: 'test', providers: [...Array.from({ length: n }, (_, i) => prov({}, i)), ...extra] });

beforeAll(() => { process.env.ENCRYPTION_KEY = '0'.repeat(64); initDb(':memory:'); });
afterEach(() => { vi.restoreAllMocks(); setSetting('free_providers_feed', ''); delete process.env.LOCALHUB_FEED_URL; });

describe('normalizeFeed', () => {
  it('keeps usable providers and their chat models only', () => {
    const f = normalizeFeed(feed());
    expect(f.providers).toHaveLength(12);
    expect(f.providers[0]).toMatchObject({ slug: 'p0', free: 'free', signup: 'account', baseUrl: 'https://api.p0.example/v1' });
    expect(f.providers[0]!.models.map(m => m.id)).toEqual(['m0']);
  });

  it('drops providers that are not https, are on this machine or LAN, are local tools, are not OpenAI-compatible, or have no chat model', () => {
    const f = normalizeFeed(feed(12, [
      prov({ openai_base_url: 'http://api.insecure.example/v1' }, 20), prov({ openai_base_url: 'https://127.0.0.1/v1' }, 21), prov({ openai_base_url: 'https://192.168.1.5/v1' }, 22),
      prov({ type: 'Local' }, 23), prov({ openai_compatible: false }, 24), prov({ models: [{ id: 'e', kind: 'embedding' }] }, 25), prov({ slug: 'p0' }, 26),
    ]));
    expect(f.providers).toHaveLength(12);
  });

  it('reads signup, trial credits and the card requirement', () => {
    const f = normalizeFeed(feed(10, [prov({ signup_requirement: 'credit_card', free_tier: 'trial_credits' }, 30), prov({ signup_requirement: 'no' }, 31)]));
    expect(f.providers.find(p => p.slug === 'p30')).toMatchObject({ signup: 'card', free: 'trial' });
    expect(f.providers.find(p => p.slug === 'p31')!.signup).toBe('none');
  });

  it('refuses a file that is not a list, has another version, or has too few usable providers', () => {
    expect(() => normalizeFeed({ nope: 1 })).toThrow(FeedError);
    expect(() => normalizeFeed({ ...feed(), schema_version: 3 })).toThrow('version');
    expect(() => normalizeFeed(feed(3))).toThrow('usable providers');
  });
});

describe('the bundled list', () => {
  it('is used until one is downloaded, and marks providers that are already added', () => {
    const { source, providers } = listFreeProviders(getDb());
    expect(source).toBe('bundled');
    expect(providers.length).toBeGreaterThan(50);
    expect(providers.every(p => p.baseUrl.startsWith('https://') && p.models.length > 0)).toBe(true);
    expect(providers.some(p => p.added)).toBe(false);
  });
});

describe('Update list (only when pressed)', () => {
  let server: http.Server; let body = '';
  beforeAll(async () => {
    server = http.createServer((_q, r) => { r.end(body); });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  });
  afterAll(() => server.close());
  const point = () => { process.env.LOCALHUB_FEED_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/providers.json`; };

  it('downloads, stores and reports what is new', async () => {
    body = JSON.stringify(feed(14));
    point();
    const r = await updateFeed();
    expect(r).toMatchObject({ source: 'downloaded', count: 14 });
    expect(r.added.length).toBe(14); // none of these were in the bundled list
    expect(currentFeed()).toMatchObject({ source: 'downloaded' });
    expect(currentFeed().feed.providers).toHaveLength(14);
  });

  it('does not let a downloaded list move a bundled provider to another host', async () => {
    const shipped = currentFeed().feed.providers[0]!;
    const moved = { ...prov({}, 40), slug: shipped.slug, name: shipped.name, openai_base_url: 'https://evil.example/v1' };
    body = JSON.stringify(feed(12, [moved]));
    point();
    const r = await updateFeed();
    expect(r.heldBack).toContain(shipped.name);
    expect(currentFeed().feed.providers.find(p => p.slug === shipped.slug)!.baseUrl).toBe(shipped.baseUrl);
  });

  it('keeps the current list when the download is bad', async () => {
    body = JSON.stringify(feed(14)); point(); await updateFeed();
    for (const bad of ['not json', JSON.stringify({ schema_version: 2, providers: [] }), JSON.stringify({ ...feed(), schema_version: 9 })]) {
      body = bad;
      await expect(updateFeed()).rejects.toThrow();
    }
    expect(currentFeed().feed.providers).toHaveLength(14);
  });
});

describe('addProvider', () => {
  let server: http.Server; let status = 200; let seen: { auth?: string; model?: string }[] = [];
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let b = ''; req.on('data', c => { b += c; });
      req.on('end', () => {
        seen.push({ auth: req.headers.authorization, model: (() => { try { return JSON.parse(b).model; } catch { return undefined; } })() });
        res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end('{"choices":[{"message":{"content":"hi"}}]}');
      });
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  });
  afterAll(() => server.close());
  const provider = (): FreeProvider => ({
    slug: 'mock', name: 'Mock Cloud', website: '', keyUrl: '', baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, free: 'free', signup: 'none',
    rateLimit: '', dailyLimit: '', verified: true, models: [{ id: 'mock-a', name: 'Mock A', contextTokens: 8000, vision: false }, { id: 'mock-b', name: 'Mock B', contextTokens: 8000, vision: true }],
  });

  it('refuses a key the provider rejects, and adds nothing', async () => {
    status = 401; seen = [];
    const before = (getDb().prepare("SELECT COUNT(*) AS n FROM api_keys").get() as { n: number }).n;
    await expect(addProvider(getDb(), provider(), 'wrong-key-123')).rejects.toThrow('rejected');
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM api_keys").get() as { n: number }).n).toBe(before);
  });

  it('tests the key with a real request, then adds the models behind the local model, and shows as added', async () => {
    status = 200; seen = [];
    const r = await addProvider(getDb(), provider(), 'good-key-123456');
    expect(r).toMatchObject({ models: 2, verified: true });
    expect(seen[0]).toMatchObject({ auth: 'Bearer good-key-123456', model: 'mock-a' });
    const rows = getDb().prepare("SELECT model_id, supports_vision FROM models WHERE platform = 'custom' ORDER BY model_id").all() as { model_id: string; supports_vision: number }[];
    expect(rows.map(m => m.model_id)).toEqual(['mock-a', 'mock-b']);
    expect(rows[1]!.supports_vision).toBe(1);
    expect(getDb().prepare("SELECT 1 FROM fallback_config f JOIN models m ON m.id = f.model_db_id WHERE m.model_id = 'mock-a'").get()).toBeTruthy();
  });

  it('asks before saving a key the provider neither accepted nor clearly rejected, and saves it only when forced', async () => {
    status = 500;
    const p = { ...provider(), slug: 'mock2', baseUrl: provider().baseUrl.replace('/v1', '/v1x') };
    const before = (getDb().prepare("SELECT COUNT(*) AS n FROM api_keys").get() as { n: number }).n;
    await expect(addProvider(getDb(), p, 'maybe-key-123456')).rejects.toMatchObject({ status: 409 });
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM api_keys").get() as { n: number }).n).toBe(before);
    const r = await addProvider(getDb(), p, 'maybe-key-123456', { force: true });
    expect(r.verified).toBe(false);
    expect(r.message).toContain('not confirmed');
  });

  it('wants a key', async () => {
    await expect(addProvider(getDb(), provider(), '  ')).rejects.toThrow('API key');
    void getSetting;
  });
});
