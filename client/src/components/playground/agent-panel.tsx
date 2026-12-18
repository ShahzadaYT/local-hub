import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowUp, Bug, Check, Cloud, Copy, FileText, FolderOpen, FolderTree, Globe, Pencil, Puzzle, Search, ShieldAlert, ShieldCheck, Sparkles, Square, SquareTerminal, Undo2, X,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Markdown } from '@/components/markdown'
import { ChooseFolderButton } from '@/components/choose-folder-button'
import { GetAModel } from '@/components/playground/start-panel'
import { RouteLine } from '@/components/route-line'
import { toast } from '@/lib/toast'
import { shortModel } from '@/lib/history'
import { listSkills } from '@/lib/skills'
import { createConversation, updateConversation, type ChatMessage } from '@/lib/playground-conversations'
import {
  FOLDER_KEY, MAX_STEPS_CAP, STATUS_LABEL, approveAgentStep, clampMaxSteps, commandWarnings, describeStep, getAgentRun, isActive, readAllowWeb, readCloudHelp, readMaxSteps,
  runModel, runToMarkdown, startAgentRun, stopAgentRun, undoAgentRun, writeAgentSettings, type AgentRun, type AgentRunSettings, type AgentStep, type CloudHelp,
} from '@/lib/agent'

// The Agent page's conversation: pick a folder, say what to do, watch each step,
// approve every write, edit and command, undo the changes afterwards. Writes and
// commands ALWAYS wait here; there is no auto-approve control, deliberately.

const DOT: Record<AgentRun['status'], string> = {
  running: 'bg-primary animate-pulse motion-reduce:animate-none',
  waiting: 'bg-amber-500',
  done: 'bg-primary',
  stopped: 'bg-muted-foreground/50',
  limit: 'bg-amber-500',
  error: 'bg-destructive',
}

const STARTERS: { icon: LucideIcon; title: string; task: string }[] = [
  { icon: FileText, title: 'Summarise these files', task: 'Read the files in this folder and write summary.md with the main points of each one.' },
  { icon: Search, title: 'Find something', task: 'Search this folder for ' },
  { icon: FolderTree, title: 'Explain this folder', task: 'Look through this folder and tell me in plain words what is in it and how it is organised. Do not change anything.' },
  { icon: Bug, title: 'Fix a problem', task: 'Something in this project is broken: ' },
]

function question(step: AgentStep): string {
  const a = step.args ?? {}
  switch (step.tool) {
    case 'run_command': return 'Run this command?'
    case 'edit_file': return `Change ${String(a.path ?? '?')}?`
    case 'edit_lines': return `Change lines ${String(a.start_line ?? '?')}-${String(a.end_line ?? '?')} in ${String(a.path ?? '?')}?`
    case 'web_search': return 'Search the web for this?'
    case 'fetch_url': return 'Open this web page?'
    case 'use_cloud': return 'Let a cloud model finish this?'
    case 'send_to_cloud': return 'Send your files to a cloud model?'
    case 'write_file': return `Write ${String(a.path ?? '?')}?`
    default: return `Call extension tool ${step.tool?.replace(/^ext_/, '')}?`
  }
}

const codeBox = 'mt-2 max-h-48 overflow-auto rounded-lg p-2.5 font-mono text-xs whitespace-pre-wrap break-all'

