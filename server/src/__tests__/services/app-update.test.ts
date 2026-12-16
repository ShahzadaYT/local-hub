import { it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { BUILD, checkForUpdate, installUpdate } from '../../services/app-update.js';

const release = (tag: string) => async (args: string[]) => {
  if (args[1] === 'download') fs.writeFileSync(path.join(args[args.indexOf('-D') + 1]!, 'Setup.exe'), 'x');
  return JSON.stringify({ tagName: tag });
};

it('offers only a release with a higher build number', async () => {
  expect((await checkForUpdate(release(`v0.16.71-r${BUILD}`))).newer).toBe(false);
  expect((await checkForUpdate(release('v0.16.71-r3'))).newer).toBe(false);
  expect((await checkForUpdate(release(`v0.16.71-r${BUILD + 1}`))).newer).toBe(true);
  await expect(checkForUpdate(release('nightly'))).rejects.toThrow(/build number/);
});

it('downloads and starts the installer only when there is something newer', async () => {
  const launched: string[] = [];
  await expect(installUpdate(release(`v1-r${BUILD}`), f => launched.push(f))).rejects.toThrow(/newest/);
  expect(launched).toHaveLength(0);
  await installUpdate(release(`v1-r${BUILD + 1}`), f => launched.push(f));
  expect(path.basename(launched[0]!)).toBe('Setup.exe');
  fs.rmSync(path.dirname(launched[0]!), { recursive: true, force: true });
});
