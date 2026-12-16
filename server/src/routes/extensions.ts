import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  loadExtensions, mergeSecrets, newExtensionId, publicExtension, saveExtensions, testExtension,
  type ExtensionConfig,
} from '../services/mcp-client.js';

// /api/extensions: the MCP servers the person added (a command or a URL).
// Dashboard session only. Adding a command extension means this app will start
// that program when an agent run or a Test needs it: the same trust as typing
// the command in a terminal, so the UI says so. Env values and headers are
// stored encrypted and are never sent back (only a mask).

export const extensionsRouter = Router();

const record = z.record(z.string().min(1).max(100), z.string().max(4000));
const bodySchema = z.object({
  name: z.string().trim().min(1).max(60),
  transport: z.enum(['stdio', 'http']),
  command: z.string().trim().max(1000).optional(),
  args: z.array(z.string().max(1000)).max(50).optional(),
  cwd: z.string().trim().max(1000).optional(),
  env: record.optional(),
  url: z.string().trim().max(2000).optional(),
  headers: record.optional(),
}).strict().superRefine((v, ctx) => {
  if (v.transport === 'stdio' && !v.command) ctx.addIssue({ code: 'custom', message: 'A command is required', path: ['command'] });
  if (v.transport === 'http') {
    try { const u = new URL(v.url ?? ''); if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(); } catch { ctx.addIssue({ code: 'custom', message: 'A valid http(s) URL is required', path: ['url'] }); }
  }
});

const bad = (res: Response, status: number, message: string) => res.status(status).json({ error: { message } });
const find = (list: ExtensionConfig[], req: Request) => list.findIndex(e => e.id === String(req.params.id));

extensionsRouter.get('/', (_req, res) => { res.json(loadExtensions().map(publicExtension)); });

extensionsRouter.post('/', (req, res) => {
  const p = bodySchema.safeParse(req.body ?? {});
  if (!p.success) return bad(res, 400, p.error.issues[0]?.message ?? 'Invalid extension');
  const list = loadExtensions();
  if (list.length >= 20) return bad(res, 400, 'At most 20 extensions');
  // New ones start switched off: it has to be turned on on purpose, after a Test.
  const ext: ExtensionConfig = { id: newExtensionId(), enabled: false, ...p.data, env: p.data.env ?? {}, headers: p.data.headers ?? {} };
  list.push(ext);
  saveExtensions(list);
  res.status(201).json(publicExtension(ext));
});

extensionsRouter.put('/:id', (req, res) => {
  const p = bodySchema.safeParse(req.body ?? {});
  if (!p.success) return bad(res, 400, p.error.issues[0]?.message ?? 'Invalid extension');
  const list = loadExtensions();
  const i = find(list, req);
  if (i < 0) return bad(res, 404, 'Extension not found');
  const old = list[i];
  list[i] = { ...p.data, id: old.id, enabled: old.enabled, env: mergeSecrets(p.data.env, old.env), headers: mergeSecrets(p.data.headers, old.headers) };
  saveExtensions(list);
  res.json(publicExtension(list[i]));
});

extensionsRouter.post('/:id/enabled', (req, res) => {
  const p = z.object({ enabled: z.boolean() }).strict().safeParse(req.body ?? {});
  if (!p.success) return bad(res, 400, 'Invalid request');
  const list = loadExtensions();
  const i = find(list, req);
  if (i < 0) return bad(res, 404, 'Extension not found');
  list[i].enabled = p.data.enabled;
  saveExtensions(list);
  res.json(publicExtension(list[i]));
});

extensionsRouter.delete('/:id', (req, res) => {
  const list = loadExtensions();
  const i = find(list, req);
  if (i < 0) return bad(res, 404, 'Extension not found');
  list.splice(i, 1);
  saveExtensions(list);
  res.json({ success: true });
});

extensionsRouter.post('/:id/test', async (req, res) => {
  const ext = loadExtensions().find(e => e.id === String(req.params.id));
  if (!ext) return bad(res, 404, 'Extension not found');
  res.json(await testExtension(ext));
});
