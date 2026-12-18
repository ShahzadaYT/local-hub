import { Check, ChevronDown, Cloud, Cpu, Wand2 } from 'lucide-react'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { buttonVariants } from '@/components/ui/button'

// The one-click model & routing switcher at the top of Chat and Agent.

export interface SwitcherOption {
  value: string
  label: string
  sub?: string
  probeStatus?: 'working' | 'unavailable' | null
  probeLatencyMs?: number | null
  isNew?: boolean
}

const AUTO_MODES = [
  { id: '', short: 'Auto · Smart', title: 'Auto · Smart Mix', hint: 'Local first, brings in free cloud when needed' },
  { id: 'draft-review', short: 'Auto · Fusion', title: 'Auto · Fusion', hint: 'Local drafts, free cloud double-checks' },
  { id: 'private', short: 'Auto · Local', title: 'Auto · Local only', hint: 'Stays on this PC' },
  { id: 'cloud', short: 'Auto · Cloud', title: 'Auto · Cloud only', hint: 'Free cloud models only' },
] as const

const WORK_STYLES = [
  { id: 'smartest', label: 'Smarter' },
  { id: 'fastest', label: 'Faster' },
  { id: 'reliable', label: 'Long work' },
] as const

function probeRank(s?: 'working' | 'unavailable' | null): number {
  return s === 'working' ? 0 : s === 'unavailable' ? 2 : 1
}

export function ModelSwitcher({
  value,
  options,
  onPick,
  hubMode = '',
  onHubModeChange,
  routingStrategy,
  onRoutingStrategyChange,
}: {
  value: string
  options: SwitcherOption[]
  onPick: (value: string) => void
  hubMode?: string
  onHubModeChange?: (mode: string) => void
  routingStrategy?: string
  onRoutingStrategyChange?: (strategy: 'smartest' | 'fastest' | 'reliable') => void
}) {
  const local = options.filter(o => o.value.startsWith('local/') || o.sub === 'custom')
  const cloud = options
    .filter(o => !local.includes(o) && o.value !== 'auto' && !o.value.startsWith('auto:') && o.value !== 'fusion')
    .slice()
    .sort((a, b) => probeRank(a.probeStatus) - probeRank(b.probeStatus))
  const autoMeta = AUTO_MODES.find(m => m.id === hubMode) ?? AUTO_MODES[0]
  const current = value === 'auto'
    ? (onHubModeChange ? autoMeta.short : 'Auto')
    : options.find(o => o.value === value)?.label ?? value
  const row = (o: SwitcherOption) => (
    <DropdownMenuItem key={o.value} onClick={() => onPick(o.value)} className="gap-2">
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-xs">
          {o.probeStatus === 'working' && <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" title="Verified working" />}
          <span className={`truncate ${o.probeStatus === 'unavailable' ? 'text-muted-foreground' : ''}`}>{o.label}</span>
          {o.isNew && <span className="shrink-0 rounded bg-primary/10 px-1 py-0.5 text-[9px] font-medium text-primary">New</span>}
        </span>
        {(o.sub?.startsWith('On this PC') || o.probeStatus === 'working' || o.probeStatus === 'unavailable') && (
          <span className="block text-[10px] text-muted-foreground">
            {o.sub?.startsWith('On this PC')
              ? o.sub
              : o.probeStatus === 'working'
                ? `Working${o.probeLatencyMs != null ? ` · ${o.probeLatencyMs}ms` : ''}`
                : 'Unavailable'}
          </span>
        )}
      </span>
      {o.value === value && <Check className="size-3.5 text-primary" aria-label="Selected" />}
    </DropdownMenuItem>
  )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={buttonVariants({ variant: 'outline', size: 'sm', className: 'ms-auto max-w-56 shrink-0 gap-1.5' })} aria-label={`Model: ${current}. Change model`}>
        <span className="truncate">{current}</span><ChevronDown className="size-3.5 shrink-0" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-96 w-76 overflow-y-auto">
        {onHubModeChange ? (
          <DropdownMenuGroup>
            <div role="presentation" className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium text-muted-foreground"><Wand2 className="size-3.5" aria-hidden />Auto</div>
            {AUTO_MODES.map(m => (
              <DropdownMenuItem key={m.id || 'smart'} onClick={() => { onHubModeChange(m.id); onPick('auto') }} className="gap-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium">{m.title}</span>
                  <span className="block text-[10px] text-muted-foreground">{m.hint}</span>
                </span>
                {value === 'auto' && hubMode === m.id && <Check className="size-3.5 text-primary" aria-label="Selected" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ) : (
          <DropdownMenuItem onClick={() => onPick('auto')} className="gap-2">
            <Wand2 className="size-4" aria-hidden />
            <span className="min-w-0 flex-1"><span className="block text-xs font-medium">Auto</span><span className="block text-[10px] text-muted-foreground">Picks for you</span></span>
            {value === 'auto' && <Check className="size-3.5 text-primary" aria-label="Selected" />}
          </DropdownMenuItem>
        )}
        {onRoutingStrategyChange && (
          <div className="px-2 py-1.5" onClick={e => e.stopPropagation()}>
            <span className="mb-1 block text-[10px] font-medium text-muted-foreground">Work style</span>
            <div role="group" aria-label="Work style" className="grid grid-cols-3 gap-0.5 rounded-md bg-muted p-0.5">
              {WORK_STYLES.map(s => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={routingStrategy === s.id}
                  onClick={() => onRoutingStrategyChange(s.id)}
                  className={`min-h-6 rounded px-1.5 text-[11px] transition-colors ${routingStrategy === s.id ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}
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
