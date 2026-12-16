import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, MessageSquare, Pencil, Search, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ConfirmButton } from '@/components/confirm-button'
import { toast } from '@/lib/toast'
import { getConversation, relativeTime } from '@/lib/playground-conversations'
import {
  conversationToJson, conversationToMarkdown, downloadText, exportFilename, searchConversations, shortModel, timeLabel,
  type ConversationHit,
} from '@/lib/history'

// Chat > History: every saved conversation (agent runs included), searchable by
// title and message text. Resume reopens it in Chat; rename, delete and export
// act on the stored row. The chips list the models that answered its turns.

export function HistoryTab({ onResume, onRename, onDelete, activeId }: {
  onResume: (id: number) => void
  // The page owns these: renaming or deleting the open conversation must also
  // update the live chat, and it refreshes every conversation list afterwards.
  onRename: (id: number, title: string) => void
  onDelete: (id: number) => void
  activeId: number | null
}) {
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [renaming, setRenaming] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const renameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 200)
    return () => window.clearTimeout(t)
  }, [q])
  useEffect(() => { if (renaming !== null) renameRef.current?.select() }, [renaming])

  const { data, isLoading, isError, refetch } = useQuery<ConversationHit[]>({
    queryKey: ['playground-conversations', 'history', debounced],
    queryFn: () => searchConversations(debounced),
    placeholderData: prev => prev,
  })

  const commitRename = (hit: ConversationHit) => {
    const title = draft.trim()
    setRenaming(null)
    if (!title || title === hit.title) return
    onRename(hit.id, title)
  }

  const doExport = async (hit: ConversationHit, kind: 'md' | 'json') => {
    try {
      const c = await getConversation(hit.id)
      if (kind === 'md') downloadText(exportFilename(c.title, 'md'), conversationToMarkdown(c), 'text/markdown')
      else downloadText(exportFilename(c.title, 'json'), conversationToJson(c), 'application/json')
    } catch { toast.error('Could not export it') }
  }

  const rows = data ?? []
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-6">
      <div className="mx-auto w-full max-w-3xl space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            className="ps-8"
            type="search"
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search titles and messages"
            aria-label="Search conversations"
          />
        </div>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {isLoading ? 'Loading…' : debounced ? `${rows.length} match${rows.length === 1 ? '' : 'es'}` : `${rows.length} conversation${rows.length === 1 ? '' : 's'}`}
        </p>
        {isError && <p role="alert" className="text-sm text-destructive">Could not load your history. <button className="underline" onClick={() => void refetch()}>Retry</button></p>}
        {!isLoading && !isError && rows.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {debounced ? <>Nothing matches “{debounced}”. <button className="underline" onClick={() => setQ('')}>Clear search</button></> : 'No conversations yet. Start one in Chat and it appears here.'}
          </p>
        )}
        <ul className="divide-y rounded-md border">
          {rows.map(hit => {
            const rel = relativeTime(hit.updatedAt)
            return (
              <li key={hit.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:gap-3">
                <div className="min-w-0 flex-1">
                  {renaming === hit.id ? (
                    <Input
                      ref={renameRef}
                      className="h-8"
                      value={draft}
                      aria-label="Conversation title"
                      onChange={e => setDraft(e.target.value)}
                      onBlur={() => commitRename(hit)}
                      onKeyDown={e => { if (e.key === 'Enter') commitRename(hit); if (e.key === 'Escape') setRenaming(null) }}
                    />
                  ) : (
                    <button className="block max-w-full truncate text-start text-sm font-medium hover:underline" onClick={() => onResume(hit.id)} title="Resume in Chat">
                      {hit.title || 'Untitled'}{hit.id === activeId && <span className="ms-2 text-xs font-normal text-primary">open</span>}
                    </button>
                  )}
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {timeLabel(rel.key, rel.count)} · {hit.messageCount} message{hit.messageCount === 1 ? '' : 's'}
                  </p>
                  {hit.snippet && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">…{hit.snippet}…</p>}
                  {hit.models.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1" aria-label="Models that answered">
                      {hit.models.map(m => <span key={m} title={m} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{shortModel(m)}</span>)}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button size="sm" variant="outline" onClick={() => onResume(hit.id)}><MessageSquare className="size-3.5" />Resume</Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Rename ${hit.title}`} title="Rename" onClick={() => { setRenaming(hit.id); setDraft(hit.title) }}><Pencil className="size-4" /></Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Export ${hit.title} as Markdown`} title="Export as Markdown" onClick={() => void doExport(hit, 'md')}><Download className="size-4" /></Button>
                  <Button size="xs" variant="ghost" aria-label={`Export ${hit.title} as JSON`} title="Export as JSON" onClick={() => void doExport(hit, 'json')}>JSON</Button>
                  <ConfirmButton
                    size="icon-sm"
                    armedSize="sm"
                    aria-label={`Delete ${hit.title}`}
                    title="Delete"
                    onConfirm={() => onDelete(hit.id)}
                  ><Trash2 className="size-4" /></ConfirmButton>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
