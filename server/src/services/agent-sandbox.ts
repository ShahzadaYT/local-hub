import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';

// Protected mode for agent commands (Windows). The command runs as a Low integrity
// process, which Windows stops from writing anywhere that is not labelled Low. The
// working folder is labelled Low for the length of the command and put back after.
// So an approved command can change the working folder and nothing else. It does
// NOT limit reading files or using the network.

const SOURCE = String.raw`// lowrun.exe "<command line for cmd.exe>" : runs it as a Low integrity process, waits, returns its exit code.
// A Low process cannot write to files or registry keys of normal (Medium) integrity.
using System;
using System.Runtime.InteropServices;
class LowRun {
  [StructLayout(LayoutKind.Sequential)] struct SID_AND_ATTRIBUTES { public IntPtr Sid; public uint Attributes; }
  [StructLayout(LayoutKind.Sequential)] struct TOKEN_MANDATORY_LABEL { public SID_AND_ATTRIBUTES Label; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct STARTUPINFO {
    public int cb; public string lpReserved, lpDesktop, lpTitle;
    public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
    public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
  [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int pid, tid; }
  [DllImport("advapi32", SetLastError=true)] static extern bool OpenProcessToken(IntPtr p, uint access, out IntPtr t);
  [DllImport("advapi32", SetLastError=true)] static extern bool DuplicateTokenEx(IntPtr t, uint access, IntPtr attrs, int level, int type, out IntPtr nt);
  [DllImport("advapi32", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool ConvertStringSidToSid(string s, out IntPtr sid);
  [DllImport("advapi32", SetLastError=true)] static extern bool SetTokenInformation(IntPtr t, int cls, ref TOKEN_MANDATORY_LABEL info, int len);
  [DllImport("advapi32")] static extern int GetLengthSid(IntPtr sid);
  [DllImport("advapi32", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool CreateProcessAsUser(IntPtr t, string app, string cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32")] static extern IntPtr GetStdHandle(int n);
  [DllImport("kernel32")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32")] static extern bool GetExitCodeProcess(IntPtr h, out int code);
  static int Fail(string what) { Console.Error.WriteLine("protected mode could not start (" + what + ", error " + Marshal.GetLastWin32Error() + ")"); return 125; }
  static int Main() {
    string cmd = Environment.GetEnvironmentVariable("LOCALHUB_SANDBOX_COMMAND");
    if (string.IsNullOrEmpty(cmd)) return Fail("no command");
    Environment.SetEnvironmentVariable("LOCALHUB_SANDBOX_COMMAND", null);
    IntPtr tok, low, sid;
    if (!OpenProcessToken(GetCurrentProcess(), 0xF01FF, out tok)) return Fail("open token");
    if (!DuplicateTokenEx(tok, 0xF01FF, IntPtr.Zero, 2, 1, out low)) return Fail("copy token");
    if (!ConvertStringSidToSid("S-1-16-4096", out sid)) return Fail("sid");
    var label = new TOKEN_MANDATORY_LABEL(); label.Label.Sid = sid; label.Label.Attributes = 0x20;
    if (!SetTokenInformation(low, 25, ref label, Marshal.SizeOf(label) + GetLengthSid(sid))) return Fail("lower token");
    var si = new STARTUPINFO(); si.cb = Marshal.SizeOf(si); si.dwFlags = 0x100;
    si.hStdInput = GetStdHandle(-10); si.hStdOutput = GetStdHandle(-11); si.hStdError = GetStdHandle(-12);
    PROCESS_INFORMATION pi;
    string comspec = Environment.GetEnvironmentVariable("ComSpec");
    if (!CreateProcessAsUser(low, comspec, "cmd.exe /d /s /c \"" + cmd + "\"", IntPtr.Zero, IntPtr.Zero, true, 0, IntPtr.Zero, null, ref si, out pi)) return Fail("start");
    WaitForSingleObject(pi.hProcess, 0xFFFFFFFF);
    int code; GetExitCodeProcess(pi.hProcess, out code); return code;
  }
}
`;

let helper: Promise<string | null> | undefined;

function runProc(cmd: string, args: string[], timeout: number): Promise<boolean> {
  return new Promise(resolve => {
    const child = spawn(cmd, args, { windowsHide: true, stdio: 'ignore' });
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, timeout);
    child.on('error', () => { clearTimeout(timer); resolve(false); });
    child.on('close', code => { clearTimeout(timer); resolve(code === 0); });
  });
}

/** Path of the helper program, compiled once with the C# compiler that ships with Windows. Null = not available. */
export function sandboxHelper(): Promise<string | null> {
  if (helper) return helper;
  helper = (async () => {
    if (process.platform !== 'win32') return null;
    const win = process.env.SystemRoot ?? 'C:\\Windows';
    const csc = path.join(win, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    const dir = path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), 'LocalHubSandbox');
    const exe = path.join(dir, `lowrun-${createHash('sha256').update(SOURCE).digest('hex').slice(0, 12)}.exe`);
    try {
      if (!fs.existsSync(exe)) {
        await fs.promises.mkdir(dir, { recursive: true });
        const src = `${exe}.cs`;
        await fs.promises.writeFile(src, SOURCE);
        if (!(await runProc(csc, ['-nologo', `-out:${exe}`, src], 30_000)) || !fs.existsSync(exe)) return null;
      }
      return exe;
    } catch { return null; }
  })();
  return helper;
}

