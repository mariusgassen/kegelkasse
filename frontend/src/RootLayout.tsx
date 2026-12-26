/**
 * Root layout — the app shell (header, nav, overlays) rendered inside <RouterProvider> (#64).
 *
 * App.tsx keeps the boot/auth/splash/login flow; once authenticated it mounts the router, and
 * this component is the root route: it renders the persistent chrome around the active page's
 * <Outlet/>. The 7 pages used to be mounted at once (display:none); the router now mounts only
 * the active one, code-split and with scroll restoration.
 */
import {lazy, Suspense, useCallback, useEffect, useRef, useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {Outlet} from '@tanstack/react-router'
import {
    Home,
    Trophy,
    Wallet,
    CalendarDays,
    Users,
    Bell,
    Search,
    ChevronLeft,
    ChevronsLeft,
    ChevronsRight,
    type LucideIcon,
} from 'lucide-react'
import {useAppStore} from './store/app'
import {useT} from './i18n'
import {api} from './api/client'
import {SYNC_FLUSHED_EVENT} from './offlineQueue'
import {invalidateTripRsvps} from './lib/tripRsvps'
import {router} from './router'
import {usePage} from './hooks/usePage'
import {useHeaderHeightVar} from './hooks/useHeaderHeightVar'
import {useVereinReturn} from './hooks/useVereinReturn'
import {WIDE_SCREEN, useMediaQuery} from './hooks/useMediaQuery'
import {useNavCollapsedStore} from './store/navCollapsed'
import {usePullToRefresh} from './hooks/usePullToRefresh'
import {PullToRefreshIndicator} from './components/PullToRefreshIndicator'
import {AppLogoAnimated} from './components/Logo'
import {OfflineBanner} from './components/ui/OfflineBanner'
import {InstallPrompt} from './components/InstallPrompt'
import {UpdatePrompt} from './components/UpdatePrompt'
import {WhatsNewNotice} from './components/WhatsNewNotice'
import {NotificationPrompt} from './components/NotificationPrompt'
import {PasskeyPrompt} from './components/PasskeyPrompt'
import {isPasskeyPromptBlocked} from './lib/passkeyOnboarding'
import {PdfViewerSheet} from './components/PdfViewerSheet'
import {NotificationPanel} from './components/NotificationPanel'
import {GlobalSearch} from './components/GlobalSearch'
import {BowlingGame} from './components/BowlingGame'
import {useNotificationStore, unreadCount} from './store/notifications'
import {ROUTE_PAGES, type RoutePage, legacyHashToLocation} from './lib/legacyHash'
import {vereinArea, vereinAreas} from './lib/verein'
import {OPEN_PROFILE_EVENT, type OpenProfileDetail} from './lib/aiLinks'
import {useThemeStore} from './store/theme'
import {DEFAULT_DARK_BG} from './lib/tokens'
import {hexToHsl, hslToHex} from './lib/color'

declare const __APP_VERSION__: string
// Guarded so it can't throw in environments where the build-time define isn't applied (tests).
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : ''

type PageId = RoutePage

// Primary bottom-bar / side-rail destinations. Kept deliberately short (4 + the contextual
// evening tab): the low-frequency club/people/analytics pages (lib/verein.ts) live behind
// "Verein", an overview page, instead of each eating a permanent slot. The side rail has the
// room and lists them below it.
const PRIMARY_NAV: { id: PageId; Icon: LucideIcon; labelKey: string }[] = [
    {id: 'home', Icon: Home, labelKey: 'nav.home'},
    {id: 'evening', Icon: Trophy, labelKey: 'nav.evening'},
    {id: 'treasury', Icon: Wallet, labelKey: 'nav.treasury'},
    {id: 'schedule', Icon: CalendarDays, labelKey: 'nav.schedule'},
    {id: 'verein', Icon: Users, labelKey: 'nav.verein'},
]

/** Where a link's profile tab leads on the profile page. */
const PROFILE_AREA = {season: 'season', settings: 'account', notifications: 'notifications'} as const

/** On a low screen the rail scrolls: the current area must not be out of sight. */
const revealInRail = (el: HTMLElement | null) => el?.scrollIntoView?.({block: 'nearest'})

const EveningIsland = lazy(() => import('./components/evening/EveningIsland'))

export function RootLayout() {
    const {user, activeEveningId} = useAppStore()
    const theme = useThemeStore(s => s.theme)
    const t = useT()
    const queryClient = useQueryClient()
    const [page, setPage] = usePage<PageId>('evening', [...ROUTE_PAGES])
    const area = vereinArea(page)
    const isRail = useMediaQuery(WIDE_SCREEN)
    const backToVerein = useVereinReturn()
    // Side-rail collapse (≥lg only — the bottom bar on mobile ignores this entirely).
    const navCollapsed = useNavCollapsedStore(s => s.collapsed)
    const toggleNavCollapsed = useNavCollapsedStore(s => s.toggle)
    const [notifOpen, setNotifOpen] = useState(false)
    const [notifPromptPhase, setNotifPromptPhase] = useState<'pending' | 'open' | 'done'>('pending')
    const [searchOpen, setSearchOpen] = useState(false)
    // Easter egg — 5 quick taps on the logo/title opens the hidden mini bowling game.
    const [bowlingOpen, setBowlingOpen] = useState(false)
    const logoTaps = useRef<number[]>([])
    const headerRef = useRef<HTMLDivElement>(null)
    useHeaderHeightVar(headerRef)
    const onLogoTap = () => {
        const now = Date.now()
        logoTaps.current = [...logoTaps.current, now].filter(t => now - t < 2000)
        if (logoTaps.current.length >= 5) {
            logoTaps.current = []
            setBowlingOpen(true)
        }
    }
    const {notifications} = useNotificationStore()
    const badgeCount = unreadCount(notifications)

    const {data: club} = useQuery({queryKey: ['club'], queryFn: api.getClub, enabled: !!user, staleTime: 60000})

    const effectiveMode = theme !== 'system'
        ? theme
        : (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
    const baseBg = club?.settings?.bg_color ?? DEFAULT_DARK_BG
    const canvasBg = effectiveMode === 'dark'
        ? baseBg
        : (() => {
            const [h, s, l] = hexToHsl(baseBg)
            return hslToHex(h, s, Math.max(100 - l, 85))
        })()

    async function handleRefresh() {
        await queryClient.invalidateQueries()
    }

    const {containerRef: mainRef, pullDistance, dragging: ptrDragging, refreshing: ptrRefreshing} =
        usePullToRefresh(handleRefresh)

    // Refresh schedule after offline queue flushes so pending negative-ID guests get replaced cleanly,
    // and trips so answers given offline show up
    useEffect(() => {
        const onFlushed = () => {
            queryClient.invalidateQueries({queryKey: ['schedule']})
            invalidateTripRsvps(queryClient)
        }
        window.addEventListener(SYNC_FLUSHED_EVENT, onFlushed)
        return () => window.removeEventListener(SYNC_FLUSHED_EVENT, onFlushed)
    }, [queryClient])

    // Cmd/Ctrl+K opens global search from anywhere
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault()
                setSearchOpen(true)
            }
        }
        document.addEventListener('keydown', handler)
        return () => document.removeEventListener('keydown', handler)
    }, [])

    const openProfile = useCallback((tab?: OpenProfileDetail['tab']) => {
        router.navigate({to: '/profile', search: tab ? {tab: PROFILE_AREA[tab]} : {}}).catch(() => {})
    }, [])

    // AI search answers and the notification prompt link to the profile
    useEffect(() => {
        const onOpen = (e: Event) => openProfile((e as CustomEvent<OpenProfileDetail>).detail?.tab)
        window.addEventListener(OPEN_PROFILE_EVENT, onOpen)
        return () => window.removeEventListener(OPEN_PROFILE_EVENT, onOpen)
    }, [openProfile])

    // Legacy hash deep links (push notifications, global search, in-app links) still set
    // `window.location.hash`. Translate any recognised legacy hash into a router navigation
    // and clear the hash — the single compatibility point for all pre-#64 hash URLs.
    useEffect(() => {
        const onHash = () => {
            const legacy = legacyHashToLocation(window.location.hash)
            if (!legacy) return
            // `replace`: going back to the entry with the hash would lead straight here again
            router.navigate({to: legacy.pathname, search: legacy.search, hash: '', replace: true}).catch(() => {})
        }
        window.addEventListener('hashchange', onHash)
        return () => window.removeEventListener('hashchange', onHash)
    }, [])

    return (
        <div className={`app-shell${navCollapsed ? ' nav-collapsed' : ''}`}>
            {/* Header region: safe-area spacer + header bar + sub-banners (grid-area: header) */}
            <div ref={headerRef} className="app-header">
                {/* Safe-area spacer: absorbs the iOS notch/Dynamic Island inset once for the whole app */}
                <div className="safe-top" style={{background: 'var(--canvas)'}}/>

                {/* ── Header — symmetrical wings flanking the centered Dynamic Island ── */}
                <header style={{
                    position: 'relative',
                    background: 'var(--canvas)',
                    borderBottom: '1px solid var(--line)',
                }}>
                    {/* Live-activity island mounted inside <header> (placement="container", zIndex: 40):
                        sits above Quick Entry (zIndex: 30) and below Sheets (.bottom-sheet z-50).
                        Service-worker updates and release notes also present here instead of top banners. */}
                    <Suspense fallback={null}>
                        <EveningIsland eveningId={activeEveningId} backdrop={canvasBg}>
                            <UpdatePrompt/>
                            <WhatsNewNotice/>
                        </EveningIsland>
                    </Suspense>
                    <div className="flex items-center justify-between gap-2 px-3 h-14">
                        {/* Left wing: club badge + search button (72px on mobile/small tablets so the
                            centered Dynamic Island has ~260px of clear stage and never collides). */}
                        <div className="flex items-center gap-2 min-w-0">
                            {/* 5 quick taps on the logo/title opens the hidden bowling game (Easter egg). */}
                            <div
                                onClick={onLogoTap}
                                className="flex items-center gap-2.5 min-w-0"
                                style={{cursor: 'default'}}
                            >
                                <div className="w-8 h-8 rounded-full bg-surface-2 flex items-center justify-center flex-shrink-0 overflow-hidden"
                                     style={{border: '1px solid color-mix(in srgb, var(--line) 70%, transparent)'}}>
                                    {club?.settings?.logo_url ? (
                                        <img src={club.settings.logo_url} alt={club.name}
                                             className="w-6 h-6 object-contain rounded-full"/>
                                    ) : (
                                        <AppLogoAnimated size={22}/>
                                    )}
                                </div>
                                <div className="sr-only md:not-sr-only min-w-0">
                                    <h1 className="font-display font-bold text-accent-fg text-sm leading-tight truncate max-w-[120px] xl:max-w-[220px]">
                                        {club?.name || t('app.name')}
                                    </h1>
                                    <p className="hidden xl:block text-xs text-muted font-bold tracking-widest truncate">
                                        {t('app.subtitle')}
                                    </p>
                                </div>
                            </div>

                            {/* Search button — paired with the club badge on the left wing to balance
                                the notification bell + profile avatar on the right wing. */}
                            <button
                                aria-label={t('search.title')}
                                className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 active:opacity-70 transition-opacity bg-surface-2 text-muted"
                                onClick={() => setSearchOpen(true)}>
                                <Search size={15} strokeWidth={2}/>
                            </button>
                        </div>

                        {/* Right wing: (desktop evening chip +) notification bell + profile avatar */}
                        <div className="flex items-center gap-2 flex-shrink-0">
                            {activeEveningId && (
                                <button
                                    className="hidden xl:flex text-xs font-bold px-2.5 py-1 rounded-full flex-shrink-0 items-center gap-1"
                                    style={{background: 'color-mix(in srgb, var(--accent) 15%, transparent)', color: 'var(--accent-fg)', border: '1px solid color-mix(in srgb, var(--accent) 60%, transparent)'}}
                                    onClick={() => { router.navigate({to: '/evening', search: {tab: 'manage'}}).catch(() => {}) }}>
                                    <Trophy size={11} strokeWidth={2.5}/> {t('evening.active')}
                                </button>
                            )}
                            {/* Notification bell */}
                            <button
                                aria-label={t('notifications.title')}
                                className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 active:opacity-70 transition-opacity relative bg-surface-2 text-muted"
                                onClick={() => setNotifOpen(true)}>
                                <Bell size={15} strokeWidth={2}/>
                                {badgeCount > 0 && (
                                    <span
                                        className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] rounded-full flex items-center justify-center text-xs font-bold leading-none px-0.5"
                                        style={{background: 'var(--accent)', color: 'var(--on-accent)'}}>
                                        {badgeCount > 9 ? '9+' : badgeCount}
                                    </span>
                                )}
                            </button>
                            {/* Avatar button */}
                            <button
                                aria-label={t('profile.title')}
                                aria-current={page === 'profile' ? 'page' : undefined}
                                className="relative w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 active:opacity-70 transition-opacity"
                                onClick={() => openProfile()}>
                                <span
                                    className="w-full h-full rounded-full overflow-hidden flex items-center justify-center font-display font-bold text-sm"
                                    style={{
                                        background: user?.avatar ? 'transparent' : 'var(--avatar-fill)',
                                        color: 'var(--canvas)'
                                    }}>
                                    {user?.avatar
                                        ? <img src={user.avatar} alt="" className="w-full h-full object-cover"/>
                                        : (user?.name || '?')[0].toUpperCase()
                                    }
                                </span>
                            </button>
                        </div>
                    </div>
                </header>

                <OfflineBanner/>
                <InstallPrompt/>

                {/* Inside a Verein area: the way back to the overview and where one is. The side rail
                    shows both itself. Lives in the header region so it stays put as the page scrolls. */}
                {area && !isRail && (
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center px-3" data-testid="verein-header">
                        <button type="button" onClick={backToVerein}
                                className="-ml-1 flex min-h-11 items-center gap-1 justify-self-start pr-3 text-sm font-bold text-accent-fg active:opacity-70">
                            <ChevronLeft size={18} strokeWidth={2} aria-hidden="true"/>
                            {t('nav.verein')}
                        </button>
                        <p className="text-base font-bold text-ink">{t(area.labelKey)}</p>
                    </div>
                )}
            </div>

            {/* ── Active page (router Outlet) ── */}
            <main ref={mainRef} className="app-main" style={{overflow: 'hidden', position: 'relative'}}>
                {/* Fixed at the top — revealed as the content below slides down on pull-to-refresh */}
                <PullToRefreshIndicator pullDistance={pullDistance} dragging={ptrDragging} refreshing={ptrRefreshing}/>

                {/* Content wrapper — slides 1:1 with the finger while dragging. Needs an opaque
                    background so the indicator underneath stays hidden until pulled. Deliberately no
                    z-index here: a numeric z-index on this positioned wrapper would trap position:fixed
                    descendants (TabletQuickEntryPage, sheets) inside a z-index:1 stacking context below
                    any sibling with a higher z-index. DOM order already places this wrapper above
                    <PullToRefreshIndicator/>. */}
                <div style={{
                    position: 'absolute', inset: 0, background: 'var(--canvas)',
                    // No transform at rest: any transform makes `position: fixed` descendants (every <Sheet>
                    // rendered inside a page) anchor to this wrapper instead of the viewport.
                    transform: pullDistance > 0 ? `translateY(${pullDistance}px)` : 'none',
                    transition: ptrDragging ? 'none' : 'transform 0.25s ease-out',
                }}>
                    {/* key on page → the .page-pane enter animation restarts on each navigation */}
                    <div key={page} className="page-pane" style={{position: 'absolute', inset: 0}}>
                        <Outlet/>
                    </div>
                </div>
            </main>

            {/* ── Nav — bottom tab bar on mobile, side rail on ≥lg (via .app-nav grid area) ── */}
            <nav className="app-nav">
                {/* Rail collapse toggle — desktop/tablet only, gives the content column full width
                    when the rail is in the way (e.g. wide tables, side-by-side layouts). */}
                <button
                    type="button"
                    aria-label={t(navCollapsed ? 'nav.expand' : 'nav.collapse')}
                    onClick={toggleNavCollapsed}
                    className="nav-collapse-btn hidden lg:flex items-center justify-center rounded-lg text-muted">
                    {navCollapsed ? <ChevronsRight size={16} strokeWidth={2}/> : <ChevronsLeft size={16} strokeWidth={2}/>}
                </button>
                {PRIMARY_NAV.filter(n =>
                    // The evening tab only appears while an evening is running — no dead tab when
                    // nothing is active. Admins start one from the home dashboard / schedule.
                    n.id !== 'evening' || !!activeEveningId,
                ).map(n => {
                    // Verein stands for its areas too, unless the rail marks the area itself
                    const active = page === n.id || (n.id === 'verein' && !!area && !isRail)
                    const onClick = n.id === 'verein' && area ? backToVerein : () => setPage(n.id)
                    const button = (
                        <button key={n.id} type="button" className={`nav-btn ${active ? 'active' : ''}`}
                                aria-current={page === n.id ? 'page' : undefined} onClick={onClick}>
                            <n.Icon size={20} strokeWidth={active ? 2.5 : 2}/>
                            <span className="truncate max-w-full">{t(n.labelKey as never)}</span>
                        </button>
                    )
                    if (n.id !== 'verein' || !isRail) return button
                    return (
                        <div key={n.id} role="group" aria-label={t('nav.verein')} className="nav-group">
                            {button}
                            {vereinAreas(user).map(a => (
                                <button key={a.id} type="button" ref={a.id === page ? revealInRail : undefined}
                                        className={`nav-btn nav-sub ${a.id === page ? 'active' : ''}`}
                                        aria-current={a.id === page ? 'page' : undefined} onClick={() => setPage(a.id)}>
                                    <a.Icon size={18} strokeWidth={a.id === page ? 2.5 : 2}/>
                                    <span className="truncate max-w-full">{t(a.labelKey)}</span>
                                </button>
                            ))}
                        </div>
                    )
                })}
                {/* Meta footer — desktop rail only (mobile bottom bar has no room). Gives the
                    full-height rail a defined bottom so it doesn't read as empty below the items. */}
                {APP_VERSION && (
                    <div className="app-nav-footer hidden lg:block px-2 pt-3 text-xs font-bold text-muted tracking-wide">
                        v{APP_VERSION}
                    </div>
                )}
            </nav>

            <NotificationPrompt onPhaseChange={setNotifPromptPhase}/>
            <PasskeyPrompt blocked={isPasskeyPromptBlocked({
                notifPromptPhase,
                notifOpen,
                searchOpen,
                bowlingOpen,
                page,
            })}/>
            <PdfViewerSheet/>
            <NotificationPanel open={notifOpen} onClose={() => setNotifOpen(false)}/>
            <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)}/>
            {bowlingOpen && <BowlingGame onClose={() => setBowlingOpen(false)}/>}
        </div>
    )
}
