import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { hubDataDir } from './engine-install.js';

// File work for the built-in agent beyond read and write: exact-text edits,
// searching a project, and the record that makes a run's changes undoable.
// Callers pass paths already checked by safePath().

export class EditError extends Error {}

/** The file's text with `oldText` replaced by `newText`. Throws, in words a model can act on, unless it matches exactly once. */
export function applyEdit(abs: string, oldText: string, newText: string): string {
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new EditError('That file does not exist. Use write_file to create it.');
  if (!oldText) throw new EditError('old_text is empty. Copy the exact lines to replace from the file.');
  const text = fs.readFileSync(abs, 'utf8');
  // Models write \n; many Windows files are \r\n. Match in the file's own line ending.
  const crlf = text.includes('\r\n');
  const fit = (s: string) => (crlf ? s.replace(/\r?\n/g, '\r\n') : s);
  const needle = text.includes(oldText) ? oldText : fit(oldText);
  const first = text.indexOf(needle);
  if (first < 0) throw new EditError('old_text was not found in the file. Read the file again and copy the lines exactly, including indentation.');
  if (text.indexOf(needle, first + 1) >= 0) throw new EditError('old_text appears more than once. Include a few more surrounding lines so it is unique.');
  return text.slice(0, first) + (needle === oldText ? newText : fit(newText)) + text.slice(first + needle.length);
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', 'dist', 'build', '.next']);
const MAX_HITS = 60;
const MAX_FILES = 4000;
const MAX_FILE_BYTES = 1024 * 1024;

/** Case-insensitive search of file names and text under `dir`. Links are not followed. */
export function searchFiles(dir: string, query: string): string {
  const q = query.toLowerCase();
  const hits: string[] = [];
  let files = 0;
  let cut = false;
  const walk = (d: string) => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (hits.length >= MAX_HITS || files >= MAX_FILES) { cut = true; return; }
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(full); continue; }
      if (!e.isFile()) continue;
      files++;
      const rel = path.relative(dir, full).split(path.sep).join('/');
      if (e.name.toLowerCase().includes(q)) hits.push(`${rel}  (file name matches)`);
      let buf: Buffer;
      try { if (fs.statSync(full).size > MAX_FILE_BYTES) continue; buf = fs.readFileSync(full); } catch { continue; }
      if (buf.subarray(0, 2000).includes(0)) continue; // binary
      const lines = buf.toString('utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length && hits.length < MAX_HITS; i++) {
        if (lines[i]!.toLowerCase().includes(q)) hits.push(`${rel}:${i + 1}: ${lines[i]!.trim().slice(0, 200)}`);
      }
    }
  };
  walk(dir);
  if (hits.length === 0) return `No matches for "${query}".`;
  return hits.join('\n') + (cut || hits.length >= MAX_HITS ? '\n…[more matches not shown; search for something more specific]' : '');
}

// ── undo ────────────────────────────────────────────────────────────────────

interface Change { path: string; before: string | null; after: string }

const root = () => path.join(!process.env.LOCALHUB_DATA_DIR && process.env.VITEST ? path.join(os.tmpdir(), 'localhub-vitest') : hubDataDir(), 'agent-undo');
const recordFile = (runId: string) => path.join(root(), `${runId.replace(/[^\w-]/g, '')}.json`);
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');

function load(runId: string): Change[] {
  try { return JSON.parse(fs.readFileSync(recordFile(runId), 'utf8')) as Change[]; } catch { return []; }
}

/** Write `content` to `abs`, first keeping what was there so the run can be undone. */
export function writeTracked(runId: string, folder: string, abs: string, content: string): void {
  const rel = path.relative(folder, abs);
  const changes = load(runId);
  const known = changes.find(c => c.path === rel);
  const before = known ? known.before : fs.existsSync(abs) ? fs.readFileSync(abs).toString('base64') : null;
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  // The record is written first: a crash between the two leaves an undo that skips, never a change with no undo.
  const after = hash(Buffer.from(content));
  const next = known ? changes.map(c => (c.path === rel ? { ...c, after } : c)) : [...changes, { path: rel, before, after }];
  fs.mkdirSync(root(), { recursive: true });
  fs.writeFileSync(recordFile(runId), JSON.stringify(next));
  fs.writeFileSync(abs, content);
}

/**
 * Put back every file the run changed. A file that has been edited since the agent
 * touched it is left alone and reported: undo must never destroy newer work.
 */
export function undoRun(runId: string, resolve: (rel: string) => string): { restored: string[]; skipped: string[] } {
  const restored: string[] = [];
  const skipped: string[] = [];
  for (const c of load(runId)) {
    let abs: string;
    try { abs = resolve(c.path); } catch { skipped.push(c.path); continue; }
    if (!fs.existsSync(abs) || hash(fs.readFileSync(abs)) !== c.after) { skipped.push(c.path); continue; }
    if (c.before === null) fs.rmSync(abs);
    else fs.writeFileSync(abs, Buffer.from(c.before, 'base64'));
    restored.push(c.path);
  }
  if (skipped.length === 0) { try { fs.rmSync(recordFile(runId)); } catch { /* nothing recorded */ } }
  return { restored, skipped };
}
