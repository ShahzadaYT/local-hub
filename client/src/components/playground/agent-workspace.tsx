import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { SquarePen, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmButton } from '@/components/confirm-button'
import { AgentPanel } from '@/components/playground/agent-panel'
import { toast } from '@/lib/toast'
import { deleteAgentThread, getAgentThread, listAgentThreads, type AgentRunSettings } from '@/lib/agent'

// The Agent page: saved conversations on the left, the open one on the right.
// The open conversation is remembered, so leaving the page or restarting the
// app comes back to it.

const KEY = 'agent.thread'
const remember = (id: string | null) => { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY) }

export function AgentWorkspace({
  model,
  mode,
  onSaved,
  runSettings,
  onRunSettingsChange,
}: {
  model: string
  mode: string
  onSaved: () => void
  runSettings?: AgentRunSettings
  onRunSettingsChange?: (next: AgentRunSettings) => void
}) {
  const qc = useQueryClient()
  // `open` is what was asked for by a click (or remembered); a conversation that
  // starts inside the panel is only recorded, so the panel is not remounted under it.
  const [open, setOpen] = useState<{ id: string | null; n: number }>(() => ({ id: localStorage.getItem(KEY), n: 0 }))
  const [active, setActive] = useState<string | null>(open.id)
  const { data: threads = [] } = useQuery({ queryKey: ['agent-threads'], queryFn: listAgentThreads, refetchInterval: 5000, staleTime: 0 })
  const saved = useQuery({
    queryKey: ['agent-thread', open.id, open.n],
    queryFn: () => getAgentThread(open.id!),
    enabled: !!open.id,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  })
  const show = (id: string | null) => { remember(id); setActive(id); setOpen(o => ({ id, n: o.n + 1 })) }
  const onThread = (id: string | null) => {
    remember(id); setActive(id)
    if (!id) setOpen(o => ({ id: null, n: o.n }))
    void qc.invalidateQueries({ queryKey: ['agent-threads'] })
  }
  const remove = async (id: string) => {
    try {
      await deleteAgentThread(id)
      localStorage.removeItem(`agent.history.${id}`)
      if (id === active) show(null)
      await qc.invalidateQueries({ queryKey: ['agent-threads'] })
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not delete it') }
  }
  const loading = !!open.id && saved.isLoading
  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <nav aria-label="Agent conversations" className="hidden w-56 shrink-0 flex-col gap-2 border-e p-2 md:flex">
        <Button size="sm" variant="outline" onClick={() => show(null)}><SquarePen className="size-4" />New task</Button>
        {threads.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">No saved conversations yet.</p>}
        <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
          {threads.map(t => (
            <li key={t.id} className={`group flex items-center rounded-md ${t.id === active ? 'bg-muted' : 'hover:bg-muted/50'}`}>
              <button type="button" aria-current={t.id === active || undefined} title={`${t.title}\n${t.folder}`} onClick={() => show(t.id)} className="min-h-8 min-w-0 flex-1 truncate rounded-md px-2 text-start text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {t.title}
              </button>
              <ConfirmButton size="icon-sm" armedSize="sm" className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100" aria-label={`Delete ${t.title}`} title="Delete" onConfirm={() => void remove(t.id)}><Trash2 className="size-3.5" /></ConfirmButton>
            </li>
          ))}
        </ul>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        {loading
          ? <p className="p-6 text-sm text-muted-foreground" role="status">Opening the conversation…</p>
          : <AgentPanel key={open.n} model={model} mode={mode} onSaved={onSaved} initialRuns={open.id ? saved.data?.runs ?? [] : []} onThread={onThread} runSettings={runSettings} onRunSettingsChange={onRunSettingsChange} />}
      </div>
    </div>
  )
}
