import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Cloud, Cpu, Loader2, Lock, ShieldCheck, Sparkles, Zap, type LucideIcon } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { ANSWER_MODES, currentAnswerMode, type AnswerModeId } from '@/lib/answer-modes'

// What a person sees before their first message, in Chat and in Agent: whether there is
// anything to answer them (with a one-click fix if not), and the one choice worth making.

interface Status { cloudKeys?: number; routePref?: string; defaultMode?: string }
interface Setup { models?: { installed?: unknown[] } }

function useReadiness() {
  const status = useQuery({ queryKey: ['local-status'], queryFn: () => apiFetch<Status>('/api/local/status') })
  const setup = useQuery({ queryKey: ['setup'], queryFn: () => apiFetch<Setup>('/api/setup') })
  const installed = setup.data?.models?.installed
  const known = typeof status.data?.cloudKeys === 'number' && Array.isArray(installed)
  return { status: status.data, nothing: known && status.data!.cloudKeys === 0 && installed!.length === 0, known }
}

/** Shown only when there is no model at all: the two ways to get one, each one click. */
export function GetAModel() {
  const qc = useQueryClient()
  const { nothing } = useReadiness()
  const free = useMutation({
    mutationFn: () => apiFetch('/api/local/free-cloud', { method: 'POST' }),
    onSuccess: () => { void qc.invalidateQueries(); toast.success('Free cloud models are ready') },
  })
  if (!nothing) return null
  return (
    <section aria-label="Get a model" className="w-full rounded-2xl border border-primary/30 bg-primary/5 p-5 text-center">
      <h3 className="text-sm font-semibold">First, give me a model to think with</h3>
      <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground text-pretty">Free cloud models work in about five seconds, with no account. They can log what you send. A model on your PC is private but is a download first.</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Button size="sm" disabled={free.isPending} onClick={() => free.mutate()}>
          {free.isPending ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <Cloud className="size-4" aria-hidden />}
          Use free cloud models
        </Button>
        <Link to="/models/local" className={buttonVariants({ variant: 'outline', size: 'sm' })}><Cpu className="size-4" aria-hidden />Use a model on this PC</Link>
      </div>
    </section>
  )
}

const CHOICES: { id: AnswerModeId; icon: LucideIcon; short: string }[] = [
  { id: 'local-first', icon: Sparkles, short: 'Your PC answers, the cloud helps if it can’t.' },
  { id: 'private', icon: Lock, short: 'Nothing leaves your PC.' },
  { id: 'cloud-first', icon: Zap, short: 'Free cloud models answer first.' },
  { id: 'local-checked', icon: ShieldCheck, short: 'A cloud model checks each answer. Slower.' },
]

/** "How should I answer?" The same setting as Home, in four plain choices. */
export function AnswerChoice({ onPicked }: { onPicked?: () => void }) {
  const qc = useQueryClient()
  const { status, nothing, known } = useReadiness()
  const pick = useMutation({
    mutationFn: async (id: AnswerModeId) => {
      const m = ANSWER_MODES.find(x => x.id === id)!
      const put = (path: string, body: unknown) => apiFetch(path, { method: 'PUT', body: JSON.stringify(body) })
      await put('/api/local/route-pref', { pref: m.pref })
      await put('/api/local/default-mode', { mode: m.hubMode })
    },
    onSuccess: () => { onPicked?.(); return qc.invalidateQueries({ queryKey: ['local-status'] }) },
  })
  if (!known || nothing) return null
  const current = pick.isPending ? pick.variables : currentAnswerMode(status?.routePref, status?.defaultMode)?.id
  return (
    <fieldset className="w-full" aria-busy={pick.isPending}>
      <legend className="mb-2 w-full text-center text-xs font-medium text-muted-foreground">How should I answer?</legend>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {CHOICES.map(c => (
          <label key={c.id} className="flex cursor-pointer flex-col gap-2 rounded-xl border bg-card p-3 text-start transition-colors hover:border-primary/40 has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-2 has-focus-visible:ring-ring motion-reduce:transition-none">
            <input type="radio" name="answer-choice" className="sr-only" checked={current === c.id} onChange={() => pick.mutate(c.id)} />
            <span className="flex items-center gap-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><c.icon className="size-4" aria-hidden /></span>
              <span className="text-xs font-medium">{ANSWER_MODES.find(m => m.id === c.id)!.label}</span>
            </span>
            <span className="text-[11px] leading-snug text-muted-foreground">{c.short}</span>
          </label>
        ))}
      </div>
      <p className="mt-2 text-center text-[11px] text-muted-foreground">This is one setting for the whole app: it also applies to Cursor, Claude Code and any other app connected to Tandemind.</p>
    </fieldset>
  )
}

function Subtitle() {
  const { nothing, known } = useReadiness()
  if (!known || nothing) return null
  return <p className="mt-1.5 text-sm text-muted-foreground">Just type below. It works as it is, there is nothing to set up.</p>
}

const PROMPTS = [
  'Explain something to me simply',
  'Help me write an email',
  'Give me five ideas for ',
  'Improve this text: ',
]

export function ChatStart({ onPrompt, onPicked }: { onPrompt: (text: string) => void; onPicked: () => void }) {
  return (
    <div className="flex min-h-full items-center justify-center py-6">
      <div className="flex w-full max-w-3xl flex-col items-center gap-7">
        <div className="text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary"><Sparkles className="size-6" aria-hidden /></span>
          <h2 className="mt-4 text-2xl font-semibold tracking-tight text-balance">What can I help with?</h2>
          <Subtitle />
        </div>
        <GetAModel />
        <AnswerChoice onPicked={onPicked} />
        <ul className="flex flex-wrap justify-center gap-2" aria-label="Ideas to start from">
          {PROMPTS.map(p => (
            <li key={p}>
              <button type="button" onClick={() => onPrompt(p)} className="min-h-8 rounded-full border bg-card px-3.5 text-xs transition-[background-color,transform] hover:bg-muted/60 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none">
                {p.replace(/(:| for) $/, '').trim()}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
