// Collaboration modes of the Tandemind (server: services/hub-modes.ts).
// `id` is sent as the x-hub-mode header.

export interface HubModeInfo {
  id: string
  label: string
  description: string
  cloudSeesPrompt: boolean
  cloudNote?: string
}

export const HUB_MODES: HubModeInfo[] = [
  {
    id: 'private',
    label: 'Private',
    description: 'Only your local model answers. If it fails you get an error, never a cloud answer.',
    cloudSeesPrompt: false,
  },
  {
    id: 'cloud',
    label: 'Cloud only',
    description: 'A free cloud model answers. Your local model is not used.',
    cloudSeesPrompt: true,
    cloudNote: 'Prompt goes to a cloud model.',
  },
  {
    id: 'draft-review',
    label: 'Local answers, cloud checks',
    description: 'Your local model drafts, a cloud model checks it for mistakes, your local model fixes them. Better answers; about twice as slow.',
    cloudSeesPrompt: true,
    cloudNote: 'Prompt and draft go to a cloud model.',
  },
  {
    id: 'cloud-review',
    label: 'Cloud answers, local checks',
    description: 'A cloud model answers, your local model checks it for mistakes, the cloud model fixes them. If the cloud is down your local model answers alone.',
    cloudSeesPrompt: true,
    cloudNote: 'Prompt goes to a cloud model first.',
  },
  {
    id: 'race',
    label: 'Race',
    description: 'Local and a cloud model answer at the same time; the first usable answer wins. Best for speed.',
    cloudSeesPrompt: true,
    cloudNote: 'Prompt goes to a cloud model.',
  },
  {
    id: 'escalate',
    label: 'Escalate',
    description: 'Local answers; the cloud only steps in if the answer is missing, cut off or unsure.',
    cloudSeesPrompt: true,
    cloudNote: 'Prompt goes to the cloud only when local falls short.',
  },
]

export const HUB_MODE_STORAGE_KEY = 'hub_mode'

export function readHubMode(): string {
  try {
    const v = localStorage.getItem(HUB_MODE_STORAGE_KEY) ?? ''
    return HUB_MODES.some(m => m.id === v) ? v : ''
  } catch {
    return ''
  }
}

export function writeHubMode(id: string): void {
  try {
    if (id) localStorage.setItem(HUB_MODE_STORAGE_KEY, id)
    else localStorage.removeItem(HUB_MODE_STORAGE_KEY)
  } catch { /* storage unavailable: the choice just won't persist */ }
}
