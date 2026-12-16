import { Router } from 'express';
import type { Response } from 'express';
import fs from 'node:fs';
import { z } from 'zod';
import { listThreads } from '../services/agent-store.js';
import { loadProjects, MAX_PROJECTS, newProjectId, realFolder, saveProjects } from '../services/projects.js';

// /api/projects: folders with a name and standing instructions. Dashboard session only.

export const projectsRouter = Router();
const bad = (res: Response, status: number, message: string) => res.status(status).json({ error: { message } });

const bodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  folder: z.string().trim().min(1).max(1000),
  instructions: z.string().max(8000).optional(),
}).strict();

function withContents(p: ReturnType<typeof loadProjects>[number], threads: ReturnType<typeof listThreads>) {
  let files: string[] = [];
  try {
    files = fs.readdirSync(p.folder, { withFileTypes: true }).slice(0, 50).map(e => (e.isDirectory() ? `${e.name}/` : e.name));
  } catch { /* folder moved or deleted: shown with no files */ }
  return { ...p, files, chats: threads.filter(t => t.folder === p.folder) };
}

projectsRouter.get('/', (_req, res) => {
  const threads = listThreads();
  res.json(loadProjects().map(p => withContents(p, threads)));
});

projectsRouter.post('/', (req, res) => {
  const b = bodySchema.safeParse(req.body ?? {});
  if (!b.success) return bad(res, 400, 'Give the project a name and a folder');
  const folder = realFolder(b.data.folder);
  if (!folder) return bad(res, 400, 'That folder does not exist');
  const list = loadProjects();
  if (list.length >= MAX_PROJECTS) return bad(res, 400, `At most ${MAX_PROJECTS} projects`);
  if (list.some(p => p.folder === folder)) return bad(res, 409, 'That folder is already a project');
  const p = { id: newProjectId(), name: b.data.name, folder, instructions: b.data.instructions ?? '' };
  saveProjects([...list, p]);
  res.status(201).json(withContents(p, listThreads()));
});

projectsRouter.put('/:id', (req, res) => {
  const b = bodySchema.safeParse(req.body ?? {});
  if (!b.success) return bad(res, 400, 'Give the project a name and a folder');
  const folder = realFolder(b.data.folder);
  if (!folder) return bad(res, 400, 'That folder does not exist');
  const list = loadProjects();
  const i = list.findIndex(p => p.id === String(req.params.id));
  if (i < 0) return bad(res, 404, 'Project not found');
  if (list.some((p, j) => j !== i && p.folder === folder)) return bad(res, 409, 'That folder is already a project');
  list[i] = { id: list[i]!.id, name: b.data.name, folder, instructions: b.data.instructions ?? '' };
  saveProjects(list);
  res.json(withContents(list[i]!, listThreads()));
});

// Removes the project entry only. The folder and its files are never touched.
projectsRouter.delete('/:id', (req, res) => {
  const list = loadProjects();
  if (!list.some(p => p.id === String(req.params.id))) return bad(res, 404, 'Project not found');
  saveProjects(list.filter(p => p.id !== String(req.params.id)));
  res.json({ success: true });
});
