import { Router } from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { cancelInstall, installEngine, installState, planEngineInstall } from '../services/engine-install.js';
import { findEngine, readGpu, readGpuCached, scanModels, scanModelsCached, modelFolders, testChat } from '../services/engine.js';
import { cancelModelDownload, downloadModel, downloadState, FEATURED, featuredFits, modelPath, RECOMMENDED, rate } from '../services/model-setup.js';
import { allSetDownloads, cancelSetDownload, downloadSet, listVariants, modelsRoot, parseRepo, searchModels, variantDir, verifiedManifest } from '../services/hf-models.js';
import { cleanupPartials } from '../services/downloader.js';
import path from 'node:path';

// First-run setup: the engine, a starter model, and a real test question. GET reports
// where each step stands; the page draws the next thing to do from it.

export const setupRouter = Router();
let swept = false;
const fail = (res: Response, status: number, message: string) => res.status(status).json({ error: { message } });

setupRouter.get('/', async (_req: Request, res: Response) => {
  const [gpu, plan] = await Promise.all([readGpuCached(), planEngineInstall()]);
  if (!swept) { swept = true; cleanupPartials(modelsRoot()); } // half-finished files nobody resumed for a day
  const models = scanModelsCached();
  const names = new Set(models.map(m => m.name));
  res.json({
    platform: process.platform,
    gpu,
    engine: { path: findEngine(), plan, install: installState() },
    models: {
      installed: models.map(m => ({ id: m.id, name: m.name, sizeMiB: m.sizeMiB, verified: !!verifiedManifest(path.dirname(m.path)) })),
      featured: FEATURED.map(f => ({ id: f.id, label: f.label, note: f.note, approxMiB: f.approxMiB, fits: featuredFits(f, gpu), installed: !!verifiedManifest(variantDir(f.repo, f.id)) || models.some(m => m.name.toLowerCase().startsWith(f.label.toLowerCase().replace(/\s+/g, '-'))) })),
      downloads: allSetDownloads(),
      recommended: rate(RECOMMENDED, gpu).map(m => ({
        ...m,
        installed: fs.existsSync(modelPath(m)) || names.has(m.file.replace(/\.gguf$/i, '')),
        download: downloadState(m.id) ?? null,
      })),
    },
  });
});

setupRouter.post('/engine/install', async (_req, res) => { res.status(202).json(await installEngine()); });
setupRouter.post('/engine/cancel', (_req, res) => { cancelInstall(); res.json(installState()); });

const idBody = z.object({ id: z.string().min(1) });
setupRouter.post('/model/download', (req: Request, res: Response) => {
  const body = idBody.safeParse(req.body);
  const model = body.success ? RECOMMENDED.find(m => m.id === body.data.id) : undefined;
  if (!model) { fail(res, 404, 'unknown model'); return; }
  res.status(202).json(downloadModel(model));
});
setupRouter.post('/model/cancel', (req: Request, res: Response) => {
  const body = idBody.safeParse(req.body);
  if (body.success) cancelModelDownload(body.data.id);
  res.json({ ok: true });
});

// POST /api/setup/test { id? }: load a model (the given one, else the smallest on disk) and ask it a question.
setupRouter.post('/test', async (req: Request, res: Response) => {
  if (!findEngine()) { fail(res, 409, 'the engine is not installed yet'); return; }
  const wanted = typeof req.body?.id === 'string' ? req.body.id : undefined;
  const models = scanModels(modelFolders()).sort((a, b) => a.sizeMiB - b.sizeMiB);
  const model = wanted ? models.find(m => m.id === wanted) : models[0];
  if (!model) { fail(res, 409, 'no model is on this PC yet'); return; }
  res.json(await testChat(getDb(), model.id));
});

// Browse Hugging Face: GET /search?q= (a name, a link or search words), GET /variants?repo=, POST /variant/download.
const gpuAndRam = async () => ({ gpu: await readGpu() });
setupRouter.get('/search', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q) { fail(res, 400, 'type a model name or paste a Hugging Face link'); return; }
  try {
    const repo = parseRepo(q);
    res.json({ hits: repo && /\//.test(q) ? [{ repo, downloads: 0, likes: 0 }] : await searchModels(q) });
  } catch (err) { fail(res, 502, (err as Error).message); }
});

setupRouter.get('/variants', async (req: Request, res: Response) => {
  const repo = typeof req.query.repo === 'string' ? parseRepo(req.query.repo) : null;
  if (!repo) { fail(res, 400, 'repo must look like owner/name'); return; }
  try {
    res.json({ repo, variants: (await listVariants(repo, (await gpuAndRam()).gpu)).map(v => ({ id: v.id, label: v.label, totalBytes: v.totalBytes, fit: v.fit, files: v.files.length, projectorBytes: v.projector?.size ?? 0 })) });
  } catch (err) { fail(res, 502, (err as Error).message); }
});

// The client names a repo and a variant; the file list and checksums are read again here, never taken from the client.
setupRouter.post('/variant/download', async (req: Request, res: Response) => {
  const body = z.object({ repo: z.string().min(3), variantId: z.string().min(1), vision: z.boolean().optional() }).safeParse(req.body);
  const repo = body.success ? parseRepo(body.data.repo) : null;
  if (!body.success || !repo) { fail(res, 400, 'repo and variantId are required'); return; }
  try {
    const variant = (await listVariants(repo, (await gpuAndRam()).gpu)).find(v => v.id === body.data.variantId);
    if (!variant) { fail(res, 404, 'that file set is not in the repo any more'); return; }
    const files = body.data.vision && variant.projector ? [...variant.files, variant.projector] : variant.files;
    res.status(202).json(downloadSet(`${repo}|${variant.id}`, repo, variant.id, files));
  } catch (err) { fail(res, 502, (err as Error).message); }
});

setupRouter.post('/featured/download', async (req: Request, res: Response) => {
  const body = idBody.safeParse(req.body);
  const featured = body.success ? FEATURED.find(f => f.id === body.data.id) : undefined;
  if (!featured) { fail(res, 404, 'unknown model'); return; }
  try {
    const variant = (await listVariants(featured.repo, (await gpuAndRam()).gpu)).find(v => featured.match.test(v.id));
    if (!variant) { fail(res, 404, `${featured.label} is not in ${featured.repo} any more`); return; }
    res.status(202).json(downloadSet(`feat|${featured.id}`, featured.repo, featured.id, variant.files));
  } catch (err) { fail(res, 502, (err as Error).message); }
});

setupRouter.post('/variant/cancel', (req: Request, res: Response) => {
  const body = idBody.safeParse(req.body);
  if (body.success) cancelSetDownload(body.data.id);
  res.json({ ok: true });
});
