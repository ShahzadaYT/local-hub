import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUp, Check, FolderOpen, Square, X } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ChooseFolderButton } from '@/components/choose-folder-button'
import { toast } from '@/lib/toast'
import { shortModel } from '@/lib/history'
import { listSkills } from '@/lib/skills'
import { createConversation, updateConversation, type ChatMessage } from '@/lib/playground-conversations'
import {
  FOLDER_KEY, STATUS_LABEL, approveAgentStep, commandWarnings, describeStep, getAgentRun, isActive, runModel, runToMarkdown,
  startAgentRun, stopAgentRun, type AgentRun, type AgentStep,
} from '@/lib/agent'

// The agent lives inside Chat: pick a working folder, say what to do, watch the
// step log, approve each write or command, press Stop at any time. Writes and
// commands ALWAYS wait here; there is no auto-approve control, deliberately.
// The run goes through the hub's own endpoint with the model and answer mode
// chosen in the settings rail.

const TONE: Record<AgentRun['status'], string> = {
  running: 'bg-primary/15 text-primary',
  waiting: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  done: 'bg-muted text-foreground',
  stopped: 'bg-muted text-muted-foreground',
  limit: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  error: 'bg-destructive/15 text-destructive',
}

function ApprovalCard({ step, onAnswer, busy }: { step: AgentStep; onAnswer: (ok: boolean) => void; busy: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.focus() }, [step.id])
  const a = step.args ?? {}
  const isCmd = step.tool === 'run_command'
  const isExt = !!step.tool?.startsWith('ext_')
  const isWeb = step.tool === 'web_search' || step.tool === 'fetch_url'
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-label="Approval needed"
      className="rounded-md border border-amber-500/50 bg-amber-500/5 p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <p className="text-sm font-medium">{isExt ? `Call extension tool ${step.tool!.slice(4)}?` : isWeb ? (step.tool === 'web_search' ? 'Search the web for this?' : 'Open this web page?') : isCmd ? 'Run this command?' : `Write ${String(a.path ?? '?')}?`}</p>
      <pre className="mt-2 max-h-48 overflow-auto rounded bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-all">
        {isExt ? JSON.stringify(a, null, 2) : isWeb ? String(a.query ?? a.url ?? '') : isCmd ? String(a.command ?? '') : String(a.content ?? '')}
      </pre>
      {isExt && <p className="mt-2 text-xs text-muted-foreground">This tool comes from an extension you added. It can do whatever that program does.</p>}
      {isWeb && <p className="mt-2 text-xs text-muted-foreground">The agent has already read things on this PC, so check that nothing private is in this before it goes online.</p>}
      {isCmd && commandWarnings(String(a.command ?? '')).map(w => <p key={w} className="mt-2 text-xs font-medium text-destructive">{w}</p>)}
      {isCmd && <p className="mt-2 text-xs text-muted-foreground">Runs with the working folder as its start folder. A command can still reach other places on this PC, so read it before you approve.</p>}
      <div className="mt-3 flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => onAnswer(true)}><Check className="size-4" />Approve</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onAnswer(false)}><X className="size-4" />Refuse</Button>
      </div>
    </div>
  )
}

function StepRow({ step }: { step: AgentStep }) {
  if (step.kind === 'tool') {
    const tone = step.status === 'failed' || step.status === 'denied' ? 'text-destructive' : 'text-muted-foreground'
    return (
      <li className="border-l-2 border-border ps-3">
        <p className="font-mono text-xs break-all">{describeStep(step)}</p>
        {step.status === 'denied' && <p className="text-xs text-destructive">Refused</p>}
        {step.result && step.status !== 'denied' && (
          <details className="mt-1">
            <summary className={`cursor-pointer text-xs ${tone}`}>{step.status === 'failed' ? 'Failed' : 'Result'}</summary>
            <pre className="mt-1 max-h-40 overflow-auto rounded bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-all">{step.result}</pre>
          </details>
        )}
      </li>
    )
  }
  if (step.kind === 'error') return <li className="text-sm text-muted-foreground italic">{step.text}</li>
  return (
    <li className={step.kind === 'final' ? 'rounded-md border bg-card p-3 text-sm whitespace-pre-wrap' : 'text-sm text-muted-foreground whitespace-pre-wrap'}>
      {step.text}
      {step.model && <span className="mt-1 block font-mono text-[11px] text-muted-foreground" title={step.model}>{shortModel(step.model)}</span>}
    </li>
  )
}

