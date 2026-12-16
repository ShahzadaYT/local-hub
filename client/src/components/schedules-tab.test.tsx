import { describe, expect, it } from 'vitest'
import { statusText, whenText } from '@/lib/schedules'

describe('schedule labels', () => {
  it('says when it runs', () => {
    expect(whenText({ every: 'hours', hours: 1 })).toBe('Every hour')
    expect(whenText({ every: 'hours', hours: 6 })).toBe('Every 6 hours')
    expect(whenText({ every: 'day', time: '09:00' })).toBe('Every day at 09:00')
    expect(whenText({ every: 'week', time: '18:30', day: 5 })).toBe('Every Friday at 18:30')
  })
  it('says how the last one went, and a live run wins', () => {
    expect(statusText({ lastStatus: 'missed' })).toBe('Missed')
    expect(statusText({ lastStatus: 'done' })).toBe('Last run: Done')
    expect(statusText({ lastStatus: 'done', runId: 'x' })).toBe('Running now')
    expect(statusText({ runId: 'x', waiting: true })).toBe('Waiting for your approval')
    expect(statusText({})).toBe('')
  })
})
