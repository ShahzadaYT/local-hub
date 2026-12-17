import { Cpu } from 'lucide-react'
import { modelTitle } from '@/lib/model-title'
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { PageHeader } from '@/components/page-header'
import { ScanModels } from '@/components/scan-models'
import { HUB_MODES } from '@/lib/hub-modes'
import { ANSWER_MODES, currentAnswerMode, type AnswerMode } from '@/lib/answer-modes'
import { ModelBrowserPanel } from './SetupPage'

// Tandemind home: the built-in engine (load a GGUF from disk), how it works with
// the cloud providers, and an optional external backend. English literals on
// purpose: this page is the fork's own, outside the upstream 60-locale set.

interface RunSettings { kv?: 'f16' | 'q8_0' | 'q4_0'; moeCpuLayers?: number; gpuLayers?: number; threads?: number; batch?: number }
interface Estimate {
  context: number
  settings: RunSettings
  plan: { neededMiB: number; gpuLayers: number; totalLayers: number; fits: boolean; ramMiB: number; moeCpuLayers: number } | null
  ramOk: boolean
  notes: string[]
  ramFreeMiB: number
  gpu: { freeMiB: number } | null
}
interface Model {
  path: string
  id: string
  name: string
  arch: string
  sizeMiB: number
  maxContext: number
  mmproj?: string
  verified?: boolean
  layers: number
  moe?: boolean
  saved?: { context?: number; settings?: RunSettings }
  plan: { neededMiB: number; gpuLayers: number; totalLayers: number; fits: boolean; ramOk?: boolean } | null
}
export interface Engine {
  engine: string | null
  baseUrl: string
  gpu: { name: string; totalMiB: number; freeMiB: number } | null
  ramFreeMiB?: number
  folders: string[]
  models: Model[]
  state: {
    status: 'idle' | 'loading' | 'ready' | 'error'
    model?: { id: string; name: string; path: string }
    gpuLayers?: number
    totalLayers?: number
    context?: number
    error?: string
    note?: string
    lastUsed?: number
    idleMinutes?: number
  }
}
interface LocalEndpoint { baseUrl: string; keyId: number; reachable: boolean; registered: string[]; live: string[]; error?: string }
export interface LocalStatus {
  endpoints: LocalEndpoint[]
  reviewModel: string | null
  reviewModelEffective: string | null
  reviewCandidates: { id: string; platform: string }[]
  defaultMode: string
  routePref: 'local-first' | 'local-only' | 'cloud-first'
  cloudKeys: number
}

const IDLE = [0, 5, 15, 30, 60]
const gb = (mib: number) => `${(mib / 1024).toFixed(1)} GB`
export const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
export const selectClass = 'h-8 rounded-md border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50'

