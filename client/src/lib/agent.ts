// Chat > Agent: client side of /api/agent (server/src/services/agent.ts).
import { apiFetch } from './api'

export type RunStatus = 'running' | 'waiting' | 'done' | 'stopped' | 'limit' | 'error'

export interface AgentStep {
  id: number
  kind: 'model' | 'tool' | 'final' | 'error'
  at: number
  text?: string
  model?: string
  tool?: string
  args?: Record<string, unknown>
  needsApproval?: boolean
  status?: 'pending' | 'approved' | 'denied' | 'done' | 'failed'
  result?: string
}

export interface AgentRun {
  id: string
  task: string
  folder: string
  status: RunStatus
  maxSteps: number
  modelCalls: number
  allowWeb: boolean
  skills?: string[]
  /** id of the first run in the conversation */
  root?: string
  steps: AgentStep[]
}

export interface AgentThread { id: string; title: string; folder: string; updatedAt: number }
export const listAgentThreads = () => apiFetch<AgentThread[]>('/api/agent/threads')
export const getAgentThread = (id: string) => apiFetch<{ runs: AgentRun[] }>(`/api/agent/threads/${id}`)
export const deleteAgentThread = (id: string) => apiFetch<{ success: boolean }>(`/api/agent/threads/${id}`, { method: 'DELETE' })

export const isActive = (s: RunStatus) => s === 'running' || s === 'waiting'

export const startAgentRun = (body: { task: string; folder: string; model?: string; mode?: string; maxSteps?: number; allowWeb?: boolean; skills?: string[]; followUp?: string }) =>
  apiFetch<AgentRun>('/api/agent/runs', { method: 'POST', body: JSON.stringify(body) })
export const getAgentRun = (id: string) => apiFetch<AgentRun>(`/api/agent/runs/${id}`)
export const approveAgentStep = (id: string, stepId: number, approve: boolean) =>
  apiFetch<{ success: boolean }>(`/api/agent/runs/${id}/approve`, { method: 'POST', body: JSON.stringify({ stepId, approve }) })
export const stopAgentRun = (id: string) =>
  apiFetch<{ success: boolean }>(`/api/agent/runs/${id}/stop`, { method: 'POST', body: '{}' })

export const FOLDER_KEY = 'agent.folder'

/** One line a person can read: what the step does. */
export function describeStep(s: AgentStep): string {
  const a = s.args ?? {}
  switch (s.tool) {
    case 'write_file': return `Write ${String(a.path ?? '?')}`
    case 'run_command': return `Run: ${String(a.command ?? '?')}`
    case 'read_file': return `Read ${String(a.path ?? '?')}`
    case 'list_folder': return `List ${String(a.path ?? '.')}`
    case 'web_search': return `Search the web: ${String(a.query ?? '?')}`
    case 'fetch_url': return `Fetch ${String(a.url ?? '?')}`
    default:
      if (s.tool?.startsWith('ext_')) return `Extension ${s.tool.slice(4)} ${JSON.stringify(s.args ?? {})}`
      return s.tool ?? s.kind
  }
}

export const STATUS_LABEL: Record<RunStatus, string> = {
  running: 'Working',
  waiting: 'Waiting for you',
  done: 'Done',
  stopped: 'Stopped',
  limit: 'Step limit reached',
  error: 'Failed',
}

/** The run as Markdown, saved into History when it ends. */
export function runToMarkdown(run: AgentRun): string {
  const lines = [`**Working folder:** \`${run.folder}\``, '']
  for (const s of run.steps) {
    if (s.kind === 'tool') lines.push(`- ${describeStep(s)} — ${s.status === 'denied' ? 'refused' : s.status === 'failed' ? 'failed' : 'ok'}`)
    else if (s.kind === 'error') lines.push('', `_${s.text}_`)
  }
  const final = run.steps.find(s => s.kind === 'final')
  if (final?.text) lines.push('', final.text)
  return lines.join('\n')
}

export function runModel(run: AgentRun): string | undefined {
  return [...run.steps].reverse().find(s => s.model)?.model
}


/** Plain-words warnings for a command the person is about to approve. A prompt to read it, not a safety check. */
const COMMAND_RISKS: [RegExp, string][] = [
  [/\b(rm|del|erase|rmdir|rd|remove-item|ri)\b/i, 'This deletes files.'],
  [/\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod|scp|ftp)\b/i, 'This talks to the internet.'],
  [/(^|[\s"'=])([a-z]:[\\/]|~|\.\.[\\/]|%userprofile%|\$env:|\/(etc|usr|home)\b)/i, 'This mentions places outside the working folder.'],
  [/\b(reg|regedit|schtasks|shutdown|format|diskpart|bcdedit|netsh|takeown|icacls|runas|set-executionpolicy)\b/i, 'This can change Windows itself.'],
  [/\b(npm|pnpm|yarn|pip|pip3|winget|choco)\s+(i|install|add)\b/i, 'This installs software.'],
  [/-enc(odedcommand)?\b|frombase64string|base64\s+-d/i, 'This hides what it does. Refuse it unless you know why.'],
]
export function commandWarnings(command: string): string[] {
  return COMMAND_RISKS.filter(([re]) => re.test(command)).map(([, text]) => text)
}
