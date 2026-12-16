import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../lib/config.js';
import { DownloadError, downloadVerified, freeBytes } from './downloader.js';
import { readGpuCached, type Gpu } from './engine.js';

// Get llama-server onto a machine that has none: pick the build for this GPU, download
// it, check its SHA-256 (published by GitHub next to each release file), unpack, run it
// once. Windows only for now.

/** Release used. Pinned: llama.cpp's "latest" release on GitHub is not its newest build. */
export const ENGINE_TAG = process.env.LOCALHUB_ENGINE_TAG ?? 'b13331';
const releaseApi = () => process.env.LOCALHUB_RELEASE_API ?? 'https://api.github.com/repos/ggml-org/llama.cpp/releases/tags';

export type Variant = 'cuda-13.5' | 'cuda-12.4' | 'vulkan' | 'cpu';
export interface InstallPlan { supported: boolean; reason?: string; variant: Variant; tag: string; files: string[]; gpu: Gpu | null; driver: number | null }
export interface InstallState {
  status: 'idle' | 'downloading' | 'verifying' | 'unpacking' | 'testing' | 'done' | 'error';
  file?: string; bytes?: number; total?: number; bytesPerSec?: number;
  variant?: Variant; error?: string; devices?: string;
}

export const hubDataDir = () => process.env.LOCALHUB_DATA_DIR
  ?? (() => { const db = loadConfig().dbPath; return db ? path.dirname(db) : path.join(process.env.APPDATA ?? path.join(os.homedir(), '.localhub'), 'LocalHub'); })();
export const engineDir = () => path.join(hubDataDir(), 'engine');

let state: InstallState = { status: 'idle' };
let abort: AbortController | null = null;
export const installState = (): InstallState => ({ ...state });

let driverReading: { at: number; value: Promise<number | null> } | null = null;
/** The driver does not change while the app runs: ask once a minute at most. */
function readDriver(): Promise<number | null> {
  if (!driverReading || Date.now() - driverReading.at > 60_000) driverReading = { at: Date.now(), value: readDriverNow() };
  return driverReading.value;
}
function readDriverNow(): Promise<number | null> {
  return new Promise(resolve => {
    execFile(process.env.LOCALHUB_NVIDIA_SMI ?? 'nvidia-smi', ['--query-gpu=driver_version', '--format=csv,noheader'], { timeout: 5000 }, (err, out) => {
      const n = parseFloat((out ?? '').split('\n')[0] ?? '');
      resolve(err || !Number.isFinite(n) ? null : n);
    });
  });
}

/** CUDA 13.5 build needs a driver from the 580 series, CUDA 12.4 from 551; no NVIDIA card: Vulkan. */
export function chooseVariant(driver: number | null, hasNvidia: boolean): Variant {
  if (!hasNvidia) return 'vulkan';
  if (driver !== null && driver >= 580) return 'cuda-13.5';
  if (driver !== null && driver >= 551) return 'cuda-12.4';
  return 'vulkan';
}

export async function planEngineInstall(): Promise<InstallPlan> {
  const gpu = await readGpuCached();
  const driver = await readDriver();
  const variant = process.env.LOCALHUB_ENGINE_VARIANT as Variant | undefined ?? chooseVariant(driver, gpu !== null);
  const base = `llama-${ENGINE_TAG}-bin-win-${variant}-x64.zip`;
  const files = variant.startsWith('cuda') ? [base, `cudart-llama-bin-win-${variant}-x64.zip`] : [base];
  const supported = process.platform === 'win32';
  return { supported, ...(supported ? {} : { reason: 'Automatic engine install is only built for Windows. Set LOCALHUB_ENGINE to your llama-server.' }), variant, tag: ENGINE_TAG, files, gpu, driver };
}

interface Asset { name: string; size: number; digest?: string; browser_download_url: string }

