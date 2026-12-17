import { useState } from 'react'
import { apiFetch } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { ConfirmButton } from '@/components/confirm-button'
import { Switch } from '@/components/ui/switch'
import { autoCheckEnabled, setAutoCheck } from '@/components/update-banner'

// Settings > General: check for a newer Tandemind and install it. Nothing runs until pressed.
interface Check { current: number; latest: number; tag: string; newer: boolean }
type State = { phase: 'idle' | 'checking' | 'installing' } | { phase: 'result'; check: Check } | { phase: 'error'; message: string }

export function AppUpdateRow() {
  const [state, setState] = useState<State>({ phase: 'idle' })
  const [auto, setAuto] = useState(autoCheckEnabled)
  const why = (e: unknown) => (e instanceof Error ? e.message : String(e))
  const check = () => {
    setState({ phase: 'checking' })
    apiFetch<Check>('/api/app-update').then(c => setState({ phase: 'result', check: c }), e => setState({ phase: 'error', message: why(e) }))
  }
  const install = () => {
    setState({ phase: 'installing' })
    apiFetch('/api/app-update/install', { method: 'POST' }).catch(e => setState({ phase: 'error', message: why(e) }))
  }
  const busy = state.phase === 'checking' || state.phase === 'installing'
  return (
    <>
    <label className="flex items-center justify-between gap-6 py-4">
      <span className="min-w-0">
        <span className="block text-sm font-medium">Tell me when there is an update</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">Asks GitHub for the newest version a few times a day. Nothing downloads until you press Update.</span>
      </span>
      <Switch aria-label="Tell me when there is an update" checked={auto} onCheckedChange={on => { setAuto(on); setAutoCheck(on) }} />
    </label>
    <div className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-sm font-medium">Updates</p>
        <p className={`mt-0.5 text-xs ${state.phase === 'error' ? 'text-destructive' : 'text-muted-foreground'}`} role="status">
          {state.phase === 'idle' && 'Get the newest Tandemind from your releases.'}
          {state.phase === 'checking' && 'Checking…'}
          {state.phase === 'installing' && 'Downloading. The installer opens by itself and restarts Tandemind.'}
          {state.phase === 'error' && state.message}
          {state.phase === 'result' && (state.check.newer ? `Build ${state.check.latest} is available. You have ${state.check.current}.` : `You are up to date (build ${state.check.current}).`)}
        </p>
      </div>
      {state.phase === 'result' && state.check.newer
        ? <ConfirmButton size="sm" onConfirm={install}>Update now</ConfirmButton>
        : <Button size="sm" variant="outline" disabled={busy} onClick={check}>Check for updates</Button>}
    </div>
    </>
  )
}
