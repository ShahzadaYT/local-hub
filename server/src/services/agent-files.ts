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
  if (first < 0) {
    // Weak models often get indentation wrong. A unique match ignoring leading and trailing spaces is the same edit.
    const loose = looseMatch(text, oldText);
    if (loose === 'many') throw new EditError('old_text appears more than once. Include a few more surrounding lines so it is unique.');
    if (loose) return text.slice(0, loose.start) + newText + text.slice(loose.end);
    throw new EditError(`old_text was not found in the file. Read the file again and copy the lines exactly, including indentation.${closest(text, oldText)}`);
  }
  if (text.indexOf(needle, first + 1) >= 0) throw new EditError('old_text appears more than once. Include a few more surrounding lines so it is unique.');
  return text.slice(0, first) + (needle === oldText ? newText : fit(newText)) + text.slice(first + needle.length);
}

/** Replace 1-based inclusive line range [startLine..endLine] with `newText`, preserving CRLF when present. */
export function applyLineEdit(abs: string, startLine: number, endLine: number, newText: string): string {
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new EditError('That file does not exist. Use write_file to create it.');
  const start = Math.floor(startLine);
  const end = Math.floor(endLine);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end < start) {
    throw new EditError('start_line and end_line must be 1-based integers with end_line >= start_line.');
  }
  const text = fs.readFileSync(abs, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  if (end > lines.length) throw new EditError(`end_line (${end}) is past the end of the file (${lines.length} lines).`);
  const replacement = newText === '' ? [] : newText.replace(/\r?\n/g, '\n').split('\n');
  lines.splice(start - 1, end - start + 1, ...replacement);
  return lines.join(eol);
}

const trimEnds = (s: string) => s.trim();

/** Character range of the one run of lines equal to `oldText`'s lines once each is trimmed; 'many' if several. */
function looseMatch(text: string, oldText: string): { start: number; end: number } | 'many' | null {
  const want = oldText.split(/\r?\n/).map(trimEnds);
  while (want.length > 0 && want[0] === '') want.shift();
  while (want.length > 0 && want[want.length - 1] === '') want.pop();
  if (want.length === 0) return null;
  const lines = text.split('\n');
  const starts: number[] = [];
  let at = 0;
  for (const l of lines) { starts.push(at); at += l.length + 1; }
  const hits: number[] = [];
  for (let i = 0; i + want.length <= lines.length; i++) {
    if (want.every((w, k) => trimEnds(lines[i + k]!) === w)) hits.push(i);
  }
  if (hits.length > 1) return 'many';
  if (hits.length === 0) return null;
  const i = hits[0]!;
  const last = lines[i + want.length - 1]!;
  return { start: starts[i]! + (lines[i]!.length - lines[i]!.trimStart().length), end: starts[i + want.length - 1]! + last.replace(/\r$/, '').trimEnd().length };
}

/** When nothing matches, show the nearest lines (by the first line of old_text) with numbers, so the model can copy them. */
function closest(text: string, oldText: string): string {
  const first = oldText.split(/\r?\n/).map(trimEnds).find(l => l.length > 0);
  if (!first) return '';
  const lines = text.split(/\r?\n/);
  let best = -1, score = 0;
  const words = new Set(first.split(/\W+/).filter(w => w.length > 1));
  lines.forEach((l, i) => {
    const ws = l.split(/\W+/).filter(w => w.length > 1);
    const n = ws.filter(w => words.has(w)).length;
    if (n > score) { score = n; best = i; }
  });
  if (best < 0) return '';
  const from = Math.max(0, best - 1), to = Math.min(lines.length, best + 4);
  return `\nClosest lines in the file:\n${lines.slice(from, to).map((l, i) => `${from + i + 1}\t${l}`).join('\n')}`;
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', 'dist', 'build', '.next', '.localhub-tmp']);
const MAX_HITS = 60;
const MAX_FILES = 4000;
const MAX_FILE_BYTES = 1024 * 1024;

/** Case-insensitive search of file names and text under `dir`. Links are not followed. */
export async function searchFiles(dir: string, query: string): Promise<string> {
  const q = query.toLowerCase();
  const hits: string[] = [];
  let files = 0;
  let cut = false;
  const walk = async (d: string): Promise<void> => {
    let entries: fs.Dirent[];
    try { entries = await fs.promises.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (hits.length >= MAX_HITS || files >= MAX_FILES) { cut = true; return; }
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) await walk(full); continue; }
      if (!e.isFile()) continue;
      files++;
      const rel = path.relative(dir, full).split(path.sep).join('/');
      if (e.name.toLowerCase().includes(q)) hits.push(`${rel}  (file name matches)`);
      let buf: Buffer;
      try { if ((await fs.promises.stat(full)).size > MAX_FILE_BYTES) continue; buf = await fs.promises.readFile(full); } catch { continue; }
      if (buf.subarray(0, 2000).includes(0)) continue; // binary
      const lines = buf.toString('utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length && hits.length < MAX_HITS; i++) {
        if (lines[i]!.toLowerCase().includes(q)) hits.push(`${rel}:${i + 1}: ${lines[i]!.trim().slice(0, 200)}`);
      }
    }
  };
  await walk(dir);
  if (hits.length === 0) return `No matches for "${query}".`;
  return hits.join('\n') + (cut || hits.length >= MAX_HITS ? '\n…[more matches not shown; search for something more specific]' : '');
}

const CODE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java', '.cs', '.cpp', '.c', '.h']);
const SYMBOL_RE = /^\s*(?:export\s+(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|enum|const)\s+\w+|(?:async\s+)?(?:function|class)\s+\w+|def\s+\w+|func\s+(?:\([^)]*\)\s*)?\w+|pub\s+(?:async\s+)?(?:fn|struct|enum|trait)\s+\w+)/;

/** Compact map of files and top-level symbols in `dir` so small models orient in one step. */
export async function repoMap(dir: string, maxFiles = 200): Promise<string> {
  const out: string[] = [];
  let files = 0;
  let totalChars = 0;
  const walk = async (d: string): Promise<void> => {
    let entries: fs.Dirent[];
    try { entries = await fs.promises.readdir(d, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (files >= maxFiles || totalChars >= 10_000) return;
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) await walk(full); continue; }
      if (!e.isFile()) continue;
      files++;
      const rel = path.relative(dir, full).split(path.sep).join('/');
      const block = [rel];
      if (CODE_EXTS.has(path.extname(e.name).toLowerCase())) {
        try {
          if ((await fs.promises.stat(full)).size <= 64 * 1024) {
            const text = await fs.promises.readFile(full, 'utf8');
            let syms = 0;
            for (const line of text.split(/\r?\n/)) {
              if (syms >= 15) break;
              if (SYMBOL_RE.test(line)) {
                block.push(`  ${line.trim().slice(0, 100)}`);
                syms++;
              }
            }
          }
        } catch { /* unreadable file */ }
      }
      const chunk = block.join('\n');
      totalChars += chunk.length + 1;
      out.push(chunk);
    }
  };
  await walk(dir);
  return out.length > 0 ? out.join('\n') : '(empty folder)';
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
