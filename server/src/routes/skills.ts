import { Router } from 'express';
import type { Response } from 'express';
import { z } from 'zod';
import { getSkill, importSkill, listSkills, removeSkill, setSkillEnabled, SkillError } from '../services/skills.js';

// /api/skills: skill folders the agent can use (see services/skills.ts).
// Dashboard session only.

export const skillsRouter = Router();
const bad = (res: Response, status: number, message: string) => res.status(status).json({ error: { message } });

skillsRouter.get('/', (_req, res) => { res.json(listSkills()); });

skillsRouter.post('/', (req, res) => {
  const p = z.object({ path: z.string().min(1).max(1000) }).strict().safeParse(req.body ?? {});
  if (!p.success) return bad(res, 400, 'Give the folder path');
  try { res.status(201).json(importSkill(p.data.path.trim())); } catch (e) {
    if (e instanceof SkillError) return bad(res, 400, e.message);
    throw e;
  }
});

skillsRouter.get('/:id', (req, res) => {
  const s = getSkill(String(req.params.id));
  if (!s) return bad(res, 404, 'Skill not found');
  res.json(s);
});

skillsRouter.post('/:id/enabled', (req, res) => {
  const p = z.object({ enabled: z.boolean() }).strict().safeParse(req.body ?? {});
  if (!p.success) return bad(res, 400, 'Invalid request');
  const s = setSkillEnabled(String(req.params.id), p.data.enabled);
  if (!s) return bad(res, 404, 'Skill not found');
  res.json(s);
});

skillsRouter.delete('/:id', (req, res) => {
  if (!removeSkill(String(req.params.id))) return bad(res, 404, 'Skill not found');
  res.json({ success: true });
});
