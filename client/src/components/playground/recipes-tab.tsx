import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Play, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmButton } from '@/components/confirm-button'
import { ChooseFolderButton } from '@/components/choose-folder-button'
import { AgentPanel } from '@/components/playground/agent-panel'
import { toast } from '@/lib/toast'
import { FOLDER_KEY } from '@/lib/agent'
import { HUB_MODES } from '@/lib/hub-modes'
import { listSkills } from '@/lib/skills'
import { listExtensions } from '@/lib/extensions'
import { addRecipe, deleteRecipe, extractParams, listRecipes, runRecipe, updateRecipe, type Recipe, type RecipeInput } from '@/lib/recipes'

// Chat > Recipes: a saved agent task. Run asks for the {parameters} and starts
// an ordinary agent run in the working folder, so approvals and Stop work as
// in Chat > Agent; a finished run is filed in History as "Recipe: <name>".

function PickList({ label, items, value, onChange, emptyText }: {
  label: string
  items: { id: string; name: string }[]
  value: string[] | undefined
  onChange: (v: string[] | undefined) => void
  emptyText: string
}) {
  if (items.length === 0) return <p className="text-xs text-muted-foreground">{label}: {emptyText}</p>
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{label}</legend>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={value === undefined} onChange={e => onChange(e.target.checked ? undefined : items.map(i => i.id))} />
        Whatever is switched on in Settings
      </label>
      {value !== undefined && items.map(i => (
        <label key={i.id} className="flex items-center gap-2 ps-6 text-sm">
          <input type="checkbox" checked={value.includes(i.id)} onChange={e => onChange(e.target.checked ? [...value, i.id] : value.filter(x => x !== i.id))} />
          {i.name}
        </label>
      ))}
    </fieldset>
  )
}

const BLANK = (): RecipeInput => ({ name: '', description: '', prompt: '', folder: localStorage.getItem(FOLDER_KEY) ?? '', allowWeb: false, maxSteps: 12 })

