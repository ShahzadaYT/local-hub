import { NavLink } from 'react-router-dom'

/** Page-level tabs as plain links: each tab is its own URL, so back, reload and bookmarks work. */
export function TabNav({ label, tabs }: { label: string; tabs: { to: string; label: string }[] }) {
  return (
    <nav aria-label={label} className="mb-6 flex gap-1 border-b">
      {tabs.map(t => (
        <NavLink
          key={t.to} to={t.to}
          className={({ isActive }) => `-mb-px border-b-2 px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none ${isActive ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
        >
          {t.label}
        </NavLink>
      ))}
    </nav>
  )
}
