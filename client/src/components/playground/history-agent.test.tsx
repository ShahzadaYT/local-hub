// @vitest-environment jsdom
//
// Chat > History (search, resume, rename, delete, export, per-turn models) and the Agent panel
// (approval card, Stop, nothing starts without a folder and task).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HistoryTab } from './history-tab'
import { AgentPanel } from './agent-panel'
import { conversationToMarkdown, exportFilename } from '@/lib/history'
import { describeStep, runToMarkdown, type AgentRun } from '@/lib/agent'

const apiFetchMock = vi.fn()
vi.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => apiFetchMock(...a) }))

let root: Root
let container: HTMLDivElement
beforeAll(() => { (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
beforeEach(() => {
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
  apiFetchMock.mockReset(); localStorage.clear()
})
afterEach(() => { act(() => root.unmount()); container.remove() })

const wait = () => act(async () => { await new Promise(r => setTimeout(r, 30)) })
const mount = async (el: React.ReactElement) => {
  await act(async () => { root.render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{el}</QueryClientProvider>) })
  await wait()
}
const click = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click() }); await wait() }
const byLabel = (l: string) => container.querySelector(`[aria-label="${l}"]`) as HTMLElement
const btn = (text: string) => [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === text)!
const setValue = async (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) })
}

const hit = (o = {}) => ({ id: 1, title: 'Pasta recipe', model: null, models: ['groq/llama-3.3', 'qwen-local'], messageCount: 4, snippet: 'boil spaghetti', createdAt: 1, updatedAt: Date.now(), ...o })

describe('HistoryTab', () => {
  it('lists conversations with the models that answered each turn, and searches', async () => {
    apiFetchMock.mockImplementation(async (u: string) => (u.includes('q=taxes') ? [hit({ id: 2, title: 'Taxes', models: [] })] : [hit(), hit({ id: 2, title: 'Taxes', models: [] })]))
    await mount(<HistoryTab activeId={null} onResume={() => {}} onRename={() => {}} onDelete={() => {}} />)
    expect(container.textContent).toContain('Pasta recipe')
    expect(container.textContent).toContain('llama-3.3')
    expect(container.textContent).toContain('qwen-local')
    expect(container.textContent).toContain('2 conversations')
    await setValue(byLabel('Search conversations') as HTMLInputElement, 'taxes')
    await act(async () => { await new Promise(r => setTimeout(r, 300)) })
    expect(apiFetchMock).toHaveBeenCalledWith('/api/conversations/search?q=taxes')
    await wait()
    expect(container.textContent).toContain('1 match')
    expect(container.textContent).not.toContain('Pasta recipe')
  })

  it('shows an empty state with a way back when nothing matches', async () => {
    apiFetchMock.mockResolvedValue([])
    await mount(<HistoryTab activeId={null} onResume={() => {}} onRename={() => {}} onDelete={() => {}} />)
    expect(container.textContent).toContain('No conversations yet')
  })

  it('resume, rename (Enter) and delete (two clicks) call the page handlers', async () => {
    apiFetchMock.mockResolvedValue([hit()])
    const onResume = vi.fn(), onRename = vi.fn(), onDelete = vi.fn()
    await mount(<HistoryTab activeId={null} onResume={onResume} onRename={onRename} onDelete={onDelete} />)
    await click(btn('Resume'))
    expect(onResume).toHaveBeenCalledWith(1)
    await click(byLabel('Rename Pasta recipe'))
    const input = byLabel('Conversation title') as HTMLInputElement
    await setValue(input, 'Dinner ideas')
    await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    expect(onRename).toHaveBeenCalledWith(1, 'Dinner ideas')
    await click(byLabel('Delete Pasta recipe'))
    expect(onDelete).not.toHaveBeenCalled() // armed only
    await click(container.querySelector('button[title="Delete"]'))
    expect(onDelete).toHaveBeenCalledWith(1)
  })

  it('export builds Markdown that names the model of each assistant turn', () => {
    const md = conversationToMarkdown({
      title: 'T', createdAt: 0, systemPrompt: null,
      messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'yo', meta: { platform: 'groq', model: 'llama' } }],
    })
    expect(md).toContain('## You')
    expect(md).toContain('## Assistant (groq / llama)')
    expect(exportFilename('a/b:c?', 'md')).toBe('a b c.md')
    expect(exportFilename('', 'json')).toBe('conversation.json')
  })
})

