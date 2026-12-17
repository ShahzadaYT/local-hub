import { Link } from 'react-router-dom'
import { ArrowRight, Cloud, Cpu, TriangleAlert } from 'lucide-react'
import { modelTitle } from '@/lib/model-title'

// Under a reply: where it was routed. "Your PC · Qwen3.8 27B  →  Checked by cloud · glm 5.3".

export interface Hop { where: 'pc' | 'cloud'; model: string; did: 'answered' | 'checked' | 'fixed' }
type Note = 'no-local-check' | 'no-cloud-check' | 'pc-busy' | 'pc-loading' | 'pc-slow'
export interface RouteInfo { hops: Hop[]; note?: Note }

const SWITCHED: Partial<Record<Note, string>> = {
  'pc-busy': 'Switched to cloud: your graphics card is busy, so your model could not load.',
  'pc-loading': 'Switched to cloud: your model is still loading. It will take over when it is ready.',
  'pc-slow': 'Switched to cloud: your model took too long to start answering.',
}

export function readRoute(headers: Headers): RouteInfo | undefined {
  const raw = headers.get('X-Hub-Route')
  if (!raw) return undefined
  try {
    const v = JSON.parse(decodeURIComponent(raw)) as RouteInfo
    return Array.isArray(v.hops) && v.hops.length > 0 ? v : undefined
  } catch { return undefined }
}

const shortName = (h: Hop) => (h.where === 'pc'
  ? modelTitle(h.model)
  : (h.model.split('/').at(-1) ?? '').replace(/:free$/, '').replace(/-/g, ' '))

function label(h: Hop): string {
  const side = h.where === 'pc' ? 'your PC' : 'cloud'
  if (h.did === 'checked') return `Checked by ${side}`
  if (h.did === 'fixed') return `Fixed by ${side}`
  return h.where === 'pc' ? 'Your PC' : 'Cloud'
}

export function RouteLine({ route }: { route: RouteInfo }) {
  return (
    <div className="mt-1.5 space-y-1">
      <ul className="flex flex-wrap items-center gap-1" aria-label="How this answer was made">
        {route.hops.map((h, i) => (
          <li key={i} className="flex items-center gap-1">
            {i > 0 && <ArrowRight className="size-3 text-muted-foreground" aria-hidden />}
            <span title={h.model} className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] ${h.where === 'pc' ? 'bg-primary/10 text-primary' : 'bg-sky-500/10 text-sky-700 dark:text-sky-300'}`}>
              {h.where === 'pc' ? <Cpu className="size-3" aria-hidden /> : <Cloud className="size-3" aria-hidden />}
              <span className="font-medium">{label(h)}</span>
              {h.model && <span className="opacity-80">· {shortName(h)}</span>}
            </span>
          </li>
        ))}
      </ul>
      {route.note && SWITCHED[route.note] && <p className="text-[11px] text-muted-foreground">{SWITCHED[route.note]}</p>}
      {route.note && !SWITCHED[route.note] && (
        <p className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-400">
          <TriangleAlert className="size-3 shrink-0" aria-hidden />
          {route.note === 'no-local-check'
            ? <span>Not checked: no model is running on your PC. <Link to="/models/local" className="underline underline-offset-2">Load one</Link></span>
            : <span>Not checked: no cloud model was available just now.</span>}
        </p>
      )}
    </div>
  )
}
