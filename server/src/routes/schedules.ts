import { Router } from 'express';
import type { Response } from 'express';
import { z } from 'zod';
import { getRun } from '../services/agent.js';
import { extractParams, fillPrompt, loadRecipes } from '../services/recipes.js';
import { addSchedule, fire, loadSchedules, MAX_SCHEDULES, removeSchedule, setScheduleEnabled } from '../services/schedules.js';

// /api/schedules: run a recipe on a timer. Dashboard session only.

export const schedulesRouter = Router();
const bad = (res: Response, status: number, message: string) => res.status(status).json({ error: { message } });

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const bodySchema = z.object({
  recipeId: z.string().max(100),
  values: z.record(z.string().max(100), z.string().max(4000)).optional(),
  when: z.discriminatedUnion('every', [
    z.object({ every: z.literal('hours'), hours: z.number().int().min(1).max(168) }).strict(),
    z.object({ every: z.literal('day'), time }).strict(),
    z.object({ every: z.literal('week'), time, day: z.number().int().min(0).max(6) }).strict(),
  ]),
}).strict();

schedulesRouter.get('/', (_req, res) => {
  const recipes = loadRecipes();
  res.json(loadSchedules().map(s => ({ ...s, recipe: recipes.find(r => r.id === s.recipeId)?.name ?? null, waiting: !!s.runId && getRun(s.runId)?.status === 'waiting' })));
});

schedulesRouter.post('/', (req, res) => {
  const p = bodySchema.safeParse(req.body ?? {});
  if (!p.success) return bad(res, 400, 'Pick a recipe and when it should run');
  const recipe = loadRecipes().find(r => r.id === p.data.recipeId);
  if (!recipe) return bad(res, 404, 'Recipe not found');
  if (loadSchedules().length >= MAX_SCHEDULES) return bad(res, 400, `At most ${MAX_SCHEDULES} schedules`);
  const values = p.data.values ?? {};
  try { fillPrompt(recipe.prompt, values); } catch (e) { return bad(res, 400, (e as Error).message); }
  const kept = Object.fromEntries(extractParams(recipe.prompt).map(k => [k, values[k]]));
  res.status(201).json(addSchedule({ recipeId: recipe.id, values: kept, when: p.data.when }));
});

schedulesRouter.post('/:id/enabled', (req, res) => {
  const p = z.object({ enabled: z.boolean() }).strict().safeParse(req.body ?? {});
  if (!p.success) return bad(res, 400, 'Invalid request');
  if (!setScheduleEnabled(String(req.params.id), p.data.enabled)) return bad(res, 404, 'Schedule not found');
  res.json({ success: true });
});

schedulesRouter.post('/:id/run', (req, res) => {
  if (!loadSchedules().some(s => s.id === String(req.params.id))) return bad(res, 404, 'Schedule not found');
  try {
    res.status(201).json(fire(String(req.params.id), req.socket.localPort!));
  } catch (e) {
    bad(res, 400, e instanceof Error ? e.message : String(e));
  }
});

schedulesRouter.delete('/:id', (req, res) => {
  if (!removeSchedule(String(req.params.id))) return bad(res, 404, 'Schedule not found');
  res.json({ success: true });
});
