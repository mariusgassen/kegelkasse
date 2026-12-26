/**
 * Kegelkasse App root — owns the auth boot/login/splash flow and the club theme.
 * Once authenticated it mounts the TanStack Router (#64); the shell (header, nav, overlays)
 * lives in RootLayout, and each page is a code-split route.
 */
import {useEffect, useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {RouterProvider} from '@tanstack/react-router'
import {useAppStore} from './store/app'
import {useThemeStore, type Theme} from './store/theme'
import {Locale, useI18n, useT, t as tI18n} from './i18n'
import {api, authState, flushOfflineQueue, NetworkError, pruneForeignQueueItems, UnauthorizedError} from './api/client'
import {LoginPage} from './pages/LoginPage'
import {AppLogoAnimated} from './components/Logo'
import {showToast} from './components/ui/Toast'
import {useActiveEvening} from './hooks/useEvening'
import {useNotificationStore, extractReleaseVersion, isUpdateNotification} from './store/notifications'
import {useWhatsNewStore} from './store/whatsNew'
import {useBowlingStore} from './store/bowling'
import {offlineQueue} from './offlineQueue'
import {compareVersions} from './lib/changelog'
import {router} from './router'
import {WifiOff} from 'lucide-react'
import {hexToHsl, hslToHex} from './lib/color'
import {DEFAULT_DARK_BG, deriveTokens} from './lib/tokens'
import {applyAppIcon} from './lib/appIcon'
import {Button} from '@/components/ui/Button.tsx'

export {hexToHsl, hslToHex}

/**
 * Writes the derived semantic token set (#70) to the document root.
 *
 * Unlike the previous `applyBgDerivations`, this runs for *any* branding change — not only when a
 * background color happens to be configured. The chromatic tokens depend on the brand color and the
 * background together, so changing just one of them still has to recompute the pair.
 */
export function applyClubTheme(club: {
    settings?: { primary_color?: string | null; secondary_color?: string | null; bg_color?: string | null } | null
} | null) {
    const root = document.documentElement
    const tokens = deriveTokens({
        primary: club?.settings?.primary_color,
        secondary: club?.settings?.secondary_color,
        bg: club?.settings?.bg_color,
    })
    for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value)
}

