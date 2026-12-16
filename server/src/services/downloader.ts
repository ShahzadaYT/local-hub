import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Download one file safely: resume from a .part file, retry on network errors, check
// size and SHA-256, and only then move it into place. A half-finished or wrong file
// never has the final name.

export interface DownloadProgress { bytes: number; total: number; bytesPerSec: number }
export interface DownloadOptions {
  url: string;
  dest: string;
  /** Expected SHA-256 (hex). When given, a mismatch deletes the file and throws. */
  sha256?: string;
  /** Expected size in bytes. */
  size?: number;
  headers?: Record<string, string>;
  onProgress?: (p: DownloadProgress) => void;
  signal?: AbortSignal;
  /** Wait before retry n (ms); tests shorten it. */
  retryDelayMs?: (n: number) => number;
  retries?: number;
}

export class DownloadError extends Error {
  constructor(message: string, readonly kind: 'cancelled' | 'network' | 'checksum' | 'disk' | 'http') { super(message); }
}

export function freeBytes(dir: string): number | null {
  try {
    let at = path.resolve(dir);
    while (!fs.existsSync(at) && path.dirname(at) !== at) at = path.dirname(at);
    const s = fs.statfsSync(at);
    return Number(s.bavail) * Number(s.bsize);
  } catch { return null; }
}

export function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', c => h.update(c)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export async function downloadVerified(o: DownloadOptions): Promise<string> {
  const part = `${o.dest}.part`;
  fs.mkdirSync(path.dirname(o.dest), { recursive: true });
  const retries = o.retries ?? 4;
  const delay = o.retryDelayMs ?? (n => Math.min(2000 * 2 ** (n - 1), 60_000));
  const started = Date.now();
  let lastReport = 0;

  for (let attempt = 0; ; attempt++) {
    if (o.signal?.aborted) throw new DownloadError('cancelled', 'cancelled');
    let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    if (o.size && have > o.size) { fs.rmSync(part); have = 0; }
    try {
      if (!(o.size && have === o.size)) {
        const res = await fetch(o.url, { headers: { ...o.headers, ...(have ? { Range: `bytes=${have}-` } : {}) }, signal: o.signal, redirect: 'follow' });
        if (res.status === 416) { fs.rmSync(part, { force: true }); continue; } // our .part is not a prefix of this file
        if (!res.ok || !res.body) {
          if (res.status >= 500 || res.status === 429) throw new Error(`HTTP ${res.status}`);
          throw new DownloadError(`the server answered HTTP ${res.status}`, 'http');
        }
        const resumed = res.status === 206;
        if (!resumed) have = 0; // server ignored Range: start over
        const total = o.size ?? (Number(res.headers.get('content-length')) + have || 0);
        const need = total - have;
        const free = freeBytes(o.dest);
        if (need > 0 && free !== null && free < need + (64 << 20)) {
          throw new DownloadError(`not enough disk space: ${Math.ceil(need / 1048576)} MiB needed, ${Math.floor(free / 1048576)} MiB free`, 'disk');
        }
        const out = fs.createWriteStream(part, { flags: resumed ? 'a' : 'w' });
        let bytes = have;
        try {
          for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
            if (!out.write(chunk)) await new Promise<void>(r => out.once('drain', r));
            bytes += chunk.length;
            const now = Date.now();
            if (o.onProgress && now - lastReport > 250) {
              lastReport = now;
              o.onProgress({ bytes, total, bytesPerSec: Math.round((bytes - have) / Math.max(1, (now - started) / 1000)) });
            }
          }
        } finally {
          await new Promise<void>(r => out.end(r));
        }
      }
      const size = fs.statSync(part).size;
      if (o.size && size !== o.size) throw new Error(`got ${size} bytes, expected ${o.size}`);
      if (o.sha256) {
        const got = await sha256File(part);
        if (got !== o.sha256.toLowerCase()) {
          fs.rmSync(part, { force: true });
          throw new DownloadError('the file failed its checksum and was deleted; try again', 'checksum');
        }
      }
      fs.renameSync(part, o.dest);
      o.onProgress?.({ bytes: size, total: size, bytesPerSec: 0 });
      return o.dest;
    } catch (err) {
      if (o.signal?.aborted) throw new DownloadError('cancelled', 'cancelled');
      if (err instanceof DownloadError) throw err;
      if (attempt >= retries) throw new DownloadError(`download failed after ${attempt + 1} tries: ${(err as Error).message}`, 'network');
      await sleep(delay(attempt + 1));
    }
  }
}

/** Remove .part files nobody is downloading (older than a day). */
export function cleanupPartials(dir: string, maxAgeMs = 86_400_000): void {
  const walk = (d: string, depth: number) => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory() && depth < 3) walk(full, depth + 1);
      else if (e.name.endsWith('.part') && Date.now() - fs.statSync(full).mtimeMs > maxAgeMs) fs.rmSync(full, { force: true });
    }
  };
  walk(dir, 0);
}
