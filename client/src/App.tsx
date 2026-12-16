import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Navigate, NavLink, Link, useLocation, useNavigate } from 'react-router-dom'
import { MutationCache, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { KeyRound, LogOut, Menu, MoreHorizontal, RefreshCw, Search, Settings, Sparkles, Cpu, Home as HomeIcon, MessageSquare, ScrollText, Bot } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { AuthGate, ChangeCredentialsModal, type AuthStatus } from '@/components/auth-gate'
import { CommandPalette } from '@/components/command-palette'
import { openCommandPalette } from '@/components/command-palette-state'
import { ErrorBoundary } from '@/components/error-boundary'
import { SettingsDialog } from '@/components/settings-dialog'
import { UpdatesDialog } from '@/components/updates-dialog'
import { OPEN_UPDATES_EVENT } from '@/lib/updates'
import { Toaster } from '@/components/toaster'
import { ModelsTabs, ActivityTabs } from '@/components/section-tabs'
import { FreeProviders } from '@/components/free-providers'
import { WaitingBadge } from '@/components/waiting-badge'
import { UpdateReminder } from '@/components/update-reminder'
import { NewBuildPrompt } from '@/components/new-build-prompt'
import { I18nProvider, useI18n } from '@/i18n'
import { apiFetch, logout } from '@/lib/api'
import { toast } from '@/lib/toast'
import { ThemeProvider } from '@/theme'

// Route pages are code-split: each loads on first navigation instead of
// shipping in the entry chunk. Shell, navbar and auth gate stay eager.
const KeysPage = lazy(() => import('@/pages/KeysPage'))
const PlaygroundPage = lazy(() => import('@/pages/PlaygroundPage'))
const FallbackPage = lazy(() => import('@/pages/FallbackPage'))
const ModelDetailPage = lazy(() => import('@/pages/ModelDetailPage'))
const FusionPage = lazy(() => import('@/pages/FusionPage'))
const EmbeddingsPage = lazy(() => import('@/pages/EmbeddingsPage'))
const ImagePage = lazy(() => import('@/pages/ImagePage'))
const VideoPage = lazy(() => import('@/pages/VideoPage'))
const AudioPage = lazy(() => import('@/pages/AudioPage'))
const SearchPage = lazy(() => import('@/pages/SearchPage'))
const DecisionPage = lazy(() => import('@/pages/DecisionPage'))
const MediaDetailPage = lazy(() => import('@/pages/MediaDetailPage'))
const EmbeddingDetailPage = lazy(() => import('@/pages/EmbeddingDetailPage'))
const AnalyticsPage = lazy(() => import('@/pages/AnalyticsPage'))
const LogsPage = lazy(() => import('@/pages/LogsPage'))
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'))
const AgentsPage = lazy(() => import('@/pages/AgentsPage'))
const LocalModels = lazy(() => import('@/pages/LocalPage'))
const HomePage = lazy(() => import('@/pages/HomePage'))

// Every failed mutation surfaces as an error toast, so no action fails
// silently. A page that already shows the failure inline can opt out with
// `meta: { silenceToast: true }` on the mutation.
const queryClient = new QueryClient({
  // staleTime dedupes the mount storm (#1047) and keeps page-to-page
  // navigation off the network: the Models page alone mounts ~13 queries,
  // several of them the same endpoint from different components, and
  // staleTime 0 refetched every one of them on every navigation and window
  // focus. Cached data renders immediately either way; this only decides
  // whether a background refetch follows. Thirty seconds is shorter than any
  // poller here (refetchInterval still fires on its own clock), and mutations
  // invalidate explicitly, so nothing user-visible goes stale.
  defaultOptions: { queries: { staleTime: 30_000 } },
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (mutation.meta?.silenceToast) return
      toast.error(error instanceof Error ? error.message : String(error))
    },
  }),
})

