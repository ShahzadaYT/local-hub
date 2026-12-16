// Settings > Extensions: API calls and the text <-> structure helpers for the form.
import { apiFetch } from './api'

export const MASK = '••••'

export interface Extension {
  id: string
  name: string
  transport: 'stdio' | 'http'
  command?: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
  url?: string
  headers?: Record<string, string>
  enabled: boolean
}
export type ExtensionInput = Omit<Extension, 'id' | 'enabled'>
export interface ExtTool { name: string; description: string }
export type TestResult = { ok: true; tools: ExtTool[]; ms: number } | { ok: false; error: string }

export const listExtensions = () => apiFetch<Extension[]>('/api/extensions')
export const addExtension = (b: ExtensionInput) => apiFetch<Extension>('/api/extensions', { method: 'POST', body: JSON.stringify(b) })
export const updateExtension = (id: string, b: ExtensionInput) => apiFetch<Extension>(`/api/extensions/${id}`, { method: 'PUT', body: JSON.stringify(b) })
export const setExtensionEnabled = (id: string, enabled: boolean) => apiFetch<Extension>(`/api/extensions/${id}/enabled`, { method: 'POST', body: JSON.stringify({ enabled }) })
export const deleteExtension = (id: string) => apiFetch<{ success: boolean }>(`/api/extensions/${id}`, { method: 'DELETE' })
export const testExtensionById = (id: string) => apiFetch<TestResult>(`/api/extensions/${id}/test`, { method: 'POST', body: '{}' })

/** "npx -y server 'two words'" -> ['npx', '-y', 'server', 'two words'] (quotes group words). */
export function splitArgs(text: string): string[] {
  const out: string[] = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) out.push(m[1] ?? m[2] ?? m[3])
  return out
}
export const joinArgs = (args: string[] = []) => args.map(a => (/\s/.test(a) || a === '' ? `"${a}"` : a)).join(' ')

/** One KEY=value (or "Name: value") per line; blank lines and # comments ignored. */
export function parseLines(text: string, sep: '=' | ':'): Record<string, string> {
  const out: Record<string, string> = {}
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const i = line.indexOf(sep)
    if (i <= 0) continue
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return out
}
export function formatLines(rec: Record<string, string> = {}, sep: '=' | ':'): string {
  return Object.entries(rec).map(([k, v]) => `${k}${sep === ':' ? ': ' : '='}${v}`).join('\n')
}

/** One line a person can read under the name. */
export function summary(e: Extension): string {
  return e.transport === 'http' ? (e.url ?? '') : [e.command, ...(e.args ?? [])].filter(Boolean).join(' ')
}