/** Resolves 'system' against the OS preference; 'dark'/'light' pass through unchanged. */
export function resolveEffectiveMode(theme: Theme): 'dark' | 'light' {
    if (theme !== 'system') return theme
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

/** Mirrors a bg color's lightness for light mode while keeping its hue/saturation (brand identity) intact. */
export function resolveThemedBg(baseBg: string, mode: 'dark' | 'light'): string {
    if (mode === 'dark') return baseBg
    const [h, s, l] = hexToHsl(baseBg)
    return hslToHex(h, s, Math.max(100 - l, 85))
}

/** Theme-aware wrapper around applyClubTheme — applyClubTheme itself takes the raw configured colors
 *  (used by ClubAdminPage's brand-color live preview, which must always preview the true colors). */
export function applyTheme(club: Parameters<typeof applyClubTheme>[0], theme: Theme) {
    const baseBg = club?.settings?.bg_color ?? DEFAULT_DARK_BG
    const bg = resolveThemedBg(baseBg, resolveEffectiveMode(theme))
    applyClubTheme({settings: {...club?.settings, bg_color: bg}})
}

/** Whether an evening started offline still waits to be created on the server. */
async function isQueuedTempId(tempId: number): Promise<boolean> {
    try {
        return (await offlineQueue.getAll()).some(item => item.tempId === tempId)
    } catch {
        return false // IndexedDB unavailable
    }
}

export default function App() {
    const {
        user,
        setUser,
        setPenaltyTypes,
        setRegularMembers,
        setGameTemplates,
        setGuestPenaltyCap,
        setActiveEveningId
    } = useAppStore()
    const {locale, setLocale} = useI18n()
    const theme = useThemeStore(s => s.theme)
    const t = useT()
    const {addNotification} = useNotificationStore()
    // Boot states: 'loading' while token is being verified, 'network-error' if server unreachable
    const [bootDone, setBootDone] = useState(!authState.isLoggedIn())
    const [bootNetworkError, setBootNetworkError] = useState(false)
    useActiveEvening()

    // Register global 401 handler — auto-logout when any request returns Unauthorized.
    // The toast is suppressed here; the UnauthorizedError message surfaces through
    // catch blocks in event handlers. For background queries it's shown via the
    // session-expired toast below.
    useEffect(() => {
        return authState.onUnauthorized(() => {
            const wasLoggedIn = !!useAppStore.getState().user
            authState.clearSession()
            useAppStore.getState().setUser(null)
            if (wasLoggedIn) showToast(tI18n('error.session'), 'error')
        })
    }, [])

    // Listen for push messages broadcast from the service worker
    useEffect(() => {
        if (!('serviceWorker' in navigator)) return
        const isAlreadySeenRelease = (item: {title: string; url: string; tag?: string; category?: string | null}) => {
            if (!isUpdateNotification(item)) return false
            const lastSeen = useWhatsNewStore.getState().lastSeen
            const version = extractReleaseVersion(item.title)
            return Boolean(lastSeen && version && compareVersions(version, lastSeen) <= 0)
        }
        const handler = (event: MessageEvent) => {
            if (event.data?.type === 'push-received') {
                const {title, body, url, tag, category} = event.data
                const normalized = {
                    title,
                    body,
                    url: url ?? '/',
                    tag,
                    category: category ?? (tag === 'kegelkasse-release' ? 'app_updates' : undefined),
                }
                if (isAlreadySeenRelease(normalized)) return
                addNotification(normalized)
            }
        }
        navigator.serviceWorker.addEventListener('message', handler)
        return () => navigator.serviceWorker.removeEventListener('message', handler)
    }, [addNotification])

    // On boot, read any push notifications missed while the app was closed (stored in IndexedDB by SW)
    useEffect(() => {
        const req = indexedDB.open('kegelkasse_notifications', 1)
        req.onsuccess = () => {
            const db = req.result
            if (!db.objectStoreNames.contains('missed')) { db.close(); return }
            const tx = db.transaction('missed', 'readwrite')
            const store = tx.objectStore('missed')
            const allReq = store.getAll()
            allReq.onsuccess = () => {
                const items = allReq.result as {title: string; body: string; url: string; tag?: string; category?: string}[]
                const lastSeen = useWhatsNewStore.getState().lastSeen
                items.forEach(n => {
                    const normalized = {
                        title: n.title,
                        body: n.body,
                        url: n.url ?? '/',
                        tag: n.tag,
                        category: n.category ?? (n.tag === 'kegelkasse-release' ? 'app_updates' : undefined),
                    }
                    if (isUpdateNotification(normalized) && lastSeen) {
                        const version = extractReleaseVersion(normalized.title)
                        if (version && compareVersions(version, lastSeen) <= 0) return
                    }
                    addNotification(normalized)
                })
                if (items.length > 0) store.clear()
            }
            tx.oncomplete = () => db.close()
            tx.onerror = () => db.close()
        }
        req.onerror = () => {}
    }, [addNotification])

    // Hybrid: fetch unread notifications from server — on boot and every 30 s
    useEffect(() => {
        if (!user) return
        function fetchNotifications() {
            api.getRecentNotifications().then((items) => {
                const lastSeen = useWhatsNewStore.getState().lastSeen
                const alreadySeenIds: number[] = []
                items.forEach(n => {
                    const item = {
                        title: n.title,
                        body: n.body,
                        url: n.url ?? '/',
                        category: n.category,
                        serverLogId: n.id,
                        serverCreatedAt: n.created_at,
                    }
                    if (isUpdateNotification(item) && lastSeen) {
                        const version = extractReleaseVersion(item.title)
                        if (version && compareVersions(version, lastSeen) <= 0) {
                            alreadySeenIds.push(n.id)
                            return
                        }
                    }
                    addNotification(item)
                })
                if (alreadySeenIds.length > 0) {
                    api.markNotificationsRead(alreadySeenIds).catch(() => {})
                }
            }).catch(() => {})
        }
        fetchNotifications()
        const timer = setInterval(fetchNotifications, 30_000)
        return () => clearInterval(timer)
    }, [user?.id, addNotification])

    const {data: club} = useQuery({queryKey: ['club'], queryFn: api.getClub, enabled: !!user, staleTime: 60000})

    // Club-branded install icon (#102) — follows the club setting whenever the club is refetched.
    useEffect(() => {
        if (club) applyAppIcon(club.settings?.app_icon)
    }, [club])

    // Boot — verify token, load club data
    const {refetch: retryBoot} = useQuery({
        queryKey: ['boot', locale],
        queryFn: async () => {
            if (!authState.isLoggedIn()) {
                setBootDone(true)
                return null
            }
            try {
                const u = await api.me()
                setUser(u)
                const [pt, rm, gt, club] = await Promise.all([
                    api.listPenaltyTypes(),
                    api.listRegularMembers(),
                    api.listGameTemplates(),
                    api.getClub(),
                ])
                setPenaltyTypes(pt)
                setRegularMembers(rm)
                setGameTemplates(gt)
                setGuestPenaltyCap(club.settings?.guest_penalty_cap ?? null)
                applyTheme(club, useThemeStore.getState().theme)
                applyAppIcon(club.settings?.app_icon)
                // Validate persisted activeEveningId and auto-select if needed
                const idBefore = useAppStore.getState().activeEveningId
                const evenings = await api.listEvenings()
                const open = evenings.filter((e: any) => !e.is_closed)
                // An evening started offline is missing from the list until its start has been synced
                const waitsForSync = idBefore !== null && idBefore < 0 && await isQueuedTempId(idBefore)
                const currentActiveId = useAppStore.getState().activeEveningId
                if (waitsForSync || currentActiveId !== idBefore) {
                    // Keep it; a sync during the request may just have given it its server id
                } else if (currentActiveId) {
                    // Clear stale ID if evening no longer exists or is already closed
                    const stillOpen = open.find((e: any) => e.id === currentActiveId)
                    if (!stillOpen) setActiveEveningId(null)
                } else if (open.length === 1) {
                    setActiveEveningId(open[0].id)
                }
                setBootNetworkError(false)
                setBootDone(true)
                return u
            } catch (e) {
                if (e instanceof NetworkError) {
                    // Server unreachable — keep token, show retry screen
                    setBootNetworkError(true)
                    setBootDone(true)
                } else {
                    // Auth error (401 fires via onUnauthorized) or other — clear session
                    if (!(e instanceof UnauthorizedError)) {
                        authState.clearSession()
                        setUser(null)
                    }
                    setBootDone(true)
                }
                return null
            }
        },
        staleTime: Infinity,
        retry: false,
    })

    // Apply preferred locale from user profile
    useEffect(() => {
        if (user?.preferred_locale) {
            setLocale(user.preferred_locale as Locale)
        }
    }, [user?.preferred_locale])

    // Resets the on-device bowling Easter-egg state (#80) when a different user takes over a
    // shared device, so a member never inherits another member's "discovered" flag/high score.
    // Also discard any offline-queued items from another account and flush our own pending queue.
    useEffect(() => {
        if (user?.id == null) return
        useBowlingStore.getState().syncOwner(user.id)
        pruneForeignQueueItems(user.id, user.club_id)
            .then(() => {
                if (!navigator.onLine) return
                return flushOfflineQueue().then(({applied, errors}) => {
                    if (applied > 0) showToast(tI18n('sync.flushed'))
                    if (errors > 0) showToast(tI18n('sync.flushErrors'), 'error')
                })
            })
            .catch(() => {})
    }, [user?.id, user?.club_id])

    // Apply club theme whenever club data or the user's light/dark/system preference changes;
    // in 'system' mode also react to the OS-level prefers-color-scheme flipping without a reload.
    // Runs before `club` resolves too (it falls back to the default branding), so the login screen
    // and the boot splash already honour a light-mode preference instead of always painting dark.
    useEffect(() => {
        applyTheme(club ?? null, theme)
        if (theme !== 'system') return
        const mq = window.matchMedia('(prefers-color-scheme: light)')
        const handler = () => applyTheme(club ?? null, theme)
        mq.addEventListener('change', handler)
        return () => mq.removeEventListener('change', handler)
    }, [club, theme])

    // ── Loading splash ──
    if (!bootDone) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center gap-4"
                 style={{background: 'var(--canvas)'}}>
                <AppLogoAnimated size={64}/>
                <p className="text-muted text-xs font-bold tracking-widest animate-pulse">
                    {t('error.connecting')}
                </p>
            </div>
        )
    }

    // ── Boot network error (has token but server unreachable) ──
    if (bootNetworkError && !user) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center gap-5 px-6"
                 style={{background: 'var(--canvas)'}}>
                <AppLogoAnimated size={64}/>
                <div className="text-center">
                    <p className="text-ink font-bold text-sm mb-1 flex items-center justify-center gap-2">
                        <WifiOff size={16} strokeWidth={2}/> {t('error.serverDown')}
                    </p>
                    <p className="text-muted text-xs">{t('error.network')}</p>
                </div>
                <Button variant="primary" className="px-6" onClick={() => {
                    setBootNetworkError(false)
                    setBootDone(false)
                    retryBoot()
                }}>
                    {t('error.retry')}
                </Button>
            </div>
        )
    }

    if (!user) return <LoginPage onLogin={() => retryBoot()} />

    // Authenticated — mount the router; RootLayout renders the shell around the active page.
    return <RouterProvider router={router}/>
}
