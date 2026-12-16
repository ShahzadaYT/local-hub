import { Router } from 'express';
import type { Request, Response } from 'express';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { loadConfig } from '../lib/config.js';
import { LocalLaneError } from '../services/local-lane.js';
import { verifiedManifest } from '../services/hf-models.js';
import {
  engineBaseUrl, engineState, findEngine, setIdleMinutes, loadModel, modelFolders, planModel, readGpu, readGpuCached, scanModelsCached, scanFolder, recommendSettings, reapOrphan, savedChoice, suggestSettings, freeRamMiB, reclaimableMiB, scanModels, setExtraFolders, unloadModel,
} from '../services/engine.js';

export const engineRouter = Router();

// What a person may change to run a bigger model on a smaller card (see RunSettings in the engine).
const settingsSchema = z.object({
  kv: z.enum(['f16', 'q8_0', 'q4_0']).optional(),
  moeCpuLayers: z.number().int().min(0).max(512).optional(),
  gpuLayers: z.number().int().min(0).max(512).optional(),
  threads: z.number().int().min(1).max(256).optional(),
  batch: z.number().int().min(32).max(16384).optional(),
  thinking: z.enum(['on', 'off']).optional(),
});

const logFile = () => {
  const db = loadConfig().dbPath;
  return path.join(db ? path.dirname(db) : os.tmpdir(), 'engine.log');
};

function fail(res: Response, err: any): void {
  res.status(err instanceof LocalLaneError ? err.status : 500).json({ error: { message: err?.message ?? 'engine error' } });
}

// GET /api/engine?context=8192: the engine, the GPU, the models on disk (with whether
// each fits right now) and what is loaded.
engineRouter.get('/', async (req: Request, res: Response) => {
  try {
    // A server left over from a crash holds GPU memory: stop it as soon as the page looks.
    if (engineState().status === 'idle') await reapOrphan().catch(() => {});
    const folders = modelFolders();
    const gpu = await readGpuCached();
    const context = Number(req.query.context) > 0 ? Number(req.query.context) : 8192;
    const models = scanModelsCached().map(m => {
      const saved = savedChoice(m.id);
      return { ...m, verified: !!verifiedManifest(path.dirname(m.path)), saved, plan: gpu ? (() => { const p = planModel(m, Math.min(context, m.maxContext), gpu.freeMiB, saved.settings); return { ...p, ramOk: p.ramMiB <= freeRamMiB() * 0.9 }; })() : null };
    });
    res.json({ engine: findEngine(), baseUrl: engineBaseUrl(), gpu, ramFreeMiB: freeRamMiB(), folders, models, state: engineState() });
  } catch (err) { fail(res, err); }
});

engineRouter.post('/load', async (req: Request, res: Response) => {
  const body = z.object({
    path: z.string().min(1),
    context: z.number().int().positive().optional(),
    allowPartial: z.boolean().optional(),
    cpu: z.boolean().optional(),
    settings: settingsSchema.optional(),
  }).safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: { message: 'path is required' } }); return; }
  try {
    // A click on another model while one is still loading means "this one instead": the newest click wins.
    const loading = engineState();
    if (loading.status === 'loading' && loading.model?.path !== body.data.path) await unloadModel(getDb());
    res.status(202).json(await loadModel(getDb(), body.data, logFile()));
  } catch (err) { fail(res, err); }
});

// POST /api/engine/estimate { path, context, settings?, auto? }: what these settings need from the GPU and RAM,
// or (auto) the gentlest settings that fit right now.
engineRouter.post('/estimate', async (req: Request, res: Response) => {
  const body = z.object({ path: z.string().min(1), context: z.number().int().positive().optional(), settings: settingsSchema.optional(), auto: z.boolean().optional() }).safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: { message: 'path is required' } }); return; }
  try {
    const model = scanModels(modelFolders()).find(m => m.path === body.data.path);
    if (!model) { res.status(404).json({ error: { message: 'unknown model file' } }); return; }
    const gpu = await readGpu();
    const context = Math.min(body.data.context ?? savedChoice(model.id).context ?? 8192, model.maxContext);
    const ram = freeRamMiB();
    if (!gpu) { res.json({ gpu: null, ramFreeMiB: ram, context, settings: body.data.settings ?? {}, plan: null, ramOk: true, notes: ['GPU memory cannot be read, so nothing can be estimated.'] }); return; }
    const free = gpu.freeMiB + reclaimableMiB();
    if (body.data.auto) { res.json({ gpu, ramFreeMiB: ram, ...suggestSettings(model, context, free, ram) }); return; }
    const plan = planModel(model, context, free, body.data.settings);
    res.json({ gpu, ramFreeMiB: ram, context, settings: body.data.settings ?? {}, plan, ramOk: plan.ramMiB <= ram * 0.9, notes: [] });
  } catch (err) { fail(res, err); }
});

// GET /api/engine/recommend?id=&purpose=chat|agent: what to run a model with on this PC, and what it runs with now.
engineRouter.get('/recommend', async (req: Request, res: Response) => {
  try {
    const id = String(req.query.id ?? '').replace(/^local\//, '');
    const state = engineState();
    const model = scanModelsCached().find(m => m.id === (id || state.model?.id));
    if (!model) { res.json({ model: null }); return; }
    const gpu = await readGpuCached();
    const saved = savedChoice(model.id);
    res.json({
      model: { id: model.id, name: model.name, path: model.path, maxContext: model.maxContext, sizeMiB: model.sizeMiB },
      loaded: state.status === 'ready' && state.model?.id === model.id,
      loading: state.status === 'loading' && state.model?.id === model.id,
      current: { context: saved.context ?? null, settings: saved.settings ?? {} },
      sampling: model.sampling ?? null,
      recommended: recommendSettings(model, req.query.purpose === 'agent' ? 'agent' : 'chat', gpu ? gpu.freeMiB + reclaimableMiB() : null),
    });
  } catch (err) { fail(res, err); }
});

engineRouter.post('/unload', async (_req: Request, res: Response) => {
  try {
    await unloadModel(getDb(), true);
    res.json(engineState());
  } catch (err) { fail(res, err); }
});

// POST /api/engine/scan { folder }: find the chat models under a folder and remember where they are.
engineRouter.post('/scan', (req: Request, res: Response) => {
  const body = z.object({ folder: z.string().trim().min(1).max(400) }).safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: { message: 'Pick a folder to scan' } }); return; }
  try {
    const { found } = scanFolder(body.data.folder);
    res.json({ found: found.map(m => ({ name: m.name, sizeMiB: m.sizeMiB })) });
  } catch (err) { fail(res, err); }
});

engineRouter.put('/folders', (req: Request, res: Response) => {
  const body = z.object({ folders: z.array(z.string().max(400)).max(10) }).safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: { message: 'folders must be a list of paths' } }); return; }
  try {
    setExtraFolders(body.data.folders);
    res.json({ folders: modelFolders() });
  } catch (err) { fail(res, err); }
});

// PUT /api/engine/idle { minutes }: unload after this many idle minutes (0 = never).
engineRouter.put('/idle', (req: Request, res: Response) => {
  const body = z.object({ minutes: z.number().int().min(0).max(1440) }).safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: { message: 'minutes must be 0-1440' } }); return; }
  setIdleMinutes(body.data.minutes);
  res.json(engineState());
});
