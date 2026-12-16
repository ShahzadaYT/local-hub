import { randomUUID } from 'node:crypto';
import { getSetting, setSetting } from '../db/index.js';

// Recipes: a saved agent task. The prompt may hold {parameters} that are asked
// for each time it runs; the rest (folder, answer mode, skills, extensions, web,
// step limit) is fixed. Running one starts an ordinary agent run, so it has the
// same approvals, working folder and Stop button: a recipe can never run
// anything unattended.

export interface Recipe {
  id: string;
  name: string;
  description: string;
  prompt: string;
  folder: string;
  mode?: string;
  /** skill ids; omitted = the globally enabled skills */
  skills?: string[];
  /** extension ids; omitted = every switched-on extension */
  extensions?: string[];
  allowWeb: boolean;
  maxSteps: number;
}

export class RecipeError extends Error {}
const KEY = 'recipes';
export const MAX_RECIPES = 100;

export function loadRecipes(): Recipe[] {
  try { const v = JSON.parse(getSetting(KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export const saveRecipes = (list: Recipe[]) => setSetting(KEY, JSON.stringify(list));
export const newRecipeId = () => randomUUID();

/** Names in {braces}, in order of first use. */
export function extractParams(prompt: string): string[] {
  return [...new Set([...prompt.matchAll(/\{([A-Za-z_][\w-]{0,39})\}/g)].map(m => m[1]))];
}

/** Fill the placeholders; every one needs a non-empty value. */
export function fillPrompt(prompt: string, values: Record<string, string>): string {
  const missing = extractParams(prompt).filter(p => !(values[p] ?? '').trim());
  if (missing.length) throw new RecipeError(`Fill in: ${missing.join(', ')}`);
  // One pass over the original text, so a value that itself contains {x} is not expanded again.
  return prompt.replace(/\{([A-Za-z_][\w-]{0,39})\}/g, (_m, k: string) => values[k].trim());
}