function ApprovalCard({ step, onAnswer, busy }: { step: AgentStep; onAnswer: (ok: boolean, unprotected?: boolean, session?: boolean) => void; busy: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.focus() }, [step.id])
  const a = step.args ?? {}
  const tool = step.tool ?? ''
  const cloud = tool === 'use_cloud'
  const send = tool === 'send_to_cloud'
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-label="Approval needed"
      className="rounded-xl border border-amber-500/50 bg-amber-500/5 p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <p className="text-sm font-medium">{question(step)}</p>
      {send ? (
        <>
          <p className="mt-1.5 text-sm text-muted-foreground">{String(a.reason ?? '')}</p>
          <p className="mt-2 text-xs text-muted-foreground">To carry on, what the agent has read in your folder goes to a cloud model, and free ones can log it. You are asked once for this task.</p>
        </>
      ) : cloud ? (
        <>
          <p className="mt-1.5 text-sm text-muted-foreground">{String(a.reason ?? 'Your model hit a limit.')}</p>
          <p className="mt-2 text-xs text-muted-foreground">This sends the conversation, including anything the agent has read in your folder, to a free cloud service that may log it. It still asks you before every change.</p>
        </>
      ) : tool === 'edit_file' ? (
        <>
          <p className="mt-3 text-[11px] font-medium text-muted-foreground">Now</p>
          <pre className={`${codeBox} mt-1 bg-destructive/10`}>{String(a.old_text ?? '')}</pre>
          <p className="mt-2 text-[11px] font-medium text-muted-foreground">After</p>
          <pre className={`${codeBox} mt-1 bg-primary/10`}>{String(a.new_text ?? '') || '(these lines are removed)'}</pre>
        </>
      ) : tool === 'edit_lines' ? (
        <>
          <p className="mt-3 text-[11px] font-medium text-muted-foreground">Lines {String(a.start_line ?? '?')}–{String(a.end_line ?? '?')}</p>
          <pre className={`${codeBox} mt-1 bg-primary/10`}>{String(a.new_text ?? '') || '(these lines are removed)'}</pre>
        </>
      ) : (
        <pre className={`${codeBox} bg-muted`}>
          {tool.startsWith('ext_') ? JSON.stringify(a, null, 2) : String(a.command ?? a.query ?? a.url ?? a.content ?? '')}
        </pre>
      )}
      {tool.startsWith('ext_') && <p className="mt-2 text-xs text-muted-foreground">This tool comes from an extension you added. It can do whatever that program does.</p>}
      {(tool === 'web_search' || tool === 'fetch_url') && <p className="mt-2 text-xs text-muted-foreground">The agent has already read things on this PC, so check that nothing private is in this before it goes online.</p>}
      {tool === 'run_command' && commandWarnings(String(a.command ?? '')).map(w => <p key={w} className="mt-2 text-xs font-medium text-destructive">{w}</p>)}
      {tool === 'run_command' && (step.protected
        ? <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="mt-px size-4 shrink-0 text-primary" aria-hidden /><span><span className="font-medium text-foreground">Protected.</span> Windows will only let it change files in your working folder. It can still read files and use the internet.</span></p>
        : <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground"><ShieldAlert className="mt-px size-4 shrink-0 text-amber-600" aria-hidden /><span><span className="font-medium text-foreground">Not protected.</span> Protection is not available for this folder, so the command can change anything your account can. Read it before you approve.</span></p>)}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={() => onAnswer(true)}>{cloud ? <><Cloud className="size-4" />Use cloud</> : send ? <><Cloud className="size-4" />Send and continue</> : <><Check className="size-4" />Approve</>}</Button>
        {!cloud && !send && <Button size="sm" variant="secondary" disabled={busy} onClick={() => onAnswer(true, false, true)}>Approve for session</Button>}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onAnswer(false)}><X className="size-4" />{cloud ? 'Keep it local' : send ? "Don't send" : 'Refuse'}</Button>
        {tool === 'run_command' && step.protected && <Button size="sm" variant="ghost" className="ms-auto text-muted-foreground" disabled={busy} onClick={() => onAnswer(true, true)}>Run without protection</Button>}
      </div>
    </div>
  )
}

const TOOL_ICON: Record<string, LucideIcon> = {
  list_folder: FolderOpen, read_file: FileText, read_skill_file: Sparkles, search_files: Search, repo_map: FolderTree,
  edit_file: Pencil, edit_lines: Pencil, write_file: Pencil, run_command: SquareTerminal, web_search: Globe, fetch_url: Globe, use_cloud: Cloud, send_to_cloud: Cloud,
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  const copy = () => {
    navigator.clipboard.writeText(text)
      .then(() => { setDone(true); window.setTimeout(() => setDone(false), 1500) })
      .catch(() => toast.error('Could not copy it'))
  }
  return (
    <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={copy}>
      {done ? <><Check className="size-3.5" />Copied</> : <><Copy className="size-3.5" />Copy</>}
    </Button>
  )
}

