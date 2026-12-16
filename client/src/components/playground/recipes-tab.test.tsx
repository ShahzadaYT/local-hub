// @vitest-environment jsdom
//
// Chat > Recipes: list with parameters, add, edit, delete (two clicks), Run asks for each {parameter},
// starts the run through the recipe API and shows it with Stop / approvals; refusals are shown.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RecipesTab } from './recipes-tab'
import { extractParams } from '@/lib/recipes'

const apiFetchMock = vi.fn()
vi.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => apiFetchMock(...a) }))

let root: Root
let container: HTMLDivElement
let store: any[]
beforeAll(() => { (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
beforeEach(() => {
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
  localStorage.clear()
  store = [
    { id: 'r1', name: 'Weekly notes', description: 'Summaries', prompt: 'Summarise {topic} for {audience}', folder: 'C:\\notes', allowWeb: false, maxSteps: 12, params: ['topic', 'audience'] },
    { id: 'r2', name: 'Tidy', description: '', prompt: 'Tidy the folder', folder: 'C:\\notes', allowWeb: false, maxSteps: 12, params: [] },
  ]
  apiFetchMock.mockReset()
  const run: any = { id: 'run1', task: 'x', folder: 'C:\\notes', status: 'waiting', maxSteps: 12, modelCalls: 1, allowWeb: false, skills: [], recipe: 'Weekly notes', steps: [{ id: 1, kind: 'tool', at: 1, tool: 'write_file', args: { path: 'a.md', content: 'hello' }, needsApproval: true, status: 'pending' }] }
  apiFetchMock.mockImplementation(async (u: string, o?: RequestInit) => {
    const body = o?.body ? JSON.parse(o.body as string) : undefined
    if (u === '/api/recipes' && !o) return store
    if (u === '/api/recipes' && o?.method === 'POST') { const r = { id: 'r3', params: extractParams(body.prompt), ...body }; store.push(r); return r }
    if (u.endsWith('/stop')) { run.status = 'stopped'; return { success: true } }
    if (u.endsWith('/run')) { if (u.includes('r1') && body.values.audience === 'boss') throw new Error('Folder is gone'); return run }
    if (u === '/api/agent/runs/run1') return { ...run }
    if (u === '/api/skills' || u === '/api/extensions') return []
    if (o?.method === 'PUT') return { ...store[0], ...body }
    if (o?.method === 'DELETE') return { success: true }
    return {}
  })
})
afterEach(() => { act(() => root.unmount()); container.remove() })

const wait = () => act(async () => { await new Promise(r => setTimeout(r, 30)) })
const mount = async () => { await act(async () => { root.render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RecipesTab onSaved={() => {}} /></QueryClientProvider>) }); await wait() }
const click = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click() }); await wait() }
const btn = (text: string) => [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === text)!
const setValue = async (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) })
}
const calls = (m: string, p: string) => apiFetchMock.mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === m && String(c[0]).includes(p))

describe('RecipesTab', () => {
  it('lists recipes with the parameters they ask for', async () => {
    await mount()
    expect(container.textContent).toContain('Weekly notes')
    expect(container.textContent).toContain('{topic}')
    expect(container.textContent).toContain('{audience}')
    expect(container.textContent).toContain('every write and command still asks you first')
  })

  it('Run asks for every parameter, starts the run and shows the pending write for approval', async () => {
    await mount()
    await click([...container.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Run')[0])
    const start = btn('Start') as HTMLButtonElement
    expect(start.disabled).toBe(true)
    const inputs = container.querySelectorAll('form input')
    await setValue(inputs[0] as HTMLInputElement, 'cats')
    expect((btn('Start') as HTMLButtonElement).disabled).toBe(true) // one still empty
    await setValue(inputs[1] as HTMLInputElement, 'kids')
    await click(btn('Start'))
    expect(JSON.parse(calls('POST', '/r1/run')[0][1].body)).toEqual({ values: { topic: 'cats', audience: 'kids' } })
    expect(container.textContent).toContain('Waiting for you')
    expect(container.textContent).toContain('Write a.md?')
    // finished runs are filed under the recipe's name
    await click(btn('Stop'))
    await act(async () => { await new Promise(r => setTimeout(r, 900)) })
    await click(btn('Back to recipes'))
    expect(container.textContent).toContain('Weekly notes')
  })

  it('a recipe without parameters runs at once; a refusal from the server is shown', async () => {
    await mount()
    await click([...container.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Run')[1])
    expect(calls('POST', '/r2/run')).toHaveLength(1)
    await click(btn('Stop'))
    await act(async () => { await new Promise(r => setTimeout(r, 900)) })
    await click(btn('Back to recipes'))
    await click([...container.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Run')[0])
    const inputs = container.querySelectorAll('form input')
    await setValue(inputs[0] as HTMLInputElement, 'x'); await setValue(inputs[1] as HTMLInputElement, 'boss')
    await click(btn('Start'))
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Folder is gone')
  })

  it('creates a recipe (needs name, task, folder) and shows which parameters the task has', async () => {
    await mount()
    await click(btn('New recipe'))
    expect((btn('Save recipe') as HTMLButtonElement).disabled).toBe(true)
    const f = container.querySelectorAll('form input[type=text], form input:not([type])')
    await setValue(f[0] as HTMLInputElement, 'Daily')
    await setValue(container.querySelector('form textarea')!, 'Report on {city}')
    expect(container.textContent).toMatch(/Asks for:\s+\{city\}/)
    await setValue(f[2] as HTMLInputElement, 'C:\\daily')
    await click(btn('Save recipe'))
    expect(JSON.parse(calls('POST', '/api/recipes')[0][1].body)).toMatchObject({ name: 'Daily', prompt: 'Report on {city}', folder: 'C:\\daily', allowWeb: false, maxSteps: 12 })
  })

  it('edit saves with PUT; delete needs a second click', async () => {
    await mount()
    await click(container.querySelector('[aria-label="Edit Weekly notes"]'))
    await click(btn('Save recipe'))
    expect(calls('PUT', '/api/recipes/r1')).toHaveLength(1)
    await click(container.querySelector('button[title="Delete"]'))
    expect(calls('DELETE', '/api/recipes/')).toHaveLength(0)
    await click(container.querySelector('button[title="Delete"]'))
    expect(calls('DELETE', '/api/recipes/')).toHaveLength(1)
  })

  it('finds parameters like the server does', () => {
    expect(extractParams('a {x} b {y} {x} {} {9z}')).toEqual(['x', 'y'])
  })
})
