import { downloadVerified, DownloadError } from './downloader.js';
import type { Gpu } from './engine.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hubDataDir } from './engine-install.js';

// Browse Hugging Face for GGUF models and download one as a set of files: the model (one
// file or shards), the n-gram table some models ship, and an optional vision projector.
// Each set gets its own folder, so the scanner sees one model with its companions.

const hf = () => process.env.LOCALHUB_HF_BASE ?? 'https://huggingface.co';

export interface RepoFile { path: string; size: number; sha256: string }
export interface Variant {
  id: string;
  label: string;
  /** Files to download, repo-relative paths kept. */
  files: RepoFile[];
  totalBytes: number;
  /** Optional vision projector, downloaded only when asked for. */
  projector?: RepoFile;
  /** Rough fit for this PC. */
  fit: 'gpu' | 'partial' | 'no';
}

/** "owner/name", or a huggingface.co URL to a repo or one of its files. */
export function parseRepo(input: string): string | null {
  const s = input.trim().replace(/^https?:\/\/(www\.)?huggingface\.co\//i, '').replace(/[?#].*$/, '');
  const m = /^([\w.-]+)\/([\w.-]+)/.exec(s);
  return m ? `${m[1]}/${m[2]}` : null;
}

export interface SearchHit { repo: string; downloads: number; likes: number }
export async function searchModels(q: string): Promise<SearchHit[]> {
  const url = `${hf()}/api/models?search=${encodeURIComponent(q)}&filter=gguf&sort=downloads&direction=-1&limit=15`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new DownloadError(`Hugging Face search failed (HTTP ${res.status})`, 'http');
  return ((await res.json()) as { id: string; downloads?: number; likes?: number }[]).map(m => ({ repo: m.id, downloads: m.downloads ?? 0, likes: m.likes ?? 0 }));
}

interface TreeEntry { type: string; path: string; size?: number; lfs?: { oid: string; size: number } }

/** Companions of a model, never models themselves. */
const COMPANION = /mmproj|dflash|mtp|drafter|imatrix|ngram/i;
const SHARD = /^(.*)-(\d{5})-of-(\d{5})\.gguf$/i;

/** Group a repo's files into things you can download. Pure: the listing comes in as data. */
export function groupVariants(tree: TreeEntry[], gpu: Gpu | null, ramMiB: number): Variant[] {
  const files = tree.filter(e => e.type === 'file' && e.lfs?.oid).map(e => ({ path: e.path, size: e.lfs!.size ?? e.size ?? 0, sha256: e.lfs!.oid }));
  const gguf = files.filter(f => /\.gguf$/i.test(f.path));
  const projector = gguf.filter(f => /mmproj/i.test(f.path)).sort((a, b) => Number(/f16/i.test(b.path)) - Number(/f16/i.test(a.path)) || a.size - b.size)[0];
  const tables = gguf.filter(f => /(^|\/)ngram\//i.test(f.path)).sort((a, b) => a.size - b.size); // smallest quantisation first
  const models = gguf.filter(f => !COMPANION.test(path.basename(f.path)) && !/(^|\/)ngram\//i.test(f.path));

  // One variant per model file, or per shard set (key = folder + name before the shard number).
  const sets = new Map<string, RepoFile[]>();
  for (const f of models) {
    const base = path.basename(f.path);
    const m = SHARD.exec(base);
    const key = m ? `${path.dirname(f.path)}/${m[1]}` : f.path.replace(/\.gguf$/i, '');
    sets.set(key, [...(sets.get(key) ?? []), f]);
  }
  const budgetGpu = gpu ? gpu.totalMiB : 0;
  const out: Variant[] = [];
  for (const [key, set] of sets) {
    // A model that ships without its last shard but with an n-gram table (see engine.ts) needs the table.
    const first = SHARD.exec(path.basename(set[0]!.path));
    const missingShards = first ? Number(first[3]) - set.length : 0;
    const needsTable = missingShards > 0;
    if (needsTable && tables.length === 0) continue; // incomplete upload
    const parts = [...set.sort((a, b) => a.path.localeCompare(b.path)), ...(needsTable ? [tables[0]!] : [])];
    const totalBytes = parts.reduce((t, f) => t + f.size, 0);
    const label = key.split('/').pop()!.replace(/^.*?-(?=(UD-)?(I?Q\d|BF16|F16|F32|MXFP4))/i, '') || key;
    const weightsMiB = set.reduce((t, f) => t + f.size, 0) / 1048576;
    const fit: Variant['fit'] = gpu && weightsMiB + 1800 <= budgetGpu ? 'gpu' : totalBytes / 1048576 <= ramMiB * 0.6 + budgetGpu ? 'partial' : 'no';
    out.push({ id: key, label, files: parts, totalBytes, ...(projector ? { projector } : {}), fit });
  }
  return out.sort((a, b) => a.totalBytes - b.totalBytes);
}

export async function listVariants(repo: string, gpu: Gpu | null, ramMiB = Math.round(os.totalmem() / 1048576)): Promise<Variant[]> {
  const res = await fetch(`${hf()}/api/models/${repo}/tree/main?recursive=true&limit=1000`, { signal: AbortSignal.timeout(20_000) });
  if (res.status === 404) throw new DownloadError(`${repo} was not found on Hugging Face`, 'http');
  if (!res.ok) throw new DownloadError(`could not read ${repo} (HTTP ${res.status})`, 'http');
  return groupVariants((await res.json()) as TreeEntry[], gpu, ramMiB);
}

// ── downloads of a set of files ─────────────────────────────────────────────

export interface SetDownload { status: 'downloading' | 'done' | 'error'; bytes?: number; total?: number; bytesPerSec?: number; file?: string; error?: string }
const jobs = new Map<string, { state: SetDownload; abort: AbortController }>();
export const setDownloadState = (id: string): SetDownload | undefined => jobs.get(id)?.state;
export const cancelSetDownload = (id: string) => jobs.get(id)?.abort.abort();
export const allSetDownloads = (): Record<string, SetDownload> => Object.fromEntries([...jobs].map(([k, v]) => [k, v.state]));

export const modelsRoot = () => path.join(hubDataDir(), 'models');
export const variantDir = (repo: string, variantId: string) => path.join(modelsRoot(), repo.replace('/', '--'), variantId.replace(/[^\w.-]+/g, '_').slice(-80));
const MANIFEST = '.localhub.json';

export interface Manifest { repo: string; variant: string; files: RepoFile[]; completedAt: string }
/** "Verified": the folder holds a finished download whose files are all still there at the right size. */
export function verifiedManifest(dir: string): Manifest | null {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), 'utf8')) as Manifest;
    return m.files.every(f => { try { return fs.statSync(path.join(dir, f.path)).size === f.size; } catch { return false; } }) ? m : null;
  } catch { return null; }
}

