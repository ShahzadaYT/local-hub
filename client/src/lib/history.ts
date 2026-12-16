// Chat > History: search hits, the pure helpers (export, filename, time label)
// and the one extra API call. Everything else reuses playground-conversations.
import { apiFetch } from './api'
import type { ChatMessage, Conversation, RelativeTimeKey } from './playground-conversations'

export interface ConversationHit {
  id: number
  title: string
  model: string | null
  /** every model that answered a turn, in order of first appearance */
  models: string[]
  messageCount: number
  snippet: string
  createdAt: number
  updatedAt: number
}

export function searchConversations(q: string): Promise<ConversationHit[]> {
  return apiFetch<ConversationHit[]>(`/api/conversations/search?q=${encodeURIComponent(q)}`)
}

export function timeLabel(key: RelativeTimeKey, count: number): string {
  switch (key) {
    case 'justNow': return 'just now'
    case 'minutesAgo': return `${count} min ago`
    case 'hoursAgo': return `${count} h ago`
    default: return `${count} d ago`
  }
}

/** Short model name for a chip: "groq/llama-3.3-70b" -> "llama-3.3-70b". */
export function shortModel(model: string): string {
  return model.split('/').pop() || model
}

export function exportFilename(title: string, ext: 'md' | 'json'): string {
  const base = (title || 'conversation').replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'conversation'
  return `${base}.${ext}`
}

function turnModel(m: ChatMessage): string {
  const model = m.meta?.model
  if (!model) return ''
  const short = shortModel(model)
  return m.meta?.platform ? `${m.meta.platform} / ${short}` : short
}

/** A readable Markdown transcript; each assistant turn names the model that wrote it. */
export function conversationToMarkdown(c: Pick<Conversation, 'title' | 'messages' | 'createdAt' | 'systemPrompt'>): string {
  const out = [`# ${c.title || 'Conversation'}`, '', `_Exported from Local Hub. Started ${new Date(c.createdAt).toLocaleString()}._`, '']
  if (c.systemPrompt) out.push('> **System prompt:** ' + c.systemPrompt.replace(/\n/g, '\n> '), '')
  for (const m of c.messages) {
    if (m.role === 'user') out.push('## You', '', m.content, '')
    else {
      const who = turnModel(m)
      out.push(`## Assistant${who ? ` (${who})` : ''}`, '', m.content, '')
    }
  }
  return out.join('\n')
}

export function conversationToJson(c: Conversation): string {
  return JSON.stringify(c, null, 2)
}

export function downloadText(filename: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
