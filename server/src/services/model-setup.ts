import os from 'node:os';
import path from 'node:path';
import { downloadVerified, DownloadError } from './downloader.js';
import { hubDataDir } from './engine-install.js';
import type { Gpu } from './engine.js';

// A short list of chat models that work well in llama.cpp, from the Unsloth GGUF repos
// on Hugging Face. Size and SHA-256 are read from Hugging Face when downloading, so this
// list holds only names.

const hf = () => process.env.LOCALHUB_HF_BASE ?? 'https://huggingface.co';

export interface Recommended { id: string; label: string; repo: string; file: string; approxMiB: number; note: string }
export const RECOMMENDED: Recommended[] = [
  { id: 'qwen3.5-2b', label: 'Qwen3.5 2B', repo: 'unsloth/Qwen3.5-2B-GGUF', file: 'Qwen3.5-2B-Q4_K_M.gguf', approxMiB: 1222, note: 'Very small and fast. For modest PCs.' },
  { id: 'qwen3.5-4b', label: 'Qwen3.5 4B', repo: 'unsloth/Qwen3.5-4B-GGUF', file: 'Qwen3.5-4B-Q4_K_M.gguf', approxMiB: 2614, note: 'Everyday chat and light coding.' },
  { id: 'qwen3.5-9b', label: 'Qwen3.5 9B', repo: 'unsloth/Qwen3.5-9B-GGUF', file: 'Qwen3.5-9B-Q4_K_M.gguf', approxMiB: 5417, note: 'Better answers and coding.' },
  { id: 'gemma-4-12b', label: 'Gemma 4 12B', repo: 'unsloth/gemma-4-12b-it-GGUF', file: 'gemma-4-12b-it-Q4_K_M.gguf', approxMiB: 6792, note: 'Strong general model.' },
  { id: 'gpt-oss-20b', label: 'gpt-oss 20B', repo: 'unsloth/gpt-oss-20b-GGUF', file: 'gpt-oss-20b-Q4_K_M.gguf', approxMiB: 11087, note: 'Largest here; needs a 16 GB card.' },
];

/** Big models worth a download for people with the hardware. Files are found on Hugging Face at download time. */
export interface Featured { id: string; label: string; repo: string; match: RegExp; approxMiB: number; note: string; needRamMiB: number; needVramMiB: number }
export const FEATURED: Featured[] = [
  { id: 'qwen4-35b', label: 'Qwen4 35B-A3B', repo: 'ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF', match: /IQ3_XXS/, approxMiB: 35_700,
    note: 'Best quality here. About 35 GB to download; needs 24 GB or more of RAM and a card with 12 GB or more.', needRamMiB: 24 * 1024, needVramMiB: 12 * 1024 },
];
export const featuredFits = (f: Featured, gpu: Gpu | null, ramMiB = Math.round(os.totalmem() / 1048576)) => ramMiB >= f.needRamMiB && !!gpu && gpu.totalMiB >= f.needVramMiB;

export const modelsDir = () => path.join(hubDataDir(), 'models');
export const modelPath = (m: Recommended) => path.join(modelsDir(), m.repo.replace('/', '--'), m.file);

const HEADROOM_MIB = 1800; // cache and buffers beyond the weights

/** What fits: GPU memory when there is a GPU, else about half of system memory. */
export function rate(models: Recommended[], gpu: Gpu | null, ramMiB = Math.round(os.totalmem() / 1048576)) {
  const budget = gpu ? gpu.totalMiB : Math.floor(ramMiB / 2);
  const rated = models.map(m => ({ ...m, fits: m.approxMiB + HEADROOM_MIB <= budget }));
  const best = [...rated].filter(m => m.fits && m.approxMiB + HEADROOM_MIB * 1.5 <= budget).pop() ?? [...rated].filter(m => m.fits).pop();
  return rated.map(m => ({ ...m, recommended: m.id === best?.id }));
}

export interface ModelDownload { status: 'downloading' | 'done' | 'error'; bytes?: number; total?: number; bytesPerSec?: number; error?: string }
const downloads = new Map<string, { state: ModelDownload; abort: AbortController }>();
export const downloadState = (id: string): ModelDownload | undefined => downloads.get(id)?.state;
export const cancelModelDownload = (id: string) => downloads.get(id)?.abort.abort();

async function remoteFile(m: Recommended): Promise<{ size: number; sha256: string }> {
  const res = await fetch(`${hf()}/api/models/${m.repo}/tree/main`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new DownloadError(`could not read ${m.repo} on Hugging Face (HTTP ${res.status})`, 'http');
  const f = ((await res.json()) as { path: string; size: number; lfs?: { oid: string } }[]).find(x => x.path === m.file);
  if (!f?.lfs?.oid) throw new DownloadError(`${m.file} is not in ${m.repo} any more, or has no published checksum`, 'http');
  return { size: f.size, sha256: f.lfs.oid };
}

export function downloadModel(m: Recommended): ModelDownload {
  const running = downloads.get(m.id);
  if (running?.state.status === 'downloading') return running.state;
  const entry = { state: { status: 'downloading' } as ModelDownload, abort: new AbortController() };
  downloads.set(m.id, entry);
  void (async () => {
    try {
      const { size, sha256 } = await remoteFile(m);
      await downloadVerified({
        url: `${hf()}/${m.repo}/resolve/main/${m.file}`, dest: modelPath(m), size, sha256, signal: entry.abort.signal,
        onProgress: p => { entry.state = { status: 'downloading', bytes: p.bytes, total: p.total, bytesPerSec: p.bytesPerSec }; },
      });
      entry.state = { status: 'done', bytes: size, total: size };
    } catch (err) {
      entry.state = { status: 'error', error: err instanceof DownloadError && err.kind === 'cancelled' ? 'Cancelled.' : (err as Error).message };
    }
  })();
  return entry.state;
}