const run = (o: Partial<AgentRun> = {}): AgentRun => ({
  id: 'r1', task: 'make hello', folder: 'C:\\scratch', status: 'waiting', maxSteps: 12, modelCalls: 1, allowWeb: false,
  steps: [{ id: 1, kind: 'tool', at: 1, tool: 'write_file', args: { path: 'hello.txt', content: 'hi there' }, needsApproval: true, status: 'pending' }], ...o,
})

describe('AgentPanel', () => {
  it('an edit shows what is there now and what it will become', async () => {
    const r = run({ steps: [{ id: 1, kind: 'tool', at: 1, tool: 'edit_file', args: { path: 'cart.py', old_text: 'return a - b', new_text: 'return a * b' }, needsApproval: true, status: 'pending' }] })
    apiFetchMock.mockImplementation(async (u: string) => (u === '/api/agent/runs/r1' ? r : []))
    await mount(<AgentPanel model="auto" mode="" onSaved={() => {}} attach={{ runId: 'r1' }} />)
    await act(async () => { await new Promise(x => setTimeout(x, 80)) })
    expect(container.textContent).toContain('Change cart.py?')
    expect(container.textContent).toContain('return a - b')
    expect(container.textContent).toContain('return a * b')
  })

  it('a cloud hand-over says what will leave the PC, with both ways out', async () => {
    const r = run({ steps: [{ id: 1, kind: 'tool', at: 1, tool: 'use_cloud', args: { reason: 'The model could not answer: context full' }, needsApproval: true, status: 'pending' }] })
    apiFetchMock.mockImplementation(async (u: string) => (u === '/api/agent/runs/r1' ? r : []))
    await mount(<AgentPanel model="auto" mode="" onSaved={() => {}} attach={{ runId: 'r1' }} />)
    await act(async () => { await new Promise(x => setTimeout(x, 80)) })
    expect(container.textContent).toContain('Let a cloud model finish this?')
    expect(container.textContent).toContain('may log it')
    expect(btn('Use cloud')).toBeTruthy()
    expect(btn('Keep it local')).toBeTruthy()
  })

  it('a finished run that changed files offers Undo and calls it', async () => {
    const r = run({ status: 'done', changed: ['notes.md'], steps: [{ id: 1, kind: 'final', at: 1, text: 'Done.' }] })
    apiFetchMock.mockImplementation(async (u: string) => (u === '/api/agent/runs/r1' ? r : u === '/api/agent/runs/r1/undo' ? { restored: ['notes.md'], skipped: [] } : { id: 1 }))
    await mount(<AgentPanel model="auto" mode="" onSaved={() => {}} attach={{ runId: 'r1' }} />)
    await act(async () => { await new Promise(x => setTimeout(x, 80)) })
    expect(container.textContent).toContain('1 file changed')
    await click(btn('Undo changes'))
    await act(async () => { await new Promise(x => setTimeout(x, 80)) })
    expect(apiFetchMock.mock.calls.some(c => c[0] === '/api/agent/runs/r1/undo')).toBe(true)
    expect(container.textContent).toContain('Changes undone')
  })

  it('a finished run takes a reply, sent as a follow-up to it', async () => {
    apiFetchMock.mockImplementation(async (u: string, o?: RequestInit) => {
      if (u === '/api/agent/runs') return JSON.parse(o!.body as string).followUp
        ? run({ id: 'r2', task: 'now rename it', status: 'running', steps: [] })
        : run({ status: 'done', steps: [{ id: 1, kind: 'final', at: 1, text: 'Made it.' }] })
      if (u === '/api/agent/runs/r1') return run({ status: 'done', steps: [{ id: 1, kind: 'final', at: 1, text: 'Made it.' }] })
      if (u === '/api/agent/runs/r2') return run({ id: 'r2', task: 'now rename it', status: 'running', steps: [] })
      return { id: 1 }
    })
    await mount(<AgentPanel model="qwen" mode="" onSaved={() => {}} />)
    const [folder] = container.querySelectorAll('input[type="text"], input:not([type])')
    await setValue(folder as HTMLInputElement, 'C:\\scratch')
    await setValue(container.querySelector('textarea')!, 'make hello')
    await click(btn('Start agent'))
    await act(async () => { await new Promise(r => setTimeout(r, 60)) })
    await setValue(container.querySelector('textarea[aria-label="Reply to the agent"]')!, 'now rename it')
    await click(container.querySelector('button[aria-label="Send"]') as HTMLButtonElement)
    await act(async () => { await new Promise(r => setTimeout(r, 60)) })
    const sent = apiFetchMock.mock.calls.filter(c => c[0] === '/api/agent/runs').map(c => JSON.parse((c[1] as RequestInit).body as string))
    expect(sent.at(-1)).toMatchObject({ task: 'now rename it', followUp: 'r1' })
    expect(container.textContent).toContain('Made it.')
    expect(container.textContent).toContain('now rename it')
  })

  it('cannot start without a folder and a task, and has no auto-approve control', async () => {
    await mount(<AgentPanel model="auto" mode="private" onSaved={() => {}} />)
    expect((btn('Start agent') as HTMLButtonElement).disabled).toBe(true)
    expect(container.textContent?.toLowerCase()).not.toContain('auto-approve')
    expect(container.textContent?.toLowerCase()).not.toContain('always allow')
    expect(container.textContent).toContain('ask you before every change')
  })

  it('starts a run, shows the pending write for approval, and sends the answer', async () => {
    apiFetchMock.mockImplementation(async (u: string) => {
      if (u === '/api/agent/runs') return run()
      if (u === '/api/agent/runs/r1') return run()
      if (u.endsWith('/approve')) return { success: true }
      return {}
    })
    await mount(<AgentPanel model="qwen" mode="private" onSaved={() => {}} />)
    const [folder] = container.querySelectorAll('input[type="text"], input:not([type])')
    await setValue(folder as HTMLInputElement, 'C:\\scratch')
    await setValue(container.querySelector('textarea')!, 'make hello')
    await click(btn('Start agent'))
    const startCall = apiFetchMock.mock.calls.find(c => c[0] === '/api/agent/runs')!
    expect(JSON.parse((startCall[1] as RequestInit).body as string)).toMatchObject({ folder: 'C:\\scratch', task: 'make hello', model: 'qwen', mode: 'private', allowWeb: true })
    expect(container.textContent).toContain('Waiting for you')
    expect(container.textContent).toContain('Write hello.txt?')
    expect(container.textContent).toContain('hi there')
    await click(btn('Approve'))
    const ap = apiFetchMock.mock.calls.find(c => String(c[0]).endsWith('/approve'))!
    expect(JSON.parse((ap[1] as RequestInit).body as string)).toEqual({ stepId: 1, approve: true })
    await click(btn('Refuse'))
    expect(JSON.parse((apiFetchMock.mock.calls.filter(c => String(c[0]).endsWith('/approve')).at(-1)![1] as RequestInit).body as string).approve).toBe(false)
  })

  it('Stop is offered while active; a finished run lands in History once', async () => {
    let status: AgentRun['status'] = 'running'
    apiFetchMock.mockImplementation(async (u: string) => {
      if (u === '/api/agent/runs' || u === '/api/agent/runs/r1') return run({ status, steps: status === 'running' ? [] : [{ id: 1, kind: 'final', at: 1, text: 'All done', model: 'fake/m' }] })
      if (u.endsWith('/stop')) { status = 'stopped'; return { success: true } }
      return {}
    })
    const onSaved = vi.fn()
    await mount(<AgentPanel model="auto" mode="private" onSaved={onSaved} />)
    localStorage.setItem('agent.folder', 'C:\\scratch')
    await setValue(container.querySelector('input:not([type])') as HTMLInputElement, 'C:\\scratch')
    await setValue(container.querySelector('textarea')!, 'x')
    await click(btn('Start agent'))
    expect(btn('Stop')).toBeTruthy()
    await click(btn('Stop'))
    await act(async () => { await new Promise(r => setTimeout(r, 900)) })
    expect(apiFetchMock.mock.calls.some(c => String(c[0]).endsWith('/stop'))).toBe(true)
    const saves = apiFetchMock.mock.calls.filter(c => c[0] === '/api/conversations')
    expect(saves).toHaveLength(1)
    expect(JSON.parse((saves[0][1] as RequestInit).body as string).title).toBe('Agent: make hello')
    expect(btn('New task')).toBeTruthy()
  })
})

describe('agent helpers', () => {
  it('describes steps and writes a Markdown record', () => {
    const r = run({ status: 'done', steps: [
      { id: 1, kind: 'tool', at: 1, tool: 'run_command', args: { command: 'npm test' }, status: 'done' },
      { id: 2, kind: 'tool', at: 2, tool: 'write_file', args: { path: 'a' }, status: 'denied' },
      { id: 3, kind: 'final', at: 3, text: 'Finished', model: 'm' },
    ] })
    expect(describeStep(r.steps[0])).toBe('Run: npm test')
    const md = runToMarkdown(r)
    expect(md).toContain('Run: npm test — ok')
    expect(md).toContain('Write a — refused')
    expect(md).toContain('Finished')
  })
})
