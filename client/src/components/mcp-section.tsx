import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { apiFetch } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { toast } from '@/lib/toast'

// Connect apps > MCP: let Claude, Antigravity and other MCP apps use Tandemind as a tool.
// The text on screen shows YOUR_KEY; Copy puts the real key in, so it can be pasted as it is.

export const mcpGuides = (origin: string, key: string) => {
  const url = `${origin}/mcp`
  const bearer = `Bearer ${key}`
  const json = (server: object) => JSON.stringify({ mcpServers: { tandemind: server } }, null, 2)
  return [
    { name: 'Claude Code', hint: 'Paste into a terminal once. Then ask Claude: "get a second opinion from Tandemind".',
      text: `claude mcp add --scope user --transport http tandemind ${url} --header "Authorization: ${bearer}"` },
    { name: 'Claude Desktop', hint: 'Settings > Developer > Edit Config, paste it in, restart Claude. Needs Node.js installed.',
      text: json({ command: 'npx', args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${TANDEMIND_AUTH}'], env: { TANDEMIND_AUTH: bearer } }) },
    { name: 'Antigravity', hint: 'Agent panel > ... > MCP Servers > Manage > View raw config, paste it in, press Refresh.',
      text: json({ serverUrl: url, headers: { Authorization: bearer } }) },
    { name: 'ChatGPT / Codex (MCP)', hint: 'Add to ~/.codex/config.toml (or your MCP client config) so ChatGPT/Codex can call Tandemind.',
      text: `[mcp_servers.tandemind]\nurl = "${url}"\nbearer_token_env_var = "TANDEMIND_API_KEY"\n# Set TANDEMIND_API_KEY="${key}"` },
  ]
}

export function McpSection({ origin }: { origin: string }) {
  const qc = useQueryClient()
  const [copied, setCopied] = useState('')
  const { data } = useQuery<{ enabled: boolean }>({ queryKey: ['enable-mcp'], queryFn: () => apiFetch('/api/settings/enable-mcp') })
  const { data: keyData } = useQuery<{ apiKey: string }>({ queryKey: ['unified-key'], queryFn: () => apiFetch('/api/settings/api-key') })
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => apiFetch('/api/settings/enable-mcp', { method: 'PUT', body: JSON.stringify({ enabled }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['enable-mcp'] }),
  })
  const on = toggle.isPending ? toggle.variables : data?.enabled === true
  const apps = useQuery<{ id: string; name: string; found: boolean; connected: boolean }[]>({ queryKey: ['mcp-apps'], queryFn: () => apiFetch('/api/mcp-apps') })
  const connect = useMutation({
    mutationFn: (v: { id: string; connected: boolean; name: string }) => apiFetch(`/api/mcp-apps/${v.id}`, { method: 'POST', body: JSON.stringify({ connected: v.connected }) }),
    onSuccess: (_r, v) => {
      toast.success(v.connected ? `Connected. Restart ${v.name} once and it is ready.` : `Disconnected from ${v.name}.`)
      void qc.invalidateQueries({ queryKey: ['mcp-apps'] })
      void qc.invalidateQueries({ queryKey: ['enable-mcp'] })
    },
  })
  const list = Array.isArray(apps.data) ? apps.data : []
  const shown = mcpGuides(origin, 'YOUR_KEY')
  const copy = async (i: number, name: string) => {
    if (!keyData?.apiKey || !(await copyText(mcpGuides(origin, keyData.apiKey)[i]!.text))) return void toast.error('Could not copy it')
    setCopied(name)
    setTimeout(() => setCopied(''), 1500)
  }
  return (
    <section className="rounded-3xl border bg-card p-5" aria-label="MCP">
      <label className="flex items-start justify-between gap-6">
        <span className="min-w-0">
          <span className="block text-sm font-medium">Use Tandemind from Claude, Antigravity &amp; ChatGPT (MCP)</span>
          <span className="mt-0.5 block text-xs text-muted-foreground text-pretty">They get three tools: ask the model on your PC, ask a free cloud model, and get a second opinion on their work. They cannot change your settings or touch your files.</span>
        </span>
        <Switch aria-label="Turn on MCP" checked={on} disabled={!data || toggle.isPending} onCheckedChange={v => toggle.mutate(v)} />
      </label>
      {list.length > 0 && (
        <ul className="mt-4 divide-y rounded-2xl border" aria-label="Apps">
          {list.map(a => (
            <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="min-w-0">
                <span className="block text-sm font-medium">{a.name}</span>
                <span className={`block text-xs ${a.connected ? 'text-primary' : 'text-muted-foreground'}`}>
                  {a.connected ? 'Connected. If you just did this, restart the app once.' : a.found ? 'Found on this PC' : 'Not found on this PC'}
                </span>
              </span>
              <Button
                size="sm" variant={a.connected ? 'ghost' : 'default'} className="min-w-28"
                disabled={(!a.found && !a.connected) || connect.isPending}
                aria-label={`${a.connected ? 'Disconnect' : 'Connect'} ${a.name}`}
                onClick={() => connect.mutate({ id: a.id, name: a.name, connected: !a.connected })}
              >
                {a.connected ? 'Disconnect' : 'Connect'}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {on && (
        <details className="mt-4">
        <summary className="w-fit cursor-pointer rounded-md py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Set it up by hand instead</summary>
        <div className="mt-4 space-y-5">
          {shown.map((g, i) => (
            <div key={g.name}>
              <div className="mb-1.5 flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-medium">{g.name}</h3>
                  <p className="text-xs text-muted-foreground">{g.hint}</p>
                </div>
                <Button variant="outline" size="sm" onClick={() => void copy(i, g.name)} aria-label={`Copy setup for ${g.name}`}>{copied === g.name ? 'Copied' : 'Copy'}</Button>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed"><code>{g.text}</code></pre>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Copy puts your real key in. Treat what you paste like a password. Keep Tandemind open while you use it.</p>
        </div>
        </details>
      )}
    </section>
  )
}
