import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Loader2, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch } from '@/lib/api'

// Settings panel, under Model: how the chosen model on this PC runs. Context and
// thinking are what people actually want to change; "Use recommended" fills both
// from this PC's free memory, and the sampling values come from the model file.

type Thinking = 'auto' | 'on' | 'off'
interface RunSettings { kv?: string; moeCpuLayers?: number; gpuLayers?: number; threads?: number; batch?: number; thinking?: 'on' | 'off' }
interface Info {
  model: { id: string; name: string; path: string; maxContext: number } | null
  loaded?: boolean
  loading?: boolean
  current?: { context: number | null; settings: RunSettings }
  sampling?: { temp?: number; top_p?: number; top_k?: number } | null
  recommended?: { context: number; settings: RunSettings; allowPartial: boolean; why: string }
}

const THINKING: { id: Thinking; label: string; hint: string }[] = [
  { id: 'off', label: 'Fast', hint: 'Answers straight away, without thinking first.' },
  { id: 'auto', label: 'Balanced', hint: 'Lets the model decide, the way its maker set it up.' },
  { id: 'on', label: 'Thinks hard', hint: 'Always reasons before answering. Slower, better on hard problems.' },
]
const CONTEXTS = [4096, 8192, 16384, 32768, 65536, 131072]

export function LocalModelSettings({ model, purpose }: { model: string; purpose: 'chat' | 'agent' }) {
  const qc = useQueryClient()
  const id = model === 'auto' || model === 'fusion' ? '' : model
  const { data, refetch } = useQuery({
    queryKey: ['engine-recommend', id, purpose],
    queryFn: () => apiFetch<Info>(`/api/engine/recommend?purpose=${purpose}&id=${encodeURIComponent(id)}`),
    refetchInterval: q => (q.state.data?.loading ? 1500 : 15_000),
  })
  const [context, setContext] = useState<number | null>(null)
  const [thinking, setThinking] = useState<Thinking | null>(null)
  const load = useMutation({
    mutationFn: (v: { context: number; settings: RunSettings; allowPartial: boolean }) =>
      apiFetch('/api/engine/load', { method: 'POST', body: JSON.stringify({ path: data!.model!.path, ...v }) }),
    meta: { silenceToast: true },
    onSuccess: () => { setContext(null); setThinking(null); void refetch(); void qc.invalidateQueries({ queryKey: ['engine-chip'] }) },
  })
  if (!data?.model || !data.recommended) return null

  const saved = data.current ?? { context: null, settings: {} }
  const rec = data.recommended
  const nowContext = context ?? saved.context ?? rec.context
  const nowThinking: Thinking = thinking ?? saved.settings.thinking ?? 'auto'
  const settingsFor = (base: RunSettings, t: Thinking): RunSettings => {
    const { thinking: _old, ...rest } = base
    return t === 'auto' ? rest : { ...rest, thinking: t }
  }
  const apply = () => load.mutate({ context: nowContext, settings: settingsFor(saved.settings, nowThinking), allowPartial: true })
  const useRecommended = () => load.mutate({ context: rec.context, settings: settingsFor(rec.settings, nowThinking), allowPartial: rec.allowPartial })
  const dirty = context !== null || thinking !== null
  const busy = load.isPending || data.loading
  const options = [...new Set([...CONTEXTS.filter(c => c <= data.model!.maxContext), nowContext])].sort((a, b) => a - b)
  const s = data.sampling

  return (
    <section className="space-y-3 rounded-lg border bg-muted/30 p-3" aria-label="How this model runs">
      <div className="min-w-0">
        <p className="truncate font-mono text-[11px]" title={data.model.name}>{data.model.name}</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground" role="status">
          {busy ? <><Loader2 className="size-3 animate-spin motion-reduce:animate-none" aria-hidden />Loading the model…</> : data.loaded ? <><Check className="size-3 text-primary" aria-hidden />Loaded on this PC</> : 'On this PC, not loaded yet'}
        </p>
      </div>
      <label className="block space-y-1.5">
        <span className="block text-xs font-medium">Context <span className="font-normal text-muted-foreground">(how much it can read at once)</span></span>
        <select value={nowContext} onChange={e => setContext(Number(e.target.value))} disabled={busy} className="h-8 w-full rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50">
          {options.map(c => <option key={c} value={c}>{Math.round(c / 1024)}k{c === rec.context ? ' (recommended)' : ''}</option>)}
        </select>
      </label>
      <div className="space-y-1.5">
        <span className="block text-xs font-medium">Thinking</span>
        <div role="group" aria-label="Thinking" className="grid grid-cols-3 gap-0.5 rounded-lg bg-muted p-0.5">
          {THINKING.map(t => (
            <button key={t.id} type="button" aria-pressed={nowThinking === t.id} disabled={busy} onClick={() => setThinking(t.id)}
              className={`min-h-7 rounded-md px-1 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${nowThinking === t.id ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
              {t.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] leading-snug text-muted-foreground">{THINKING.find(t => t.id === nowThinking)!.hint}</p>
      </div>
      {s && (s.temp !== undefined || s.top_p !== undefined) && (
        <p className="text-[11px] leading-snug text-muted-foreground">
          From the model's maker, applied for you: {[s.temp !== undefined && `temperature ${s.temp}`, s.top_p !== undefined && `top-p ${s.top_p}`, s.top_k !== undefined && `top-k ${s.top_k}`].filter(Boolean).join(', ')}.
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        {dirty && <Button size="sm" disabled={busy} onClick={apply}>Apply</Button>}
        <Button size="sm" variant={dirty ? 'outline' : 'default'} disabled={busy} onClick={useRecommended}><Sparkles className="size-3.5" />Use recommended</Button>
        <p className="text-[11px] leading-snug text-muted-foreground">{rec.why}</p>
      </div>
      {load.isError && <p role="alert" className="text-[11px] text-destructive">{load.error.message}</p>}
    </section>
  )
}
