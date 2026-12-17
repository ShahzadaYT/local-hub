import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDownToLine, Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch } from '@/lib/api'

// "A new version is out", with one button that downloads it and opens the installer.
// The check asks GitHub for the latest release, at most every six hours, and can be
// switched off in Settings. Nothing is downloaded until the button is pressed.

const AUTO_KEY = 'update.auto'
const LATER_KEY = 'update.later'
const read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const write = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* not remembered */ } }

export const autoCheckEnabled = () => read(AUTO_KEY) !== 'off'
export const setAutoCheck = (on: boolean) => write(AUTO_KEY, on ? 'on' : 'off')

interface Check { current: number; latest: number; tag: string; newer: boolean }
const versionOf = (tag: string) => tag.replace(/^v/, '').replace(/-r\d+$/, '')

export function UpdateBanner() {
  const [later, setLater] = useState(() => read(LATER_KEY))
  const [phase, setPhase] = useState<'idle' | 'working' | 'opened'>('idle')
  const [error, setError] = useState('')
  const desktop = !!(window as { __FREEAPI_DESKTOP__?: boolean }).__FREEAPI_DESKTOP__
  const { data } = useQuery<Check>({
    queryKey: ['app-update'],
    queryFn: () => apiFetch('/api/app-update'),
    enabled: desktop && autoCheckEnabled(),
    staleTime: 6 * 3600_000,
    refetchInterval: 6 * 3600_000,
    retry: false,
  })
  if (!data?.newer || later === data.tag) return null
  const update = async () => {
    setError(''); setPhase('working')
    try {
      await apiFetch('/api/app-update/install', { method: 'POST' })
      setPhase('opened')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The update did not download. Try again.')
      setPhase('idle')
    }
  }
  const dismiss = () => { write(LATER_KEY, data.tag); setLater(data.tag) }
  return (
    <aside aria-label="Update available" className="fixed bottom-4 end-4 z-50 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border bg-card p-4 shadow-lg">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><ArrowDownToLine className="size-5" aria-hidden /></span>
        <div className="min-w-0 flex-1" role="status">
          <p className="text-sm font-semibold">Version {versionOf(data.tag)} is ready</p>
          <p className="mt-0.5 text-xs text-muted-foreground text-pretty">
            {phase === 'working' ? 'Downloading it now, about 100 MB. You can keep working.'
              : phase === 'opened' ? 'Installing. The app closes and opens again by itself.'
              : 'Your chats, keys and models stay as they are.'}
          </p>
        </div>
        {phase === 'idle' && <button type="button" onClick={dismiss} aria-label="Not now" className="-me-1 -mt-1 grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" aria-hidden /></button>}
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
      {phase !== 'opened' && (
        <div className="mt-3 flex gap-2">
          <Button size="sm" className="flex-1" disabled={phase === 'working'} onClick={() => void update()}>
            {phase === 'working' ? <><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />Downloading…</> : 'Update and restart'}
          </Button>
          {phase === 'idle' && <Button size="sm" variant="ghost" onClick={dismiss}>Later</Button>}
        </div>
      )}
    </aside>
  )
}
