import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Play, Plus, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { ConfirmButton } from '@/components/confirm-button'
import { toast } from '@/lib/toast'
import {
  addExtension, deleteExtension, formatLines, joinArgs, listExtensions, parseLines, setExtensionEnabled, splitArgs,
  summary, testExtensionById, updateExtension, type Extension, type ExtensionInput, type TestResult,
} from '@/lib/extensions'

// Settings > Extensions: tool servers (MCP) the agent in Chat can call. New ones
// start switched off; press Test first. Every call an agent makes to an
// extension tool still asks for approval in Chat, whatever is set here.

const BLANK = { name: '', transport: 'stdio' as 'stdio' | 'http', command: '', args: '', cwd: '', env: '', url: '', headers: '' }
type Form = typeof BLANK

function toInput(f: Form): ExtensionInput {
  return f.transport === 'stdio'
    ? { name: f.name.trim(), transport: 'stdio', command: f.command.trim(), args: splitArgs(f.args), ...(f.cwd.trim() ? { cwd: f.cwd.trim() } : {}), env: parseLines(f.env, '=') }
    : { name: f.name.trim(), transport: 'http', url: f.url.trim(), headers: parseLines(f.headers, ':') }
}
const toForm = (e: Extension): Form => ({
  name: e.name, transport: e.transport, command: e.command ?? '', args: joinArgs(e.args), cwd: e.cwd ?? '',
  env: formatLines(e.env, '='), url: e.url ?? '', headers: formatLines(e.headers, ':'),
})

