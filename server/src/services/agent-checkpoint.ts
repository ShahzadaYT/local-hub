import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { hubDataDir } from './engine-install.js';

// Shadow checkpoints: a git repository kept in the app's data folder, outside the project's own .git,
// that snapshots the working folder before a run and after each command. It lets Undo cover what
// run_command changed (installs, scripts, git), which the per-file record of write_file/edit_file cannot.
// The project's .gitignore is respected (the work tree is the folder itself). Without git, or in a huge
// folder, checkpoints are simply off and Undo keeps covering file edits only.

const SKIP = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', 'dist', 'build', '.next', 'target', '.localhub-tmp']);
const MAX_ENTRIES = 8000;
const root = () => path.join(!process.env.LOCALHUB_DATA_DIR && process.env.VITEST ? path.join(os.tmpdir(), 'localhub-vitest') : hubDataDir(), 'checkpoints');
const gitDirFor = (folder: string) => path.join(root(), createHash('sha1').update(path.resolve(folder)).digest('hex').slice(0, 16));

function git(folder: string, args: string[], timeout = 30_000): Promise<{ ok: boolean; out: string }> {
  return new Promise(resolve => {
    const child = spawn('git', [`--git-dir=${gitDirFor(folder)}`, `--work-tree=${folder}`, '-c', 'user.name=Tandemind', '-c', 'user.email=checkpoint@localhost', '-c', 'core.autocrlf=false', '-c', 'gc.auto=0', ...args], { windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    let out = '';
    const take = (d: Buffer) => { if (out.length < 1_048_576) out += d.toString('utf8'); };
    child.stdout?.on('data', take);
    child.stderr?.on('data', take);
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, timeout);
    child.on('error', e => { clearTimeout(timer); resolve({ ok: false, out: String(e) }); });
    child.on('close', code => { clearTimeout(timer); resolve({ ok: code === 0, out: out.trim() }); });
  });
}

/** Is this folder small enough to snapshot quickly? Counts entries, skipping the usual heavy folders. */
async function smallEnough(folder: string): Promise<boolean> {
  let n = 0;
  const walk = async (d: string): Promise<boolean> => {
    let entries: fs.Dirent[];
    try { entries = await fs.promises.readdir(d, { withFileTypes: true }); } catch { return true; }
    for (const e of entries) {
      if (++n > MAX_ENTRIES) return false;
      if (e.isDirectory() && !SKIP.has(e.name) && !(await walk(path.join(d, e.name)))) return false;
    }
    return true;
  };
  return walk(folder);
}

/** Snapshot the folder; the commit id, or null when checkpoints are not available here. */
export async function checkpoint(folder: string, label: string): Promise<string | null> {
  try {
    if (!(await smallEnough(folder))) return null;
    const dir = gitDirFor(folder);
    if (!fs.existsSync(path.join(dir, 'HEAD'))) {
      await fs.promises.mkdir(dir, { recursive: true });
      if (!(await git(folder, ['init', '-q'])).ok) return null;
      await fs.promises.mkdir(path.join(dir, 'info'), { recursive: true });
      await fs.promises.writeFile(path.join(dir, 'info', 'exclude'), `${[...SKIP].join('/\n')}/\n`);
    }
    if (!(await git(folder, ['add', '-A', '--', '.'], 60_000)).ok) return null;
    if (!(await git(folder, ['commit', '-q', '--allow-empty', '--no-verify', '-m', label.slice(0, 200)])).ok) return null;
    const head = await git(folder, ['rev-parse', 'HEAD']);
    return head.ok ? head.out : null;
  } catch { return null; }
}

const blobAt = async (folder: string, rev: string, rel: string) => { const r = await git(folder, ['rev-parse', `${rev}:${rel}`]); return r.ok ? r.out : null; };
const blobOnDisk = async (folder: string, abs: string) => { const r = await git(folder, ['hash-object', '--', abs]); return r.ok ? r.out : null; };

/**
 * Put back what changed between two checkpoints: files a command changed return to how they were at `base`,
 * files it created are removed. A file that has changed again since `last`, or that is in `skip` (the per-file
 * undo handles those), is left alone and reported.
 */
export async function restoreBetween(folder: string, base: string, last: string, skip: ReadonlySet<string> = new Set()): Promise<{ restored: string[]; skipped: string[] }> {
  const restored: string[] = [], skipped: string[] = [];
  const diff = await git(folder, ['diff', '--name-status', '--no-renames', '-z', base, last]);
  if (!diff.ok || !diff.out) return { restored, skipped };
  const parts = diff.out.split('\0').filter(Boolean);
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const status = parts[i]!, rel = parts[i + 1]!;
    if (skip.has(rel)) continue;
    const abs = path.join(folder, rel);
    // Changed since the command finished: someone edited it, so it is not ours to overwrite.
    const now = fs.existsSync(abs) ? await blobOnDisk(folder, abs) : null;
    if (now !== await blobAt(folder, last, rel)) { skipped.push(rel); continue; }
    if (status === 'A') { try { await fs.promises.rm(abs, { force: true }); restored.push(rel); } catch { skipped.push(rel); } }
    else if ((await git(folder, ['checkout', base, '--', rel])).ok) restored.push(rel);
    else skipped.push(rel);
  }
  return { restored, skipped };
}
