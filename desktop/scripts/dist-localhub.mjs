// One command for the Tandemind Windows installer:  npm run dist:localhub
//
// Signing: set CSC_LINK (path to the .pfx) and CSC_KEY_PASSWORD and electron-builder
// signs the app and the installer. Without them the build is unsigned and the exe
// name and icon are stamped with rcedit (electron-builder's own step needs Developer Mode).
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const run = (cmd, cwd = '.') => { console.log(`\n> ${cmd}`); execSync(cmd, { stdio: 'inherit', cwd }); };
const builder = 'npx electron-builder --win --x64 --publish never';

run('npm run build -w client', '..');
run('npm run stage:client');
run('npm run build:all');
if (process.env.CSC_LINK) {
  run(builder);
} else {
  const unsigned = `${builder} -c.win.signAndEditExecutable=false`;
  run(unsigned);
  const cache = path.join(process.env.LOCALAPPDATA, 'electron-builder', 'Cache', 'winCodeSign');
  const rcedit = fs.readdirSync(cache).map(d => path.join(cache, d, 'rcedit-x64.exe')).find(f => fs.existsSync(f));
  if (!rcedit) throw new Error(`rcedit-x64.exe not found under ${cache}`);
  const name = ['ProductName', 'FileDescription', 'CompanyName'].map(k => `--set-version-string ${k} "Tandemind"`).join(' ');
  run(`"${rcedit}" "dist-electron/win-unpacked/Tandemind.exe" --set-icon dist-electron/.icon-ico/icon.ico ${name}`);
  run(`${unsigned} --prepackaged dist-electron/win-unpacked`);
}
console.log('\nInstaller: desktop/dist-electron/');
