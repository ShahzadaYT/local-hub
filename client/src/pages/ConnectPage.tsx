import { McpSection } from '@/components/mcp-section'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'
import { UnifiedKeySection } from '@/components/keys/unified-key-section'
import { ClientProfilesSection } from '@/components/keys/client-profiles-section'
import { copyText } from '@/lib/clipboard'
import { toast } from '@/lib/toast'

// Tandemind as the server other apps talk to (what FreeLLMAPI used to be for).
const origin = import.meta.env.DEV
  ? `http://${window.location.hostname}:${__SERVER_PORT__}`
  : window.location.origin

export const connectGuides = (base: string) => [
  { name: 'Apps that ask for an OpenAI-compatible server', hint: 'Cursor, Cline, Continue, OpenCode, Open WebUI, most others', text: `Base URL:  ${base}/v1\nAPI key:   YOUR_KEY\nModel:     auto` },
  { name: 'Claude Code', hint: 'Paste into PowerShell, then start claude in the same window', text: `$env:ANTHROPIC_BASE_URL = "${base}"\n$env:ANTHROPIC_AUTH_TOKEN = "YOUR_KEY"\nclaude` },
  { name: 'ChatGPT / Codex CLI', hint: 'Use Tandemind as your OpenAI-compatible provider', text: `codex --config model_provider=tandemind --config model=auto\n# Or set:\n$env:OPENAI_BASE_URL = "${base}/v1"\n$env:OPENAI_API_KEY = "YOUR_KEY"` },
  { name: 'Python (openai package)', hint: 'Your own scripts and tools', text: `from openai import OpenAI\nclient = OpenAI(base_url="${base}/v1", api_key="YOUR_KEY")\nr = client.chat.completions.create(model="auto", messages=[{"role": "user", "content": "Hello"}])` },
]

function Guide({ name, hint, text }: { name: string; hint: string; text: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    if (!await copyText(text)) return void toast.error('Could not copy')
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div>
      <div className="mb-1.5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-medium">{name}</h3>
          <p className="text-xs text-muted-foreground">{hint}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void copy()} aria-label={`Copy settings for ${name}`}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed"><code>{text}</code></pre>
    </div>
  )
}

export default function ConnectPage() {
  return (
    <div>
      <PageHeader
        title="Connect apps"
        description="Use Tandemind's models in your other apps. One address, one key. Keep Tandemind open while they run."
      />
      <div className="space-y-8">
        <UnifiedKeySection />
        <section className="space-y-5">
          <p className="text-xs text-muted-foreground">Replace <code className="font-mono">YOUR_KEY</code> with the key above.</p>
          {connectGuides(origin).map(g => <Guide key={g.name} {...g} />)}
        </section>
        <McpSection origin={origin} />
        <ClientProfilesSection />
      </div>
    </div>
  )
}
