// @vitest-environment jsdom
//
// Settings > Skills (add from a folder, preview, switch, delete) and the per-run skill picker in Chat > Agent.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SkillsPanel } from './skills-panel'
import { AgentPanel } from './playground/agent-panel'
import { formatBytes } from '@/lib/skills'

const apiFetchMock = vi.fn()
vi.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => apiFetchMock(...a) }))

let root: Root
let container: HTMLDivElement
let store: any[]
beforeAll(() => { (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
beforeEach(() => {
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
  localStorage.clear()
  store = [{ id: 'commit-style', name: 'Commit style', description: 'How to write commits', enabled: true, files: 2, bytes: 2048 }, { id: 'tests', name: 'Test habits', description: '', enabled: false, files: 1, bytes: 100 }]
  apiFetchMock.mockReset()
  apiFetchMock.mockImplementation(async (u: string, o?: RequestInit) => {
    const body = o?.body ? JSON.parse(o.body as string) : undefined
    if (u === '/api/skills' && !o) return store
    if (u === '/api/skills' && o?.method === 'POST') {
      if (body.path === 'C:\\nope') throw new Error('No SKILL.md in that folder')
      const s = { id: 'new', name: 'New', description: '', enabled: false, files: 1, bytes: 10 }; store.push(s); return s
    }
    if (u === '/api/skills/commit-style' && !o) return { ...store[0], body: 'Always start with a verb.', fileList: ['SKILL.md', 'refs/examples.txt'] }
    if (u.endsWith('/enabled')) return { ...store[0], enabled: body.enabled }
    if (o?.method === 'DELETE') return { success: true }
    if (u === '/api/agent/runs' && o?.method === 'POST') return { id: 'r1', task: 't', folder: 'C:\\w', status: 'running', maxSteps: 12, modelCalls: 0, allowWeb: false, skills: [], steps: [] }
    if (u.startsWith('/api/agent/runs/')) return { id: 'r1', task: 't', folder: 'C:\\w', status: 'running', maxSteps: 12, modelCalls: 0, allowWeb: false, skills: [], steps: [] }
    return {}
  })
})
afterEach(() => { act(() => root.unmount()); container.remove() })

const wait = () => act(async () => { await new Promise(r => setTimeout(r, 30)) })
const mount = async (el: React.ReactElement) => { await act(async () => { root.render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{el}</QueryClientProvider>) }); await wait() }
const click = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click() }); await wait() }
const btn = (text: string) => [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === text)!
const setValue = async (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) })
}
const posts = (p: string) => apiFetchMock.mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'POST' && String(c[0]).includes(p))

describe('SkillsPanel', () => {
  it('lists skills with size, adds from a folder, and shows the server reason when it fails', async () => {
    await mount(<SkillsPanel />)
    expect(container.textContent).toContain('Commit style')
    expect(container.textContent).toContain('2 files · 2.0 KB')
    expect((btn('Add') as HTMLButtonElement).disabled).toBe(true)
    await setValue(container.querySelector('#skill-path') as HTMLInputElement, 'C:\\nope')
    await click(btn('Add'))
    expect(container.querySelector('[role=alert]')?.textContent).toContain('No SKILL.md')
    await setValue(container.querySelector('#skill-path') as HTMLInputElement, 'C:\\skills\\new')
    await click(btn('Add'))
    expect(JSON.parse(posts('/api/skills').at(-1)![1].body)).toEqual({ path: 'C:\\skills\\new' })
    expect((container.querySelector('#skill-path') as HTMLInputElement).value).toBe('')
  })

  it('shows the instructions and the other files', async () => {
    await mount(<SkillsPanel />)
    await click(container.querySelector('[aria-label="Show Commit style"]'))
    expect(container.textContent).toContain('Always start with a verb.')
    expect(container.textContent).toContain('refs/examples.txt')
  })

  it('switch calls the API; delete needs two clicks', async () => {
    await mount(<SkillsPanel />)
    await click(container.querySelector('[aria-label="Use Commit style in every agent run"]'))
    expect(JSON.parse(posts('/commit-style/enabled')[0][1].body)).toEqual({ enabled: false })
    await click(container.querySelector('button[title="Delete"]'))
    expect(apiFetchMock.mock.calls.some(c => (c[1] as RequestInit | undefined)?.method === 'DELETE')).toBe(false)
    await click(container.querySelector('button[title="Delete"]'))
    expect(apiFetchMock.mock.calls.some(c => (c[1] as RequestInit | undefined)?.method === 'DELETE')).toBe(true)
  })

  it('formats sizes', () => { expect(formatBytes(10)).toBe('10 B'); expect(formatBytes(1536)).toBe('1.5 KB'); expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB') })
})

describe('Agent skill picker', () => {
  const start = async (tweak?: () => Promise<void>) => {
    await mount(<AgentPanel model="auto" mode="private" onSaved={() => {}} />)
    await setValue(container.querySelector('input:not([type])') as HTMLInputElement, 'C:\\w')
    await setValue(container.querySelector('textarea')!, 'do it')
    await tweak?.()
    await click(btn('Start agent'))
    return JSON.parse(posts('/api/agent/runs')[0][1].body)
  }
  it('globally enabled skills are pre-ticked and, untouched, the run leaves the choice to the server', async () => {
    await mount(<AgentPanel model="auto" mode="private" onSaved={() => {}} />)
    const boxes = [...container.querySelectorAll('fieldset input[type=checkbox]')] as HTMLInputElement[]
    expect(boxes.map(b => b.checked)).toEqual([true, false])
    await setValue(container.querySelector('input:not([type])') as HTMLInputElement, 'C:\\w')
    await setValue(container.querySelector('textarea')!, 'do it')
    await click(btn('Start agent'))
    expect(JSON.parse(posts('/api/agent/runs')[0][1].body).skills).toBeUndefined()
  })
  it('changing the ticks sends the chosen ids for that run only', async () => {
    const body = await start(async () => {
      const boxes = [...container.querySelectorAll('fieldset input[type=checkbox]')] as HTMLInputElement[]
      await click(boxes[0]); await click(boxes[1])
    })
    expect(body.skills).toEqual(['tests'])
  })
})
