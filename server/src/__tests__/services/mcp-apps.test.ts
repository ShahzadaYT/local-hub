import { it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connectApp, disconnectApp, listApps, type Env } from '../../services/mcp-apps.js';

let dir: string, env: Env;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-apps-'));
  env = { home: dir, appData: path.join(dir, 'Roaming'), localAppData: path.join(dir, 'Local'), exe: 'C:\\T\\Tandemind.exe', dataDir: path.join(dir, '.tandemind') };
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const json = (p: string) => JSON.parse(fs.readFileSync(p, 'utf8'));

it('adds only its own entry, keeps everything else, and takes only that out again', () => {
  const f = path.join(dir, '.claude.json');
  fs.writeFileSync(f, JSON.stringify({ theme: 'dark', mcpServers: { other: { command: 'x' } } }));
  connectApp('claude-code', 'http://127.0.0.1:31416/mcp', 'k', env);
  expect(json(f)).toEqual({ theme: 'dark', mcpServers: { other: { command: 'x' }, tandemind: { type: 'http', url: 'http://127.0.0.1:31416/mcp', headers: { Authorization: 'Bearer k' } } } });
  expect(listApps(env).find(a => a.id === 'claude-code')!.connected).toBe(true);
  disconnectApp('claude-code', env);
  expect(json(f)).toEqual({ theme: 'dark', mcpServers: { other: { command: 'x' } } });
});

it('leaves a settings file it cannot read exactly as it was', () => {
  fs.mkdirSync(path.join(dir, '.gemini', 'antigravity'), { recursive: true });
  const f = path.join(dir, '.gemini', 'antigravity', 'mcp_config.json');
  fs.writeFileSync(f, '{ not json');
  expect(() => connectApp('antigravity', 'u', 'k', env)).toThrow(/not changed/);
  expect(fs.readFileSync(f, 'utf8')).toBe('{ not json');
});

it('gives Claude Desktop a bridge that runs on Tandemind itself, and says when an app is missing', () => {
  expect(() => connectApp('claude-desktop', 'u', 'k', env)).toThrow(/not found/);
  fs.mkdirSync(path.join(env.appData, 'Claude'), { recursive: true });
  connectApp('claude-desktop', 'u', 'k', env);
  const e = json(path.join(env.appData, 'Claude', 'claude_desktop_config.json')).mcpServers.tandemind;
  expect(e.command).toBe(env.exe);
  expect(e.env).toEqual({ ELECTRON_RUN_AS_NODE: '1', TANDEMIND_URL: 'u', TANDEMIND_KEY: 'k' });
  expect(fs.existsSync(e.args[0])).toBe(true);
});
