import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Updates for Local Hub itself, from the releases of its own GitHub repository.
// The repository is private, so this goes through the GitHub CLI (`gh`), which
// already holds the person's sign-in; Local Hub never sees a token. Nothing is
// checked or downloaded until a button is pressed.
// Releases are tagged v<version>-r<N>. Raise BUILD when cutting a release.

export const BUILD = 21;
const REPO = 'ShahzadaYT/local-hub';

type Exec = (args: string[]) => Promise<string>;
const gh: Exec = args => new Promise((resolve, reject) => {
  execFile('gh', args, { windowsHide: true, timeout: 180_000 }, (err, stdout, stderr) => {
    if (!err) return resolve(stdout);
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return reject(new Error('Updates need the GitHub CLI (gh), which is not installed on this PC.'));
    reject(new Error(`Could not reach the update server: ${String(stderr || err.message).split('\n')[0]}`));
  });
});

export interface UpdateCheck { current: number; latest: number; tag: string; newer: boolean }

export function buildOf(tag: string): number {
  const m = /-r(\d+)$/.exec(tag);
  return m ? Number(m[1]) : 0;
}

export async function checkForUpdate(run: Exec = gh): Promise<UpdateCheck> {
  const out = await run(['release', 'view', '-R', REPO, '--json', 'tagName']);
  const tag = String((JSON.parse(out) as { tagName?: unknown }).tagName ?? '');
  const latest = buildOf(tag);
  if (!latest) throw new Error('The latest release has no build number, so it cannot be compared.');
  return { current: BUILD, latest, tag, newer: latest > BUILD };
}

export async function installUpdate(run: Exec = gh, launch: (file: string) => void = launchInstaller): Promise<{ tag: string }> {
  const { tag, newer } = await checkForUpdate(run);
  if (!newer) throw new Error('You already have the newest version.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-update-'));
  await run(['release', 'download', tag, '-R', REPO, '-p', '*.exe', '-D', dir]);
  const exe = fs.readdirSync(dir).find(f => f.toLowerCase().endsWith('.exe'));
  if (!exe) throw new Error(`Release ${tag} has no Windows installer attached.`);
  launch(path.join(dir, exe));
  return { tag };
}

function launchInstaller(file: string): void {
  spawn(file, [], { detached: true, stdio: 'ignore' }).unref();
}
