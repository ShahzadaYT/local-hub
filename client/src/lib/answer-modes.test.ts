import { describe, expect, it } from 'vitest'
import { ANSWER_MODES, currentAnswerMode } from './answer-modes'

describe('answer modes', () => {
  it('has the four ways to combine local and cloud, plus private', () => {
    expect(ANSWER_MODES.map(m => m.id)).toEqual(['local-first', 'private', 'cloud-first', 'local-checked', 'cloud-checked'])
    expect(ANSWER_MODES.filter(m => !m.cloud).map(m => m.id)).toEqual(['private'])
  })

  it('reads the mode from the two server settings', () => {
    expect(currentAnswerMode('local-first', '')?.id).toBe('local-first')
    expect(currentAnswerMode('local-first', 'draft-review')?.id).toBe('local-checked')
    expect(currentAnswerMode('cloud-first', '')?.id).toBe('cloud-first')
    expect(currentAnswerMode('cloud-first', 'cloud-review')?.id).toBe('cloud-checked')
    expect(currentAnswerMode('local-only', 'draft-review')?.id).toBe('private')
    expect(currentAnswerMode(undefined, undefined)?.id).toBe('local-first')
  })

  it('says custom for a mix it does not offer (race, escalate)', () => {
    expect(currentAnswerMode('local-first', 'race')).toBeNull()
    expect(currentAnswerMode('cloud-first', 'draft-review')).toBeNull()
  })

  it('every mode maps back to itself', () => {
    for (const m of ANSWER_MODES) expect(currentAnswerMode(m.pref, m.hubMode)?.id).toBe(m.id)
  })
})
