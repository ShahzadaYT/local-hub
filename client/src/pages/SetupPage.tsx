import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Loader2 } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/page-header'
import { ScanModels } from '@/components/scan-models'

// First run: get an engine, get a model, ask it one question. Three steps, one thing
// to press at a time. English literals on purpose (the fork's own page).

interface Download { status: 'downloading' | 'done' | 'error'; bytes?: number; total?: number; bytesPerSec?: number; error?: string }
interface Install { status: 'idle' | 'downloading' | 'verifying' | 'unpacking' | 'testing' | 'done' | 'error'; file?: string; bytes?: number; total?: number; bytesPerSec?: number; variant?: string; error?: string; devices?: string }
interface Recommended { id: string; label: string; note: string; approxMiB: number; fits: boolean; recommended: boolean; installed: boolean; download: Download | null }
interface SetDownload extends Download { file?: string }
interface Featured { id: string; label: string; note: string; approxMiB: number; fits: boolean; installed: boolean }
interface Variant { id: string; label: string; totalBytes: number; fit: 'gpu' | 'partial' | 'no'; files: number; projectorBytes: number }
interface Setup {
  platform: string
  gpu: { name: string; totalMiB: number; freeMiB: number } | null
  engine: { path: string | null; plan: { supported: boolean; reason?: string; variant: string; files: string[] }; install: Install }
  models: { installed: { id: string; name: string; sizeMiB: number; verified: boolean }[]; recommended: Recommended[]; featured: Featured[]; downloads: Record<string, SetDownload> }
}
interface TestResult { ok: boolean; model: string; answer?: string; ms?: number; error?: string }

const gb = (mib: number) => `${(mib / 1024).toFixed(1)} GB`
const mb = (bytes = 0) => `${Math.round(bytes / 1048576).toLocaleString()} MB`
const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
const VARIANT: Record<string, string> = { 'cuda-13.5': 'NVIDIA (CUDA 13)', 'cuda-12.4': 'NVIDIA (CUDA 12)', vulkan: 'any graphics card (Vulkan)', cpu: 'processor only' }

