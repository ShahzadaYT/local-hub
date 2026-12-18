import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// "Connect" on the Connect apps page: add Tandemind to another app's MCP settings, so nobody has
// to paste config. Only the `tandemind` entry is ever added or removed, the file is backed up
// first, and a settings file that does not parse is left alone.

export type AppId = 'claude-code' | 'claude-desktop' | 'antigravity' | 'cursor' | 'windsurf';
export interface AppStatus { id: AppId; name: string; found: boolean; connected: boolean }

export interface Env { home: string; appData: string; localAppData: string; exe: string; dataDir: string }
export function systemEnv(): Env {
  const home = os.homedir();
  return {
    home,
    appData: process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming'),
    localAppData: process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local'),
    exe: process.execPath,
    dataDir: path.join(home, '.tandemind'),
  };
}

function files(id: AppId, env: Env): string[] {
  if (id === 'claude-code') return [path.join(env.home, '.claude.json')];
  if (id === 'antigravity') return [path.join(env.home, '.gemini', 'antigravity', 'mcp_config.json')];
  if (id === 'cursor') return [path.join(env.home, '.cursor', 'mcp.json')];
  if (id === 'windsurf') return [path.join(env.home, '.codeium', 'windsurf', 'mcp_config.json')];
  // Claude Desktop keeps its settings in Roaming, or inside its package folder when installed from the Store.
  const dirs = [path.join(env.appData, 'Claude')];
  try {
    for (const p of fs.readdirSync(path.join(env.localAppData, 'Packages'))) {
      if (/^Claude_/i.test(p)) dirs.push(path.join(env.localAppData, 'Packages', p, 'LocalCache', 'Roaming', 'Claude'));
    }
  } catch { /* no Store apps folder */ }
  return dirs.filter(d => fs.existsSync(d)).map(d => path.join(d, 'claude_desktop_config.json'));
}

function found(id: AppId, env: Env): boolean {
  if (id === 'claude-code') return fs.existsSync(path.join(env.home, '.claude.json')) || fs.existsSync(path.join(env.home, '.claude'));
  if (id === 'antigravity') return fs.existsSync(path.join(env.home, '.gemini', 'antigravity'));
  if (id === 'cursor') return fs.existsSync(path.join(env.home, '.cursor'));
  if (id === 'windsurf') return fs.existsSync(path.join(env.home, '.codeium', 'windsurf'));
  return files(id, env).length > 0;
}

function read(file: string): Record<string, any> | null {
  if (!fs.existsSync(file)) return {};
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim();
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch { return null; }
}

// Claude Desktop only starts local programs, so it gets this small bridge, run by Tandemind's own
// executable (ELECTRON_RUN_AS_NODE). It passes each message to the MCP address and prints the reply.
const BRIDGE = `const url = process.env.TANDEMIND_URL, key = process.env.TANDEMIND_KEY;
const out = m => process.stdout.write(JSON.stringify(m) + '\\n');
let buf = '', open = 0, ended = false;
const done = () => { if (ended && open === 0) process.exit(0); };
async function handle(line) {
  let msg; try { msg = JSON.parse(line); } catch { return; }
  open++;
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + key }, body: line });
    const t = (await r.text()).trim();
    if (t && msg.id !== undefined) out(JSON.parse(t));
  } catch (e) {
    if (msg.id !== undefined) out({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Tandemind is not running. Open the Tandemind app and try again.' } });
  } finally { open--; done(); }
}
process.stdin.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) handle(l); } });
process.stdin.on('end', () => { ended = true; done(); });
`;

function entry(id: AppId, url: string, key: string, env: Env): object {
  if (id === 'claude-code') return { type: 'http', url, headers: { Authorization: `Bearer ${key}` } };
  if (id === 'antigravity' || id === 'windsurf') return { serverUrl: url, headers: { Authorization: `Bearer ${key}` } };
  if (id === 'cursor') return { url, headers: { Authorization: `Bearer ${key}` } };
  fs.mkdirSync(env.dataDir, { recursive: true });
  const bridge = path.join(env.dataDir, 'mcp-bridge.cjs');
  fs.writeFileSync(bridge, BRIDGE);
  return { command: env.exe, args: [bridge], env: { ELECTRON_RUN_AS_NODE: '1', TANDEMIND_URL: url, TANDEMIND_KEY: key } };
}

const NAMES: Record<AppId, string> = { 'claude-code': 'Claude Code', 'claude-desktop': 'Claude Desktop', antigravity: 'Antigravity', cursor: 'Cursor', windsurf: 'Windsurf' };
export const APP_IDS = Object.keys(NAMES) as AppId[];

export function listApps(env: Env = systemEnv()): AppStatus[] {
  return APP_IDS.map(id => ({ id, name: NAMES[id], found: found(id, env), connected: files(id, env).some(f => !!read(f)?.mcpServers?.tandemind) }));
}

function write(file: string, change: (servers: Record<string, any>) => void): void {
  const json = read(file);
  if (json === null) throw new Error(`${file} could not be read as JSON, so it was not changed. Fix or remove that file, then try again.`);
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.before-tandemind`);
  const servers = json.mcpServers && typeof json.mcpServers === 'object' ? json.mcpServers : {};
  change(servers);
  json.mcpServers = servers;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tandemind-tmp`;
  fs.writeFileSync(tmp, JSON.stringify(json, null, 2));
  fs.renameSync(tmp, file);
}

export function connectApp(id: AppId, url: string, key: string, env: Env = systemEnv()): void {
  const targets = files(id, env);
  if (!found(id, env) || targets.length === 0) throw new Error(`${NAMES[id]} was not found on this PC.`);
  const e = entry(id, url, key, env);
  for (const f of targets) write(f, s => { s.tandemind = e; });
}

export function disconnectApp(id: AppId, env: Env = systemEnv()): void {
  for (const f of files(id, env)) if (read(f)?.mcpServers?.tandemind) write(f, s => { delete s.tandemind; });
}
