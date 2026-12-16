/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChooseFolderButton } from './choose-folder-button'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const w = window as Window & { __LOCALHUB_PICK_FOLDER__?: unknown }
afterEach(() => { delete w.__LOCALHUB_PICK_FOLDER__ })

async function clickWith(result: string | null | undefined) {
  if (result !== undefined) w.__LOCALHUB_PICK_FOLDER__ = async () => result
  const el = document.createElement('div')
  const root = createRoot(el)
  const onPick = vi.fn()
  await act(async () => { root.render(<ChooseFolderButton current="" onPick={onPick} />) })
  const button = el.querySelector('button')
  await act(async () => { button?.click() })
  root.unmount()
  return { shown: !!button, onPick }
}

describe('ChooseFolderButton', () => {
  it('is hidden in a browser', async () => {
    expect((await clickWith(undefined)).shown).toBe(false)
  })
  it('hands over the chosen folder', async () => {
    expect((await clickWith('D:\\Videos')).onPick).toHaveBeenCalledWith('D:\\Videos')
  })
  it('changes nothing when the picker is cancelled', async () => {
    expect((await clickWith(null)).onPick).not.toHaveBeenCalled()
  })
})