function StepRow({ step }: { step: AgentStep }) {
  if (step.kind === 'tool') {
    const Icon = TOOL_ICON[step.tool ?? ''] ?? Puzzle
    const bad = step.status === 'failed' || step.status === 'denied'
    const label = (
      <span className="flex min-w-0 items-center gap-2">
        <Icon className="size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 truncate">{describeStep(step)}</span>
        {step.status === 'denied' && <span className="shrink-0 text-destructive">Refused</span>}
        {step.status === 'failed' && <span className="shrink-0 text-destructive">Did not work</span>}
      </span>
    )
    return (
      <li className={`text-xs ${bad ? 'text-foreground' : 'text-muted-foreground'}`}>
        {step.result && step.status !== 'denied' ? (
          <details open={step.status === 'approved'} className="group">
            <summary className="flex min-h-7 cursor-pointer list-none items-center rounded-md px-2 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{label}</summary>
            <pre className="ms-7 mt-1 max-h-40 overflow-auto rounded-lg bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-all">{step.result}</pre>
          </details>
        ) : <p className="flex min-h-7 items-center px-2">{label}</p>}
      </li>
    )
  }
  if (step.kind === 'error') return <li className="px-2 text-sm text-muted-foreground">{step.text}</li>
  if (step.kind === 'model') return <li className="px-2 py-1 text-sm text-muted-foreground whitespace-pre-wrap">{step.text}</li>
  return (
    <li className="px-2 pt-1">
      <div className="text-sm leading-relaxed break-words"><Markdown>{step.text ?? ''}</Markdown></div>
      <div className="mt-1 flex items-center gap-2">
        {step.text && <CopyButton text={step.text} />}
        {step.model && !step.route && <span className="font-mono text-[11px] text-muted-foreground" title={step.model}>{shortModel(step.model)}</span>}
      </div>
      {step.route && <RouteLine route={step.route} />}
    </li>
  )
}

