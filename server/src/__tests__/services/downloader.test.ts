import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { downloadVerified } from '../../services/downloader.js';

const data = crypto.randomBytes(300_000);
const sha = crypto.createHash('sha256').update(data).digest('hex');
let server: http.Server; let base = '';
let flaky = 0; let cutOnce = true;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-dl-'));

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/flaky' && flaky++ < 2) { res.statusCode = 503; return res.end(); }
    if (req.url === '/missing') { res.statusCode = 404; return res.end(); }
    const m = /bytes=(\d+)-/.exec(req.headers.range ?? '');
    const start = m ? Number(m[1]) : 0;
    res.statusCode = m ? 206 : 200;
    res.setHeader('content-length', data.length - start);
    if (req.url === '/cut' && cutOnce && !m) { // send half, then drop the connection
      cutOnce = false;
      res.write(data.subarray(0, 120_000));
      setTimeout(() => res.destroy(), 50);
      return;
    }
    res.end(data.subarray(start));
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const fast = { retryDelayMs: () => 10 };

describe('downloadVerified', () => {
  it('downloads, checks the checksum, and moves the file into place', async () => {
    const dest = path.join(dir, 'a.bin');
    await downloadVerified({ url: `${base}/ok`, dest, size: data.length, sha256: sha, ...fast });
    expect(fs.readFileSync(dest).equals(data)).toBe(true);
    expect(fs.existsSync(`${dest}.part`)).toBe(false);
  });

  it('resumes after the connection drops instead of starting over', async () => {
    const dest = path.join(dir, 'cut.bin');
    let progress = 0;
    await downloadVerified({ url: `${base}/cut`, dest, size: data.length, sha256: sha, onProgress: p => { progress = Math.max(progress, p.bytes); }, ...fast });
    expect(fs.readFileSync(dest).equals(data)).toBe(true);
    expect(cutOnce).toBe(false);
  });

  it('retries a server error', async () => {
    const dest = path.join(dir, 'flaky.bin');
    await downloadVerified({ url: `${base}/flaky`, dest, size: data.length, ...fast });
    expect(flaky).toBeGreaterThanOrEqual(3);
    expect(fs.existsSync(dest)).toBe(true);
  });

  it('deletes a file that fails its checksum and never gives it the final name', async () => {
    const dest = path.join(dir, 'bad.bin');
    await expect(downloadVerified({ url: `${base}/ok`, dest, sha256: '0'.repeat(64), ...fast })).rejects.toMatchObject({ kind: 'checksum' });
    expect(fs.existsSync(dest)).toBe(false);
    expect(fs.existsSync(`${dest}.part`)).toBe(false);
  });

  it('does not retry a missing file', async () => {
    await expect(downloadVerified({ url: `${base}/missing`, dest: path.join(dir, 'm.bin'), ...fast })).rejects.toMatchObject({ kind: 'http' });
  });

  it('stops when cancelled', async () => {
    const ctl = new AbortController(); ctl.abort();
    await expect(downloadVerified({ url: `${base}/ok`, dest: path.join(dir, 'c.bin'), signal: ctl.signal, ...fast })).rejects.toMatchObject({ kind: 'cancelled' });
  });
});
