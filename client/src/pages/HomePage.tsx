import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'
import { EngineAndSwitch, ErrorText, message } from './LocalPage'
import SetupPage from './SetupPage'

// Home. A PC with no engine or no model gets the three set-up steps; after that it is
// the status screen: what is running, where answers come from, and a button that proves it works.
export default function HomePage() {
  const setup = useQuery({
    queryKey: ['setup'],
    queryFn: () => apiFetch<{ engine: { path: string | null }; models: { installed: unknown[]; downloads: Record<string, { status: string }> } }>('/api/setup'),
    refetchInterval: q => (q.state.data && Object.values(q.state.data.models.downloads).some(d => d.status === 'downloading') ? 1000 : 10_000),
  })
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
  if (!d.engine.path || d.models.installed.length === 0) return <SetupPage />
  return (
    <div>
      <PageHeader title="Home" description="What is running, and where answers come from." divider={false} />
      <EngineAndSwitch />
    </div>
  )
}
