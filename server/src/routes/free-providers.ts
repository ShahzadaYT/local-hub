import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { addProvider, FeedError, findProvider, listFreeProviders, updateFeed } from '../services/free-providers.js';

export const freeProvidersRouter = Router();
const fail = (res: Response, err: unknown) => res.status(err instanceof FeedError ? err.status : 500).json({ error: { message: (err as Error)?.message ?? 'failed' } });

// GET /api/free-providers: the list (bundled or downloaded), with which ones are already added.
freeProvidersRouter.get('/', (_req: Request, res: Response) => { res.json(listFreeProviders(getDb())); });

// POST /api/free-providers/update: download a newer list. Nothing calls this on a timer.
freeProvidersRouter.post('/update', async (_req: Request, res: Response) => {
  try { res.json(await updateFeed()); } catch (err) { fail(res, err); }
});

// POST /api/free-providers/add { slug, apiKey }: test the key, then add the provider's models.
freeProvidersRouter.post('/add', async (req: Request, res: Response) => {
  const body = z.object({ slug: z.string().min(1).max(60), apiKey: z.string().min(1).max(500), force: z.boolean().optional() }).safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: { message: 'slug and apiKey are required' } }); return; }
  const provider = findProvider(body.data.slug);
  if (!provider) { res.status(404).json({ error: { message: 'unknown provider' } }); return; }
  try { res.status(201).json(await addProvider(getDb(), provider, body.data.apiKey, { force: body.data.force })); } catch (err) { fail(res, err); }
});
