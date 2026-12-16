import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb } from '../../db/index.js';
import {
  McpConnection, MASK, loadExtensions, mergeSecrets, openEnabledExtensions, publicExtension, saveExtensions, slug, testExtension,
  type ExtensionConfig,
} from '../../services/mcp-client.js';

const mock = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/mock-mcp-server.mjs');
const stdio = (over: Partial<ExtensionConfig> = {}): ExtensionConfig => ({ id: 'a', name: 'Mock Server', transport: 'stdio', command: process.execPath, args: [mock], enabled: true, ...over });

beforeAll(() => { process.env.ENCRYPTION_KEY = '0'.repeat(64); initDb(':memory:'); });

describe('MCP client over stdio', () => {
  it('lists tools and calls them', async () => {
    const c = new McpConnection(stdio());
    await c.connect();
    try {
      expect((await c.listTools()).map(t => t.name)).toEqual(['echo', 'add', 'boom', 'env']);
      expect(await c.callTool('echo', { text: 'hi' })).toBe('hi');
      expect(await c.callTool('add', { a: 2, b: 3 })).toBe('5');
      await expect(c.callTool('boom', {})).rejects.toThrow('boom happened');
    } finally { c.close(); }
  });

  it('does not hand the hub environment to the extension, only what was configured', async () => {
    process.env.HUB_SECRET_FOR_TEST = 'leak';
    const c = new McpConnection(stdio({ env: { WANTED: 'yes' } }));
    await c.connect();
    try {
      expect(await c.callTool('env', { name: 'HUB_SECRET_FOR_TEST' })).toBe('unset');
      expect(await c.callTool('env', { name: 'ENCRYPTION_KEY' })).toBe('unset');
      expect(await c.callTool('env', { name: 'WANTED' })).toBe('yes');
    } finally { c.close(); delete process.env.HUB_SECRET_FOR_TEST; }
  });

  it('Test reports tools, or a readable error for a command that does not exist or exits', async () => {
    const ok = await testExtension(stdio());
    expect(ok.ok && ok.tools.length).toBe(4);
    const missing = await testExtension(stdio({ command: 'definitely-not-a-real-command-xyz', args: [] }));
    expect(missing.ok).toBe(false);
    const exits = await testExtension(stdio({ args: ['-e', 'process.exit(3)'] }));
    expect(exits.ok === false && exits.error).toMatch(/exited|code/);
  });

  it('a stop signal ends a call', async () => {
    const c = new McpConnection(stdio({ args: ['-e', "require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(m.method==='initialize')process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{}})+'\\n')})"] }));
    await c.connect();
    const ctl = new AbortController();
    const p = c.callTool('echo', {}, ctl.signal);
    setTimeout(() => ctl.abort(), 100);
    await expect(p).rejects.toThrow('stopped');
    c.close();
  });
});

describe('MCP client over HTTP', () => {
  let server: http.Server; let url = ''; let sawHeader = '';
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = ''; req.on('data', d => (body += d)); req.on('end', () => {
        sawHeader = String(req.headers['x-test'] ?? '');
        const m = JSON.parse(body);
        if (m.id === undefined) { res.writeHead(202); return res.end(); }
        const result = m.method === 'initialize' ? { protocolVersion: '2025-03-26' }
          : m.method === 'tools/list' ? { tools: [{ name: 'ping', description: 'p', inputSchema: { type: 'object' } }] }
          : { content: [{ type: 'text', text: 'pong' }] };
        const payload = JSON.stringify({ jsonrpc: '2.0', id: m.id, result });
        // tools/call answers as an SSE stream, the rest as plain JSON
        if (m.method === 'tools/call') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`event: message\ndata: ${payload}\n\n`); }
        else { res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 's1' }); res.end(payload); }
      });
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
    url = `http://127.0.0.1:${(server.address() as any).port}/mcp`;
  });
  afterAll(() => { server.close(); });

  it('handles JSON and SSE replies and sends the configured headers', async () => {
    const c = new McpConnection({ id: 'h', name: 'h', transport: 'http', url, headers: { 'x-test': 'abc' }, enabled: true });
    await c.connect();
    expect((await c.listTools())[0].name).toBe('ping');
    expect(await c.callTool('ping', {})).toBe('pong');
    expect(sawHeader).toBe('abc');
  });

  it('reports a dead URL as a failed test', async () => {
    const r = await testExtension({ id: 'x', name: 'x', transport: 'http', url: 'http://127.0.0.1:1/mcp', enabled: true });
    expect(r.ok).toBe(false);
  });
});

describe('store and agent exposure', () => {
  it('stores encrypted, masks secrets, keeps a stored secret when the mask comes back', () => {
    const e = stdio({ env: { API_KEY: 'super-secret' }, headers: { Authorization: 'Bearer zzz' } });
    saveExtensions([e]);
    expect(loadExtensions()[0].env!.API_KEY).toBe('super-secret');
    expect(JSON.stringify(publicExtension(e))).not.toContain('super-secret');
    expect(publicExtension(e).env).toEqual({ API_KEY: MASK });
    expect(mergeSecrets({ API_KEY: MASK, NEW: 'v' }, e.env)).toEqual({ API_KEY: 'super-secret', NEW: 'v' });
    expect(slug('My Server!')).toBe('my_server');
  });

  it('opens only enabled extensions and names tools ext_<server>_<tool>; a broken one is reported, not fatal', async () => {
    const list = [stdio({ id: '1', name: 'Mock Server' }), stdio({ id: '2', name: 'Off', enabled: false }), stdio({ id: '3', name: 'Broken', command: 'definitely-not-a-real-command-xyz', args: [] })];
    const ext = await openEnabledExtensions(list);
    try {
      expect(ext.tools.map(t => t.name)).toEqual(['ext_mock_server_echo', 'ext_mock_server_add', 'ext_mock_server_boom', 'ext_mock_server_env']);
      expect(ext.errors).toHaveLength(1);
      expect(ext.errors[0]).toContain('Broken');
      expect(await ext.call('ext_mock_server_add', { a: 1, b: 1 }, new AbortController().signal)).toBe('2');
    } finally { ext.close(); }
  });
});