function ExtensionForm({ initial, onSave, onCancel, saving, error }: { initial: Form; onSave: (f: Form) => void; onCancel: () => void; saving: boolean; error: string }) {
  const [f, setF] = useState<Form>(initial)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF(p => ({ ...p, [k]: v }))
  const ready = f.name.trim() !== '' && (f.transport === 'stdio' ? f.command.trim() !== '' : f.url.trim() !== '')
  return (
    <form className="space-y-3 rounded-md border p-4" onSubmit={e => { e.preventDefault(); if (ready && !saving) onSave(f) }}>
      <label className="block space-y-1"><span className="text-sm font-medium">Name</span>
        <Input value={f.name} onChange={e => set('name', e.target.value)} placeholder="Files" maxLength={60} />
      </label>
      <div role="radiogroup" aria-label="Type" className="inline-flex gap-1 rounded-md border p-0.5 text-sm">
        {([['stdio', 'Command on this PC'], ['http', 'Web address']] as const).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={f.transport === id} onClick={() => set('transport', id)}
            className={`rounded px-3 py-1 ${f.transport === id ? 'bg-muted font-medium' : 'text-muted-foreground'}`}>{label}</button>
        ))}
      </div>
      {f.transport === 'stdio' ? (
        <>
          <label className="block space-y-1"><span className="text-sm font-medium">Command</span>
            <Input className="font-mono text-xs" value={f.command} onChange={e => set('command', e.target.value)} placeholder="npx" spellCheck={false} />
          </label>
          <label className="block space-y-1"><span className="text-sm font-medium">Arguments</span>
            <Input className="font-mono text-xs" value={f.args} onChange={e => set('args', e.target.value)} placeholder="-y @modelcontextprotocol/server-filesystem C:\Users\you\docs" spellCheck={false} />
          </label>
          <label className="block space-y-1"><span className="text-sm font-medium">Start folder <span className="font-normal text-muted-foreground">(optional)</span></span>
            <Input className="font-mono text-xs" value={f.cwd} onChange={e => set('cwd', e.target.value)} spellCheck={false} />
          </label>
          <label className="block space-y-1"><span className="text-sm font-medium">Environment <span className="font-normal text-muted-foreground">(KEY=value per line; stored encrypted)</span></span>
            <Textarea rows={2} className="font-mono text-xs" value={f.env} onChange={e => set('env', e.target.value)} spellCheck={false} />
          </label>
        </>
      ) : (
        <>
          <label className="block space-y-1"><span className="text-sm font-medium">URL</span>
            <Input className="font-mono text-xs" value={f.url} onChange={e => set('url', e.target.value)} placeholder="https://example.com/mcp" spellCheck={false} />
          </label>
          <label className="block space-y-1"><span className="text-sm font-medium">Headers <span className="font-normal text-muted-foreground">(Name: value per line; stored encrypted)</span></span>
            <Textarea rows={2} className="font-mono text-xs" value={f.headers} onChange={e => set('headers', e.target.value)} spellCheck={false} />
          </label>
        </>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!ready || saving}>{saving ? 'Saving…' : 'Save'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

export function ExtensionsPanel() {
  const qc = useQueryClient()
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['extensions'], queryFn: listExtensions })
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [tests, setTests] = useState<Record<string, TestResult | 'running'>>({})
  const refresh = () => qc.invalidateQueries({ queryKey: ['extensions'] })

  const save = async (f: Form) => {
    setSaving(true); setError('')
    try {
      if (editing === 'new') await addExtension(toInput(f))
      else await updateExtension(editing!, toInput(f))
      setEditing(null); await refresh()
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save') } finally { setSaving(false) }
  }
  const test = async (id: string) => {
    setTests(t => ({ ...t, [id]: 'running' }))
    try { const r = await testExtensionById(id); setTests(t => ({ ...t, [id]: r })) }
    catch (e) { setTests(t => ({ ...t, [id]: { ok: false, error: e instanceof Error ? e.message : 'Test failed' } })) }
  }
  const toggle = (e: Extension, on: boolean) => setExtensionEnabled(e.id, on).then(refresh).catch(() => toast.error('Could not change it'))

  const list = data ?? []
  return (
    <div className="space-y-4">
      <div className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-xs text-muted-foreground">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <p>A command extension is a program this app starts on your PC, with your permissions. Only add ones you trust. New extensions start switched off: press Test, then switch on. Chat's Agent can use the tools of switched-on extensions, and it always asks you before each call.</p>
      </div>
      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {isError && <p role="alert" className="text-sm text-destructive">Could not load extensions. <button className="underline" onClick={() => void refetch()}>Retry</button></p>}
      {!isLoading && !isError && list.length === 0 && editing !== 'new' && <p className="py-4 text-sm text-muted-foreground">No extensions yet.</p>}
      <ul className="divide-y rounded-md border empty:hidden">
        {list.map(e => {
          const t = tests[e.id]
          return (
            <li key={e.id} className="p-3">
              {editing === e.id ? (
                <ExtensionForm initial={toForm(e)} onSave={f => void save(f)} onCancel={() => { setEditing(null); setError('') }} saving={saving} error={error} />
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{e.name}</p>
                      <p className="truncate font-mono text-xs text-muted-foreground" title={summary(e)}>{summary(e)}</p>
                    </div>
                    <Button size="sm" variant="outline" disabled={t === 'running'} onClick={() => void test(e.id)}><Play className="size-3.5" />{t === 'running' ? 'Testing…' : 'Test'}</Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Edit ${e.name}`} title="Edit" onClick={() => { setEditing(e.id); setError('') }}><Pencil className="size-4" /></Button>
                    <ConfirmButton size="xs" aria-label={`Delete ${e.name}`} title="Delete" onConfirm={() => deleteExtension(e.id).then(refresh).catch(() => toast.error('Could not delete it'))}>Delete</ConfirmButton>
                    <Switch size="sm" aria-label={`Use ${e.name} in Agent`} checked={e.enabled} onCheckedChange={on => void toggle(e, on)} />
                  </div>
                  {t && t !== 'running' && (t.ok ? (
                    <div className="mt-2 text-xs" role="status">
                      <p className="text-muted-foreground">Works: {t.tools.length} tool{t.tools.length === 1 ? '' : 's'} in {t.ms} ms</p>
                      <ul className="mt-1 space-y-0.5">{t.tools.map(x => <li key={x.name}><span className="font-mono">{x.name}</span>{x.description && <span className="text-muted-foreground"> — {x.description}</span>}</li>)}</ul>
                    </div>
                  ) : <p role="alert" className="mt-2 text-xs text-destructive">Failed: {t.error}</p>)}
                </>
              )}
            </li>
          )
        })}
      </ul>
      {editing === 'new'
        ? <ExtensionForm initial={BLANK} onSave={f => void save(f)} onCancel={() => { setEditing(null); setError('') }} saving={saving} error={error} />
        : <Button size="sm" variant="outline" onClick={() => { setEditing('new'); setError('') }}><Plus className="size-4" />Add extension</Button>}
    </div>
  )
}
