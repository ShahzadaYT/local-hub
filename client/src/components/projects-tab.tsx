import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmButton } from '@/components/confirm-button'
import { ChooseFolderButton } from '@/components/choose-folder-button'
import { toast } from '@/lib/toast'
import { apiFetch } from '@/lib/api'
import { FOLDER_KEY, type AgentThread } from '@/lib/agent'

// Agent > Projects: a folder with a name, standing instructions, its files and
// the agent conversations that happened in it.

interface Project { id: string; name: string; folder: string; instructions: string; files: string[]; chats: AgentThread[] }
type Input_ = Pick<Project, 'name' | 'folder' | 'instructions'>

function ProjectForm({ initial, onSave, onCancel }: { initial: Input_; onSave: (p: Input_) => Promise<void>; onCancel: () => void }) {
  const [p, setP] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const ready = p.name.trim() !== '' && p.folder.trim() !== ''
  const submit = async () => {
    setSaving(true); setError('')
    try { await onSave(p) } catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); setSaving(false) }
  }
  return (
    <form className="space-y-3 rounded-md border p-4" onSubmit={e => { e.preventDefault(); if (ready && !saving) void submit() }}>
      <label className="block space-y-1"><span className="text-sm font-medium">Name</span>
        <Input autoFocus value={p.name} onChange={e => setP({ ...p, name: e.target.value })} maxLength={80} placeholder="YouTube channel" />
      </label>
      <label className="block space-y-1"><span className="text-sm font-medium">Folder</span>
        <Input className="font-mono text-xs" value={p.folder} onChange={e => setP({ ...p, folder: e.target.value })} spellCheck={false} placeholder="D:\\Videos\\channel" />
      </label>
      <ChooseFolderButton current={p.folder} onPick={folder => setP(x => ({ ...x, folder }))} />
      <label className="block space-y-1"><span className="text-sm font-medium">Instructions <span className="font-normal text-muted-foreground">(optional)</span></span>
        <Textarea rows={4} value={p.instructions} onChange={e => setP({ ...p, instructions: e.target.value })} maxLength={8000} placeholder="Write in British English. Scripts go in the scripts folder." />
        <span className="block text-xs text-muted-foreground">The agent reads these every time it works in this folder.</span>
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!ready || saving}>{saving ? 'Saving…' : 'Save project'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

/** `onOpen(folder, chatId)`: go to the Agent tab, in that folder, on that conversation or a new one. */
export function ProjectsTab({ onOpen }: { onOpen: () => void }) {
  const qc = useQueryClient()
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['projects'], queryFn: () => apiFetch<Project[]>('/api/projects'), staleTime: 0 })
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['projects'] })
  const save = async (p: Input_) => {
    await apiFetch(editing === 'new' ? '/api/projects' : `/api/projects/${editing}`, { method: editing === 'new' ? 'POST' : 'PUT', body: JSON.stringify({ name: p.name, folder: p.folder, instructions: p.instructions }) })
    setEditing(null); await refresh()
  }
  const open = (folder: string, chat: string | null) => {
    localStorage.setItem(FOLDER_KEY, folder)
    if (chat) localStorage.setItem('agent.thread', chat); else localStorage.removeItem('agent.thread')
    onOpen()
  }
  const list = Array.isArray(data) ? data : []
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">A project is a folder on your PC with its own instructions. Work in it and the agent remembers how you like things done there.</p>
      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {isError && <p role="alert" className="text-sm text-destructive">Could not load projects. <button className="underline" onClick={() => void refetch()}>Retry</button></p>}
      {!isLoading && !isError && list.length === 0 && editing !== 'new' && <p className="py-4 text-sm text-muted-foreground">No projects yet.</p>}
      {list.map(p => editing === p.id
        ? <ProjectForm key={p.id} initial={p} onSave={save} onCancel={() => setEditing(null)} />
        : (
          <section key={p.id} className="space-y-3 rounded-md border p-4" aria-label={p.name}>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-medium break-words">{p.name}</h3>
                <p className="truncate font-mono text-xs text-muted-foreground" title={p.folder}>{p.folder}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button size="sm" onClick={() => open(p.folder, null)}><Plus className="size-3.5" />New task</Button>
                <Button size="icon-sm" variant="ghost" aria-label={`Edit ${p.name}`} title="Edit" onClick={() => setEditing(p.id)}><Pencil className="size-4" /></Button>
                <ConfirmButton size="xs" aria-label={`Remove ${p.name}`} title="Remove the project. Your files stay where they are." onConfirm={() => apiFetch(`/api/projects/${p.id}`, { method: 'DELETE' }).then(refresh).catch(() => toast.error('Could not remove it'))}>Remove</ConfirmButton>
              </div>
            </div>
            {p.instructions && <p className="line-clamp-3 text-xs whitespace-pre-wrap text-muted-foreground">{p.instructions}</p>}
            {p.chats.length > 0 && (
              <ul className="space-y-0.5">
                {p.chats.slice(0, 8).map(c => (
                  <li key={c.id}><button type="button" className="block max-w-full truncate text-start text-sm hover:underline" onClick={() => open(p.folder, c.id)}>{c.title}</button></li>
                ))}
              </ul>
            )}
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground">{p.files.length === 0 ? 'No files yet' : `Files (${p.files.length}${p.files.length === 50 ? '+' : ''})`}</summary>
              <ul className="mt-2 max-h-40 space-y-0.5 overflow-auto font-mono text-xs">{p.files.map(f => <li key={f}>{f}</li>)}</ul>
            </details>
          </section>
        ))}
      {editing === 'new'
        ? <ProjectForm initial={{ name: '', folder: '', instructions: '' }} onSave={save} onCancel={() => setEditing(null)} />
        : <Button size="sm" variant="outline" onClick={() => setEditing('new')}><Plus className="size-4" />New project</Button>}
    </div>
  )
}
