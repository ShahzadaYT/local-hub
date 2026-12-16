import { useQuery } from '@tanstack/react-query'
import { listSchedules } from '@/lib/schedules'

/** How many scheduled tasks are stopped waiting for the person. Draws nothing at zero. */
export function WaitingBadge() {
  const { data } = useQuery({ queryKey: ['schedules'], queryFn: listSchedules, refetchInterval: 10_000, retry: false })
  const n = Array.isArray(data) ? data.filter(s => s.waiting).length : 0
  if (n === 0) return null
  return (
    <span className="ms-auto inline-flex min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[11px] font-medium text-black tabular-nums">
      {n}<span className="sr-only"> waiting for your approval</span>
    </span>
  )
}
