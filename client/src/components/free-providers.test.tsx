// @vitest-environment jsdom
//
// Free providers: filters hide providers that need a card, a key is tested before it is saved,
// and the update button is the only thing that downloads a list.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { FreeProviders } from './free-providers'

const apiFetchMock = vi.fn()
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => apiFetchMock(...args) }))

let root: Root
let container: HTMLDivElement

const p = (over: Record<string, unknown> = {}) => ({ slug: 'a', name: 'Alpha Cloud', baseUrl: 'https://api.a.example/v1', website: 'https://a.example', keyUrl: 'https://a.example/key', free: 'free', signup: 'account', rateLimit: '20 RPM', dailyLimit: '', verified: true, models: [{ id: 'm1', name: 'Model One' }], added: false, ...over })
const listing = () => ({
  source: 'bundled', generatedAt: '2026-12-15T03:51:59+01:00',
  providers: [p(), p({ slug: 'b', name: 'Beta Card', signup: 'card' }), p({ slug: 'c', name: 'Gamma Trial', free: 'trial', models: [{ id: 'qwen-x', name: 'Qwen X' }] }), p({ slug: 'd', name: 'Delta Done', added: true })],
})

beforeAll(() => { (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  apiFetchMock.mockReset()
  apiFetchMock.mockImplementation(async (url: string) => (url === '/api/free-providers' ? listing() : {}))
})
afterEach(() => { act(() => root.unmount()); container.remove() })

async function show() {
  await act(async () => { root.render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><FreeProviders /></QueryClientProvider>) })
  await act(async () => { await new Promise(r => setTimeout(r, 20)) })
}
const names = () => [...container.querySelectorAll('ul[aria-label="Free providers"] > li')].map(li => li.querySelector('p')?.textContent ?? '')
const click = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click() }); await act(async () => { await new Promise(r => setTimeout(r, 20)) }) }
const checkbox = (label: string) => [...container.querySelectorAll('label')].find(l => l.textContent?.includes(label))!.querySelector('input')!

describe('FreeProviders', () => {
  it('lists providers without a card or phone wall first, and says which list it is', async () => {
    await show()
    expect(container.textContent).toContain('List that came with the app, 2026-12-15')
    expect(names().join('|')).toContain('Alpha Cloud')
    expect(names().join('|')).not.toContain('Beta Card')
    await click(checkbox('No card or phone needed'))
    expect(names().join('|')).toContain('Beta Card')
  })

  it('filters by provider or model name and by free-forever', async () => {
    await show()
    const input = container.querySelector('input[placeholder^="groq"]') as HTMLInputElement
    await act(async () => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; set.call(input, 'qwen'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(names()).toHaveLength(1)
    expect(names()[0]).toContain('Gamma Trial')
    await click(checkbox('Free, not trial credits'))
    expect(container.textContent).toContain('No provider matches')
  })

  it('shows "Added" for providers already added, with no key form', async () => {
    await show()
    const done = [...container.querySelectorAll('li')].find(li => li.textContent?.includes('Delta Done'))!
    expect(done.textContent).toContain('Added')
    expect(done.querySelector('button')).toBeNull()
  })

  it('tests the key and says what happened when a provider is added', async () => {
    apiFetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/free-providers') return listing()
      if (url === '/api/free-providers/add') return { keyId: 1, models: 1, verified: true, message: 'Alpha Cloud added: answered.' }
      return {}
    })
    await show()
    await click(container.querySelector('button[aria-label="Add Alpha Cloud"]'))
    const key = container.querySelector('input[type="password"]') as HTMLInputElement
    await act(async () => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; set.call(key, 'sk-test-key-123'); key.dispatchEvent(new Event('input', { bubbles: true })) })
    await click([...container.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Add provider'))
    expect(apiFetchMock).toHaveBeenCalledWith('/api/free-providers/add', expect.objectContaining({ method: 'POST', body: JSON.stringify({ slug: 'a', apiKey: 'sk-test-key-123' }) }))
    expect(container.textContent).toContain('Alpha Cloud added: answered.')
    expect(container.textContent).toContain('behind your local model')
  })

  it('offers "Add anyway" when the provider did not confirm the key, and sends force', async () => {
    let forced = false
    apiFetchMock.mockImplementation(async (url: string, init?: { body?: string }) => {
      if (url === '/api/free-providers/add') {
        if (JSON.parse(init!.body!).force) { forced = true; return { keyId: 1, models: 1, verified: false, message: 'Alpha Cloud added, but the key was not confirmed.' } }
        throw Object.assign(new Error('Alpha Cloud answered HTTP 500. If you are sure the key is right, add it anyway.'), { status: 409 })
      }
      return listing()
    })
    await show()
    await click(container.querySelector('button[aria-label="Add Alpha Cloud"]'))
    const key = container.querySelector('input[type="password"]') as HTMLInputElement
    await act(async () => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; set.call(key, 'maybe-key-12345'); key.dispatchEvent(new Event('input', { bubbles: true })) })
    await click([...container.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Add provider'))
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('add it anyway')
    await click([...container.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Add anyway'))
    expect(forced).toBe(true)
    expect(container.textContent).toContain('not confirmed')
  })

  it('shows the provider\'s refusal when the key is rejected', async () => {
    apiFetchMock.mockImplementation(async (url: string) => { if (url === '/api/free-providers/add') throw new Error('Alpha Cloud rejected this key (HTTP 401)'); return listing() })
    await show()
    await click(container.querySelector('button[aria-label="Add Alpha Cloud"]'))
    const key = container.querySelector('input[type="password"]') as HTMLInputElement
    await act(async () => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; set.call(key, 'bad-key-12345'); key.dispatchEvent(new Event('input', { bubbles: true })) })
    await click([...container.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Add provider'))
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('rejected this key')
  })

  it('downloads a list only when Update list is pressed', async () => {
    apiFetchMock.mockImplementation(async (url: string) => (url === '/api/free-providers/update' ? { count: 80, added: ['New One'], removed: [], generatedAt: '2026-12-16' } : listing()))
    await show()
    expect(apiFetchMock.mock.calls.some(c => c[0] === '/api/free-providers/update')).toBe(false)
    await click([...container.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Update list'))
    expect(apiFetchMock).toHaveBeenCalledWith('/api/free-providers/update', expect.objectContaining({ method: 'POST' }))
    expect(container.textContent).toContain('List updated: 80 providers, 1 new (New One)')
  })
})
