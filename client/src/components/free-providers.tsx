import { useEffect, useId, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'

// Models > Cloud keys: free cloud providers you can add with one key. The list ships with
// the app; "Update list" downloads a newer one only when pressed.

interface Provider {
  slug: string; name: string; website: string; keyUrl: string; baseUrl: string
  free: 'free' | 'trial'; signup: 'none' | 'account' | 'card' | 'phone'
  rateLimit: string; dailyLimit: string; verified: boolean
  models: { id: string; name: string }[]; added: boolean
}
interface Listing { source: 'bundled' | 'downloaded'; generatedAt: string; providers: Provider[] }
interface Added { keyId: number; models: number; verified: boolean; message: string }

const SIGNUP = { none: 'No sign-up wall', account: 'Account needed', card: 'Card needed', phone: 'Phone needed' } as const
const PAGE = 8
const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

function ProviderRow({ p, onAdded }: { p: Provider; onAdded: () => void }) {
  const keyId = useId()
  const [open, setOpen] = useState(false)
  const [key, setKey] = useState('')
  const add = useMutation({
    mutationFn: (force: boolean) => apiFetch<Added>('/api/free-providers/add', { method: 'POST', body: JSON.stringify({ slug: p.slug, apiKey: key.trim(), ...(force ? { force: true } : {}) }) }),
    meta: { silenceToast: true },
    onSuccess: () => { setKey(''); onAdded() },
  })
  const done = add.data
  const unconfirmed = add.isError && (add.error as Error & { status?: number }).status === 409
  const result = useRef<HTMLParagraphElement>(null)
  // The form disappears when the provider is added: keep keyboard focus on the answer.
  useEffect(() => { if (done) result.current?.focus() }, [done])
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <p className="text-sm">{p.name}
            <span className="ms-2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{p.free === 'free' ? 'Free' : 'Trial credits'}</span>
            <span className={`ms-1 rounded px-1.5 py-0.5 text-xs ${p.signup === 'card' || p.signup === 'phone' ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400' : 'bg-muted text-muted-foreground'}`}>{SIGNUP[p.signup]}</span>
          </p>
          <p className="line-clamp-2 text-xs text-muted-foreground" title={[p.rateLimit, p.dailyLimit].filter(Boolean).join(' · ')}>{p.models.length} {p.models.length === 1 ? 'model' : 'models'}{p.rateLimit ? ` · ${p.rateLimit}` : ''}{p.dailyLimit ? ` · ${p.dailyLimit}` : ''}</p>
        </div>
        {p.added || done ? (
          <span className="text-xs font-medium text-primary">Added</span>
        ) : (
          <div className="flex items-center gap-2">
            {p.keyUrl && (
              <a href={p.keyUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                Get a key<ExternalLink aria-hidden className="size-3" /><span className="sr-only"> (opens the provider's site)</span>
              </a>
            )}
            <Button size="sm" variant={open ? 'default' : 'outline'} aria-expanded={open} aria-label={`Add ${p.name}`} onClick={() => setOpen(o => !o)}>Add</Button>
          </div>
        )}
      </div>
      {open && !p.added && !done && (
        <form className="mt-3 flex max-w-xl flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); if (key.trim().length >= 8 && !add.isPending) add.mutate(false) }}>
          <div className="grid min-w-0 flex-1 basis-56 gap-1">
            <label htmlFor={keyId} className="text-xs font-medium">API key for {p.name}</label>
            <p className="text-xs text-muted-foreground">Sent to <span className="font-mono">{new URL(p.baseUrl).host}</span></p>
            <PasswordInput id={keyId} value={key} onChange={e => setKey(e.target.value)} autoComplete="off" spellCheck={false} />
          </div>
          <Button type="submit" disabled={key.trim().length < 8 || add.isPending}>{add.isPending ? 'Testing the key…' : 'Add provider'}</Button>
          {add.isError && (
            <div className="basis-full">
              <p role="alert" className="text-xs text-destructive">{message(add.error)}</p>
              {unconfirmed && <Button type="button" size="sm" variant="outline" className="mt-2" disabled={add.isPending} onClick={() => add.mutate(true)}>Add anyway</Button>}
            </div>
          )}
        </form>
      )}
      {done && <p ref={result} tabIndex={-1} role="status" className={`mt-2 text-xs outline-none ${done.verified ? 'text-primary' : 'text-amber-700 dark:text-amber-400'}`}>{done.message} {done.models} {done.models === 1 ? 'model' : 'models'} added behind your local model.</p>}
    </li>
  )
}

function TryFreeCloud() {
  const qc = useQueryClient()
  const add = useMutation({
    mutationFn: () => apiFetch<{ models: string[] }>('/api/local/free-cloud', { method: 'POST' }),
    meta: { silenceToast: true },
    onSuccess: () => { void qc.invalidateQueries() },
  })
  return (
    <div className="mb-8 rounded-md border bg-card p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Try free cloud models, no key needed</h2>
          <p className="mt-0.5 max-w-prose text-xs text-muted-foreground">Adds free models from Kilo and OVHcloud, with no account. They are sometimes busy, and these services can log what you send, so keep private things on your PC.</p>
        </div>
        <Button size="sm" onClick={() => add.mutate()} disabled={add.isPending}>{add.isPending ? 'Adding…' : add.data ? 'Refresh the list' : 'Add them'}</Button>
      </div>
      <div aria-live="polite">
        {add.data && <p className="mt-2 text-xs text-muted-foreground">Added {add.data.models.length} models. Open Chat and pick Cloud under Routing, or choose one by name.</p>}
        {add.isError && <p role="alert" className="mt-2 text-xs text-destructive">{add.error.message}</p>}
      </div>
    </div>
  )
}

export function FreeProviders() {
  const qc = useQueryClient()
  const searchId = useId()
  const [term, setTerm] = useState('')
  const [noCard, setNoCard] = useState(true)
  const [freeOnly, setFreeOnly] = useState(false)
  const [shown, setShown] = useState(PAGE)
  const list = useQuery({ queryKey: ['free-providers'], queryFn: () => apiFetch<Listing>('/api/free-providers') })
  const update = useMutation({
    mutationFn: () => apiFetch<{ count: number; added: string[]; removed: string[]; generatedAt: string; heldBack?: string[] }>('/api/free-providers/update', { method: 'POST' }),
    meta: { silenceToast: true },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['free-providers'] }) },
  })
  const refresh = () => { void qc.invalidateQueries() }

  const all = list.data?.providers ?? []
  const q = term.trim().toLowerCase()
  const rows = all.filter(p =>
    (!noCard || p.signup === 'none' || p.signup === 'account')
    && (!freeOnly || p.free === 'free')
    && (!q || p.name.toLowerCase().includes(q) || p.models.some(m => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))))
  const u = update.data

  return (
    <>
    <TryFreeCloud />
    <section className="mb-8" aria-labelledby="free-providers-title">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="free-providers-title" className="text-sm font-semibold">Add a free provider</h2>
          <p className="mt-0.5 max-w-prose text-xs text-muted-foreground">Pick one, get a key on its site, paste it here. The key is tested first, and your local model keeps answering first.</p>
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          {list.data && <span>{list.data.source === 'bundled' ? 'List that came with the app' : 'Downloaded list'}{list.data.generatedAt ? `, ${list.data.generatedAt.slice(0, 10)}` : ''}</span>}
          <Button size="sm" variant="outline" onClick={() => update.mutate()} disabled={update.isPending}>{update.isPending ? 'Updating…' : 'Update list'}</Button>
        </div>
      </div>
      <div role="status" aria-live="polite" className="text-xs">
        {u && <p className="mb-2 text-muted-foreground">List updated: {u.count} providers{u.added.length ? `, ${u.added.length} new (${u.added.slice(0, 3).join(', ')}${u.added.length > 3 ? '…' : ''})` : ', nothing new'}{u.removed.length ? `, ${u.removed.length} gone` : ''}.{u.heldBack?.length ? ` Kept the shipped address for ${u.heldBack.join(', ')}.` : ''}</p>}
        {update.isError && <p role="alert" className="mb-2 text-destructive">{message(update.error)}</p>}
      </div>

      <div className="mb-3 flex flex-wrap items-end gap-x-5 gap-y-2">
        <div className="grid min-w-0 flex-1 basis-56 gap-1">
          <label htmlFor={searchId} className="text-xs font-medium">Search providers or models</label>
          <Input id={searchId} value={term} onChange={e => { setTerm(e.target.value); setShown(PAGE) }} placeholder="groq, qwen, deepseek…" spellCheck={false} autoComplete="off" />
        </div>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" className="accent-[var(--primary)]" checked={noCard} onChange={e => { setNoCard(e.target.checked); setShown(PAGE) }} />No card or phone needed</label>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" className="accent-[var(--primary)]" checked={freeOnly} onChange={e => { setFreeOnly(e.target.checked); setShown(PAGE) }} />Free, not trial credits</label>
      </div>

      {list.isPending ? <div className="h-24 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" aria-label="Loading providers" />
        : list.isError ? <p role="alert" className="text-xs text-destructive">{message(list.error)}</p>
        : rows.length === 0 ? <p className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">No provider matches. Try a different search, or untick a filter.</p>
        : (
          <>
            <ul className="divide-y rounded-lg border bg-card" aria-label="Free providers">
              {rows.slice(0, shown).map(p => <ProviderRow key={p.slug} p={p} onAdded={refresh} />)}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">Showing {Math.min(shown, rows.length)} of {rows.length}.{rows.length > shown && <> <Button size="xs" variant="ghost" onClick={() => setShown(s => s + 20)}>Show more</Button></>}</p>
          </>
        )}
    </section>
    </>
  )
}