function RecipeForm({ initial, onSave, onCancel, error, saving }: { initial: RecipeInput; onSave: (r: RecipeInput) => void; onCancel: () => void; error: string; saving: boolean }) {
  const [r, setR] = useState<RecipeInput>(initial)
  const set = <K extends keyof RecipeInput>(k: K, v: RecipeInput[K]) => setR(p => ({ ...p, [k]: v }))
  const { data: skills } = useQuery({ queryKey: ['skills'], queryFn: listSkills })
  const { data: exts } = useQuery({ queryKey: ['extensions'], queryFn: listExtensions })
  const params = extractParams(r.prompt)
  const ready = r.name.trim() !== '' && r.prompt.trim() !== '' && r.folder.trim() !== ''
  return (
    <form className="space-y-3 rounded-md border p-4" onSubmit={e => { e.preventDefault(); if (ready && !saving) onSave({ ...r, name: r.name.trim(), folder: r.folder.trim() }) }}>
      <label className="block space-y-1"><span className="text-sm font-medium">Name</span>
        <Input value={r.name} onChange={e => set('name', e.target.value)} maxLength={80} placeholder="Weekly notes" />
      </label>
      <label className="block space-y-1"><span className="text-sm font-medium">Description <span className="font-normal text-muted-foreground">(optional)</span></span>
        <Input value={r.description} onChange={e => set('description', e.target.value)} maxLength={300} />
      </label>
      <label className="block space-y-1"><span className="text-sm font-medium">Task</span>
        <Textarea rows={4} value={r.prompt} onChange={e => set('prompt', e.target.value)} placeholder="Write a short summary of {topic} into notes.md" />
        <span className="block text-xs text-muted-foreground">Put a name in braces, like <span className="font-mono">{'{topic}'}</span>, for anything you want to fill in each time.{params.length > 0 && <> Asks for: {params.map(p => <span key={p} className="font-mono"> {`{${p}}`}</span>)}</>}</span>
      </label>
      <label className="block space-y-1"><span className="text-sm font-medium">Working folder</span>
        <Input className="font-mono text-xs" value={r.folder} onChange={e => set('folder', e.target.value)} spellCheck={false} placeholder="C:\Users\you\projects\notes" />
      </label>
      <ChooseFolderButton current={r.folder} onPick={f => set('folder', f)} />
      <label className="block space-y-1"><span className="text-sm font-medium">Answer mode</span>
        <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={r.mode ?? ''} onChange={e => set('mode', e.target.value || undefined)}>
          <option value="">Use the Home setting</option>
          {HUB_MODES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </label>
      <PickList label="Skills" items={skills ?? []} value={r.skills} onChange={v => set('skills', v)} emptyText="none added (Settings > Skills)" />
      <PickList label="Extensions" items={(exts ?? []).filter(e => e.enabled)} value={r.extensions} onChange={v => set('extensions', v)} emptyText="none switched on (Settings > Extensions)" />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={r.allowWeb} onChange={e => set('allowWeb', e.target.checked)} />Allow it to fetch web pages</label>
        <label className="flex items-center gap-2">Step limit<Input type="number" min={1} max={40} className="h-8 w-16" value={r.maxSteps} onChange={e => set('maxSteps', Math.min(40, Math.max(1, Number(e.target.value) || 12)))} /></label>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!ready || saving}>{saving ? 'Saving…' : 'Save recipe'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

export function RecipesTab({ onSaved }: { onSaved: () => void }) {
  const qc = useQueryClient()
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['recipes'], queryFn: listRecipes })
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [running, setRunning] = useState<{ runId: string; title: string } | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['recipes'] })

  const save = async (r: RecipeInput) => {
    setSaving(true); setError('')
    try {
      if (editing === 'new') await addRecipe(r); else await updateRecipe(editing!, r)
      localStorage.setItem(FOLDER_KEY, r.folder)
      setEditing(null); await refresh()
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save') } finally { setSaving(false) }
  }
  const run = async (rec: Recipe) => {
    setError('')
    try {
      const started = await runRecipe(rec.id, values)
      setRunning({ runId: started.id, title: `Recipe: ${rec.name}` })
      setAsking(null); setValues({})
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not start it') }
  }

  if (running) {
    return <AgentPanel key={running.runId} model="auto" mode="" onSaved={onSaved} attach={running} onBack={() => setRunning(null)} />
  }
  const list = data ?? []
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-6">
      <div className="mx-auto w-full max-w-3xl space-y-4">
        <p className="text-sm text-muted-foreground">A recipe is a saved agent task. Run it, fill in anything in braces, and it works in its folder like Chat's Agent: every write and command still asks you first.</p>
        {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {isError && <p role="alert" className="text-sm text-destructive">Could not load recipes. <button className="underline" onClick={() => void refetch()}>Retry</button></p>}
        {!isLoading && !isError && list.length === 0 && editing !== 'new' && <p className="py-4 text-sm text-muted-foreground">No recipes yet.</p>}
        {error && editing === null && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <ul className="divide-y rounded-md border empty:hidden">
          {list.map(rec => (
            <li key={rec.id} className="p-3">
              {editing === rec.id ? (
                <RecipeForm initial={{ name: rec.name, description: rec.description, prompt: rec.prompt, folder: rec.folder, mode: rec.mode, skills: rec.skills, extensions: rec.extensions, allowWeb: rec.allowWeb, maxSteps: rec.maxSteps }} onSave={r => void save(r)} onCancel={() => { setEditing(null); setError('') }} error={error} saving={saving} />
              ) : (
                <>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{rec.name}</p>
                      {rec.description && <p className="text-xs text-muted-foreground">{rec.description}</p>}
                      <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground" title={rec.folder}>{rec.folder}</p>
                      {rec.params.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Asks for: {rec.params.map(p => <span key={p} className="font-mono"> {`{${p}}`}</span>)}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button size="sm" onClick={() => { if (rec.params.length === 0) void run(rec); else { setAsking(asking === rec.id ? null : rec.id); setValues({}); setError('') } }}><Play className="size-3.5" />Run</Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Edit ${rec.name}`} title="Edit" onClick={() => { setEditing(rec.id); setError('') }}><Pencil className="size-4" /></Button>
                      <ConfirmButton size="xs" aria-label={`Delete ${rec.name}`} title="Delete" onConfirm={() => deleteRecipe(rec.id).then(refresh).catch(() => toast.error('Could not delete it'))}>Delete</ConfirmButton>
                    </div>
                  </div>
                  {asking === rec.id && (
                    <form className="mt-3 space-y-2 rounded-md bg-muted/50 p-3" onSubmit={e => { e.preventDefault(); void run(rec) }}>
                      {rec.params.map((p, i) => (
                        <label key={p} className="block space-y-1"><span className="font-mono text-xs">{`{${p}}`}</span>
                          <Input autoFocus={i === 0} value={values[p] ?? ''} onChange={e => setValues(v => ({ ...v, [p]: e.target.value }))} />
                        </label>
                      ))}
                      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                      <div className="flex gap-2">
                        <Button type="submit" size="sm" disabled={rec.params.some(p => !(values[p] ?? '').trim())}>Start</Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Cancel</Button>
                      </div>
                    </form>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
        {editing === 'new'
          ? <RecipeForm initial={BLANK()} onSave={r => void save(r)} onCancel={() => { setEditing(null); setError('') }} error={error} saving={saving} />
          : <Button size="sm" variant="outline" onClick={() => { setEditing('new'); setError('') }}><Plus className="size-4" />New recipe</Button>}
      </div>
    </div>
  )
}