export function AgentPanel({ model, mode, onSaved, attach, onBack, backLabel = 'Back to recipes', initialRuns = [], onThread }: {
  /** A saved conversation to reopen, oldest run first. */
  initialRuns?: AgentRun[]
  /** Told the conversation's id when one starts, and null when the person presses New task. */
  onThread?: (root: string | null) => void
  model: string
  mode: string
  onSaved: () => void
  /** Show a run that was already started elsewhere. With a title it is filed in History under it; without one the server files it (scheduled runs). */
  attach?: { runId: string; title?: string }
  onBack?: () => void
  backLabel?: string
}) {
  const [folder, setFolder] = useState(() => localStorage.getItem(FOLDER_KEY) ?? '')
  const [task, setTask] = useState('')
  const [allowWeb, setAllowWeb] = useState(() => initialRuns.at(-1)?.allowWeb ?? true)
  const [maxSteps, setMaxSteps] = useState(12)
  // Skills for this run: null = the globally enabled ones, else the chosen ids.
  const [pickedSkills, setPickedSkills] = useState<string[] | null>(null)
  const { data: skillList } = useQuery({ queryKey: ['skills'], queryFn: listSkills })
  const skills = Array.isArray(skillList) ? skillList : []
  const chosen = pickedSkills ?? skills.filter(s => s.enabled).map(s => s.id)
  const [runId, setRunId] = useState<string | null>(attach?.runId ?? initialRuns.at(-1)?.id ?? null)
  const [starting, setStarting] = useState(false)
  const [answering, setAnswering] = useState(false)
  const [error, setError] = useState('')
  // A reopened run that already finished is already in History.
  const savedFor = useRef<string | null>(initialRuns.length && !isActive(initialRuns.at(-1)!.status) ? initialRuns.at(-1)!.id : null)
  const qc = useQueryClient()
  // Earlier messages of this conversation, each a finished run; the live one is `run`.
  const [turns, setTurns] = useState<AgentRun[]>(() => initialRuns.slice(0, -1))
  const [reply, setReply] = useState('')
  // One History entry per conversation: created by the first run, updated by each follow-up.
  const [history] = useState(() => {
    const root = initialRuns[0]?.root
    const known = root ? Number(localStorage.getItem(`agent.history.${root}`)) : 0
    const messages: ChatMessage[] = initialRuns.filter(r => !isActive(r.status)).flatMap(r => [
      { role: 'user' as const, content: r.task },
      { role: 'assistant' as const, content: runToMarkdown(r) },
    ])
    return { current: { messages, id: (known ? Promise.resolve(known) : null) as Promise<number> | null } }
  })
  const bottom = useRef<HTMLDivElement>(null)

  const { data: run } = useQuery({
    queryKey: ['agent-run', runId],
    queryFn: () => getAgentRun(runId!),
    enabled: !!runId,
    refetchInterval: q => (q.state.data && !isActive(q.state.data.status) ? false : 700),
  })

  // A finished run is written into History once.
  useEffect(() => {
    if (!run || isActive(run.status) || savedFor.current === run.id || (attach && !attach.title)) return
    savedFor.current = run.id
    const m = runModel(run)
    const h = history.current
    h.messages = [...h.messages,
      { role: 'user', content: run.task },
      { role: 'assistant', content: runToMarkdown(run), ...(m ? { meta: { model: m } } : {}) },
    ]
    const messages = h.messages
    h.id = h.id
      ? h.id.then(async id => { await updateConversation(id, { messages }); return id })
      : createConversation({
          title: (attach?.title ?? `Agent: ${run.task}`).slice(0, 80),
          model: model === 'auto' ? null : model,
          messages,
        }).then(c => c.id)
    const root = run.root
    h.id.then(id => { if (root) localStorage.setItem(`agent.history.${root}`, String(id)); onSaved() }).catch(() => { /* history is a convenience; the run itself is intact */ })
  }, [run, model, onSaved, attach, history])

  const start = async () => {
    setError('')
    setStarting(true)
    try {
      localStorage.setItem(FOLDER_KEY, folder.trim())
      const r = await startAgentRun({ task: task.trim(), folder: folder.trim(), model, mode, maxSteps, allowWeb, ...(pickedSkills ? { skills: pickedSkills } : {}) })
      setRunId(r.id)
      onThread?.(r.root ?? r.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the agent')
    } finally {
      setStarting(false)
    }
  }

  const followUp = async () => {
    const text = reply.trim()
    if (!text || !run || starting) return
    setError('')
    setStarting(true)
    try {
      const r = await startAgentRun({ task: text, folder: run.folder, model, mode, maxSteps, allowWeb, followUp: run.id, ...(pickedSkills ? { skills: pickedSkills } : {}) })
      qc.setQueryData(['agent-run', r.id], r)
      setTurns(t => [...t, run])
      setRunId(r.id)
      setReply('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send that')
    } finally {
      setStarting(false)
    }
  }

  const stepCount = run?.steps.length
  useEffect(() => { bottom.current?.scrollIntoView?.({ block: 'nearest' }) }, [runId, stepCount])

  const answer = async (stepId: number, ok: boolean) => {
    if (!run) return
    setAnswering(true)
    try { await approveAgentStep(run.id, stepId, ok) } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not send your answer') } finally { setAnswering(false) }
  }

  const pending = run?.steps.find(s => s.status === 'pending')
  const active = run ? isActive(run.status) : false

  if (!runId || !run) {
    const ready = folder.trim() !== '' && task.trim() !== ''
    const submit = () => { if (ready && !starting) void start() }
    return (
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={e => { e.preventDefault(); submit() }}>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6 text-center">
          <div className="max-w-sm space-y-2">
            <h2 className="text-base font-medium">What should I work on?</h2>
            <p className="text-sm text-muted-foreground">
              Pick a folder and describe the job. I can read its files, write files and run commands there. Every write and every command waits for your approval.
            </p>
          </div>
        </div>
        <div className="mx-auto w-full max-w-3xl shrink-0 space-y-2 px-4 pb-4 sm:px-6">
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="rounded-2xl border bg-card p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring/40">
            <Textarea
              rows={2}
              value={task}
              onChange={e => setTask(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } }}
              aria-label="Task"
              placeholder="Create hello.py that prints the sum of 1..10, then run it."
              className="resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
            />
            <div className="flex flex-wrap items-center gap-2 px-1 pt-1">
              <label className="relative min-w-40 flex-1" title="A full path to an existing folder. The agent cannot go outside it.">
                <FolderOpen className="pointer-events-none absolute start-2.5 top-2 size-4 text-muted-foreground" />
                <Input className="h-8 ps-8 font-mono text-xs" value={folder} onChange={e => setFolder(e.target.value)} aria-label="Working folder" placeholder="Folder to work in, e.g. C:\Users\you\notes" spellCheck={false} />
              </label>
              <ChooseFolderButton current={folder} onPick={setFolder} />
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={allowWeb} onChange={e => setAllowWeb(e.target.checked)} />
                Web
              </label>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Steps
                <Input type="number" min={1} max={40} className="h-8 w-14" value={maxSteps} onChange={e => setMaxSteps(Math.min(40, Math.max(1, Number(e.target.value) || 12)))} />
              </label>
              <Button type="submit" size="sm" disabled={!ready || starting}>{starting ? 'Starting…' : 'Start agent'}</Button>
            </div>
            {skills.length > 0 && (
              <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 pt-2 text-xs">
                <legend className="sr-only">Skills for this run</legend>
                <span aria-hidden className="text-muted-foreground">Skills</span>
                {skills.map(s => (
                  <label key={s.id} className="flex items-center gap-1.5" title={s.description}>
                    <input type="checkbox" checked={chosen.includes(s.id)} onChange={e => setPickedSkills(e.target.checked ? [...chosen, s.id] : chosen.filter(x => x !== s.id))} />
                    {s.name}
                  </label>
                ))}
              </fieldset>
            )}
          </div>
        </div>
      </form>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b px-6 py-2.5">
        <span className={`rounded px-2 py-0.5 text-xs font-medium ${TONE[run.status]}`} role="status">{STATUS_LABEL[run.status]}</span>
        <span className="flex-1" />
        <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">{run.modelCalls}/{run.maxSteps}</span>
        {active
          ? <Button size="sm" variant="destructive" onClick={() => void stopAgentRun(run.id)}><Square className="size-3.5" />Stop</Button>
          : <Button size="sm" variant="outline" onClick={() => { if (onBack) return onBack(); setRunId(null); setTask(''); setTurns([]); setReply(''); setError(''); history.current = { messages: [], id: null }; onThread?.(null) }}>{onBack ? backLabel : 'New task'}</Button>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className="mx-auto w-full max-w-2xl space-y-3">
          <p className="font-mono text-xs break-all text-muted-foreground">{run.folder}</p>
          {run.skills && run.skills.length > 0 && <p className="text-xs text-muted-foreground">Skills: {run.skills.join(', ')}</p>}
          {[...turns, run].map(t => (
            <div key={t.id} className="space-y-3">
              <p className="ms-auto w-fit max-w-[85%] rounded-2xl bg-primary px-4 py-2.5 text-sm whitespace-pre-wrap break-words text-primary-foreground">{t.task}</p>
              <ol className="space-y-3" aria-label="Step log">
                {t.steps.filter(s => s.status !== 'pending').map(s => <StepRow key={s.id} step={s} />)}
              </ol>
            </div>
          ))}
          {pending && <ApprovalCard step={pending} busy={answering} onAnswer={ok => void answer(pending.id, ok)} />}
          {active && !pending && <p className="text-sm text-muted-foreground">Thinking…</p>}
          <div ref={bottom} />
        </div>
      </div>
      {!active && !attach && (
        <form className="mx-auto w-full max-w-3xl shrink-0 space-y-2 px-4 pb-4 sm:px-6" onSubmit={e => { e.preventDefault(); void followUp() }}>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex items-end gap-2 rounded-2xl border bg-card p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring/40">
            <Textarea
              rows={1}
              autoFocus
              value={reply}
              onChange={e => setReply(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void followUp() } }}
              aria-label="Reply to the agent"
              placeholder="Reply to the agent…"
              className="min-h-9 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
            />
            <Button type="submit" size="icon" className="shrink-0 rounded-full" aria-label="Send" disabled={!reply.trim() || starting}><ArrowUp className="size-4" /></Button>
          </div>
        </form>
      )}
    </div>
  )
}
