import { Check, ChevronDown, Cloud, Cpu, Wand2 } from 'lucide-react'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { buttonVariants } from '@/components/ui/button'

// The one-click model button at the top of Chat and Agent. It drives the same
// selection as the Model box in Settings, so the two never disagree.

export interface SwitcherOption { value: string; label: string; sub?: string }

export function ModelSwitcher({ value, options, onPick }: { value: string; options: SwitcherOption[]; onPick: (value: string) => void }) {
  const local = options.filter(o => o.value.startsWith('local/') || o.sub === 'custom')
  const cloud = options.filter(o => !local.includes(o) && o.value !== 'auto')
  const current = value === 'auto' ? 'Auto' : options.find(o => o.value === value)?.label ?? value
  const row = (o: SwitcherOption) => (
    <DropdownMenuItem key={o.value} onClick={() => onPick(o.value)} className="gap-2">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs">{o.label}</span>
        {o.sub?.startsWith('On this PC') && <span className="block text-[10px] text-muted-foreground">{o.sub}</span>}
      </span>
      {o.value === value && <Check className="size-3.5 text-primary" aria-label="Selected" />}
    </DropdownMenuItem>
  )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={buttonVariants({ variant: 'outline', size: 'sm', className: 'ms-auto max-w-56 shrink-0 gap-1.5' })} aria-label={`Model: ${current}. Change model`}>
        <span className="truncate">{current}</span><ChevronDown className="size-3.5 shrink-0" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-96 w-72 overflow-y-auto">
        <DropdownMenuItem onClick={() => onPick('auto')} className="gap-2">
          <Wand2 className="size-4" aria-hidden />
          <span className="min-w-0 flex-1"><span className="block text-xs font-medium">Auto</span><span className="block text-[10px] text-muted-foreground">Picks for you, following your Routing choice</span></span>
          {value === 'auto' && <Check className="size-3.5 text-primary" aria-label="Selected" />}
        </DropdownMenuItem>
        {local.length > 0 && <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <div role="presentation" className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium text-muted-foreground"><Cpu className="size-3.5" aria-hidden />On this PC</div>
            {local.map(row)}
          </DropdownMenuGroup>
        </>}
        {cloud.length > 0 && <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <div role="presentation" className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium text-muted-foreground"><Cloud className="size-3.5" aria-hidden />Cloud</div>
            {cloud.map(row)}
          </DropdownMenuGroup>
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
