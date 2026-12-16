import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { getSetting, setSetting } from '../db/index.js';

// A project is a folder on this PC with a name and standing instructions. Any
// agent run in that folder (or inside it) gets the instructions, whether it
// was started from Agent, a recipe or the Scheduler.

export interface Project { id: string; name: string; folder: string; instructions: string }

const KEY = 'projects';
export const MAX_PROJECTS = 100;

export function loadProjects(): Project[] {
  try { const v = JSON.parse(getSetting(KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export const saveProjects = (list: Project[]): void => setSetting(KEY, JSON.stringify(list));
export const newProjectId = (): string => randomUUID();

export function realFolder(folder: string): string | null {
  try {
    const real = fs.realpathSync(folder);
    return path.isAbsolute(folder) && fs.statSync(real).isDirectory() ? real : null;
  } catch { return null; }
}

/** The nearest project containing `folder` (already a real path), if any. */
export function projectFor(folder: string): Project | undefined {
  let list: Project[];
  try { list = loadProjects(); } catch { return undefined; }
  return list
    .filter(p => { const rel = path.relative(p.folder, folder); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); })
    .sort((a, b) => b.folder.length - a.folder.length)[0];
}

export function projectPrompt(folder: string): string {
  const p = projectFor(folder);
  return p?.instructions.trim() ? `\nThis folder is the project "${p.name}". The person's standing instructions for it:\n${p.instructions.trim()}` : '';
}
