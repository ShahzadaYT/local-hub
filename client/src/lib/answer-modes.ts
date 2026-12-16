// How an answer is made: who answers first, and what the other side does. Two settings on the
// server (routePref and the default hub mode) make one of these; Home shows them as one choice.

export type AnswerModeId = 'local-first' | 'local-checked' | 'cloud-first' | 'cloud-checked' | 'private'

export interface AnswerMode {
  id: AnswerModeId
  label: string
  text: string
  note: string
  /** Does a prompt ever reach a cloud provider in this mode? */
  cloud: boolean
  pref: 'local-first' | 'cloud-first' | 'local-only'
  hubMode: '' | 'draft-review' | 'cloud-review'
}

export const ANSWER_MODES: AnswerMode[] = [
  { id: 'local-first', label: 'Local first', pref: 'local-first', hubMode: '', cloud: true,
    text: 'Your model answers. A cloud model steps in only if yours is busy, not loaded or fails.',
    note: 'Prompts leave this PC only when the cloud is needed.' },
  { id: 'local-checked', label: 'Local answers, cloud checks', pref: 'local-first', hubMode: 'draft-review', cloud: true,
    text: 'Your model drafts, a cloud model checks it for mistakes, your model fixes them. Better answers, about twice as slow.',
    note: 'Every prompt and draft goes to a cloud model.' },
  { id: 'cloud-first', label: 'Cloud first', pref: 'cloud-first', hubMode: '', cloud: true,
    text: 'Free cloud models answer first. Your model steps in if they are rate-limited or down.',
    note: 'Prompts go to cloud providers first.' },
  { id: 'cloud-checked', label: 'Cloud answers, local checks', pref: 'cloud-first', hubMode: 'cloud-review', cloud: true,
    text: 'A cloud model answers, your model checks it for mistakes, the cloud model fixes them.',
    note: 'Prompts go to a cloud model first.' },
  { id: 'private', label: 'Private: local only', pref: 'local-only', hubMode: '', cloud: false,
    text: 'Only your own model answers. Nothing is ever sent to the cloud.',
    note: 'Nothing leaves this machine. If the model cannot run, requests fail.' },
]

/** Which mode the two server settings add up to; null = a custom mix (Race or Escalate under Advanced). */
export function currentAnswerMode(pref: string | undefined, defaultMode: string | undefined): AnswerMode | null {
  const p = pref ?? 'local-first'
  const m = defaultMode ?? ''
  return ANSWER_MODES.find(a => a.pref === p && (p === 'local-only' ? true : a.hubMode === m)) ?? null
}