function Changes({ run }: { run: AgentRun }) {
  const qc = useQueryClient()
  const [undone, setUndone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  if (!run.changed?.length || isActive(run.status)) return null
  const n = run.changed.length
  const undo = async () => {
    setBusy(true); setNote('')
    try {
      const r = await undoAgentRun(run.id)
      if (r.skipped.length === 0) setUndone(true)
      else setNote(`Left alone because you have changed ${r.skipped.length === 1 ? 'it' : 'them'} since: ${r.skipped.join(', ')}`)
      void qc.invalidateQueries({ queryKey: ['agent-run', run.id] })
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not undo that')
    } finally { setBusy(false) }
  }
  return (
    <div className="ms-2 rounded-xl border bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium">{n === 1 ? '1 file changed' : `${n} files changed`}</p>
          <p className="mt-0.5 font-mono text-[11px] break-all text-muted-foreground">{run.changed.join(', ')}</p>
        </div>
        {undone || run.undone
          ? <span className="text-xs text-muted-foreground" role="status">Changes undone</span>
          : <Button size="sm" variant="outline" disabled={busy} onClick={() => void undo()}><Undo2 className="size-3.5" />Undo changes</Button>}
      </div>
      {note && <p role="alert" className="mt-2 text-xs text-destructive">{note}</p>}
    </div>
  )
}

const CLOUD_HELP: { id: CloudHelp; label: string }[] = [
  { id: 'ask', label: 'ask me first' },
  { id: 'auto', label: 'use a cloud model' },
  { id: 'off', label: 'stop' },
]

export function AgentPanel({ model, mode, onSaved, attach, onBack, backLabel = 'Back to recipes', initialRuns = [], onThread, runSettings, onRunSettingsChange }: {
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
  runSettings?: AgentRunSettings
  onRunSettingsChange?: (next: AgentRunSettings) => void
}) {
  const [folder, setFolder] = useState(() => localStorage.getItem(FOLDER_KEY) ?? '')
  const [task, setTask] = useState('')
  const [localAllowWeb, setLocalAllowWeb] = useState(() => initialRuns.at(-1)?.allowWeb ?? readAllowWeb())
  const [localCloudHelp, setLocalCloudHelp] = useState<CloudHelp>(readCloudHelp)
  const [localMaxSteps, setLocalMaxSteps] = useState<number>(readMaxSteps)
  const allowWeb = runSettings ? runSettings.allowWeb : localAllowWeb
  const cloudHelp = runSettings ? runSettings.cloudHelp : localCloudHelp
  const maxSteps = runSettings ? runSettings.maxSteps : localMaxSteps
  const updateRunSettings = (patch: Partial<AgentRunSettings>) => {
    const next: AgentRunSettings = { maxSteps, allowWeb, cloudHelp, ...patch }
    if (onRunSettingsChange) onRunSettingsChange(next)
    else {
      if (patch.maxSteps !== undefined) setLocalMaxSteps(next.maxSteps)
      if (patch.allowWeb !== undefined) setLocalAllowWeb(next.allowWeb)
      if (patch.cloudHelp !== undefined) setLocalCloudHelp(next.cloudHelp)
      writeAgentSettings(next)
    }
  }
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
  const taskBox = useRef<HTMLTextAreaElement>(null)

  const { data: run } = useQuery({
    queryKey: ['agent-run', runId],
    queryFn: () => getAgentRun(runId!),
    enabled: !!runId,
    refetchInterval: q => (q.state.data && !isActive(q.state.data.status) ? false : typeof EventSource !== 'undefined' ? 2500 : 700),
  })

  // Live updates via SSE so approvals and step transitions land immediately without waiting for the poll tick.
  useEffect(() => {
    if (!runId || !run || !isActive(run.status) || typeof EventSource === 'undefined') return
    const es = new EventSource(`/api/agent/runs/${encodeURIComponent(runId)}/events`)
    es.addEventListener('step', ev => {
      try {
        const step = JSON.parse((ev as MessageEvent).data) as AgentStep
        qc.setQueryData<AgentRun>(['agent-run', runId], prev => {
          if (!prev) return prev
          const idx = prev.steps.findIndex(s => s.id === step.id)
          const steps = idx >= 0 ? prev.steps.map((s, i) => (i === idx ? step : s)) : [...prev.steps, step]
          return { ...prev, steps }
        })
      } catch { /* ignore malformed event */ }
    })
    es.addEventListener('status', ev => {
      try {
        const { status, modelCalls } = JSON.parse((ev as MessageEvent).data) as { status: AgentRun['status']; modelCalls: number }
        qc.setQueryData<AgentRun>(['agent-run', runId], prev => (prev ? { ...prev, status, modelCalls } : prev))
        if (!isActive(status)) {
          es.close()
          void qc.invalidateQueries({ queryKey: ['agent-run', runId] })
        }
      } catch { /* ignore malformed event */ }
    })
    return () => { es.close() }
  }, [runId, run?.status, qc])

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

  const options = () => ({ model, mode, maxSteps, allowWeb, cloudHelp, ...(pickedSkills ? { skills: pickedSkills } : {}) })

  const start = async () => {
    setError('')
    setStarting(true)
    try {
      localStorage.setItem(FOLDER_KEY, folder.trim())
      const r = await startAgentRun({ ...options(), task: task.trim(), folder: folder.trim() })
      setRunId(r.id)
      onThread?.(r.root ?? r.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the agent')
    } finally {
      setStarting(false)
    }
  }

  const followUp = async (overrideText?: string) => {
    const text = (overrideText ?? reply).trim()
    if (!text || !run || starting) return
    setError('')
    setStarting(true)
    try {
      const r = await startAgentRun({ ...options(), task: text, folder: run.folder, followUp: run.id })
      qc.setQueryData(['agent-run', r.id], r)
      setTurns(t => [...t, run])
      setRunId(r.id)
      if (!overrideText) setReply('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send that')
    } finally {
      setStarting(false)
    }
  }

  const stepCount = run?.steps.length
  useEffect(() => { bottom.current?.scrollIntoView?.({ block: 'nearest' }) }, [runId, stepCount])

  const answer = async (stepId: number, ok: boolean, unprotected?: boolean, session?: boolean) => {
    if (!run) return
    setAnswering(true)
    try {
      await approveAgentStep(run.id, stepId, ok, unprotected, session)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not send your answer'
      if (!/nothing is waiting/i.test(msg)) toast.error(msg)
    } finally {
      setAnswering(false)
      void qc.invalidateQueries({ queryKey: ['agent-run', run.id] })
    }
  }

  const pickCloudHelp = (v: CloudHelp) => {
    updateRunSettings({ cloudHelp: v })
  }

  const pending = run?.steps.find(s => s.status === 'pending')
  const active = run ? isActive(run.status) : false

  if (!runId || !run) {
    const ready = folder.trim() !== '' && task.trim() !== ''
    const submit = () => { if (ready && !starting) void start() }
    const start_ = (text: string) => {
      setTask(text)
      requestAnimationFrame(() => { taskBox.current?.focus(); taskBox.current?.setSelectionRange(text.length, text.length) })
    }
    return (
      <form className="min-h-0 flex-1 overflow-y-auto" onSubmit={e => { e.preventDefault(); submit() }}>
        <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center px-4 py-10 sm:px-6">
          <div className="text-center">
            <span className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary"><SquareTerminal className="size-6" aria-hidden /></span>
            <h2 className="text-2xl font-semibold tracking-tight text-balance">What should I work on?</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground text-pretty">
              Pick a folder and say what you need. I read, search and change files there, and ask you before every change.
            </p>
            <ol className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-xs text-muted-foreground" aria-label="How it works">
              {['Pick a folder', 'Say the job', 'Approve each step'].map((s, i) => (
                <li key={s} className="flex items-center gap-1.5"><span aria-hidden className="grid size-5 place-items-center rounded-full bg-primary/10 text-[11px] font-medium text-primary tabular-nums">{i + 1}</span>{s}</li>
              ))}
            </ol>
          </div>
          <div className="mt-6 empty:hidden"><GetAModel /></div>

          <div className="mt-7 rounded-2xl border bg-card p-2 shadow-sm transition-shadow focus-within:shadow-md focus-within:ring-2 focus-within:ring-ring/40">
            <Textarea
              ref={taskBox}
              rows={3}
              value={task}
              onChange={e => setTask(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } }}
              aria-label="Task"
              placeholder="Describe the job…"
              className="resize-none border-0 bg-transparent text-base shadow-none focus-visible:ring-0 md:text-sm"
            />
            <div className="flex flex-wrap items-center gap-2 border-t px-1 pt-2">
              <label className="relative min-w-40 flex-1" title="The folder the agent works in. It cannot go outside it.">
                <FolderOpen className="pointer-events-none absolute start-2.5 top-2 size-4 text-muted-foreground" />
                <Input className="h-8 border-0 bg-muted/60 ps-8 font-mono text-xs shadow-none" value={folder} onChange={e => setFolder(e.target.value)} aria-label="Working folder" placeholder="Folder to work in" spellCheck={false} />
              </label>
              <ChooseFolderButton current={folder} onPick={setFolder} />
              <Button type="submit" size="sm" disabled={!ready || starting}>{starting ? 'Starting…' : 'Start agent'}</Button>
            </div>
          </div>

          {error && <p role="alert" className="mt-3 text-center text-sm text-destructive">{error}</p>}

          <details className="mt-2 text-center">
          <summary className="mx-auto w-fit cursor-pointer rounded-md px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Options (already set for you)</summary>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <label className="flex min-h-7 items-center gap-2">
              If my model gets stuck,
              <select value={cloudHelp} onChange={e => pickCloudHelp(e.target.value as CloudHelp)} className="h-7 rounded-md border bg-background px-1.5 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {CLOUD_HELP.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            </label>
            <label className="flex min-h-7 items-center gap-2">
              <input type="checkbox" checked={allowWeb} onChange={e => updateRunSettings({ allowWeb: e.target.checked })} />
              Can search the web
            </label>
            <label className="flex min-h-7 items-center gap-2">
              Up to
              <Input type="number" min={1} max={MAX_STEPS_CAP} aria-label="Step limit" className="h-7 w-16" value={maxSteps} onChange={e => updateRunSettings({ maxSteps: clampMaxSteps(Number(e.target.value)) })} />
              steps
            </label>
          </div>

          {skills.length > 0 && (
            <fieldset className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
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
          </details>

          <ul className="mt-6 grid gap-2 sm:grid-cols-2" aria-label="Ideas to start from">
            {STARTERS.map(s => (
              <li key={s.title}>
                <button type="button" onClick={() => start_(s.task)} className="flex min-h-12 w-full items-center gap-3 rounded-xl border bg-card px-3.5 text-start text-sm transition-[background-color,transform] hover:bg-muted/60 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><s.icon className="size-4" aria-hidden /></span>
                  {s.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </form>
    )
  }

  const folderName = run.folder.split(/[\\/]/).filter(Boolean).at(-1) ?? run.folder
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b px-4 py-2 sm:px-6">
        <span className="flex min-w-0 items-center gap-2 text-xs" role="status">
          <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOT[run.status]}`} />
          <span className="font-medium">{STATUS_LABEL[run.status]}</span>
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" title={run.folder}>
          <FolderOpen className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{folderName}</span>
        </span>
        {run.onCloud && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px]"><Cloud className="size-3" aria-hidden />Cloud</span>}
        {run.sessionApproved && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px]"><Check className="size-3" aria-hidden />Session approved</span>}
        <span className="flex-1" />
        <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums" title="Steps used">{run.modelCalls}/{run.maxSteps}</span>
        {active
          ? <Button size="sm" variant="destructive" onClick={() => void stopAgentRun(run.id).finally(() => qc.invalidateQueries({ queryKey: ['agent-run', run.id] }))}><Square className="size-3.5" />Stop</Button>
          : <Button size="sm" variant="outline" onClick={() => { if (onBack) return onBack(); setRunId(null); setTask(''); setTurns([]); setReply(''); setError(''); history.current = { messages: [], id: null }; onThread?.(null) }}>{onBack ? backLabel : 'New task'}</Button>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto w-full max-w-2xl space-y-6">
          {[...turns, run].map(t => (
            <div key={t.id} className="space-y-3">
              <p className="ms-auto w-fit max-w-[85%] rounded-2xl bg-primary px-4 py-2.5 text-sm whitespace-pre-wrap break-words text-primary-foreground">{t.task}</p>
              <ol className="space-y-1" aria-label="Step log">
                {t.steps.filter(s => s.status !== 'pending').map(s => <StepRow key={s.id} step={s} />)}
              </ol>
              <Changes run={t} />
            </div>
          ))}
          {pending && <ApprovalCard step={pending} busy={answering} onAnswer={(ok, unprotected, session) => void answer(pending.id, ok, unprotected, session)} />}
          {active && !pending && <p className="px-2 text-sm text-muted-foreground">Working…</p>}
          <div ref={bottom} />
        </div>
      </div>
      {!active && !attach && (
        <form className="mx-auto w-full max-w-2xl shrink-0 space-y-2 px-4 pb-4 sm:px-6" onSubmit={e => { e.preventDefault(); void followUp() }}>
          {run.status === 'limit' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs">
              <span className="text-muted-foreground">
                Paused at {run.modelCalls}/{run.maxSteps} steps.
              </span>
              <Button
                type="button"
                size="xs"
                disabled={starting}
                onClick={() => void followUp('Continue from where you stopped and finish the task.')}
              >
                Continue (+{maxSteps} steps)
              </Button>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex items-end gap-2 rounded-2xl border bg-card p-2 shadow-sm transition-shadow focus-within:shadow-md focus-within:ring-2 focus-within:ring-ring/40">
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
