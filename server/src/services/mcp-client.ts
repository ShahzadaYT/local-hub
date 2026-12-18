import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { getSetting, setSetting } from '../db/index.js';
import { decrypt, encrypt } from '../lib/crypto.js';

// A small MCP client (Model Context Protocol, JSON-RPC 2.0) so the agent can
// use tools from extensions the person added: a local command that speaks MCP
// over stdin/stdout, or an http(s) URL (Streamable HTTP). Hand-written on
// purpose: only initialize, tools/list and tools/call are needed, and it avoids
// a new dependency. Connections are opened per use (a Test press, an agent run)
// and closed afterwards, so nothing keeps running in the background.

export interface ExtensionConfig {
  id: string;
  name: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  enabled: boolean;
}

export interface ExtTool { name: string; description: string; inputSchema: Record<string, unknown> }

export const MASK = '••••';
const INIT_TIMEOUT_MS = 20_000;
const CALL_TIMEOUT_MS = 60_000;
const PROTOCOL = '2025-03-26';
const MAX_RESULT = 12_000;

// ---------------------------------------------------------------- store
// One encrypted blob in the settings table (env values and headers can hold
// API keys). The list API never returns those values, only the mask.

const KEY = 'extensions';

export function loadExtensions(): ExtensionConfig[] {
  const raw = getSetting(KEY);
  if (!raw) return [];
  try {
    const p = JSON.parse(raw) as { encrypted: string; iv: string; authTag: string };
    const list = JSON.parse(decrypt(p.encrypted, p.iv, p.authTag));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveExtensions(list: ExtensionConfig[]): void {
  setSetting(KEY, JSON.stringify(encrypt(JSON.stringify(list))));
}

const maskMap = (m?: Record<string, string>) => Object.fromEntries(Object.keys(m ?? {}).map(k => [k, MASK]));
export function publicExtension(e: ExtensionConfig) {
  return { ...e, env: maskMap(e.env), headers: maskMap(e.headers) };
}
/** Values sent back as the mask keep what is stored; anything else replaces it. */
export function mergeSecrets(next: Record<string, string> | undefined, old: Record<string, string> | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(next ?? {}).map(([k, v]) => [k, v === MASK ? (old?.[k] ?? '') : v]));
}
export const newExtensionId = () => randomUUID();

/** Short, model-safe name part: "My Server!" -> "my_server". */
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'ext';

// ---------------------------------------------------------------- connection

interface Pending { resolve: (v: any) => void; reject: (e: Error) => void }

export class McpConnection {
  private child?: ChildProcess;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private buf = '';
  private stderr = '';
  private sessionId?: string;
  private closed = false;
  constructor(private cfg: ExtensionConfig) {}

  async connect(): Promise<void> {
    if (this.cfg.transport === 'stdio') this.startProcess();
    await this.request('initialize', {
      protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'local-hub', version: '1' },
    }, INIT_TIMEOUT_MS);
    await this.notify('notifications/initialized');
  }

  async listTools(): Promise<ExtTool[]> {
    const out: ExtTool[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 5; i++) {
      const r = await this.request('tools/list', cursor ? { cursor } : {}, INIT_TIMEOUT_MS);
      for (const t of r?.tools ?? []) {
        if (typeof t?.name === 'string') out.push({ name: t.name, description: String(t.description ?? '').slice(0, 600), inputSchema: t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : { type: 'object', properties: {} } });
      }
      cursor = r?.nextCursor;
      if (!cursor) break;
    }
    return out;
  }

  async callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
    const r = await this.request('tools/call', { name, arguments: args }, CALL_TIMEOUT_MS, signal);
    const text = (r?.content ?? []).map((c: any) => (c?.type === 'text' ? String(c.text) : `[${c?.type ?? 'content'}]`)).join('\n') || JSON.stringify(r?.structuredContent ?? r ?? {});
    const clipped = text.length > MAX_RESULT ? `${text.slice(0, MAX_RESULT)}\n…[truncated]` : text;
    if (r?.isError) throw new Error(clipped || 'The extension reported an error');
    return clipped;
  }

  close(): void {
    this.closed = true;
    for (const p of this.pending.values()) p.reject(new Error('Connection closed'));
    this.pending.clear();
    if (this.child?.pid) {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(this.child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
      else { try { this.child.kill('SIGKILL'); } catch { /* gone */ } }
    }
  }

  // -- stdio
  private startProcess() {
    const c = this.cfg;
    if (!c.command?.trim()) throw new Error('No command set');
    // Not the hub's own environment: it can hold the encryption key and other secrets.
    const keep = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'ComSpec', 'USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'ProgramFiles', 'ProgramData', 'NODE_PATH'];
    const env: Record<string, string> = {};
    for (const k of keep) if (process.env[k]) env[k] = process.env[k]!;
    Object.assign(env, c.env ?? {});
    const win = process.platform === 'win32';
    const quote = (a: string) => (win && /[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
    this.child = spawn(win ? quote(c.command) : c.command, (c.args ?? []).map(quote), {
      cwd: c.cwd || undefined, env, shell: win, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child.stdout!.on('data', (d: Buffer) => {
      this.buf += d.toString('utf8');
      let i: number;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (line) this.onMessage(line);
      }
    });
    this.child.stderr!.on('data', (d: Buffer) => { if (this.stderr.length < 2000) this.stderr += d.toString('utf8'); });
    this.child.on('error', e => this.fail(e));
    this.child.on('close', code => { if (!this.closed) this.fail(new Error(`The extension exited (code ${code}).${this.stderr ? ` ${this.stderr.trim().slice(0, 300)}` : ''}`)); });
  }

  private fail(e: Error) {
    for (const p of this.pending.values()) p.reject(e);
    this.pending.clear();
  }

  private onMessage(line: string) {
    let m: any;
    try { m = JSON.parse(line); } catch { return; }
    if (m && typeof m.id === 'number' && this.pending.has(m.id)) {
      const p = this.pending.get(m.id)!;
      this.pending.delete(m.id);
      if (m.error) p.reject(new Error(String(m.error.message ?? 'Extension error')));
      else p.resolve(m.result);
    }
  }

  // -- both
  private async notify(method: string): Promise<void> {
    const msg = { jsonrpc: '2.0', method };
    if (this.cfg.transport === 'stdio') this.child!.stdin!.write(`${JSON.stringify(msg)}\n`);
    else await this.post(msg, AbortSignal.timeout(INIT_TIMEOUT_MS)).catch(() => {});
  }

  private request(method: string, params: unknown, timeoutMs: number, signal?: AbortSignal): Promise<any> {
    const id = this.nextId++;
    const msg = { jsonrpc: '2.0', id, method, params };
    const guard = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);
    if (this.cfg.transport === 'http') return this.post(msg, guard, id);
    return new Promise((resolve, reject) => {
      const onAbort = () => { this.pending.delete(id); reject(new Error(signal?.aborted ? 'stopped' : `No answer from the extension within ${Math.round(timeoutMs / 1000)} s`)); };
      guard.addEventListener('abort', onAbort, { once: true });
      this.pending.set(id, {
        resolve: v => { guard.removeEventListener('abort', onAbort); resolve(v); },
        reject: e => { guard.removeEventListener('abort', onAbort); reject(e); },
      });
      this.child!.stdin!.write(`${JSON.stringify(msg)}\n`, e => { if (e) this.fail(e); });
    });
  }

  // -- Streamable HTTP: POST each message; the reply is JSON or an SSE stream.
  private async post(msg: Record<string, unknown>, signal: AbortSignal, id?: number): Promise<any> {
    if (!this.cfg.url) throw new Error('No URL set');
    const res = await fetch(this.cfg.url, {
      method: 'POST', signal,
      headers: {
        'content-type': 'application/json', accept: 'application/json, text/event-stream',
        ...(this.sessionId ? { 'mcp-session-id': this.sessionId } : {}), ...(this.cfg.headers ?? {}),
      },
      body: JSON.stringify(msg),
    });
    this.sessionId = res.headers.get('mcp-session-id') ?? this.sessionId;
    if (!res.ok) throw new Error(`The extension answered HTTP ${res.status}`);
    if (id === undefined) { await res.text().catch(() => ''); return undefined; }
    const type = res.headers.get('content-type') ?? '';
    const body = await res.text();
    const messages: any[] = type.includes('text/event-stream')
      ? body.split(/\r?\n\r?\n/).flatMap(block => {
        const data = block.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n');
        try { return data ? [JSON.parse(data)] : []; } catch { return []; }
      })
      : [JSON.parse(body)];
    const reply = messages.flat().find(m => m?.id === id);
    if (!reply) throw new Error('The extension sent no reply');
    if (reply.error) throw new Error(String(reply.error.message ?? 'Extension error'));
    return reply.result;
  }
}

/** Connect, list tools, disconnect. Used by the Test button. */
export async function testExtension(cfg: ExtensionConfig): Promise<{ ok: true; tools: ExtTool[]; ms: number } | { ok: false; error: string }> {
  const t0 = Date.now();
  const conn = new McpConnection(cfg);
  try {
    await conn.connect();
    return { ok: true, tools: await conn.listTools(), ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    conn.close();
  }
}

// ---------------------------------------------------------------- for the agent

export interface AgentExtTool { name: string; server: string; tool: string; description: string; inputSchema: Record<string, unknown> }
export interface AgentExtensions {
  tools: AgentExtTool[];
  /** servers that failed to start: shown in the step log, the run goes on without them */
  errors: string[];
  call(name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<string>;
  close(): void;
}

const MAX_EXT_TOOLS = 40;

/** Open every enabled extension and expose its tools as ext_<server>_<tool>. */
export async function openEnabledExtensions(list: ExtensionConfig[] = loadExtensions()): Promise<AgentExtensions> {
  const conns = new Map<string, { conn: McpConnection; tool: string; server: string }>();
  const tools: AgentExtTool[] = [];
  const errors: string[] = [];
  for (const cfg of list.filter(e => e.enabled)) {
    const conn = new McpConnection(cfg);
    try {
      await conn.connect();
      for (const t of await conn.listTools()) {
        if (tools.length >= MAX_EXT_TOOLS) break;
        const name = `ext_${slug(cfg.name)}_${slug(t.name)}`.slice(0, 60);
        if (conns.has(name)) continue;
        conns.set(name, { conn, tool: t.name, server: cfg.name });
        tools.push({ name, server: cfg.name, tool: t.name, description: t.description, inputSchema: t.inputSchema });
      }
    } catch (e) {
      conn.close();
      errors.push(`${cfg.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return {
    tools, errors,
    call: (name, args, signal) => {
      const c = conns.get(name);
      if (!c) throw new Error(`Unknown tool: ${name}`);
      return c.conn.callTool(c.tool, args, signal);
    },
    close: () => { for (const c of new Set([...conns.values()].map(v => v.conn))) c.close(); },
  };
}
