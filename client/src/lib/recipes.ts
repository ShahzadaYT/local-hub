// Chat > Recipes: saved agent tasks with {parameters}.
import { apiFetch } from './api'
import type { AgentRun } from './agent'

export interface Recipe {
  id: string
  name: string
  description: string
  prompt: string
  folder: string
  mode?: string
  skills?: string[]
  extensions?: string[]
  allowWeb: boolean
  maxSteps: number
  params: string[]
}
export type RecipeInput = Omit<Recipe, 'id' | 'params'>

export const listRecipes = () => apiFetch<Recipe[]>('/api/recipes')
export const addRecipe = (b: RecipeInput) => apiFetch<Recipe>('/api/recipes', { method: 'POST', body: JSON.stringify(b) })
export const updateRecipe = (id: string, b: RecipeInput) => apiFetch<Recipe>(`/api/recipes/${id}`, { method: 'PUT', body: JSON.stringify(b) })
export const deleteRecipe = (id: string) => apiFetch<{ success: boolean }>(`/api/recipes/${id}`, { method: 'DELETE' })
export const runRecipe = (id: string, values: Record<string, string>) =>
  apiFetch<AgentRun & { recipe: string }>(`/api/recipes/${id}/run`, { method: 'POST', body: JSON.stringify({ values }) })

/** Same rule as the server: {name}, first use order, once each. */
export function extractParams(prompt: string): string[] {
  return [...new Set([...prompt.matchAll(/\{([A-Za-z_][\w-]{0,39})\}/g)].map(m => m[1]))]
}
