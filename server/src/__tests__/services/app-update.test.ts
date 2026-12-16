import { it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { BUILD, checkForUpdate, installUpdate, releaseSource } from '../../services/app-update.js';

const privateRepo = (tag: string) => releaseSource(async args => {
  if (args[1] === 'download') fs.writeFileSync(path.join(args[args.indexOf('-D') + 1]!, 'Setup.exe'), 'x');
  return JSON.stringify({ tagName: tag });
}, (async () => new Response('', { status: 404 })) as typeof fetch);

const publicRepo = (tag: string, served: string, digestOf = served, host = 'https://github.com/ShahzadaYT/local-hub/releases/download/t/Setup.exe') => releaseSource(
  async () => { throw new Error('gh must not be needed'); },
  (async (url: string) => (String(url).includes('api.github.com')
    ? Response.json({ tag_name: tag, assets: [{ name: 'Setup.exe', browser_download_url: host, digest: `sha256:${createHash('sha256').update(digestOf).digest('hex')}` }] })
    : new Response(served))) as typeof fetch);

it('offers only a release with a higher build number', async () => {
  expect((await checkForUpdate(privateRepo(`v1.0.0-r${BUILD}`))).newer).toBe(false);
  expect((await checkForUpdate(privateRepo('v0.16.71-r3'))).newer).toBe(false);
  expect((await checkForUpdate(privateRepo(`v1.0.0-r${BUILD + 1}`))).newer).toBe(true);
  await expect(checkForUpdate(privateRepo('nightly'))).rejects.toThrow(/build number/);
});

it('downloads and starts the installer only when there is something newer', async () => {
  const launched: string[] = [];
  await expect(installUpdate(privateRepo(`v1-r${BUILD}`), f => launched.push(f))).rejects.toThrow(/newest/);
  expect(launched).toHaveLength(0);
  await installUpdate(privateRepo(`v1-r${BUILD + 1}`), f => launched.push(f));
  expect(path.basename(launched[0]!)).toBe('Setup.exe');
  fs.rmSync(path.dirname(launched[0]!), { recursive: true, force: true });
});

it('needs no sign-in once the repository is public', async () => {
  const launched: string[] = [];
  await installUpdate(publicRepo(`v1-r${BUILD + 1}`, 'installer-bytes'), f => launched.push(f));
  expect(fs.readFileSync(launched[0]!, 'utf8')).toBe('installer-bytes');
  fs.rmSync(path.dirname(launched[0]!), { recursive: true, force: true });
});

it('will not open an installer that does not match its checksum or comes from elsewhere', async () => {
  const launched: string[] = [];
  await expect(installUpdate(publicRepo(`v1-r${BUILD + 1}`, 'tampered', 'the real one'), f => launched.push(f))).rejects.toThrow(/checksum/);
  await expect(installUpdate(publicRepo(`v1-r${BUILD + 1}`, 'x', 'x', 'https://evil.example/Setup.exe'), f => launched.push(f))).rejects.toThrow(/not hosted/);
  expect(launched).toHaveLength(0);
});
