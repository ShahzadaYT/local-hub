// @vitest-environment jsdom
//
// Settings > Extensions: add (starts off), Test shows tools or the error, switch on/off, edit keeps masked secrets,
// delete needs two clicks. Plus the text helpers behind the form.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ExtensionsPanel } from './extensions-panel'
import { formatLines, joinArgs, MASK, parseLines, splitArgs, summary } from '@/lib/extensions'
import { describeStep } from '@/lib/agent'

const apiFetchMock = vi.fn()
vi.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => apiFetchMock(...a) }))

let root: Root
let container: HTMLDivElement
let store: any[]
beforeAll(() => { (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
beforeEach(() => {
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
  store = [{ id: 'e1', name: 'Files', transport: 'stdio', command: 'npx', args: ['-y', 'srv', 'C:\\my docs'], env: { TOKEN: MASK }, enabled: false }]
  apiFetchMock.mockReset()
  apiFetchMock.mockImplementation(async (u: string, o?: RequestInit) => {
    const body = o?.body ? JSON.parse(o.body as string) : undefined
    if (u === '/api/extensions' && !o) return store
    if (u === '/api/extensions' && o?.method === 'POST') { const e = { id: 'e2', enabled: false, ...body }; store.push(e); return e }
    if (u.endsWith('/test')) return u.includes('e1') ? { ok: true, tools: [{ name: 'read', description: 'Read a file' }], ms: 12 } : { ok: false, error: 'The extension exited (code 1).' }
    if (u.endsWith('/enabled')) { store[0].enabled = body.enabled; return store[0] }
    if (o?.method === 'PUT') return { ...store[0], ...body }
    if (o?.method === 'DELETE') { store.splice(0, 1); return { success: true } }
    return {}
  })
})
afterEach(() => { act(() => root.unmount()); container.remove() })

const wait = () => act(async () => { await new Promise(r => setTimeout(r, 30)) })
const mount = async () => { await act(async () => { root.render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ExtensionsPanel /></QueryClientProvider>) }); await wait() }
const click = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click() }); await wait() }
const btn = (text: string) => [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === text)!
const setValue = async (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) })
}
const calls = (m: string, p: string) => apiFetchMock.mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === m && String(c[0]).includes(p))

describe('ExtensionsPanel', () => {
  it('warns that a command is a program on this PC, lists the extension and what it runs', async () => {
    await mount()
    expect(container.textContent).toContain('program this app starts on your PC')
    expect(container.textContent).toContain('Files')
    expect(container.textContent).toContain('npx -y srv C:\\my docs')
  })

  it('Test shows tools on success and the reason on failure', async () => {
    await mount()
    await click(btn('Test'))
    expect(container.textContent).toContain('Works: 1 tool')
    expect(container.textContent).toContain('Read a file')
    store.push({ id: 'e2', name: 'Bad', transport: 'stdio', command: 'x', enabled: false })
    await click(btn('Add extension')); await click(btn('Cancel'))
    await act(async () => { root.render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ExtensionsPanel /></QueryClientProvider>) }); await wait()
    await click([...container.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Test')[1])
    expect(container.querySelector('[role=alert]')?.textContent).toContain('exited (code 1)')
  })

  it('switching on and off calls the API', async () => {
    await mount()
    await click(container.querySelector('[aria-label="Use Files in Agent"]'))
    expect(calls('POST', '/e1/enabled')[0]).toBeTruthy()
    expect(JSON.parse(calls('POST', '/e1/enabled')[0][1].body)).toEqual({ enabled: true })
  })

  it('adds a command extension from the form (needs a name and command)', async () => {
    await mount()
    await click(btn('Add extension'))
    expect((btn('Save') as HTMLButtonElement).disabled).toBe(true)
    const inputs = container.querySelectorAll('form input')
    await setValue(inputs[0] as HTMLInputElement, 'Mock')
    await setValue(inputs[1] as HTMLInputElement, 'node')
    await setValue(inputs[2] as HTMLInputElement, 'server.js --flag "two words"')
    await setValue(container.querySelector('form textarea')!, 'KEY=v\n# c\nOTHER=2')
    await click(btn('Save'))
    expect(JSON.parse(calls('POST', '/api/extensions')[0][1].body)).toEqual({ name: 'Mock', transport: 'stdio', command: 'node', args: ['server.js', '--flag', 'two words'], env: { KEY: 'v', OTHER: '2' } })
  })

  it('editing shows secrets masked and sends the mask back unchanged', async () => {
    await mount()
    await click(container.querySelector('[aria-label="Edit Files"]'))
    expect((container.querySelector('form textarea') as HTMLTextAreaElement).value).toBe(`TOKEN=${MASK}`)
    await click(btn('Save'))
    expect(JSON.parse(calls('PUT', '/e1')[0][1].body).env).toEqual({ TOKEN: MASK })
  })

  it('delete needs a second click', async () => {
    await mount()
    await click(container.querySelector('button[title="Delete"]'))
    expect(calls('DELETE', '/e1')).toHaveLength(0)
    await click(container.querySelector('button[title="Delete"]'))
    expect(calls('DELETE', '/e1')).toHaveLength(1)
  })
})

describe('extension helpers', () => {
  it('splits and joins arguments with quotes', () => {
    expect(splitArgs(`-y "a b" 'c d' e`)).toEqual(['-y', 'a b', 'c d', 'e'])
    expect(joinArgs(['-y', 'a b'])).toBe('-y "a b"')
    expect(splitArgs('')).toEqual([])
  })
  it('parses KEY=value and Name: value lines', () => {
    expect(parseLines('A=1\n\n# x\nB = two=2', '=')).toEqual({ A: '1', B: 'two=2' })
    expect(parseLines('Authorization: Bearer x:y', ':')).toEqual({ Authorization: 'Bearer x:y' })
    expect(formatLines({ A: '1' }, '=')).toBe('A=1')
    expect(summary({ id: '1', name: 'u', transport: 'http', url: 'https://x/mcp', enabled: true })).toBe('https://x/mcp')
  })
  it('describes extension steps in the agent log', () => {
    expect(describeStep({ id: 1, kind: 'tool', at: 1, tool: 'ext_files_read', args: { path: 'a' } })).toBe('Extension files_read {"path":"a"}')
  })
})
