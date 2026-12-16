import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, Pause, Play, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { ConfirmButton } from '@/components/confirm-button'
import { AgentPanel } from '@/components/playground/agent-panel'
import { toast } from '@/lib/toast'
import { listRecipes, type Recipe } from '@/lib/recipes'
import {
  DAYS, addSchedule, deleteSchedule, listSchedules, runScheduleNow, setScheduleEnabled, statusText, whenText,
  type Schedule, type When,
} from '@/lib/schedules'

// Chat > Scheduled: recipes that run on a timer. A scheduled run is an
// ordinary agent run, so it stops and waits here for Approve / Refuse; the
// server files it in History when it ends.

const select = 'h-9 w-full rounded-md border bg-background px-2 text-sm'

function ScheduleForm({ recipes, onSaved, onCancel }: { recipes: Recipe[]; onSaved: () => void; onCancel: () => void }) {
  const [recipeId, setRecipeId] = useState(recipes[0].id)
  const [every, setEvery] = useState<When['every']>('day')
  const [time, setTime] = useState('09:00')
  const [day, setDay] = useState(1)
  const [hours, setHours] = useState(6)
  const [values, setValues] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const recipe = recipes.find(r => r.id === recipeId) ?? recipes[0]
  const ready = recipe.params.every(p => (values[p] ?? '').trim()) && (every === 'hours' || time !== '')
  const save = async () => {
    setSaving(true); setError('')
    const when: When = every === 'hours' ? { every, hours } : every === 'day' ? { every, time } : { every, time, day }
    try { await addSchedule({ recipeId, values, when }); onSaved() }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); setSaving(false) }
  }
  return (
    <form className="space-y-3 rounded-md border p-4" onSubmit={e => { e.preventDefault(); if (ready && !saving) void save() }}>
      <label className="block space-y-1"><span className="text-sm font-medium">Recipe</span>
        <select autoFocus className={select} value={recipeId} onChange={e => { setRecipeId(e.target.value); setValues({}) }}>
          {recipes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </label>
      {recipe.params.map(p => (
        <label key={p} className="block space-y-1"><span className="font-mono text-xs">{`{${p}}`}</span>
          <Input value={values[p] ?? ''} onChange={e => setValues(v => ({ ...v, [p]: e.target.value }))} />
        </label>
      ))}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1"><span className="text-sm font-medium">Repeat</span>
          <select className={select} value={every} onChange={e => setEvery(e.target.value as When['every'])}>
            <option value="day">Every day</option>
            <option value="week">Every week</option>
            <option value="hours">Every few hours</option>
          </select>
        </label>
        {every === 'week' && (
          <label className="block space-y-1"><span className="text-sm font-medium">Day</span>
            <select className={select} value={day} onChange={e => setDay(Number(e.target.value))}>
              {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          </label>
        )}
        {every === 'hours' ? (
          <label className="block space-y-1"><span className="text-sm font-medium">Hours between runs</span>
            <Input type="number" min={1} max={168} value={hours} onChange={e => setHours(Math.min(168, Math.max(1, Math.round(Number(e.target.value)) || 1)))} />
          </label>
        ) : (
          <label className="block space-y-1"><span className="text-sm font-medium">Time</span>
            <Input type="time" value={time} onChange={e => setTime(e.target.value)} />
          </label>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!ready || saving}>{saving ? 'Saving…' : 'Save schedule'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

type LoginItem = { get: () => Promise<boolean>; set: (open: boolean) => Promise<unknown> }

/** Desktop app only: schedules run while Local Hub is in the tray, so starting it with Windows is what makes them dependable. */
function StartWithWindows() {
  const bridge = (window as unknown as { __FREEAPI_LOGIN_ITEM__?: LoginItem }).__FREEAPI_LOGIN_ITEM__
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['login-item'], queryFn: () => bridge!.get(), enabled: !!bridge })
  if (!bridge || data === undefined) return null
  const set = (on: boolean) => {
    bridge.set(on).then(() => qc.invalidateQueries({ queryKey: ['login-item'] }), () => toast.error('Could not change that setting'))
  }
  return (
    <label className="flex items-center justify-between gap-4 rounded-md border p-3">
      <span className="min-w-0">
        <span className="block text-sm font-medium">Start Local Hub with Windows</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">It starts quietly in the tray, so scheduled tasks run without you opening it.</span>
      </span>
      <Switch checked={data} onCheckedChange={set} aria-label="Start Local Hub with Windows" />
    </label>
  )
}

export function SchedulesTab({ onMakeRecipe }: { onMakeRecipe: () => void }) {
  const qc = useQueryClient()
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['schedules'], queryFn: listSchedules, refetchInterval: 5000, staleTime: 0 })
  const { data: recipes } = useQuery({ queryKey: ['recipes'], queryFn: listRecipes })
  const [adding, setAdding] = useState(false)
  const [viewing, setViewing] = useState<string | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['schedules'] })
  const act = (p: Promise<unknown>) => p.then(refresh).catch(e => toast.error(e instanceof Error ? e.message : 'That did not work'))
  const runNow = (s: Schedule) => runScheduleNow(s.id).then(r => { setViewing(r.id); void refresh() }).catch(e => toast.error(e instanceof Error ? e.message : 'Could not start it'))

  if (viewing) {
    return (
      <div className="flex h-[70dvh] flex-col rounded-md border">
        <AgentPanel key={viewing} model="auto" mode="" onSaved={() => {}} attach={{ runId: viewing }} backLabel="Back to scheduled" onBack={() => { setViewing(null); void refresh() }} />
      </div>
    )
  }
  const list = data ?? []
  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-sm text-muted-foreground">
        Run a recipe by itself, daily, weekly or every few hours. It still waits for you before it writes a file or runs a command, and the result lands in Chat &gt; History. You can close the window and they still run, as long as Local Hub is in the tray. A time it was quit or the PC was asleep for shows as missed.
      </p>
      <StartWithWindows />
      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {isError && <p role="alert" className="text-sm text-destructive">Could not load schedules. <button className="underline" onClick={() => void refetch()}>Retry</button></p>}
      {!isLoading && !isError && list.length === 0 && !adding && <p className="py-4 text-sm text-muted-foreground">Nothing is scheduled.</p>}
      <ul className="divide-y rounded-md border empty:hidden">
        {list.map(s => {
          const name = s.recipe ?? 'Deleted recipe'
          return (
            <li key={s.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium break-words">{name}{!s.enabled && <span className="ms-2 rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">Paused</span>}</p>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {whenText(s.when)}{s.enabled && <> · next {new Date(s.nextAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</>}
                </p>
                {s.lastStatus && (
                  <p className={`mt-1 text-xs ${s.lastStatus === 'error' ? 'text-destructive' : 'text-muted-foreground'}`} role="status">
                    {statusText(s)}{s.lastMessage && `: ${s.lastMessage}`}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1">
                {s.runId
                  ? <Button size="sm" onClick={() => setViewing(s.runId!)}><Eye className="size-3.5" />Open run</Button>
                  : <Button size="sm" variant="outline" disabled={!s.recipe} onClick={() => void runNow(s)}><Play className="size-3.5" />Run now</Button>}
                <Button size="icon-sm" variant="ghost" aria-label={`${s.enabled ? 'Pause' : 'Resume'} ${name}`} title={s.enabled ? 'Pause' : 'Resume'} onClick={() => void act(setScheduleEnabled(s.id, !s.enabled))}>
                  {s.enabled ? <Pause className="size-4" /> : <Play className="size-4" />}
                </Button>
                <ConfirmButton size="xs" aria-label={`Delete schedule for ${name}`} title="Delete" onConfirm={() => void act(deleteSchedule(s.id))}>Delete</ConfirmButton>
              </div>
            </li>
          )
        })}
      </ul>
      {adding && recipes?.length
        ? <ScheduleForm recipes={recipes} onSaved={() => { setAdding(false); void refresh() }} onCancel={() => setAdding(false)} />
        : recipes?.length === 0
          ? <p className="text-sm text-muted-foreground"><button type="button" className="underline" onClick={onMakeRecipe}>Make a recipe first</button>, then schedule it here.</p>
          : <Button size="sm" variant="outline" disabled={!recipes} onClick={() => setAdding(true)}><Plus className="size-4" />New schedule</Button>}
    </div>
  )
}
