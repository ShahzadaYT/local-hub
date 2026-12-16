// @vitest-environment jsdom
//
// Home: a PC with no engine or model gets the set-up steps; after that it is the status screen.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import HomePage from './HomePage'

const apiFetchMock = vi.fn()
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => apiFetchMock(...args) }))

let root: Root
let container: HTMLDivElement
let setup: Record<string, any>

let cloudKeys = 2
const complete = () => ({
  platform: 'win32', gpu: null,
  engine: { path: 'C:\\e\\llama-server.exe', plan: { supported: true, variant: 'cpu', files: [] }, install: { status: 'idle' } },
  models: { installed: [{ id: 'm', name: 'M', sizeMiB: 1000, verified: true }], recommended: [], featured: [], downloads: {} },
})

beforeAll(() => { (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
beforeEach(() => {
  setup = complete()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  apiFetchMock.mockReset()
  apiFetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/setup') return setup
    if (url.startsWith('/api/engine')) return { engine: 'C:\\e\\llama-server.exe', baseUrl: 'http://127.0.0.1:31418/v1', gpu: null, folders: [], models: [], state: { status: 'idle' } }
    if (url === '/api/local/status') return { endpoints: [], reviewModel: null, reviewModelEffective: null, reviewCandidates: [], defaultMode: '', routePref: 'local-first', cloudKeys }
    return {}
  })
})
afterEach(() => { act(() => root.unmount()); container.remove() })

async function show() {
  await act(async () => {
    root.render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><HomePage /></MemoryRouter></QueryClientProvider>)
  })
  await act(async () => { await new Promise(r => setTimeout(r, 250)) })
}

describe('HomePage', () => {
  it('shows the set-up steps while there is no engine', async () => {
    cloudKeys = 0
    setup.engine.path = null
    await show()
    expect(container.textContent).toContain('Install the engine')
    expect(container.textContent).not.toContain('Where answers come from')
  })

  it('shows the set-up steps while there is no model', async () => {
    cloudKeys = 0
    setup.models.installed = []
    await show()
    expect(container.textContent).toContain('Get a model')
  })

  it('is the status screen once both are there: what runs, the switch, the cloud backup, a test', async () => {
    cloudKeys = 2
    await show()
    const text = container.textContent ?? ''
    expect(text).toContain('What is running, and where answers come from')
    expect(text).toContain('Double-checked')
    expect(text).toContain('Cloud, checked by your PC')
    expect(text).toContain('Cloud: 2 provider keys active.')
    expect([...container.querySelectorAll('button')].some(b => b.textContent?.trim() === 'Test it')).toBe(true)
  })

  it('says so when the state cannot be read, with a retry', async () => {
    apiFetchMock.mockImplementation(async () => { throw new Error('offline') })
    await show()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('offline')
  })
})