// `label` is a literal for pages that live outside the translated upstream set.
const navItems: { to: string; labelKey: string; label?: string }[] = [
  { to: '/', labelKey: 'nav.home', label: 'Home' },
  { to: '/models', labelKey: 'nav.models', label: 'Models' },
  { to: '/playground', labelKey: 'nav.playground', label: 'Chat' },
  { to: '/agent', labelKey: 'nav.agent', label: 'Agent' },
  { to: '/activity', labelKey: 'nav.activity', label: 'Activity' },
]

// The modality pages behind "Models"; surfaced in the nav dropdown and
// the mobile submenu so Fusion/Embeddings/Image/Audio are discoverable without
// first landing on the chat table.
const modelItems = [
  { to: '/models/chat', labelKey: 'models.chatModelsTab' },
  { to: '/models/image', labelKey: 'models.imageTab' },
  { to: '/models/video', labelKey: 'models.videoTab' },
  { to: '/models/audio', labelKey: 'models.audioTab' },
  { to: '/models/embeddings', labelKey: 'models.embeddingsTab' },
  { to: '/models/decision', labelKey: 'decision.tab' },
  { to: '/models/search', labelKey: 'search.tab' },
  { to: '/models/fusion', labelKey: 'models.fusionTab' },
]

// The pages that hang off "Analytics". Logs is reachable only from here — it is
// deliberately kept out of navItems so the top bar does not grow a seventh entry.
const analyticsItems = [
  { to: '/analytics', labelKey: 'nav.analytics' },
  { to: '/logs', labelKey: 'nav.logs' },
]

// Nav entries rendered as a split control: the label still navigates, and a
// chevron (desktop) / submenu (mobile) reveals the pages behind it. Keyed by the
// nav entry's `to` so both branches below stay one lookup, not two hardcoded
// special cases.
// Local Hub keeps five places and no submenus: screens within a place are tabs on the page.
const navMenus: Record<
  string,
  { ariaKey: string; items: { to: string; labelKey: string }[]; isActive: (pathname: string) => boolean }
> = {}
void modelItems
void analyticsItems

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)

function SideLink({ to, active, children }: { to: string; active?: boolean; children: React.ReactNode }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `flex min-h-8 items-center gap-2.5 rounded-md px-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
          (active ?? isActive)
            ? 'bg-sidebar-accent font-medium text-foreground'
            : 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'
        }`
      }
    >
      {children}
    </NavLink>
  )
}

// The desktop sidebar, grouped by what you are doing. Group titles and `label`
// are literals: they belong to the fork, outside the translated upstream set.
const sidebarGroups: { title: string; items: { to: string; icon: typeof Search; labelKey?: string; label?: string; match?: string; exact?: boolean }[] }[] = [
  { title: '', items: [
    { to: '/', icon: HomeIcon, label: 'Home', exact: true },
    { to: '/models/local', icon: Cpu, label: 'Models', match: '/models' },
    { to: '/playground', icon: MessageSquare, label: 'Chat' },
    { to: '/agent', icon: Bot, label: 'Agent', exact: true },
    { to: '/activity/requests', icon: ScrollText, label: 'Activity', match: '/activity' },
  ] },
]

function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2 transition-opacity hover:opacity-70">
      <span className="inline-block size-2 rounded-full bg-foreground" />
      <span className="font-semibold tracking-tight text-sm">Local Hub</span>
    </Link>
  )
}

// True when the dashboard runs inside the desktop shell (Electron preload
// sets this). The navbar then doubles as the window title bar: draggable,
// padded for the macOS traffic lights, and without the web-only Sign out.
const isDesktopApp = typeof window !== 'undefined'
  && (window as Window & { __FREEAPI_DESKTOP__?: boolean }).__FREEAPI_DESKTOP__ === true

const desktopPlatform = typeof window !== 'undefined'
  ? (window as Window & { __FREEAPI_PLATFORM__?: string }).__FREEAPI_PLATFORM__
  : undefined

const isMacDesktop = isDesktopApp && (
  desktopPlatform ? desktopPlatform === 'darwin' : (typeof navigator !== 'undefined' && /Macintosh|Mac OS X/.test(navigator.userAgent))
)

