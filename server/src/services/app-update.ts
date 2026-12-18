import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

// Updates for Tandemind itself, from the releases of its own GitHub repository.
// Nothing is checked or downloaded until a button is pressed.
// Releases are tagged v<version>-r<N>. Raise BUILD when cutting a release.

export const BUILD = 29;
const APP_VERSION = '1.3.0';
const REPO = 'ShahzadaYT/tandemind';

// Once the repository is public this needs nothing on the PC: GitHub's releases API
// and a plain download, checked against the SHA-256 GitHub publishes for the file.
// While it is private the anonymous call gets 404 and the GitHub CLI is used instead.

type Exec = (args: string[]) => Promise<string>;
const gh: Exec = args => new Promise((resolve, reject) => {
  execFile('gh', args, { windowsHide: true, timeout: 180_000 }, (err, stdout, stderr) => {
    if (!err) return resolve(stdout);
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return reject(new Error('No published update was found.'));
    reject(new Error(`Could not reach the update server: ${String(stderr || err.message).split('\n')[0]}`));
  });
});

interface Release { tag: string; download(dir: string): Promise<void> }
type Source = () => Promise<Release>;

export function releaseSource(run: Exec = gh, get: typeof fetch = fetch): Source {
  return async () => {
    const res = await get(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'LocalHub' }, signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (res?.ok) {
      const body = await res.json() as { tag_name?: string; assets?: { name: string; browser_download_url: string; digest?: string }[] };
      const tag = String(body.tag_name ?? '');
      return {
        tag,
        download: async dir => {
          const asset = body.assets?.find(a => a.name.toLowerCase().endsWith('.exe'));
          if (!asset) return;
          const expected = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest ?? '')?.[1];
          if (!expected) throw new Error('GitHub lists no checksum for this installer, so it was not downloaded.');
          if (!asset.browser_download_url.startsWith(`https://github.com/${REPO}/releases/download/`)) throw new Error('The installer is not hosted where it should be, so it was not downloaded.');
          const file = await get(asset.browser_download_url, { signal: AbortSignal.timeout(600_000) });
          if (!file.ok) throw new Error(`The download failed (HTTP ${file.status}).`);
          const bytes = Buffer.from(await file.arrayBuffer());
          if (createHash('sha256').update(bytes).digest('hex') !== expected.toLowerCase()) throw new Error('The downloaded installer does not match its checksum, so it was not opened.');
          fs.writeFileSync(path.join(dir, path.basename(asset.name)), bytes);
        },
      };
    }
    const out = await run(['release', 'view', '-R', REPO, '--json', 'tagName']);
    const tag = String((JSON.parse(out) as { tagName?: unknown }).tagName ?? '');
    return { tag, download: async dir => { await run(['release', 'download', tag, '-R', REPO, '-p', '*.exe', '-D', dir]); } };
  };
}

export interface UpdateCheck { current: number; latest: number; tag: string; newer: boolean }

export function buildOf(tag: string): number {
  const m = /-r(\d+)$/.exec(tag);
  return m ? Number(m[1]) : 0;
}

function semverNum(tag: string): number {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim());
  return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : 0;
}

function compare(tag: string): UpdateCheck {
  const latest = buildOf(tag);
  if (latest) return { current: BUILD, latest, tag, newer: latest > BUILD };
  const semverLatest = semverNum(tag);
  const semverCurrent = semverNum(APP_VERSION);
  if (semverLatest > 0) return { current: semverCurrent, latest: semverLatest, tag, newer: semverLatest > semverCurrent };
  throw new Error('The latest release has no build number, so it cannot be compared.');
}

export async function checkForUpdate(source: Source = releaseSource()): Promise<UpdateCheck> {
  return compare((await source()).tag);
}

export async function installUpdate(source: Source = releaseSource(), launch: (file: string) => void = launchInstaller): Promise<{ tag: string }> {
  const release = await source();
  if (!compare(release.tag).newer) throw new Error('You already have the newest version.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-update-'));
  await release.download(dir);
  const exe = fs.readdirSync(dir).find(f => f.toLowerCase().endsWith('.exe'));
  if (!exe) throw new Error(`Release ${release.tag} has no Windows installer attached.`);
  launch(path.join(dir, exe));
  return { tag: release.tag };
}

function launchInstaller(file: string): void {
  spawn(file, [], { detached: true, stdio: 'ignore' }).unref();
}
