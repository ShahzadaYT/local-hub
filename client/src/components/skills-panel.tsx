import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, FolderPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { ConfirmButton } from '@/components/confirm-button'
import { toast } from '@/lib/toast'
import { addSkill, deleteSkill, formatBytes, getSkillDoc, listSkills, setSkillEnabled, type Skill, type SkillDoc } from '@/lib/skills'

// Settings > Skills: a skill is a folder with a SKILL.md of instructions (and
// optional files). Adding copies it into the app. A skill switched on here goes
// to every agent run; a run can still pick its own set in Chat > Agent. Skills
// are text for the model, never permissions: writes and commands still ask.

export function SkillsPanel() {
  const qc = useQueryClient()
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['skills'], queryFn: listSkills })
  const [path, setPath] = useState('')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<SkillDoc | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['skills'] })

  const add = async () => {
    setAdding(true); setError('')
    try { await addSkill(path.trim()); setPath(''); await refresh() }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not add it') }
    finally { setAdding(false) }
  }
  const view = async (s: Skill) => {
    if (open?.id === s.id) return setOpen(null)
    try { setOpen(await getSkillDoc(s.id)) } catch { toast.error('Could not open it') }
  }
  const list = data ?? []
  return (
    <div className="space-y-4">
      <form className="space-y-1.5" onSubmit={e => { e.preventDefault(); if (path.trim() && !adding) void add() }}>
        <label className="block text-sm font-medium" htmlFor="skill-path">Add a skill from a folder</label>
        <div className="flex gap-2">
          <Input id="skill-path" className="font-mono text-xs" value={path} onChange={e => setPath(e.target.value)} placeholder="C:\Users\you\skills\commit-style" spellCheck={false} />
          <Button type="submit" size="sm" disabled={!path.trim() || adding}><FolderPlus className="size-4" />{adding ? 'Adding…' : 'Add'}</Button>
        </div>
        <p className="text-xs text-muted-foreground">The folder needs a SKILL.md (optional <span className="font-mono">name:</span> and <span className="font-mono">description:</span> at the top). It is copied into the app, up to 300 files and 5 MB.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {isError && <p role="alert" className="text-sm text-destructive">Could not load skills. <button className="underline" onClick={() => void refetch()}>Retry</button></p>}
      {!isLoading && !isError && list.length === 0 && <p className="py-4 text-sm text-muted-foreground">No skills yet.</p>}
      <ul className="divide-y rounded-md border empty:hidden">
        {list.map(s => (
          <li key={s.id} className="p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{s.name}</p>
                {s.description && <p className="line-clamp-2 text-xs text-muted-foreground">{s.description}</p>}
                <p className="text-xs text-muted-foreground tabular-nums">{s.files} file{s.files === 1 ? '' : 's'} · {formatBytes(s.bytes)}</p>
              </div>
              <Button size="icon-sm" variant="ghost" aria-label={`Show ${s.name}`} title="Show instructions" aria-expanded={open?.id === s.id} onClick={() => void view(s)}><Eye className="size-4" /></Button>
              <ConfirmButton size="xs" aria-label={`Delete ${s.name}`} title="Delete" onConfirm={() => deleteSkill(s.id).then(() => { if (open?.id === s.id) setOpen(null); return refresh() }).catch(() => toast.error('Could not delete it'))}>Delete</ConfirmButton>
              <Switch size="sm" aria-label={`Use ${s.name} in every agent run`} checked={s.enabled} onCheckedChange={on => setSkillEnabled(s.id, on).then(refresh).catch(() => toast.error('Could not change it'))} />
            </div>
            {open?.id === s.id && (
              <div className="mt-2">
                <pre className="max-h-64 overflow-auto rounded bg-muted p-2 font-mono text-xs whitespace-pre-wrap">{open.body}</pre>
                {open.fileList.length > 1 && <p className="mt-1 text-xs text-muted-foreground">Other files: {open.fileList.filter(f => f !== 'SKILL.md').join(', ')}</p>}
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">The switch means "use in every agent run". In Chat &gt; Agent you can choose a different set for one run.</p>
    </div>
  )
}