function Bar({ label, bytes, total, speed, onCancel }: { label: string; bytes?: number; total?: number; speed?: number; onCancel?: () => void }) {
  const pct = total ? Math.min(100, Math.round(((bytes ?? 0) / total) * 100)) : undefined
  return (
    <div className="mt-3">
      <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={pct === undefined ? 'working' : `${pct}%`}>
        <div className="h-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${pct ?? 5}%` }} />
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="tabular-nums">{total ? `${mb(bytes)} of ${mb(total)}` : 'Working…'}{speed ? ` · ${mb(speed)}/s` : ''}</span>
        {onCancel && <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </div>
  )
}

function Step({ n, title, state, children }: { n: number; title: string; state: 'done' | 'current' | 'waiting'; children?: ReactNode }) {
  return (
    <li className={`flex gap-4 px-4 py-4 ${state === 'waiting' ? 'opacity-60' : ''}`} aria-current={state === 'current' ? 'step' : undefined}>
      <span aria-hidden className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium ${state === 'done' ? 'border-primary bg-primary text-primary-foreground' : state === 'current' ? 'border-primary text-primary' : 'text-muted-foreground'}`}>
        {state === 'done' ? <Check className="size-3.5" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-semibold">{title}<span className="sr-only">{state === 'done' ? ' (done)' : state === 'waiting' ? ' (not yet)' : ''}</span></h2>
        {children}
      </div>
    </li>
  )
}

const FIT: Record<Variant['fit'], string> = { gpu: 'Fits your graphics card', partial: 'Part on the processor: slower', no: 'Too big for this PC' }
const gbBytes = (b: number) => `${(b / 2 ** 30).toFixed(1)} GB`

/** More models: the big featured one, and a search of Hugging Face. Downloads of a set of files, each checked. */
function ModelBrowser({ data, onChanged }: { data: Setup; onChanged: () => void }) {
  const qc = useQueryClient()
  const [term, setTerm] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [repo, setRepo] = useState('')
  const [vision, setVision] = useState<Record<string, boolean>>({})
  const downloads = data.models.downloads
  const post = (path: string, body: unknown) => apiFetch(path, { method: 'POST', body: JSON.stringify(body) })
  const hits = useQuery({ queryKey: ['hf-search', submitted], enabled: !!submitted, retry: false, queryFn: () => apiFetch<{ hits: { repo: string; downloads: number }[] }>(`/api/setup/search?q=${encodeURIComponent(submitted)}`) })
  const variants = useQuery({ queryKey: ['hf-variants', repo], enabled: !!repo, retry: false, queryFn: () => apiFetch<{ repo: string; variants: Variant[] }>(`/api/setup/variants?repo=${encodeURIComponent(repo)}`) })
  const filesRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (variants.data) filesRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [variants.data])
  const anyBusy = Object.values(downloads).some(x => x.status === 'downloading')
  const start = useMutation({
    mutationFn: (v: { path: string; body: unknown }) => post(v.path, v.body),
    onSettled: () => { onChanged(); void qc.invalidateQueries({ queryKey: ['engine'] }) },
  })
  const cancel = useMutation({ mutationFn: (id: string) => post('/api/setup/variant/cancel', { id }), onSettled: onChanged })
  const submit = (e: FormEvent) => { e.preventDefault(); setRepo(''); setSubmitted(term.trim()) }

  const job = (id: string) => downloads[id]
  const progress = (id: string, label: string) => {
    const d = job(id)
    return d?.status === 'downloading'
      ? <div className="w-full basis-full sm:w-72 sm:basis-auto"><Bar label={`${label} download`} bytes={d.bytes} total={d.total} speed={d.bytesPerSec} onCancel={() => cancel.mutate(id)} /></div>
      : null
  }
  const failed = (id: string) => (job(id)?.status === 'error' ? <p role="alert" className="basis-full text-xs text-destructive">{job(id)!.error}</p> : null)

  return (
    <section className="mt-8" aria-labelledby="more-models">
      <h2 id="more-models" className="text-sm font-semibold">Get more models</h2>
      <p className="mt-0.5 max-w-prose text-xs text-muted-foreground">Every file is checked against the checksum Hugging Face publishes. Models that come in several files are downloaded together.</p>

      {data.models.featured.length > 0 && (
        <ul className="mt-3 divide-y rounded-lg border bg-card">
          {data.models.featured.map(f => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="text-sm">{f.label}<span className="ms-2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">Large</span></p>
                <p className="text-xs text-muted-foreground">{gbBytes(f.approxMiB * 1048576)} · {f.note}</p>
              </div>
              {progress(`feat|${f.id}`, f.label) ?? (f.installed
                ? <span className="text-xs font-medium text-primary">On this PC</span>
                : <Button size="sm" variant="outline" disabled={!f.fits || anyBusy} aria-label={`Download ${f.label}`} onClick={() => start.mutate({ path: '/api/setup/featured/download', body: { id: f.id } })}>{f.fits ? 'Download' : 'Needs more memory'}</Button>)}
              {failed(`feat|${f.id}`)}
            </li>
          ))}
        </ul>
      )}

      <form className="mt-4 flex max-w-2xl flex-wrap items-end gap-2" onSubmit={submit}>
        <div className="grid min-w-0 flex-1 basis-64 gap-1">
          <label htmlFor="hf-term" className="text-xs font-medium">Find a model on Hugging Face</label>
          <Input id="hf-term" value={term} onChange={e => setTerm(e.target.value)} placeholder="qwen, or paste a link" spellCheck={false} autoComplete="off" />
        </div>
        <Button type="submit" variant="outline" disabled={!term.trim() || hits.isFetching}>{hits.isFetching ? 'Searching…' : 'Search'}</Button>
      </form>
      {hits.isError && <Err>{message(hits.error)}</Err>}
      {hits.data && (hits.data.hits.length === 0
        ? <p className="mt-3 text-xs text-muted-foreground">No GGUF models found for “{submitted}”.</p>
        : (
          <ul className="mt-3 divide-y rounded-lg border bg-card" aria-label="Search results">
            {hits.data.hits.map(h => (
              <li key={h.repo} className="flex items-center justify-between gap-3 px-4 py-2">
                <span className="min-w-0 break-all font-mono text-sm">{h.repo}</span>
                <Button size="sm" variant={repo === h.repo ? 'default' : 'outline'} aria-pressed={repo === h.repo} aria-label={`Show files of ${h.repo}`} onClick={() => setRepo(repo === h.repo ? '' : h.repo)}>Files</Button>
              </li>
            ))}
          </ul>
        ))}

      {repo && (
        <div ref={filesRef} className="mt-3 scroll-mt-4" aria-live="polite">
          {variants.isPending ? <p className="text-xs text-muted-foreground">Reading {repo}…</p>
            : variants.isError ? <Err>{message(variants.error)}</Err>
            : variants.data.variants.length === 0 ? <p className="text-xs text-muted-foreground">No downloadable chat model files in this repo.</p>
            : (
              <ul className="divide-y rounded-lg border bg-card" aria-label={`Files in ${repo}`}>
                {variants.data.variants.map(v => {
                  const id = `${repo}|${v.id}`
                  return (
                    <li key={v.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
                      <div className="min-w-0 flex-1 basis-60">
                        <p className="break-all font-mono text-sm">{v.label}</p>
                        <p className="text-xs text-muted-foreground">{gbBytes(v.totalBytes)}{v.files > 1 ? ` · ${v.files} files` : ''} · {FIT[v.fit]}</p>
                        {v.projectorBytes > 0 && (
                          <label className="mt-1 flex items-center gap-2 text-xs">
                            <input type="checkbox" className="accent-[var(--primary)]" checked={!!vision[v.id]} onChange={e => setVision(s => ({ ...s, [v.id]: e.target.checked }))} />
                            Also download vision support (+{gbBytes(v.projectorBytes)})
                          </label>
                        )}
                      </div>
                      {progress(id, v.label) ?? (job(id)?.status === 'done'
                        ? <span className="text-xs font-medium text-primary">On this PC</span>
                        : <Button size="sm" disabled={v.fit === 'no' || anyBusy} aria-label={`Download ${v.label}`} onClick={() => start.mutate({ path: '/api/setup/variant/download', body: { repo, variantId: v.id, vision: !!vision[v.id] } })}>Download</Button>)}
                      {failed(id)}
                    </li>
                  )
                })}
              </ul>
            )}
        </div>
      )}
      {start.isError && <Err>{message(start.error)}</Err>}
    </section>
  )
}

const Err = ({ children }: { children: ReactNode }) => <p role="alert" className="mt-2 whitespace-pre-wrap break-words text-xs text-destructive">{children}</p>

/** The model browser on its own (Models page): reads the setup state itself. */
export function ModelBrowserPanel() {
  const qc = useQueryClient()
  const data = useQuery({
    queryKey: ['setup'],
    queryFn: () => apiFetch<Setup>('/api/setup'),
    refetchInterval: q => (q.state.data && Object.values(q.state.data.models.downloads).some(x => x.status === 'downloading') ? 1000 : 10_000),
  })
  if (!data.data) return null
  return <ModelBrowser data={data.data} onChanged={() => { void qc.invalidateQueries({ queryKey: ['setup'] }); void qc.invalidateQueries({ queryKey: ['engine'] }) }} />
}

export default function SetupPage() {
  const qc = useQueryClient()
  const list = useRef<HTMLOListElement>(null)
  const data = useQuery({
    queryKey: ['setup'],
    queryFn: () => apiFetch<Setup>('/api/setup'),
    refetchInterval: q => {
      const d = q.state.data
      const busy = d && (['downloading', 'verifying', 'unpacking', 'testing'].includes(d.engine.install.status) || d.models.recommended.some(m => m.download?.status === 'downloading') || Object.values(d.models.downloads).some(x => x.status === 'downloading'))
      return busy ? 1000 : 10_000
    },
  })
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['setup'] }); void qc.invalidateQueries({ queryKey: ['engine'] }); void qc.invalidateQueries({ queryKey: ['engine-chip'] }) }
  const post = (path: string, body?: unknown) => apiFetch(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })
  // The pressed button is replaced by progress: keep keyboard focus on the list.
  const keepFocus = () => list.current?.focus()
  const install = useMutation({ mutationFn: () => post('/api/setup/engine/install'), onSettled: refresh })
  const cancelInstall = useMutation({ mutationFn: () => post('/api/setup/engine/cancel'), onSettled: refresh })
  const download = useMutation({ mutationFn: (id: string) => post('/api/setup/model/download', { id }), onSettled: refresh })
  const cancelDownload = useMutation({ mutationFn: (id: string) => post('/api/setup/model/cancel', { id }), onSettled: refresh })
  const test = useMutation({ mutationFn: () => apiFetch<TestResult>('/api/setup/test', { method: 'POST', body: '{}' }), onSettled: refresh })

  const d = data.data
  if (data.isPending) return <div className="h-40 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" aria-label="Loading setup" />
  if (!d) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4">
        <Err>Could not read the setup state: {message(data.error)}</Err>
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void data.refetch()}>Try again</Button>
      </div>
    )
  }

  const inst = d.engine.install
  const installing = ['downloading', 'verifying', 'unpacking', 'testing'].includes(inst.status)
  const engineReady = !!d.engine.path
  const haveModel = d.models.installed.length > 0
  const downloading = d.models.recommended.find(m => m.download?.status === 'downloading')
  const tested = test.data?.ok === true
  const current = !engineReady ? 1 : !haveModel ? 2 : !tested ? 3 : 4
  const stateOf = (n: number): 'done' | 'current' | 'waiting' => (n < current ? 'done' : n === current ? 'current' : 'waiting')
  const pick = d.models.recommended.find(m => m.recommended)

  return (
    <div>
      <PageHeader title="Set up" description="Three steps to your first answer from a model on this PC." divider={false} />
      <p className="sr-only" role="status" aria-live="polite">{installing ? 'Installing the engine' : downloading ? `Downloading ${downloading.label}` : ''}</p>

      {!haveModel && <div className="mb-4"><ScanModels /></div>}

      <ol ref={list} tabIndex={-1} className="divide-y rounded-lg border bg-card outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <Step n={1} title="Install the engine" state={stateOf(1)}>
          {engineReady ? (
            <p className="mt-1 break-all text-xs text-muted-foreground">Ready: <span className="font-mono">{d.engine.path}</span></p>
          ) : !d.engine.plan.supported ? (
            <Err>{d.engine.plan.reason}</Err>
          ) : installing ? (
            <>
              <p className="mt-1 text-xs text-muted-foreground">{{ downloading: 'Downloading', verifying: 'Checking the download', unpacking: 'Unpacking', testing: 'Testing' }[inst.status as 'downloading']}{inst.file ? ` ${inst.file}` : ''}</p>
              <Bar label="Engine download" bytes={inst.bytes} total={inst.total} speed={inst.bytesPerSec} onCancel={() => { keepFocus(); cancelInstall.mutate() }} />
            </>
          ) : (
            <>
              <p className="mt-1 max-w-prose text-xs text-muted-foreground">
                The engine runs models. For your PC the right build is <strong>{VARIANT[d.engine.plan.variant] ?? d.engine.plan.variant}</strong>
                {d.gpu ? ` (${d.gpu.name})` : ''}. It is downloaded from the llama.cpp project and checked against its published checksum.
              </p>
              <Button className="mt-3" onClick={() => { keepFocus(); install.mutate() }} disabled={install.isPending}>Install engine</Button>
            </>
          )}
          {inst.status === 'error' && !engineReady && <Err>{inst.error}</Err>}
          {install.isError && <Err>{message(install.error)}</Err>}
        </Step>

        <Step n={2} title="Get a model" state={stateOf(2)}>
          {haveModel ? (
            <p className="mt-1 text-xs text-muted-foreground">{d.models.installed.length === 1 ? '1 model' : `${d.models.installed.length} models`} on this PC: <span className="font-mono">{d.models.installed.slice(0, 3).map(m => m.name).join(', ')}</span></p>
          ) : (
            <p className="mt-1 max-w-prose text-xs text-muted-foreground">
              Pick one to download. {pick ? `${pick.label} is the largest that fits your card.` : 'None of these fit this PC well; the smallest will still run, slowly.'}
            </p>
          )}
          {(!haveModel || downloading) && (
            <ul className="mt-3 divide-y rounded-md border">
              {d.models.recommended.map(m => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="text-sm">{m.label}{m.recommended && <span className="ms-2 rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary">Suggested</span>}</p>
                    <p className="text-xs text-muted-foreground">{gb(m.approxMiB)} · {m.note}{m.fits ? '' : ' Too big for this PC.'}</p>
                  </div>
                  {m.download?.status === 'downloading' ? (
                    <div className="w-full basis-full sm:w-64 sm:basis-auto">
                      <Bar label={`${m.label} download`} bytes={m.download.bytes} total={m.download.total} speed={m.download.bytesPerSec} onCancel={() => { keepFocus(); cancelDownload.mutate(m.id) }} />
                    </div>
                  ) : m.installed ? (
                    <span className="text-xs font-medium text-primary">On this PC</span>
                  ) : (
                    <Button size="sm" variant={m.recommended && !downloading ? 'default' : 'outline'} disabled={!m.fits || !!downloading || download.isPending} aria-label={`Download ${m.label}`} onClick={() => { keepFocus(); download.mutate(m.id) }}>Download</Button>
                  )}
                  {m.download?.status === 'error' && <p role="alert" className="basis-full text-xs text-destructive">{m.download.error}</p>}
                </li>
              ))}
            </ul>
          )}
          {download.isError && <Err>{message(download.error)}</Err>}
        </Step>

        <Step n={3} title="Ask it something" state={stateOf(3)}>
          {tested && test.data ? (
            <figure className="mt-2">
              <blockquote className="rounded-md border-s-2 border-primary bg-muted/40 px-3 py-2 text-sm">{test.data.answer}</blockquote>
              <figcaption className="mt-1 text-xs text-muted-foreground"><span className="font-mono">{test.data.model}</span> answered in {((test.data.ms ?? 0) / 1000).toFixed(1)} s</figcaption>
            </figure>
          ) : (
            <>
              <p className="mt-1 max-w-prose text-xs text-muted-foreground">Loads the model and sends one real question, so you know it works before you rely on it.</p>
              <Button className="mt-3" disabled={current < 3 || test.isPending} onClick={() => { keepFocus(); test.mutate() }}>
                {test.isPending ? <><Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> Loading and asking…</> : 'Test it'}
              </Button>
              {test.data && !test.data.ok && <Err>{test.data.error}</Err>}
              {test.isError && <Err>{message(test.error)}</Err>}
            </>
          )}
        </Step>
      </ol>

      {engineReady && <ModelBrowser data={d} onChanged={refresh} />}

      {tested && (
        <section className="mt-6 rounded-lg border border-primary/60 bg-card p-4" aria-label="Next steps">
          <h2 className="text-sm font-semibold">It works. What next?</h2>
          <ul className="mt-2 grid gap-1 text-sm">
            <li><Link className="text-primary underline-offset-4 hover:underline focus-visible:underline" to="/playground">Chat with it in the Playground</Link></li>
            <li><Link className="text-primary underline-offset-4 hover:underline focus-visible:underline" to="/keys">Add free cloud keys so cloud models can back it up</Link></li>
            <li><Link className="text-primary underline-offset-4 hover:underline focus-visible:underline" to="/agents">Connect a coding agent</Link></li>
          </ul>
        </section>
      )}
    </div>
  )
}