// The preload's own early classList.add can be lost (it may run before this
// document exists), so the client claims the class itself at module load —
// before the first React paint — keeping html.desktop CSS (transparent body,
// glass backdrop on macOS) reliable.
if (isDesktopApp) {
  document.documentElement.classList.add('desktop')
  if (isMacDesktop) {
    document.documentElement.classList.add('desktop-mac')
  }
}

function AccountMenuItems({
  showUpgrade,
  showLocalCredentials,
  upgradeLabel,
  settingsLabel,
  updatesLabel,
  signOutLabel,
  changeEmailLabel,
  changePasswordLabel,
  onUpgrade,
  onOpenSettings,
  onOpenUpdates,
  onChangeEmail,
  onChangePassword,
}: {
  showUpgrade: boolean
  showLocalCredentials: boolean
  upgradeLabel: string
  settingsLabel: string
  updatesLabel: string
  signOutLabel: string
  changeEmailLabel: string
  changePasswordLabel: string
  onUpgrade: () => void
  onOpenSettings: () => void
  onOpenUpdates: () => void
  onChangeEmail: () => void
  onChangePassword: () => void
}) {
  return (
    <>
      {showUpgrade && (
        <DropdownMenuItem onClick={onUpgrade}>
          <Sparkles />
          {upgradeLabel}
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onClick={onOpenSettings}>
        <Settings />
        {settingsLabel}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={onOpenUpdates}>
        <RefreshCw />
        {updatesLabel}
      </DropdownMenuItem>
      {/* Desktop signs in with a hidden local account, so it has no credentials
          to change and no session to end. */}
      {!isDesktopApp && (
        <>
          <DropdownMenuSeparator />
          {showLocalCredentials && (
            <>
              <DropdownMenuItem onClick={onChangeEmail}>
                <span className="flex size-4 items-center justify-center font-serif text-xs font-bold">@</span>
                {changeEmailLabel}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onChangePassword}>
                <KeyRound />
                {changePasswordLabel}
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuItem onClick={() => logout()}>
            <LogOut />
            {signOutLabel}
          </DropdownMenuItem>
        </>
      )}
    </>
  )
}

function Navbar() {
  const { t } = useI18n()
  const location = useLocation()
  const navigate = useNavigate()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [updatesOpen, setUpdatesOpen] = useState(false)
  // The update pill lives outside the navbar; it asks for this dialog by event.
  useEffect(() => {
    const open = () => setUpdatesOpen(true)
    window.addEventListener(OPEN_UPDATES_EVENT, open)
    return () => window.removeEventListener(OPEN_UPDATES_EVENT, open)
  }, [])
  const [credentialsMode, setCredentialsMode] = useState<'password' | 'email' | null>(null)
  const { data: authStatus } = useQuery<AuthStatus>({
    queryKey: ['auth-status'],
    queryFn: () => apiFetch('/api/auth/status'),
    staleTime: 30_000,
  })
  const showLocalCredentials = authStatus?.hasLocalPassword !== false
  // Premium is not part of Local Hub: no upgrade entry in the account menu.
  const showUpgrade = false

  const noDrag = isDesktopApp ? ({ WebkitAppRegion: 'no-drag' } as React.CSSProperties) : undefined
  return (
    <>
      <aside
        className={`sticky top-0 z-40 hidden h-dvh w-56 shrink-0 flex-col border-e border-sidebar-border bg-sidebar md:flex ${isMacDesktop ? 'pt-9' : ''}`}
        style={isDesktopApp ? ({ WebkitAppRegion: 'drag' } as React.CSSProperties) : undefined}
      >
        <div className="px-4 py-4"><Brand /></div>
        <nav aria-label="Main" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 pb-3" style={noDrag}>
          {sidebarGroups.map((group) => (
            <div key={group.title}>
              {group.title && <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">{group.title}</p>}
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <li key={item.to}>
                    <SideLink to={item.to} active={item.match ? location.pathname.startsWith(item.match) : item.exact ? location.pathname === item.to : undefined}>
                      <item.icon className="size-4 shrink-0" aria-hidden />
                      {item.label ?? t(item.labelKey!)}
                      {item.to === '/agent' && <WaitingBadge />}
                    </SideLink>
                    {navMenus[item.match ?? ''] && location.pathname.startsWith(item.match!) && (
                      <ul className="mt-0.5 ms-4 space-y-0.5 border-s border-sidebar-border ps-2">
                        {navMenus[item.match!].items.map((entry) => (
                          <li key={entry.to}><SideLink to={entry.to}>{t(entry.labelKey)}</SideLink></li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <EngineChip />
        <div className="flex items-center gap-1 border-t border-sidebar-border p-2" style={noDrag}>
            <button
              type="button"
              onClick={openCommandPalette}
              aria-label={t('palette.title')}
              className={buttonVariants({ variant: 'ghost', size: 'sm' })}
            >
              <Search className="size-3.5" />
              <kbd className="text-[10px] text-muted-foreground">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger
                className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                aria-label={t('nav.openMenu')}
              >
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <AccountMenuItems
                  showUpgrade={showUpgrade}
                  showLocalCredentials={showLocalCredentials}
                  upgradeLabel={t('nav.upgrade')}
                  settingsLabel={t('nav.settings')}
                  updatesLabel={t('settings.checkForUpdates')}
                  signOutLabel={t('nav.signOut')}
                  changeEmailLabel={t('auth.changeEmail')}
                  changePasswordLabel={t('auth.changePassword')}
                  onUpgrade={() => navigate('/premium')}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onOpenUpdates={() => setUpdatesOpen(true)}
                  onChangeEmail={() => setCredentialsMode('email')}
                  onChangePassword={() => setCredentialsMode('password')}
                />
              </DropdownMenuContent>
            </DropdownMenu>
        </div>
      </aside>
      <header
        className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur md:hidden"
        style={isDesktopApp ? ({ WebkitAppRegion: 'drag' } as React.CSSProperties) : undefined}
      >
        <div className={`flex items-center px-4 py-2 ${isMacDesktop ? 'pl-20' : ''}`}>
          <Brand />
          <div className="ms-auto md:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger
                className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                aria-label={t('nav.openMenu')}
              >
                <Menu />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuGroup>
                  {navItems.map((item) => {
                    const menu = navMenus[item.to]
                    return menu ? (
                      <DropdownMenuSub key={item.to}>
                        <DropdownMenuSubTrigger
                          className={menu.isActive(location.pathname) ? 'bg-accent text-accent-foreground font-medium' : undefined}
                        >
                          {t(item.labelKey)}
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          {menu.items.map((entry) => (
                            <DropdownMenuItem key={entry.to} onClick={() => navigate(entry.to)}>
                              {t(entry.labelKey)}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    ) : (
                      <DropdownMenuItem
                        key={item.to}
                        onClick={() => navigate(item.to)}
                        className={location.pathname === item.to ? 'bg-accent text-accent-foreground font-medium' : undefined}
                      >
                        {item.label ?? t(item.labelKey)}
                      </DropdownMenuItem>
                    )
                  })}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <AccountMenuItems
                  showUpgrade={showUpgrade}
                  showLocalCredentials={showLocalCredentials}
                  upgradeLabel={t('nav.upgrade')}
                  settingsLabel={t('nav.settings')}
                  updatesLabel={t('settings.checkForUpdates')}
                  signOutLabel={t('nav.signOut')}
                  changeEmailLabel={t('auth.changeEmail')}
                  changePasswordLabel={t('auth.changePassword')}
                  onUpgrade={() => navigate('/premium')}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onOpenUpdates={() => setUpdatesOpen(true)}
                  onChangeEmail={() => setCredentialsMode('email')}
                  onChangePassword={() => setCredentialsMode('password')}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
      <UpdatesDialog open={updatesOpen} onOpenChange={setUpdatesOpen} />
      {credentialsMode && (
        <ChangeCredentialsModal mode={credentialsMode} onClose={() => setCredentialsMode(null)} />
      )}
    </>
  )
}

// Neutral placeholder while a lazily loaded route chunk arrives.
function RouteFallback() {
  const { t } = useI18n()
  return <div className="min-h-[40vh]" role="status" aria-busy="true" aria-label={t('common.loading')} />
}

// Keyed by pathname so navigating away from a crashed page resets the boundary.
function PageBoundary({ children }: { children: ReactNode }) {
  const location = useLocation()
  return <ErrorBoundary key={location.pathname}>{children}</ErrorBoundary>
}

// Routes that own the whole viewport instead of sitting in the shell's centred,
// padded column. Only the Playground so far: its three columns run edge to edge
// and the transcript scrolls inside its own pane, so the page must be exactly
// as tall as what is left under the navbar — not a centred card with margins.
const FULL_BLEED_ROUTES = new Set(['/playground', '/agent'])

// The shell's content container. A full-bleed route drops the max-width and the
// padding and becomes a flex child that fills the rest of the screen; every
// other route gets a centred column that is always exactly max-w-6xl wide.
//
// `w-full` is load-bearing, not decoration. This <main> is an item of a COLUMN
// flex container, so its cross axis is the horizontal one — and flexbox only
// stretches an item across the cross axis when neither cross-axis margin is
// auto (CSS Flexbox §9.6). `mx-auto` sets both, so without an explicit width
// the column shrink-to-fits its content instead: the page is only ever as wide
// as the widest thing that has finished rendering. On a page that fills in from
// several independent queries — Analytics fires ten — that turns every arriving
// response into a visible horizontal jump as the column re-fits, and pages
// whose content never reaches 72rem (Analytics, Premium) settle narrower than
// they were designed to be. A definite width makes the column 72rem from the
// first paint, and `mx-auto` goes back to only centring it.
function PageContainer({ children }: { children: ReactNode }) {
  const location = useLocation()
  const fullBleed = FULL_BLEED_ROUTES.has(location.pathname)
  return (
    <main className={`min-w-0 ${fullBleed ? 'flex min-h-0 flex-1 flex-col' : 'mx-auto w-full max-w-5xl px-4 py-6 sm:px-8'}`}>
      {children}
    </main>
  )
}

// The shell column. Padded routes keep `min-h-screen` and scroll as a document;
// a full-bleed route pins the shell to the dynamic viewport instead, because
// min-height alone is a floor, not a ceiling: with an indefinite shell height
// every flex-1 container below grows with its content and the document scrolls
// rather than the one pane (the Playground transcript) that means to.
/** Old links such as /keys?add=groq keep their query when they move. */
function KeepSearch({ to }: { to: string }) {
  const { search } = useLocation()
  return <Navigate to={`${to}${search}`} replace />
}

/** Sidebar footer: what the local engine is doing, from every page. Links to Engine. */
function EngineChip() {
  const { data } = useQuery<{ state: { status: string; model?: { name: string } } }>({
    queryKey: ['engine-chip'],
    queryFn: () => apiFetch('/api/engine'),
    refetchInterval: q => (q.state.data?.state.status === 'loading' ? 1500 : 10_000),
  })
  const s = data?.state
  if (!s) return null
  const text = s.status === 'ready' ? s.model?.name : s.status === 'loading' ? `Loading ${s.model?.name ?? ''}…` : s.status === 'error' ? 'Model failed to start' : 'No local model'
  const dot = s.status === 'ready' ? 'bg-primary' : s.status === 'error' ? 'bg-destructive' : s.status === 'loading' ? 'bg-amber-500 animate-pulse motion-reduce:animate-none' : 'bg-muted-foreground/40'
  return (
    <Link to="/models/local" className="mx-2 mb-2 flex min-w-0 items-center gap-2 rounded-md border border-sidebar-border px-2 py-1.5 text-xs hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${dot}`} />
      <span className="truncate font-mono" title={text}>{text}</span>
    </Link>
  )
}

function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation()
  const fullBleed = FULL_BLEED_ROUTES.has(location.pathname)
  return (
    <div className={`flex flex-col md:flex-row ${fullBleed ? 'h-dvh overflow-hidden' : 'min-h-screen'} ${isMacDesktop ? 'desktop-backdrop' : 'bg-background'}`}>
      {children}
    </div>
  )
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <I18nProvider>
          <BrowserRouter basename={import.meta.env.BASE_URL}>
            <AuthGate>
              {/* Column, so a full-bleed route can claim the height the navbar
                  leaves without anyone having to know how tall the navbar is.
                  Fixed-position children (toaster, palette, reminder) are out of
                  flow, and a padded route stretches to nothing it can show. */}
              <AppShell>
                <Navbar />
                <PageContainer>
                  <PageBoundary>
                    <Suspense fallback={<RouteFallback />}>
                    <Routes>
                      <Route path="/" element={<HomePage />} />
                      <Route path="/models" element={<Navigate to="/models/local" replace />} />
                      <Route path="/models/local" element={<><ModelsTabs /><LocalModels /></>} />
                      <Route path="/models/cloud" element={<><ModelsTabs /><FreeProviders /><KeysPage /></>} />
                      <Route path="/models/chat" element={<><ModelsTabs /><FallbackPage /></>} />
                      <Route path="/models/chat/:id" element={<ModelDetailPage />} />
                      <Route path="/models/fusion" element={<FusionPage />} />
                      <Route path="/models/embeddings" element={<EmbeddingsPage />} />
                      <Route path="/models/embeddings/:id" element={<EmbeddingDetailPage />} />
                      <Route path="/models/image" element={<ImagePage />} />
                      <Route path="/models/image/:id" element={<MediaDetailPage modality="image" />} />
                      <Route path="/models/video" element={<VideoPage />} />
                      <Route path="/models/video/:id" element={<MediaDetailPage modality="video" />} />
                      <Route path="/models/audio" element={<AudioPage />} />
                      <Route path="/models/audio/:id" element={<MediaDetailPage modality="audio" />} />
                      <Route path="/models/transcription/:id" element={<MediaDetailPage modality="transcription" />} />
                      <Route path="/models/search" element={<SearchPage />} />
                      <Route path="/models/decision" element={<DecisionPage />} />
                      <Route path="/playground" element={<PlaygroundPage key="chat" />} />
                      <Route path="/agent" element={<PlaygroundPage key="agent" section="agent" />} />
                      <Route path="/local" element={<Navigate to="/models/local" replace />} />
                      <Route path="/setup" element={<Navigate to="/" replace />} />
                      <Route path="/keys" element={<KeepSearch to="/models/cloud" />} />
                      <Route path="/agents" element={<AgentsPage />} />
                      <Route path="/fallback" element={<Navigate to="/models/chat" replace />} />
                      <Route path="/activity" element={<Navigate to="/activity/requests" replace />} />
                      <Route path="/activity/requests" element={<><ActivityTabs /><LogsPage /></>} />
                      <Route path="/activity/usage" element={<><ActivityTabs /><AnalyticsPage /></>} />
                      <Route path="/activity/scheduled" element={<Navigate to="/agent?tab=scheduled" replace />} />
                      <Route path="/analytics" element={<Navigate to="/activity/usage" replace />} />
                      <Route path="/logs" element={<Navigate to="/activity/requests" replace />} />
                      <Route path="/premium" element={<Navigate to="/" replace />} />
                      <Route path="/test" element={<Navigate to="/playground" replace />} />
                      <Route path="/health" element={<Navigate to="/models/cloud" replace />} />
                      <Route path="*" element={<NotFoundPage />} />
                    </Routes>
                    </Suspense>
                  </PageBoundary>
                </PageContainer>
                <Toaster />
                <CommandPalette />
                <UpdateReminder />
                <NewBuildPrompt />
              </AppShell>
            </AuthGate>
          </BrowserRouter>
        </I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}

export default App
