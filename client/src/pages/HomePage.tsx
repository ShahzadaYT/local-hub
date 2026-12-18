import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowRight, Bot, KeyRound, MessageSquare, Plug, type LucideIcon } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'
import { EngineAndSwitch, ErrorText, message } from './LocalPage'
import SetupPage from './SetupPage'
import { GetAModel } from '@/components/playground/start-panel'

const WAYS_IN: { to: string; icon: LucideIcon; title: string; text: string }[] = [
  { to: '/agent', icon: Bot, title: 'Agent', text: 'Give the built-in agent a folder and a job. Approve once per session.' },
  { to: '/playground', icon: MessageSquare, title: 'Chat', text: 'Talk to local models, free cloud models, or Smart Auto.' },
  { to: '/models/cloud', icon: KeyRound, title: 'Free cloud & local models', text: 'Link free LLM API keys, test working models, and load local weights.' },
  { to: '/connect', icon: Plug, title: 'Connect apps (MCP)', text: 'Link Antigravity, Claude, and ChatGPT to Tandemind.' },
]

function WaysIn() {
  return (
    <>
      <ul className="grid gap-4 md:grid-cols-2" aria-label="Where to start">
        {WAYS_IN.map(w => (
          <li key={w.to}>
            <Link to={w.to} className="group flex h-full min-h-44 flex-col justify-between rounded-3xl border bg-card p-6 transition-[border-color,box-shadow,transform] hover:border-primary/50 hover:shadow-md active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none">
              <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground motion-reduce:transition-none"><w.icon className="size-6" aria-hidden /></span>
              <span className="mt-6 block">
                <span className="flex items-center gap-2 text-lg font-semibold tracking-tight">{w.title}<ArrowRight className="size-4 text-primary opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none" aria-hidden /></span>
                <span className="mt-1 block text-sm text-muted-foreground text-pretty">{w.text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mb-10 mt-3 text-xs text-muted-foreground">
        Want a different model? <Link to="/models/local" className="rounded text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Choose your models</Link>
      </p>
    </>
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
  if ((!d.engine.path || d.models.installed.length === 0) && !(cloud.data?.cloudKeys ?? 0)) return <div className="space-y-6"><div className="max-w-3xl empty:hidden"><GetAModel /></div><SetupPage /></div>
  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader title="Home" description="What do you want to do?" divider={false} />
      <WaysIn />
      <h2 className="mb-3 text-sm font-semibold">On this PC</h2>
      <EngineAndSwitch />
    </div>
  )
}
