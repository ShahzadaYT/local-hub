import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Cpu } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { modelTitle } from '@/lib/model-title'

// A model takes 5 to 30 seconds to load. Without this the app looks frozen, on any page.
// The bar is timed against how long this model took last time; with no history it just moves.

interface State { status: string; model?: { name: string }; startedAt?: number; expectedMs?: number }

export function LoadingModel() {
  const { data } = useQuery<{ state: State }>({
    queryKey: ['engine-chip'],
    queryFn: () => apiFetch('/api/engine'),
    refetchInterval: q => (q.state.data?.state.status === 'loading' ? 1000 : 3000),
  })
  const s = data?.state
  const loading = s?.status === 'loading'
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!loading) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [loading])
  if (!loading || !s) return null
  const secs = s.startedAt ? Math.max(0, Math.round((now - s.startedAt) / 1000)) : 0
  const expected = s.expectedMs ? Math.round(s.expectedMs / 1000) : 0
  const pct = expected ? Math.min(95, (secs / expected) * 100) : null
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-4">
      <div className="w-full max-w-xs rounded-xl border bg-card p-3 shadow-lg">
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Cpu className="size-4" aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium">Loading {modelTitle(s.model?.name ?? 'the model')}</span>
            <span className="block text-[11px] text-muted-foreground tabular-nums">
              {!expected ? `${secs} s. The first time takes longest.` : secs <= expected ? `${secs} of about ${expected} s` : `${secs} s, almost there`}
            </span>
          </span>
        </div>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted">
          {pct === null
            ? <div className="h-full w-1/3 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
            : <div className="h-full origin-left rounded-full bg-primary transition-transform duration-500 ease-linear motion-reduce:transition-none" style={{ transform: `scaleX(${pct / 100})` }} />}
        </div>
      </div>
    </div>
  )
}
