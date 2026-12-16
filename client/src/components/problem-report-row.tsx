import { useState } from 'react'
import { apiFetch } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { Button } from '@/components/ui/button'

// Settings > General: copy a description of this install to paste into a comment or issue.
// Nothing is sent. If the clipboard is blocked the text is shown, so it can be selected by hand.
export function ProblemReportRow() {
  const [state, setState] = useState<{ phase: 'idle' | 'busy' | 'copied' } | { phase: 'show'; text: string } | { phase: 'error'; message: string }>({ phase: 'idle' })
  const copy = async () => {
    setState({ phase: 'busy' })
    try {
      const { text } = await apiFetch<{ text: string }>('/api/problem-report')
      setState(await copyText(text) ? { phase: 'copied' } : { phase: 'show', text })
    } catch (e) {
      setState({ phase: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  }
  return (
    <div className="py-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <p className="text-sm font-medium">Something not working?</p>
          <p className={`mt-0.5 text-xs ${state.phase === 'error' ? 'text-destructive' : 'text-muted-foreground'}`} role="status">
            {state.phase === 'copied' ? 'Copied. Paste it where you are asking for help.'
              : state.phase === 'error' ? state.message
              : state.phase === 'show' ? 'Select the text below and copy it.'
              : 'Copies your version, GPU and last errors, without keys or your name. Nothing is sent.'}
          </p>
        </div>
        <Button size="sm" variant="outline" disabled={state.phase === 'busy'} onClick={() => void copy()}>Copy problem report</Button>
      </div>
      {state.phase === 'show' && <textarea readOnly value={state.text} rows={8} aria-label="Problem report" className="mt-2 w-full rounded-lg border bg-muted p-2 font-mono text-[11px]" />}
    </div>
  )
}