export function Section({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-8">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {hint && <p className="mt-0.5 max-w-prose text-xs text-muted-foreground">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

export function ErrorText({ children }: { children: ReactNode }) {
  return <p role="alert" className="mt-2 whitespace-pre-wrap break-words text-xs text-destructive">{children}</p>
}

/** The one standout on the screen: what is running and how full the GPU is. */
export function EnginePanel({ data, onUnload, onIdle, busy, ref }: { data: Engine; onUnload: () => void; onIdle: (minutes: number) => void; busy: boolean; ref: Ref<HTMLDivElement> }) {
  const idleId = useId()
  const { state, gpu } = data
  const used = gpu ? gpu.totalMiB - gpu.freeMiB : 0
  const title = {
    idle: 'No model loaded',
    loading: `Loading ${state.model?.name ?? 'model'}…`,
    ready: state.model?.name ?? 'Running',
    error: 'The model did not start',
  }[state.status]
  const detail = state.status === 'ready' || state.status === 'loading'
    ? `${state.gpuLayers}/${state.totalLayers} layers on GPU · ${Math.round((state.context ?? 0) / 1024)}k context${unloadsIn(state)}`
    : state.status === 'idle' ? 'Nothing is loaded. Your next request loads the last model by itself, or pick one under Models.' : null

  return (
    // Focus lands here after Load/Unload: the button pressed is disabled or replaced by then.
    <div ref={ref} tabIndex={-1} aria-label="Engine" role="group" className={`rounded-lg border bg-card p-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${state.status === 'ready' ? 'border-primary/60' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3" role="status">
          {state.status === 'loading'
            ? <Loader2 aria-hidden className="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none" />
            : <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${state.status === 'ready' ? 'bg-primary' : state.status === 'error' ? 'bg-destructive' : 'bg-muted-foreground/40'}`} />}
          <div className="min-w-0">
            <p className="truncate text-base font-semibold">{title}</p>
            {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
          </div>
        </div>
        {(state.status === 'ready' || state.status === 'loading') && (
          <Button variant="outline" size="sm" onClick={onUnload} disabled={busy}>
            {state.status === 'loading' ? 'Cancel' : 'Unload'}
          </Button>
        )}
      </div>
      {state.note && state.status !== 'error' && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">{state.note}</p>}
      {state.status === 'error' && <ErrorText>{state.error}</ErrorText>}
      <div className="mt-3 flex items-center gap-2">
        <label htmlFor={idleId} className="text-xs text-muted-foreground">Unload when unused for</label>
        <select id={idleId} className={selectClass} value={state.idleMinutes ?? 15} onChange={e => onIdle(Number(e.target.value))}>
          {IDLE.map(n => <option key={n} value={n}>{n === 0 ? 'Never' : `${n} min`}</option>)}
        </select>
      </div>
      {gpu ? (
        <div className="mt-4">
          <div className="mb-1 flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
            <span className="font-mono">{gpu.name}</span>
            <span className="tabular-nums">{gb(gpu.freeMiB)} free of {gb(gpu.totalMiB)}</span>
          </div>
          <div
            role="meter" aria-label="GPU memory in use" aria-valuemin={0} aria-valuemax={gpu.totalMiB} aria-valuenow={used}
            aria-valuetext={`${gb(used)} of ${gb(gpu.totalMiB)} in use`}
            className="h-2 overflow-hidden rounded-full bg-muted"
          >
            <div className={`h-full ${used / gpu.totalMiB > 0.9 ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${Math.min(100, (used / gpu.totalMiB) * 100)}%` }} />
          </div>
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">GPU memory could not be read, so models load on the CPU only.</p>
      )}
    </div>
  )
}

function unloadsIn(state: Engine['state']): string {
  if (state.status !== 'ready' || !state.idleMinutes || !state.lastUsed) return ''
  const left = Math.ceil((state.lastUsed + state.idleMinutes * 60_000 - Date.now()) / 60_000)
  return left > 0 ? ` · unloads in ${left} min if unused` : ' · unloading soon'
}

/** One choice for every request that names no mode: the plain-words version of x-hub-mode. */
const ROUTES = [
  { id: '', label: 'Cloud routing', text: 'Requests go to your provider keys as usual. The local model answers only when picked by name.' },
  ...HUB_MODES.map(m => ({ id: m.id, label: m.label, text: m.description, note: m.cloudSeesPrompt ? m.cloudNote : 'Nothing leaves this machine.', cloud: m.cloudSeesPrompt })),
] as { id: string; label: string; text: string; note?: string; cloud?: boolean }[]

/** Where answers come from: the one switch most people need. */
export const PREFS = [
  { id: 'local-first', label: 'Local first, cloud backs up', text: 'Your model answers when it can. If it is busy, not loaded or fails, a cloud model answers instead.', note: 'Prompts leave this PC only when the cloud is needed.', cloud: true },
  { id: 'local-only', label: 'Local only', text: 'Only your own model answers. Nothing is ever sent to the cloud.', note: 'Nothing leaves this machine. If the model cannot run, requests fail.', cloud: false },
  { id: 'cloud-first', label: 'Cloud first, local backs up', text: 'Free cloud models answer first. If they are rate-limited or down, your loaded model answers.', note: 'Prompts go to cloud providers first.', cloud: true },
] as { id: string; label: string; text: string; note: string; cloud: boolean }[]

export function RoutePicker({ value, onChange, pending, options = ROUTES, legend = 'How requests are answered', cols = 'sm:grid-cols-2 lg:grid-cols-3' }: { value: string; onChange: (id: string) => void; pending: boolean; options?: { id: string; label: string; text: string; note?: string; cloud?: boolean }[]; legend?: string; cols?: string }) {
  const name = useId()
  return (
    <fieldset aria-busy={pending} className={`grid gap-2 ${cols}`}>
      <legend className="sr-only">{legend}</legend>
      {options.map(r => (
        <label key={r.id || 'off'} className="flex cursor-pointer gap-3 rounded-lg border bg-card p-3 transition-colors hover:border-foreground/30 has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
          <input type="radio" name={name} className="mt-1 accent-[var(--primary)]" checked={value === r.id} onChange={() => onChange(r.id)} />
          <span className="min-w-0">
            <span className="block text-sm font-medium">{r.label}</span>
            <span className="block text-xs text-muted-foreground">{r.text}</span>
            {r.note && <span className={`mt-1 block text-xs ${r.cloud ? 'text-amber-700 dark:text-amber-400' : 'text-primary'}`}>{r.note}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

const KV_OPTIONS = [
  { id: 'f16', label: 'Full (16-bit, default)' },
  { id: 'q8_0', label: 'Half (8-bit, saves memory)' },
  { id: 'q4_0', label: 'Quarter (4-bit, saves most)' },
]
const CONTEXT_CHOICES = [4096, 8192, 16384, 32768, 40960, 65536, 98304, 131072, 262144]

/** Run settings for one model: smaller context, a lighter cache, experts in RAM, fewer GPU layers. Shows what it will need before loading. */
function RunSettingsPanel({ m, defaultContext, disabled, onLoad }: { m: Model; defaultContext: number; disabled: boolean; onLoad: (v: { context: number; settings: RunSettings }) => void }) {
  const ids = { ctx: useId(), kv: useId(), moe: useId(), gpu: useId(), threads: useId(), batch: useId() }
  const [context, setContext] = useState(Math.min(m.saved?.context ?? defaultContext, m.maxContext))
  const [settings, setSettings] = useState<RunSettings>(m.saved?.settings ?? {})
  const set = (patch: RunSettings) => setSettings(s => ({ ...s, ...patch }))
  const num = (v: string) => (v === '' ? undefined : Math.max(0, Math.round(Number(v))))
  // One estimate per pause in typing, not one per key press.
  const [asked, setAsked] = useState({ context, settings })
  useEffect(() => { const id = setTimeout(() => setAsked({ context, settings }), 300); return () => clearTimeout(id) }, [context, settings])
  const key = JSON.stringify([m.path, asked.context, asked.settings])
  const estimate = useQuery({
    queryKey: ['estimate', key],
    queryFn: () => apiFetch<Estimate>('/api/engine/estimate', { method: 'POST', body: JSON.stringify({ path: m.path, context: asked.context, settings: asked.settings }) }),
    placeholderData: prev => prev,
  })
  const auto = useMutation({
    mutationFn: () => apiFetch<Estimate>('/api/engine/estimate', { method: 'POST', body: JSON.stringify({ path: m.path, context, auto: true }) }),
    onSuccess: s => { setContext(s.context); setSettings(s.settings) },
  })
  const e = estimate.data
  const p = e?.plan
  const field = 'grid gap-1'
  const input = 'w-full'
  return (
    <div className="basis-full rounded-md border bg-muted/30 p-3" role="group" aria-label={`Run settings for ${m.name}`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className={field}>
          <label htmlFor={ids.ctx} className="text-xs font-medium">Context length</label>
          <select id={ids.ctx} className={`${selectClass} ${input}`} value={context} onChange={ev => setContext(Number(ev.target.value))}>
            {[...new Set([...CONTEXT_CHOICES.filter(c => c <= m.maxContext), context])].sort((x, y) => x - y).map(c => <option key={c} value={c}>{Math.round(c / 1024)}k</option>)}
          </select>
        </div>
        <div className={field}>
          <label htmlFor={ids.kv} className="text-xs font-medium">Memory for the conversation (cache)</label>
          <select id={ids.kv} className={`${selectClass} ${input}`} value={settings.kv ?? 'f16'} onChange={ev => set({ kv: ev.target.value as RunSettings['kv'] })}>
            {KV_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </div>
        {m.moe && (
          <div className={field}>
            <label htmlFor={ids.moe} className="text-xs font-medium">Expert layers kept in RAM (0 to {m.layers})</label>
            <Input id={ids.moe} type="number" inputMode="numeric" min={0} max={m.layers} value={settings.moeCpuLayers ?? 0} onChange={ev => set({ moeCpuLayers: Math.min(num(ev.target.value) ?? 0, m.layers) })} />
            <p className="text-xs text-muted-foreground">Frees about {gb(((m.sizeMiB * 0.8) / m.layers))} of GPU memory per layer. Speed drops a little for each one.</p>
          </div>
        )}
        <div className={field}>
          <label htmlFor={ids.gpu} className="text-xs font-medium">Layers on the GPU <span className="font-normal text-muted-foreground">(empty = automatic)</span></label>
          <Input id={ids.gpu} type="number" inputMode="numeric" min={0} max={m.layers + 1} placeholder="automatic" value={settings.gpuLayers ?? ''} onChange={ev => set({ gpuLayers: num(ev.target.value) })} />
        </div>
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-xs font-medium">More</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <div className={field}>
            <label htmlFor={ids.threads} className="text-xs font-medium">CPU threads <span className="font-normal text-muted-foreground">(empty = automatic)</span></label>
            <Input id={ids.threads} type="number" inputMode="numeric" min={1} value={settings.threads ?? ''} onChange={ev => set({ threads: num(ev.target.value) })} />
          </div>
          <div className={field}>
            <label htmlFor={ids.batch} className="text-xs font-medium">Batch size <span className="font-normal text-muted-foreground">(empty = default)</span></label>
            <Input id={ids.batch} type="number" inputMode="numeric" min={32} step={32} value={settings.batch ?? ''} onChange={ev => set({ batch: num(ev.target.value) })} />
          </div>
        </div>
      </details>

      <div className="mt-3 text-xs" role="status" aria-live="polite">
        {p ? (
          <>
            <p className={p.fits ? 'text-primary' : 'text-destructive'}>
              Needs about {gb(p.neededMiB)} of GPU memory{e?.gpu ? `; ${gb(e.gpu.freeMiB)} is free` : ''}. {p.fits ? 'It fits.' : 'It does not fit yet.'}
            </p>
            {p.ramMiB > 0 && (
              <p className={e?.ramOk ? 'text-muted-foreground' : 'text-destructive'}>
                Kept in RAM: about {gb(p.ramMiB)}; {gb(e?.ramFreeMiB ?? 0)} is free.{e?.ramOk ? '' : ' Not enough: close other programs first.'}
              </p>
            )}
            {auto.data && auto.data.notes.length > 0 && <p className="text-muted-foreground">{auto.data.notes.join(' ')}</p>}
            <p className="text-muted-foreground">This is an estimate. After a load it is replaced by the real number.</p>
          </>
        ) : <p className="text-muted-foreground">{estimate.isPending ? 'Estimating…' : 'No estimate: GPU memory cannot be read.'}</p>}
        {auto.isError && <ErrorText>{message(auto.error)}</ErrorText>}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => auto.mutate()} disabled={auto.isPending}>{auto.isPending ? 'Working…' : 'Fit automatically'}</Button>
        <Button size="sm" onClick={() => onLoad({ context, settings })} disabled={disabled || (!!p && (!p.fits || !e?.ramOk))}>Load with these settings</Button>
        <Button size="sm" variant="ghost" onClick={() => { setSettings({}); setContext(Math.min(defaultContext, m.maxContext)) }}>Reset</Button>
      </div>
    </div>
  )
}

function ModelRow({ m, loaded, disabled, defaultContext, onLoad, onLoadWith }: { m: Model; loaded: boolean; disabled: boolean; defaultContext: number; onLoad: (allowPartial: boolean, cpu: boolean) => void; onLoadWith: (v: { context: number; settings: RunSettings }) => void }) {
  const plan = m.plan
  const needsRam = !!plan && plan.ramOk === false
  const fits = !plan || (plan.fits && !needsRam)
  const partial = !!plan && !plan.fits && !needsRam && plan.gpuLayers > 0
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const custom = !!m.saved?.settings && Object.keys(m.saved.settings).length > 0
  const badge = !plan ? 'Runs on the CPU' : needsRam ? 'Needs more free RAM' : fits ? 'Fits your GPU' : partial ? 'Runs partly on the CPU' : 'GPU too full right now'
  return (
    <li className={`flex flex-col rounded-2xl border bg-card p-4 transition-[border-color,box-shadow] hover:shadow-sm motion-reduce:transition-none ${loaded ? 'border-primary bg-primary/5' : 'hover:border-primary/40'} ${open ? 'md:col-span-2' : ''}`}>
      <div className="flex items-start gap-3">
        <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${loaded ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-primary'}`}><Cpu className="size-5" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold">{modelTitle(m.name)}</h3>
          <p className="truncate font-mono text-[11px] text-muted-foreground" title={m.name}>{m.name}</p>
        </div>
      </div>
      <ul className="mt-3 flex flex-wrap gap-1.5 text-[11px]" aria-label="Details">
        <li className={`rounded-full px-2 py-0.5 font-medium ${fits ? 'bg-primary/10 text-primary' : partial ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400' : 'bg-destructive/10 text-destructive'}`}>{badge}</li>
        <li className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground tabular-nums">{gb(m.sizeMiB)}</li>
        <li className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground tabular-nums">up to {Math.round(m.maxContext / 1024)}k</li>
        {m.mmproj && <li className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">Sees images</li>}
        {m.verified && <li className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">Checksum checked</li>}
        {custom && <li className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">Your settings</li>}
      </ul>
      <div className="mt-auto flex items-center justify-between gap-2 pt-4">
        <Button size="sm" variant="ghost" className="-ms-2 text-muted-foreground" aria-expanded={open} aria-controls={panelId} aria-label={`Settings for ${m.name}`} onClick={() => setOpen(o => !o)}>Settings</Button>
        {loaded ? (
          <span className="flex items-center gap-1.5 text-xs font-medium text-primary"><span aria-hidden className="size-2 rounded-full bg-primary" />Loaded</span>
        ) : (
          <Button
            size="sm" variant={fits || partial ? 'default' : 'outline'} className="min-w-24"
            disabled={disabled || (!fits && !partial)}
            aria-label={`${partial ? 'Load partly' : plan ? 'Load' : 'Load on CPU'} ${m.name}`}
            onClick={() => onLoad(partial, !plan)}
          >
            {plan ? 'Load' : 'Load on CPU'}
          </Button>
        )}
      </div>
      {open && <div id={panelId} className="mt-3"><RunSettingsPanel m={m} defaultContext={defaultContext} disabled={disabled} onLoad={v => { onLoadWith(v) }} /></div>}
    </li>
  )
}

/** What Home and Models share: the engine, local status, and the actions on them. */
export function useLocalHub() {
  const qc = useQueryClient()
  const [context, setContext] = useState(8192)
  const engine = useQuery({
    queryKey: ['engine', context],
    queryFn: () => apiFetch<Engine>(`/api/engine?context=${context}`),
    refetchInterval: q => (q.state.data?.state.status === 'loading' ? 1500 : 10_000),
    placeholderData: prev => prev,
  })
  const status = useQuery({
    queryKey: ['local-status'],
    queryFn: () => apiFetch<LocalStatus>('/api/local/status'),
    refetchInterval: 15_000,
  })
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['engine'] })
    void qc.invalidateQueries({ queryKey: ['local-status'] })
    void qc.invalidateQueries({ queryKey: ['setup'] })
    void qc.invalidateQueries({ queryKey: ['engine-chip'] })
    void qc.invalidateQueries({ queryKey: ['models'] })
  }
  const post = (path: string, body?: unknown, method = 'POST') => apiFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  const load = useMutation({
    mutationFn: (v: { path: string; allowPartial?: boolean; cpu?: boolean; context?: number; settings?: RunSettings }) => post('/api/engine/load', v),
    onSettled: refresh,
  })
  const unload = useMutation({ mutationFn: () => post('/api/engine/unload'), onSettled: refresh })
  const idle = useMutation({ mutationFn: (minutes: number) => post('/api/engine/idle', { minutes }, 'PUT'), onSettled: refresh, onError: err => toast.error(message(err)) })
  const pref = useMutation({ mutationFn: (p: string) => post('/api/local/route-pref', { pref: p }, 'PUT'), onSettled: refresh, onError: err => toast.error(message(err)) })
  // One choice sets both server settings: where the first answer comes from, and who checks it.
  const answer = useMutation({
    mutationFn: async (m: AnswerMode) => { await post('/api/local/route-pref', { pref: m.pref }, 'PUT'); await post('/api/local/default-mode', { mode: m.hubMode }, 'PUT') },
    onSettled: refresh,
    onError: err => toast.error(message(err)),
  })
  const mode = useMutation({ mutationFn: (m: string) => post('/api/local/default-mode', { mode: m }, 'PUT'), onSettled: refresh, onError: err => toast.error(message(err)) })
  const setReview = useMutation({ mutationFn: (model: string | null) => post('/api/local/review-model', { model }, 'PUT'), onSuccess: refresh, onError: err => toast.error(message(err)) })
  return { context, setContext, engine, status, refresh, post, load, unload, idle, pref, mode, answer, setReview }
}

/** One real question, so you know the model answers before an app depends on it. */
function QuickTest({ modelId }: { modelId?: string }) {
  const test = useMutation({ mutationFn: () => apiFetch<{ ok: boolean; model: string; answer?: string; ms?: number; error?: string }>('/api/setup/test', { method: 'POST', body: JSON.stringify(modelId ? { id: modelId } : {}) }) })
  const r = test.data
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <Button size="sm" variant="outline" onClick={() => test.mutate()} disabled={test.isPending}>
        {test.isPending ? <><Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> Asking…</> : 'Test it'}
      </Button>
      <div role="status" aria-live="polite" className="min-w-0 text-xs">
        {r?.ok && <span className="text-muted-foreground"><span className="font-mono">{r.model}</span> answered in {((r.ms ?? 0) / 1000).toFixed(1)} s: “{r.answer}”</span>}
        {r && !r.ok && <span role="alert" className="text-destructive">{r.error}</span>}
        {test.isError && <span role="alert" className="text-destructive">{message(test.error)}</span>}
      </div>
    </div>
  )
}

/** What would help most right now, from what this PC and the setup actually look like (at most three). */
function Suggestions({ engine, status }: { engine?: Engine; status?: LocalStatus }) {
  const setup = useQuery({ queryKey: ['setup'], queryFn: () => apiFetch<{ models: { installed: unknown[]; recommended: { id: string; label: string; approxMiB: number; recommended: boolean; installed: boolean }[] } }>('/api/setup'), staleTime: 30_000 })
  const items: { key: string; text: ReactNode }[] = []
  const s = engine?.state
  if (s?.status === 'error') items.push({ key: 'err', text: <>The model did not start. <Link to="/models/local" className="underline">Open its settings under Models</Link> and press Fit automatically.</> })
  if (engine?.gpu && s?.status !== 'ready' && s?.status !== 'loading' && engine.gpu.freeMiB < 1536 && engine.gpu.totalMiB > 4096) {
    items.push({ key: 'gpu', text: <>Only {gb(engine.gpu.freeMiB)} of {gb(engine.gpu.totalMiB)} GPU memory is free: another program is using it. Close it, or models will run slowly on the CPU.</> })
  }
  if (status && status.cloudKeys === 0 && status.routePref !== 'local-only') {
    items.push({ key: 'keys', text: <>Nothing backs your model up yet. <Link to="/models/cloud" className="underline">Add a free cloud provider</Link>: it takes about a minute.</> })
  }
  const best = setup.data?.models.recommended.find(m => m.recommended && !m.installed)
  if (best && setup.data!.models.installed.length > 0) {
    items.push({ key: 'model', text: <>Your PC can run <span className="font-medium">{best.label}</span> ({gb(best.approxMiB)}), the largest that fits. <Link to="/models/local" className="underline">Get it under Models</Link>.</> })
  }
  if (items.length === 0) return null
  return (
    <section className="mt-6" aria-label="Suggestions">
      <h2 className="text-sm font-semibold">Suggestions</h2>
      <ul className="mt-2 divide-y rounded-lg border bg-card text-sm">
        {items.slice(0, 3).map(i => <li key={i.key} className="px-4 py-2.5">{i.text}</li>)}
      </ul>
    </section>
  )
}

/** Home: what is running, and where answers come from. */
export function EngineAndSwitch() {
  const hub = useLocalHub()
  const ids = { review: useId() }
  const panel = useRef<HTMLDivElement>(null)
  const { engine, status: statusQ, unload, idle, mode, answer, setReview } = hub
  const data = engine.data
  const review = statusQ.data
  return (
    <>
      {engine.isPending ? (
        <div className="h-28 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" aria-label="Loading engine" />
      ) : !data ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4">
          <ErrorText>Could not read the engine: {message(engine.error)}</ErrorText>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => void engine.refetch()}>Try again</Button>
        </div>
      ) : (
        <>
          <EnginePanel ref={panel} data={data} onUnload={() => { panel.current?.focus(); unload.mutate() }} onIdle={n => idle.mutate(n)} busy={unload.isPending} />
          <QuickTest modelId={data.state.model?.id} />
          <Suggestions engine={data} status={review} />
        </>
      )}

      <Section title="How answers are made" hint="Applies to every app that calls Tandemind: Claude Code, Codex, OpenCode, the Chat page and others.">
        {(() => {
          const shown = answer.isPending ? answer.variables : currentAnswerMode(review?.routePref, review?.defaultMode)
          return (
            <>
              <RoutePicker
                options={ANSWER_MODES.slice(0, 3)} legend="How answers are made" cols="lg:grid-cols-3"
                value={shown?.id ?? ''} onChange={id => { const m = ANSWER_MODES.find(x => x.id === id); if (m) answer.mutate(m) }} pending={answer.isPending}
              />
              {/* The two checking modes are for people who go looking; open when one is in use. */}
              <details className="group mt-2" open={ANSWER_MODES.slice(3).some(m => m.id === shown?.id) || undefined}>
                <summary className="w-fit cursor-pointer rounded-md px-1 py-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Have answers double-checked (slower)</summary>
                <div className="mt-2">
                  <RoutePicker
                    options={ANSWER_MODES.slice(3)} legend="Double-checked answers" cols="lg:grid-cols-2"
                    value={shown?.id ?? ''} onChange={id => { const m = ANSWER_MODES.find(x => x.id === id); if (m) answer.mutate(m) }} pending={answer.isPending}
                  />
                </div>
              </details>
              {review && !shown && <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">Custom mix: {review.routePref}, {review.defaultMode || 'no extra mode'}. Pick one above to replace it.</p>}
              {review && shown?.cloud && review.cloudKeys === 0 && (
                <p className="mt-3 text-xs text-amber-700 dark:text-amber-400" role="status">This mode uses the cloud, but there are no cloud keys yet. <Link to="/models/cloud" className="underline">Add free keys</Link>.</p>
              )}
              {review && shown?.cloud && review.cloudKeys > 0 && (
                <p className="mt-3 text-xs text-muted-foreground" role="status">Cloud: {review.cloudKeys} provider {review.cloudKeys === 1 ? 'key' : 'keys'} active.</p>
              )}
            </>
          )
        })()}
        <details className="mt-6 rounded-lg border bg-card p-4">
          <summary className="cursor-pointer text-sm font-semibold">Advanced</summary>
          <p className="mt-1 max-w-prose text-xs text-muted-foreground">Other ways to combine the two, and the cloud model used to check. An x-hub-mode header on a request still wins. In Private mode none of these can send anything to the cloud.</p>
          <div className="mt-3">
            <RoutePicker
              options={ROUTES.filter(r => ['', 'race', 'escalate'].includes(r.id)).map(r => (r.id === '' ? { ...r, label: 'No extra mode' } : r))}
              value={mode.isPending ? (mode.variables ?? '') : (['', 'race', 'escalate'].includes(review?.defaultMode ?? '') ? (review?.defaultMode ?? '') : '')}
              onChange={m => mode.mutate(m)} pending={mode.isPending}
            />
            <div className="mt-4 grid max-w-md gap-1">
              <label htmlFor={ids.review} className="text-xs font-medium">Cloud model for review and escalation</label>
              <select
                id={ids.review} className={`${selectClass} w-full`}
                value={setReview.isPending ? (setReview.variables ?? '') : (review?.reviewModel ?? '')}
                // Not disabled while saving: a disabled control drops keyboard focus.
                disabled={!review}
                aria-busy={setReview.isPending}
                onChange={e => setReview.mutate(e.target.value || null)}
              >
                <option value="">Automatic{review?.reviewModelEffective ? ` (${review.reviewModelEffective})` : ' (none available)'}</option>
                {review?.reviewModel && !review.reviewCandidates.some(c => c.id === review.reviewModel) && <option value={review.reviewModel}>{review.reviewModel}</option>}
                {review?.reviewCandidates.map(c => <option key={`${c.platform}/${c.id}`} value={c.id}>{c.id} · {c.platform}</option>)}
              </select>
              <p className="text-xs text-muted-foreground">Free keyless providers can be rate-limited; pick one you trust for real work.</p>
            </div>
          </div>
        </details>
      </Section>
    </>
  )
}

/** Models > On this PC: what is on disk, load it with settings, get more, or use another server. */
export default function LocalModels() {
  const hub = useLocalHub()
  const ids = { folder: useId(), url: useId(), key: useId() }
  const [folder, setFolder] = useState('')
  const [url, setUrl] = useState('http://127.0.0.1:8888/v1')
  const [apiKey, setApiKey] = useState('')
  const panel = useRef<HTMLDivElement>(null)
  const { engine, status, refresh, post, load, unload, context } = hub
  const addFolder = useMutation({
    mutationFn: (folders: string[]) => post('/api/engine/folders', { folders }, 'PUT'),
    onSuccess: () => { setFolder(''); refresh() },
  })
  const connect = useMutation({
    mutationFn: () => post('/api/local/connect', { baseUrl: url.trim(), apiKey: apiKey.trim() || undefined }),
    onSuccess: () => { setApiKey(''); toast.success('Connected: its models are ranked first'); refresh() },
  })
  const data = engine.data
  // The built-in engine is not an external server.
  const external = status.data?.endpoints.filter(e => e.baseUrl !== data?.baseUrl) ?? []
  const working = load.isPending || data?.state.status === 'loading'
  const s = data?.state

  return (
    <div>
      <PageHeader title="Models on this PC" description="Load one, change how it runs, or get another." divider={false} />

      {engine.isPending ? (
        <div className="h-28 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" aria-label="Loading models" />
      ) : !data ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4">
          <ErrorText>Could not read the models: {message(engine.error)}</ErrorText>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => void engine.refetch()}>Try again</Button>
        </div>
      ) : (
        <>
          <div ref={panel} tabIndex={-1} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50" role="status">
            <span>
              {s?.status === 'ready' ? <>Loaded: <span className="font-mono">{s.model?.name}</span></> : s?.status === 'loading' ? `Loading ${s.model?.name ?? 'model'}…` : s?.status === 'error' ? <span className="text-destructive">The model did not start.</span> : 'Nothing loaded'}
              {data.gpu && <span className="text-muted-foreground"> · {gb(data.gpu.freeMiB)} GPU memory free of {gb(data.gpu.totalMiB)}</span>}
            </span>
            {(s?.status === 'ready' || s?.status === 'loading') && <Button variant="outline" size="sm" onClick={() => { panel.current?.focus(); unload.mutate() }} disabled={unload.isPending}>{s.status === 'loading' ? 'Cancel' : 'Unload'}</Button>}
          </div>
          {s?.status === 'error' && <ErrorText>{s.error}</ErrorText>}
          {s?.note && s.status !== 'error' && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">{s.note}</p>}
          {!data.engine && (
            <ErrorText>The engine that runs models is not installed yet. <Link to="/" className="underline">Install it from Home</Link> (one click). You can already browse and download models below.</ErrorText>
          )}

          <div className="mt-6"><ScanModels /></div>

          <Section
            title="Installed"
            hint="Press Load. The settings are picked for your PC, and you can change them under Settings."
          >
            {data.models.length === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                No models yet. Get one below, or add the folder where you keep them.
              </p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {data.models.map(m => (
                  <ModelRow
                    key={m.path} m={m}
                    loaded={s?.status === 'ready' && s.model?.path === m.path}
                    disabled={working || !data.engine}
                    defaultContext={context}
                    onLoad={(allowPartial, cpu) => { panel.current?.focus(); load.mutate({ path: m.path, allowPartial, cpu }) }}
                    onLoadWith={v => { panel.current?.focus(); load.mutate({ path: m.path, ...v }) }}
                  />
                ))}
              </ul>
            )}
            {load.isError && <ErrorText>{message(load.error)}</ErrorText>}

            <form
              className="mt-3 flex max-w-2xl flex-wrap items-end gap-2"
              onSubmit={e => { e.preventDefault(); if (folder.trim()) addFolder.mutate([...data.folders, folder.trim()]) }}
            >
              <div className="grid min-w-0 flex-1 basis-64 gap-1">
                <label htmlFor={ids.folder} className="text-xs font-medium">Add a model folder</label>
                <Input id={ids.folder} value={folder} onChange={e => setFolder(e.target.value)} placeholder="D:\models" spellCheck={false} autoComplete="off" />
              </div>
              <Button type="submit" variant="outline" disabled={!folder.trim() || addFolder.isPending}>Add folder</Button>
            </form>
            {addFolder.isError && <ErrorText>{message(addFolder.error)}</ErrorText>}
            {data.folders.length > 0 && <p className="mt-2 break-all text-xs text-muted-foreground">Looking in: <span className="font-mono">{data.folders.join('  ·  ')}</span></p>}
          </Section>

          <ModelBrowserPanel />
        </>
      )}

      <details className="mt-8 rounded-lg border bg-card p-4" open={external.length > 0 || undefined}>
        <summary className="cursor-pointer text-sm font-semibold">Use another model server instead</summary>
        <p className="mt-1 text-xs text-muted-foreground">Unsloth Studio, vLLM or another OpenAI-compatible server on this PC or your network.</p>
        {external.length > 0 && (
          <ul className="mt-3 divide-y">
            {external.map(ep => (
              <li key={ep.baseUrl} className="py-2">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <span aria-hidden className={`size-2 rounded-full ${ep.reachable ? 'bg-primary' : 'bg-destructive'}`} />
                  <code className="break-all font-mono">{ep.baseUrl}</code>
                  <span className="text-xs text-muted-foreground">{ep.reachable ? `Answering · ${ep.live.join(', ') || 'no model loaded'}` : 'Not answering'}</span>
                </p>
                {ep.error && <p className="ps-4 text-xs text-destructive">{ep.error}</p>}
              </li>
            ))}
          </ul>
        )}
        <form
          className="mt-3 grid max-w-2xl gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          onSubmit={e => { e.preventDefault(); if (!connect.isPending) connect.mutate() }}
        >
          <div className="grid gap-1">
            <label htmlFor={ids.url} className="text-xs font-medium">Server URL</label>
            <Input id={ids.url} value={url} onChange={e => setUrl(e.target.value)} inputMode="url" spellCheck={false} autoComplete="off" required />
          </div>
          <div className="grid gap-1">
            <label htmlFor={ids.key} className="text-xs font-medium">API key <span className="font-normal text-muted-foreground">(if it needs one)</span></label>
            <PasswordInput id={ids.key} value={apiKey} onChange={e => setApiKey(e.target.value)} autoComplete="off" spellCheck={false} />
          </div>
          <Button type="submit" variant="outline" disabled={connect.isPending || !url.trim()}>{connect.isPending ? 'Connecting…' : 'Connect'}</Button>
        </form>
        {connect.isError && <ErrorText>{message(connect.error)}</ErrorText>}
      </details>
    </div>
  )
}
