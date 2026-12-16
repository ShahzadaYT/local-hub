// @vitest-environment jsdom
//
// First-run page: the next thing to press follows the setup state, a download shows
// progress, and a failed test says why.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SetupPage from './SetupPage'

const apiFetchMock = vi.fn()
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => apiFetchMock(...args) }))

let root: Root
let container: HTMLDivElement
let setup: Record<string, any>

const model = (over: Record<string, unknown> = {}) => ({ id: 'qwen3.5-2b', label: 'Qwen3.5 2B', note: 'Small.', approxMiB: 1222, fits: true, recommended: true, installed: false, download: null, ...over })
const base = () => ({
  platform: 'win32',
  gpu: { name: 'Test GPU', totalMiB: 16384, freeMiB: 12000 },
  engine: { path: null, plan: { supported: true, variant: 'cuda-13.5', files: [] }, install: { status: 'idle' } },
  models: { installed: [], featured: [], downloads: {}, recommended: [model(), model({ id: 'big', label: 'Big 20B', recommended: false, fits: false })] },
})

beforeAll(() => { (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
beforeEach(() => {
  setup = base()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  apiFetchMock.mockReset()
  apiFetchMock.mockImplementation(async (url: string) => (url === '/api/setup' ? setup : { ok: false, model: 'm', error: 'not enough GPU memory' }))
})
afterEach(() => { act(() => root.unmount()); container.remove() })

async function show() {
  await act(async () => {
    root.render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><SetupPage /></MemoryRouter></QueryClientProvider>)
  })
  await act(async () => { await new Promise(r => setTimeout(r, 20)) })
}
const button = (name: string) => [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === name || b.getAttribute('aria-label') === name)

describe('SetupPage', () => {
  it('starts with the engine step and names the build for this PC', async () => {
    await show()
    expect(container.textContent).toContain('NVIDIA (CUDA 13)')
    expect(button('Install engine')).toBeTruthy()
    expect(button('Test it')?.disabled).toBe(true)
  })

  it('posts the install when the button is pressed', async () => {
    await show()
    await act(async () => { button('Install engine')!.click() })
    expect(apiFetchMock).toHaveBeenCalledWith('/api/setup/engine/install', expect.objectContaining({ method: 'POST' }))
  })

  it('shows engine progress with an accessible progress bar', async () => {
    setup.engine.install = { status: 'downloading', file: 'llama.zip', bytes: 50 * 1048576, total: 100 * 1048576, bytesPerSec: 1048576 }
    await show()
    const bar = container.querySelector('[role="progressbar"]')!
    expect(bar.getAttribute('aria-valuenow')).toBe('50')
    expect(button('Cancel')).toBeTruthy()
  })

  it('offers models once the engine is there, and marks the suggested one; a model that does not fit cannot be downloaded', async () => {
    setup.engine.path = 'C:\\engine\\llama-server.exe'
    await show()
    expect(container.textContent).toContain('Suggested')
    expect(button('Download Qwen3.5 2B')?.disabled).toBe(false)
    expect(button('Download Big 20B')?.disabled).toBe(true)
  })

  it('offers a large featured model once the engine is there', async () => {
    setup.engine.path = 'C:\\engine\\llama-server.exe'
    setup.models.featured = [{ id: 'qwen4-35b', label: 'Qwen4 35B-A3B', note: 'Big.', approxMiB: 35700, fits: true, installed: false }]
    await show()
    expect(button('Download Qwen4 35B-A3B')?.disabled).toBe(false)
  })

  it('shows the progress of a large download instead of its button', async () => {
    setup.engine.path = 'C:\\engine\\llama-server.exe'
    setup.models.featured = [{ id: 'qwen4-35b', label: 'Qwen4 35B-A3B', note: 'Big.', approxMiB: 35700, fits: true, installed: false }]
    setup.models.downloads = { 'feat|qwen4-35b': { status: 'downloading', bytes: 10 * 2 ** 30, total: 20 * 2 ** 30, bytesPerSec: 50 * 1048576 } }
    await show()
    const bar = [...container.querySelectorAll('[role="progressbar"]')].find(b => b.getAttribute('aria-label') === 'Qwen4 35B-A3B download')
    expect(bar?.getAttribute('aria-valuenow')).toBe('50')
    expect(button('Download Qwen4 35B-A3B')).toBeUndefined()
  })

  it('says why a test failed', async () => {
    setup.engine.path = 'C:\\engine\\llama-server.exe'
    setup.models.installed = [{ id: 'm', name: 'M', sizeMiB: 1000 }]
    await show()
    await act(async () => { button('Test it')!.click() })
    await act(async () => { await new Promise(r => setTimeout(r, 20)) })
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('not enough GPU memory')
  })
})
