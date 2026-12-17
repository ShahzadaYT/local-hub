import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FolderSearch } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ChooseFolderButton } from '@/components/choose-folder-button'
import { apiFetch } from '@/lib/api'

interface ScanResult { found: { name: string; sizeMiB: number }[] }

/** "I already have models": point at a folder, see what is in it, and Tandemind uses them where they are. */
export function ScanModels() {
  const qc = useQueryClient()
  const [folder, setFolder] = useState('')
  const scan = useMutation({
    mutationFn: (path: string) => apiFetch<ScanResult>('/api/engine/scan', { method: 'POST', body: JSON.stringify({ folder: path }) }),
    meta: { silenceToast: true },
    onSuccess: r => { if (r.found.length > 0) void qc.invalidateQueries() },
  })
  const run = (path: string) => { if (path.trim() && !scan.isPending) scan.mutate(path.trim()) }
  const r = scan.data
  return (
    <section className="rounded-lg border bg-card p-4" aria-labelledby="scan-models-title">
      <h3 id="scan-models-title" className="text-sm font-semibold">Already have models on this PC?</h3>
      <p className="mt-0.5 max-w-prose text-xs text-muted-foreground">Pick the folder they are in (from Unsloth, LM Studio or anywhere else) and press Scan. They are used where they are: nothing is copied or downloaded.</p>
      <form className="mt-3 flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); run(folder) }}>
        <Input className="h-8 min-w-48 flex-1 font-mono text-xs" value={folder} onChange={e => setFolder(e.target.value)} aria-label="Folder to scan for models" placeholder="D:\models" spellCheck={false} />
        <ChooseFolderButton current={folder} onPick={f => { setFolder(f); run(f) }} />
        <Button type="submit" size="sm" disabled={!folder.trim() || scan.isPending}><FolderSearch className="size-4" />{scan.isPending ? 'Scanning…' : 'Scan'}</Button>
      </form>
      <div aria-live="polite">
        {scan.isError && <p role="alert" className="mt-2 text-xs text-destructive">{scan.error.message}</p>}
        {r && r.found.length === 0 && <p className="mt-2 text-xs text-muted-foreground">No chat models found in that folder. Tandemind runs .gguf files; image, video and audio models are skipped.</p>}
        {r && r.found.length > 0 && (
          <div className="mt-2 text-xs">
            <p className="font-medium">Found {r.found.length === 1 ? '1 model' : `${r.found.length} models`}. They are ready under Models &gt; On this PC.</p>
            <ul className="mt-1 space-y-0.5 text-muted-foreground">
              {r.found.map(m => <li key={m.name}><span className="font-mono">{m.name}</span> · {(m.sizeMiB / 1024).toFixed(1)} GB</li>)}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}
