import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AgentError } from '../services/agent.js';
import { launchRun } from './agent.js';
import { extractParams, fillPrompt, loadRecipes, MAX_RECIPES, newRecipeId, RecipeError, saveRecipes, type Recipe } from '../services/recipes.js';

// /api/recipes: saved agent tasks. Run = fill the {parameters}, then start a
// normal agent run (approvals, working folder, Stop all apply). Dashboard session only.

export const recipesRouter = Router();
const bad = (res: Response, status: number, message: string) => res.status(status).json({ error: { message } });

const bodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).optional(),
  prompt: z.string().trim().min(1).max(8000),
  folder: z.string().trim().min(1).max(1000),
  mode: z.string().max(40).optional(),
  skills: z.array(z.string().max(60)).max(30).optional(),
  extensions: z.array(z.string().max(80)).max(20).optional(),
  allowWeb: z.boolean().optional(),
  maxSteps: z.number().int().min(1).max(200).optional(),
}).strict();

const withParams = (r: Recipe) => ({ ...r, params: extractParams(r.prompt) });
const toRecipe = (id: string, d: z.infer<typeof bodySchema>): Recipe => ({
  id, name: d.name, description: d.description ?? '', prompt: d.prompt, folder: d.folder,
  ...(d.mode ? { mode: d.mode } : {}), ...(d.skills ? { skills: d.skills } : {}), ...(d.extensions ? { extensions: d.extensions } : {}),
  allowWeb: d.allowWeb === true, maxSteps: d.maxSteps ?? 12,
});

recipesRouter.get('/', (_req, res) => { res.json(loadRecipes().map(withParams)); });

recipesRouter.post('/', (req, res) => {
  const p = bodySchema.safeParse(req.body ?? {});
  if (!p.success) return bad(res, 400, 'Name, task and working folder are needed');
  const list = loadRecipes();
  if (list.length >= MAX_RECIPES) return bad(res, 400, `At most ${MAX_RECIPES} recipes`);
  const r = toRecipe(newRecipeId(), p.data);
  saveRecipes([...list, r]);
  res.status(201).json(withParams(r));
});

recipesRouter.put('/:id', (req, res) => {
  const p = bodySchema.safeParse(req.body ?? {});
  if (!p.success) return bad(res, 400, 'Name, task and working folder are needed');
  const list = loadRecipes();
  const i = list.findIndex(r => r.id === String(req.params.id));
  if (i < 0) return bad(res, 404, 'Recipe not found');
  list[i] = toRecipe(list[i].id, p.data);
  saveRecipes(list);
  res.json(withParams(list[i]));
});

recipesRouter.delete('/:id', (req, res) => {
  const list = loadRecipes();
  if (!list.some(r => r.id === String(req.params.id))) return bad(res, 404, 'Recipe not found');
  saveRecipes(list.filter(r => r.id !== String(req.params.id)));
  res.json({ success: true });
});

recipesRouter.post('/:id/run', (req: Request, res: Response) => {
  const recipe = loadRecipes().find(r => r.id === String(req.params.id));
  if (!recipe) return bad(res, 404, 'Recipe not found');
  const p = z.object({ values: z.record(z.string().max(100), z.string().max(4000)).optional() }).strict().safeParse(req.body ?? {});
  if (!p.success) return bad(res, 400, 'Invalid values');
  try {
    const task = fillPrompt(recipe.prompt, p.data.values ?? {});
    const run = launchRun(req.socket.localPort!, {
      task, folder: recipe.folder, mode: recipe.mode, maxSteps: recipe.maxSteps, allowWeb: recipe.allowWeb,
      skills: recipe.skills, extensions: recipe.extensions,
    });
    res.status(201).json({ ...run, recipe: recipe.name });
  } catch (e) {
    if (e instanceof RecipeError || e instanceof AgentError) return bad(res, 400, e.message);
    throw e;
  }
});