async function releaseAssets(): Promise<Asset[]> {
  const res = await fetch(`${releaseApi()}/${ENGINE_TAG}`, { headers: { 'user-agent': 'localhub', accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new DownloadError(`could not read the llama.cpp release ${ENGINE_TAG} (HTTP ${res.status})`, 'http');
  return ((await res.json()) as { assets: Asset[] }).assets;
}

// Windows' own tar reads zip files; a `tar` from Git for Windows earlier on PATH does not.
const TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

const run = (cmd: string, args: string[], timeout = 120_000) => new Promise<{ ok: boolean; out: string }>(resolve => {
  execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 8 << 20 }, (err, stdout, stderr) => resolve({ ok: !err, out: `${stdout}${stderr}` }));
});

function findExe(dir: string): string | null {
  const name = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
  const walk = (d: string, depth: number): string | null => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isFile() && e.name === name) return path.join(d, e.name);
    }
    if (depth < 2) for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) { const f = walk(path.join(d, e.name), depth + 1); if (f) return f; }
    return null;
  };
  return walk(dir, 0);
}

/** Path recorded by the last successful install, if the file is still there. */
export function installedEngine(): string | null {
  try {
    const { exe } = JSON.parse(fs.readFileSync(path.join(engineDir(), 'current.json'), 'utf8')) as { exe: string };
    return fs.existsSync(exe) ? exe : null;
  } catch { return null; }
}

export function cancelInstall(): void { abort?.abort(); }

export async function installEngine(): Promise<InstallState> {
  if (!['idle', 'done', 'error'].includes(state.status)) return state;
  const plan = await planEngineInstall();
  if (!plan.supported) { state = { status: 'error', error: plan.reason }; return state; }
  abort = new AbortController();
  state = { status: 'downloading', variant: plan.variant };
  void (async () => {
    const dest = path.join(engineDir(), `${plan.tag}-${plan.variant}`);
    const tmp = path.join(engineDir(), '.download');
    try {
      const assets = await releaseAssets();
      const picked = plan.files.map(n => {
        const a = assets.find(x => x.name === n);
        if (!a) throw new DownloadError(`llama.cpp ${plan.tag} has no file ${n}`, 'http');
        if (!a.digest?.startsWith('sha256:')) throw new DownloadError(`no checksum is published for ${n}, so it was not downloaded`, 'checksum');
        return a;
      });
      const totalAll = picked.reduce((t, a) => t + a.size, 0);
      const free = freeBytes(engineDir());
      if (free !== null && free < totalAll * 2) throw new DownloadError(`not enough disk space: about ${Math.ceil(totalAll * 2 / 1048576)} MiB needed, ${Math.floor(free / 1048576)} MiB free`, 'disk');
      fs.rmSync(dest, { recursive: true, force: true });
      fs.mkdirSync(dest, { recursive: true });
      let done = 0;
      for (const a of picked) {
        const zip = path.join(tmp, a.name);
        await downloadVerified({
          url: a.browser_download_url, dest: zip, size: a.size, sha256: a.digest!.slice(7), signal: abort!.signal,
          onProgress: p => { state = { ...state, status: p.bytes === p.total && p.total ? 'verifying' : 'downloading', file: a.name, bytes: done + p.bytes, total: totalAll, bytesPerSec: p.bytesPerSec }; },
        });
        state = { ...state, status: 'unpacking', file: a.name };
        const x = await run(TAR, ['-xf', zip, '-C', dest], 300_000);
        if (!x.ok) throw new Error(`could not unpack ${a.name}: ${x.out.slice(-200)}`);
        done += a.size;
        fs.rmSync(zip, { force: true });
      }
      const exe = findExe(dest);
      if (!exe) throw new Error('the download did not contain llama-server');
      state = { ...state, status: 'testing', file: undefined };
      const v = await run(exe, ['--version'], 30_000);
      if (!v.ok) throw new Error(`llama-server does not start: ${v.out.slice(-300)}`);
      const d = await run(exe, ['--list-devices'], 60_000);
      const devices = d.out.split('\n').filter(l => /cuda|vulkan|device/i.test(l)).slice(0, 4).join('\n').trim();
      if (plan.variant.startsWith('cuda') && !/cuda/i.test(devices)) {
        throw new Error(`the CUDA build started but sees no CUDA device (${devices || 'no devices listed'}); try the Vulkan build (set LOCALHUB_ENGINE_VARIANT=vulkan)`);
      }
      fs.writeFileSync(path.join(engineDir(), 'current.json'), JSON.stringify({ tag: plan.tag, variant: plan.variant, exe }));
      state = { status: 'done', variant: plan.variant, devices };
    } catch (err) {
      state = { status: 'error', variant: plan.variant, error: err instanceof DownloadError && err.kind === 'cancelled' ? 'Cancelled.' : (err as Error).message };
    }
  })();
  return state;
}
