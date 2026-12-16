import os from 'node:os';

/** Keys, e-mail addresses and the Windows user name have no place in something people paste into a YouTube comment. */
export function redactProblemText(text: string, home: string = os.homedir(), user: string = os.userInfo().username): string {
  let out = text
    .replace(/\b(?:sk|gsk|hf|localhub|freellmapi|fla)[-_][A-Za-z0-9_-]{8,}/gi, '<key>')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}/g, '<key>')
    .replace(/(bearer\s+)\S+/gi, '$1<key>');
  for (const h of [home, home.replace(/\\/g, '/')]) if (h.length > 3) out = out.split(h).join('~');
  if (user.length > 2) out = out.replace(new RegExp(user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '<user>');
  return out.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<email>');
}
