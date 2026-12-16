import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { getDb, getSetting, setSetting } from '../db/index.js';
import { connectLocalBackend, LocalLaneError, localStatus, setReviewModel, setRoutePref } from '../services/local-lane.js';
import { ROUTE_PREFS } from '../services/route-pref.js';
import { connectFreeCloud } from '../services/keyless-cloud.js';

export const localRouter = Router();

const connectSchema = z.object({
  baseUrl: z.string().url('baseUrl must be a valid URL'),
  apiKey: z.string().optional(),
  models: z.array(z.string().min(1)).optional(),
});

// POST /api/local/connect: register a local OpenAI-compatible backend (e.g.
// Unsloth at http://127.0.0.1:8888/v1) and rank its models first.
localRouter.post('/connect', async (req: Request, res: Response) => {
  const parsed = connectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { message: parsed.error.issues.map(e => e.message).join(', ') } });
    return;
  }
  try {
    res.status(201).json(await connectLocalBackend(getDb(), parsed.data));
  } catch (err: any) {
    if (err instanceof LocalLaneError) {
      res.status(err.status).json({ error: { message: err.message } });
      return;
    }
    res.status(500).json({ error: { message: err?.message ?? 'local connect failed' } });
  }
});

// POST /api/local/free-cloud: add today's no-key free cloud models. Only on a button press.
localRouter.post('/free-cloud', async (_req: Request, res: Response) => {
  try {
    res.status(201).json(await connectFreeCloud(getDb()));
  } catch (err: any) {
    res.status(502).json({ error: { message: err?.message ?? 'could not add free cloud models' } });
  }
});

// GET /api/local/status: local backends (reachable now?), reviewer setting and choices.
localRouter.get('/status', async (_req: Request, res: Response) => {
  res.json({ ...(await localStatus(getDb())), defaultMode: getSetting('hub_default_mode') ?? '' });
});

// PUT /api/local/route-pref {pref}: local-first (default), local-only, or cloud-first.
localRouter.put('/route-pref', (req: Request, res: Response) => {
  const parsed = z.object({ pref: z.enum(ROUTE_PREFS as [string, ...string[]]) }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { message: `pref must be ${ROUTE_PREFS.join(', ')}` } }); return; }
  setRoutePref(getDb(), parsed.data.pref as (typeof ROUTE_PREFS)[number]);
  res.json({ pref: parsed.data.pref });
});

// PUT /api/local/review-model {model: string | null}: which cloud model reviews in draft-review.
localRouter.put('/review-model', (req: Request, res: Response) => {
  const parsed = z.object({ model: z.string().max(200).nullable() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { message: 'model must be a string or null' } });
    return;
  }
  try {
    setReviewModel(getDb(), parsed.data.model);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(err instanceof LocalLaneError ? err.status : 500).json({ error: { message: err?.message ?? 'failed' } });
  }
});

// PUT /api/local/default-mode {mode}: the mode for requests that name none ('' = route as usual).
localRouter.put('/default-mode', (req: Request, res: Response) => {
  const parsed = z.object({ mode: z.enum(['', 'private', 'draft-review', 'cloud-review', 'race', 'escalate']) }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { message: 'mode must be private, draft-review, cloud-review, race, escalate or empty' } }); return; }
  setSetting('hub_default_mode', parsed.data.mode);
  res.json({ mode: parsed.data.mode });
});