/** On-disk name: files keep their place inside the variant folder, shards flat, the n-gram table under ngram/. */
export const localName = (f: RepoFile) => (/(^|\/)ngram\//i.test(f.path) ? `ngram/${path.basename(f.path)}` : path.basename(f.path));

export function downloadSet(id: string, repo: string, variantId: string, filesIn: RepoFile[]): SetDownload {
  const running = jobs.get(id);
  if (running?.state.status === 'downloading') return running.state;
  const entry = { state: { status: 'downloading' } as SetDownload, abort: new AbortController() };
  jobs.set(id, entry);
  const dir = variantDir(repo, variantId);
  // Companions first, the model file(s) last: the scanner lists a model only once all of it is there.
  const files = [...filesIn].sort((a, b) => Number(/\.gguf$/i.test(a.path) && !/mmproj|ngram/i.test(a.path)) - Number(/\.gguf$/i.test(b.path) && !/mmproj|ngram/i.test(b.path)) || a.path.localeCompare(b.path));
  const total = files.reduce((t, f) => t + f.size, 0);
  void (async () => {
    try {
      let done = 0;
      for (const f of files) {
        await downloadVerified({
          url: `${hf()}/${repo}/resolve/main/${f.path.split('/').map(encodeURIComponent).join('/')}`,
          dest: path.join(dir, localName(f)), size: f.size, sha256: f.sha256, signal: entry.abort.signal,
          onProgress: p => { entry.state = { status: 'downloading', bytes: done + p.bytes, total, bytesPerSec: p.bytesPerSec, file: path.basename(f.path) }; },
        });
        done += f.size;
      }
      fs.writeFileSync(path.join(dir, MANIFEST), JSON.stringify({ repo, variant: variantId, files: files.map(f => ({ ...f, path: localName(f) })), completedAt: new Date().toISOString() } satisfies Manifest));
      entry.state = { status: 'done', bytes: total, total };
    } catch (err) {
      entry.state = { status: 'error', error: err instanceof DownloadError && err.kind === 'cancelled' ? 'Cancelled.' : (err as Error).message };
    }
  })();
  return entry.state;
}
