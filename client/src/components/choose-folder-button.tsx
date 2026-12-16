import { FolderOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Picker = (start: string) => Promise<string | null>

/** Opens the system folder picker. Desktop app only: a browser cannot learn a folder's full path, so it renders nothing there. */
export function ChooseFolderButton({ current, onPick }: { current: string; onPick: (folder: string) => void }) {
  const pick = (window as Window & { __LOCALHUB_PICK_FOLDER__?: Picker }).__LOCALHUB_PICK_FOLDER__
  if (!pick) return null
  return (
    <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => void pick(current).then(f => { if (f) onPick(f) })}>
      <FolderOpen className="size-4" />Choose folder
    </Button>
  )
}