const same = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const within = (root: string, target: string) => {
  const rel = path.relative(root.toLowerCase(), target.toLowerCase());
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

/** Folders too broad to hand to a Low process, even for a minute. */
export function tooBroad(folder: string): boolean {
  const f = path.resolve(folder);
  const home = os.homedir();
  if (same(f, path.parse(f).root) || within(f, home)) return true;
  return [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.APPDATA]
    .some(p => !!p && within(p, f));
}

export async function canProtect(folder: string): Promise<boolean> {
  return process.platform === 'win32' && !tooBroad(folder) && (await sandboxHelper()) !== null;
}

function labelSync(folder: string, level: 'L' | 'M'): boolean {
  return spawnSync('icacls', [folder, '/setintegritylevel', `(OI)(CI)${level}`], { windowsHide: true, stdio: 'ignore', timeout: 60_000 }).status === 0;
}

function label(folder: string, level: 'L' | 'M'): Promise<boolean> {
  return runProc('icacls', [folder, '/setintegritylevel', `(OI)(CI)${level}`], 60_000);
}

// Two runs can share a folder: it goes back to normal when the last command in it ends.
const open = new Map<string, number>();

// The folders that are open right now, on disk, so a crash mid-command does not leave one open for good.
const journalFile = () => path.join(process.env.LOCALHUB_SANDBOX_DIR ?? path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), 'LocalHubSandbox'), 'open-folders.json');
interface Entry { folder: string; pid: number; at: number }
function readJournal(): Entry[] {
  try { const v = JSON.parse(fs.readFileSync(journalFile(), 'utf8')); return Array.isArray(v) ? v : []; } catch { return []; }
}
function writeJournal(entries: Entry[]): void {
  fs.mkdirSync(path.dirname(journalFile()), { recursive: true });
  fs.writeFileSync(journalFile(), JSON.stringify(entries));
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };

/** Put back any folder a previous run of the app left open. Called at startup. Returns the folders it re-locked. */
export function recoverFolders(): string[] {
  if (process.platform !== 'win32') return [];
  const entries = readJournal();
  if (entries.length === 0) return [];
  // No command runs longer than 15 minutes, so an old entry is stale even if its pid was reused.
  const stale = (e: Entry) => (e.pid === process.pid ? !open.has(e.folder) : !alive(e.pid) || Date.now() - e.at > 3_600_000);
  const fixed: string[] = [];
  const keep = entries.filter(e => {
    if (!stale(e)) return true;
    if (!fs.existsSync(e.folder)) return false;
    if (!labelSync(e.folder, 'M')) return true; // try again next start
    try { fs.rmSync(path.join(e.folder, '.localhub-tmp'), { recursive: true, force: true }); } catch { /* harmless */ }
    fixed.push(e.folder);
    return false;
  });
  writeJournal(keep);
  return fixed;
}

export interface Protected { file: string; env: Record<string, string>; release: () => Promise<void> }

/** Get ready to run one command protected in `folder`. Null = could not; the caller must not run it unprotected on its own. */
export async function protect(folder: string, command: string): Promise<Protected | null> {
  const file = await sandboxHelper();
  if (!file || tooBroad(folder)) return null;
  const n = open.get(folder) ?? 0;
  if (n === 0) {
    // Written first: if the app dies between these two lines, recovery only re-locks a locked folder.
    try { writeJournal([...readJournal().filter(e => e.folder !== folder), { folder, pid: process.pid, at: Date.now() }]); } catch { return null; }
    if (!(await label(folder, 'L'))) return null;
  }
  open.set(folder, n + 1);
  // A Low process cannot use the normal temp folder or package caches, so it gets its own inside the folder.
  const tmp = path.join(folder, '.localhub-tmp');
  await fs.promises.mkdir(tmp, { recursive: true });
  let done = false;
  return {
    file,
    env: { LOCALHUB_SANDBOX_COMMAND: command, TEMP: tmp, TMP: tmp, npm_config_cache: path.join(tmp, 'npm'), PIP_CACHE_DIR: path.join(tmp, 'pip') },
    release: async () => {
      if (done) return;
      done = true;
      const left = (open.get(folder) ?? 1) - 1;
      if (left > 0) { open.set(folder, left); return; }
      open.delete(folder);
      try { await fs.promises.rm(tmp, { recursive: true, force: true }); } catch { /* a leftover temp folder is harmless */ }
      if (await label(folder, 'M')) {
        try { writeJournal(readJournal().filter(e => e.folder !== folder)); } catch { /* recovery will find it */ }
      }
    },
  };
}
