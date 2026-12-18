import fs from 'node:fs';
import path from 'node:path';

// The project's own checks (tests, typecheck, lint), found from the files in the working folder.
// The agent runs them once it has changed files, and feeds back only what failed.

/** The command that checks this folder, or null when nothing recognisable is there. */
export function detectCheck(folder: string): string | null {
  const has = (f: string) => fs.existsSync(path.join(folder, f));
  if (has('package.json')) {
    try {
      const scripts = (JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')).scripts ?? {}) as Record<string, string>;
      const real = (k: string) => typeof scripts[k] === 'string' && !/no test specified/i.test(scripts[k]!);
      const steps = ['test', 'typecheck', 'lint'].filter(real).map(k => (k === 'test' ? 'npm test --silent' : `npm run ${k} --silent`));
      if (steps.length > 0) return steps.join(' && ');
    } catch { /* unreadable package.json: fall through */ }
  }
  if (has('Cargo.toml')) return 'cargo test --quiet';
  if (has('go.mod')) return 'go test ./...';
  if (has('pytest.ini') || has('tox.ini') || (has('pyproject.toml') && /pytest/i.test(fs.readFileSync(path.join(folder, 'pyproject.toml'), 'utf8'))) || has('tests')) {
    return 'python -m pytest -x -q';
  }
  return null;
}

/** "exit code N\n<output>" from run_command: did it pass, and the part worth sending back. */
export function readCheckResult(result: string, limit = 3000): { ok: boolean; failing: string } {
  const ok = /^exit code 0\b/.test(result);
  if (ok) return { ok, failing: '' };
  const lines = result.split('\n').slice(1);
  // Keep lines that name a failure and a little around them; fall back to the tail.
  const hit = lines.map((l, i) => (/(fail|error|✗|✖|assert|expected|received|not ok|panic|traceback|cannot find|undefined)/i.test(l) ? i : -1)).filter(i => i >= 0);
  const keep = new Set<number>();
  for (const i of hit) for (let j = Math.max(0, i - 1); j <= Math.min(lines.length - 1, i + 2); j++) keep.add(j);
  const picked = keep.size > 0 ? [...keep].sort((a, b) => a - b).map(i => lines[i]!).join('\n') : lines.join('\n');
  const text = picked.trim();
  return { ok, failing: text.length > limit ? `…${text.slice(-limit)}` : text };
}
