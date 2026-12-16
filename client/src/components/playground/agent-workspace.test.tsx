/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { AgentWorkspace } from './agent-workspace'

const apiFetch = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<object>()), apiFetch }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
afterEach(() => { localStorage.clear(); apiFetch.mockReset() })

it('reopens the conversation that was open last time, ready for a reply', async () => {
  localStorage.setItem('agent.thread', 'r1')
  const run = { id: 'r1', root: 'r1', task: 'make notes', folder: 'C:\\w', status: 'done', maxSteps: 12, modelCalls: 1, allowWeb: true, steps: [{ id: 1, kind: 'final', at: 1, text: 'Notes are made.' }] }
  apiFetch.mockImplementation(async (u: string) => {
    if (u === '/api/agent/threads') return [{ id: 'r1', title: 'make notes', folder: 'C:\\w', updatedAt: 1 }]
    if (u === '/api/agent/threads/r1') return { runs: [run] }
    if (u === '/api/agent/runs/r1') return run
    return []
  })
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  await act(async () => { root.render(<QueryClientProvider client={new QueryClient()}><AgentWorkspace model="auto" mode="" onSaved={() => {}} /></QueryClientProvider>) })
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 40)) })
  expect(el.textContent).toContain('Notes are made.')
  expect(el.querySelector('textarea[aria-label="Reply to the agent"]')).toBeTruthy()
  // Reopening must not file it in History a second time.
  expect(apiFetch.mock.calls.filter(c => String(c[0]).startsWith('/api/conversations'))).toEqual([])
  root.unmount()
})
