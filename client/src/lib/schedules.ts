// Activity > Scheduled: client side of /api/schedules.
import { apiFetch } from './api'
import { STATUS_LABEL, type AgentRun, type RunStatus } from './agent'

export type When =
  | { every: 'hours'; hours: number }
  | { every: 'day'; time: string }
  | { every: 'week'; time: string; day: number }

export interface Schedule {
  id: string
  recipeId: string
  recipe: string | null
  when: When
  enabled: boolean
  nextAt: number
  lastAt?: number
  lastStatus?: RunStatus | 'missed' | 'interrupted'
  lastMessage?: string
  runId?: string
  /** its run has stopped to ask for approval */
  waiting?: boolean
}

export const listSchedules = () => apiFetch<Schedule[]>('/api/schedules')
export const addSchedule = (b: { recipeId: string; values: Record<string, string>; when: When }) =>
  apiFetch<Schedule>('/api/schedules', { method: 'POST', body: JSON.stringify(b) })
export const setScheduleEnabled = (id: string, enabled: boolean) =>
  apiFetch(`/api/schedules/${id}/enabled`, { method: 'POST', body: JSON.stringify({ enabled }) })
export const runScheduleNow = (id: string) => apiFetch<AgentRun>(`/api/schedules/${id}/run`, { method: 'POST', body: '{}' })
export const deleteSchedule = (id: string) => apiFetch(`/api/schedules/${id}`, { method: 'DELETE' })

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function whenText(w: When): string {
  if (w.every === 'hours') return w.hours === 1 ? 'Every hour' : `Every ${w.hours} hours`
  return w.every === 'day' ? `Every day at ${w.time}` : `Every ${DAYS[w.day]} at ${w.time}`
}

export function statusText(s: Pick<Schedule, 'lastStatus' | 'runId' | 'waiting'>): string {
  if (s.waiting) return 'Waiting for your approval'
  if (s.runId) return 'Running now'
  if (s.lastStatus === 'missed') return 'Missed'
  if (s.lastStatus === 'interrupted') return 'Interrupted'
  return s.lastStatus ? `Last run: ${STATUS_LABEL[s.lastStatus]}` : ''
}
