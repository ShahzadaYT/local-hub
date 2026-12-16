import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowRight, Bot, Cpu, MessageSquare, type LucideIcon } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'
import { EngineAndSwitch, ErrorText, message } from './LocalPage'
import SetupPage from './SetupPage'

const WAYS_IN: { to: string; icon: LucideIcon; title: string; text: string }[] = [
  { to: '/playground', icon: MessageSquare, title: 'Ask something', text: 'Chat with a model on this PC or in the cloud.' },
  { to: '/agent', icon: Bot, title: 'Get something done', text: 'Give the agent a folder and a job. It asks before it changes anything.' },
  { to: '/models/local', icon: Cpu, title: 'Choose your models', text: 'Load one from this PC, find ones you already have, or add free cloud ones.' },
]

function WaysIn() {
  return (
    <ul className="mb-8 grid gap-3 md:grid-cols-3" aria-label="Where to start">
      {WAYS_IN.map(w => (
        <li key={w.to}>
          <Link to={w.to} className="group flex h-full flex-col rounded-2xl border bg-card p-4 transition-[border-color,box-shadow,transform] hover:border-primary/40 hover:shadow-sm active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none">
            <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary"><w.icon className="size-5" aria-hidden /></span>
            <span className="mt-3 flex items-center gap-1.5 text-sm font-medium">{w.title}<ArrowRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none" aria-hidden /></span>
            <span className="mt-1 text-xs text-muted-foreground text-pretty">{w.text}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

// Home. A PC with no engine or no model gets the three set-up steps; after that it is
// the status screen: what is running, where answers come from, and a button that proves it works.
export default function HomePage() {
  const setup = useQuery({
    queryKey: ['setup'],
    queryFn: () => apiFetch<{ engine: { path: string | null }; models: { installed: unknown[]; downloads: Record<string, { status: string }> } }>('/api/setup'),
    refetchInterval: q => (q.state.data && Object.values(q.state.data.models.downloads).some(d => d.status === 'downloading') ? 1000 : 10_000),
  })
  // Free cloud models or a provider key are enough to start: no download is forced on anyone.
  const cloud = useQuery({ queryKey: ['local-status'], queryFn: () => apiFetch<{ cloudKeys?: number }>('/api/local/status') })
  const d = setup.data
  if (setup.isPending) return <div className="h-40 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" aria-label="Loading" />
  if (!d) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4">
        <ErrorText>Could not read the state of this PC: {message(setup.error)}</ErrorText>
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void setup.refetch()}>Try again</Button>
      </div>
    )
  }
  if ((!d.engine.path || d.models.installed.length === 0) && !(cloud.data?.cloudKeys ?? 0)) return <SetupPage />
  return (
    <div>
      <PageHeader title="Home" description="What do you want to do?" divider={false} />
      <WaysIn />
      <h2 className="mb-3 text-sm font-semibold">What is running, and where answers come from</h2>
      <EngineAndSwitch />
    </div>
  )
}
