import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// Polyfill IndexedDB for jsdom — App.tsx reads the missed-notifications store on mount
import 'fake-indexeddb/auto'

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/i18n', () => ({
    useT: () => (key: string) => key,
    useI18n: vi.fn(() => ({ locale: 'de', setLocale: vi.fn() })),
    t: (key: string) => key,
}))

vi.mock('@/components/Logo.tsx', () => ({
    AppLogoAnimated: ({ size }: { size?: number }) => (
        <svg data-testid="app-logo-animated" width={size} />
    ),
}))

vi.mock('@/components/ui/OfflineBanner.tsx', () => ({
    OfflineBanner: () => <div data-testid="offline-banner" />,
}))

vi.mock('@/components/ui/Toast.tsx', () => ({
    showToast: vi.fn(),
    subscribeToast: vi.fn(() => () => {}),
}))

vi.mock('@/components/ProfileSheet.tsx', () => ({
    ProfileSheet: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
        open ? <div data-testid="profile-sheet"><button onClick={onClose}>close-profile</button></div> : null,
}))

vi.mock('@/components/NotificationPanel.tsx', () => ({
    NotificationPanel: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
        open ? <div data-testid="notification-panel"><button onClick={onClose}>close-notif</button></div> : null,
}))

vi.mock('@/components/GlobalSearch.tsx', () => ({
    GlobalSearch: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
        open ? <div data-testid="global-search"><button onClick={onClose}>close-search</button></div> : null,
}))

vi.mock('@/hooks/usePullToRefresh.ts', () => ({
    usePullToRefresh: vi.fn(() => ({
        containerRef: { current: null },
        pullDistance: 0,
        dragging: false,
        refreshing: false,
    })),
    PULL_THRESHOLD: 70,
}))

vi.mock('@/components/PullToRefreshIndicator.tsx', () => ({
    PullToRefreshIndicator: () => <div data-testid="ptr-indicator"/>,
}))

vi.mock('@/store/theme.ts', () => ({
    useThemeStore: Object.assign(
        vi.fn((sel?: any) => (sel ? sel({ theme: 'dark', setTheme: vi.fn() }) : { theme: 'dark', setTheme: vi.fn() })),
        { getState: () => ({ theme: 'dark', setTheme: vi.fn() }) },
    ),
}))

vi.mock('@/pages/LoginPage.tsx', () => ({
    LoginPage: ({ onLogin }: { onLogin: () => void }) => (
        <div data-testid="login-page">
            <button onClick={onLogin}>login</button>
        </div>
    ),
}))

vi.mock('@/pages/HomePage.tsx', () => ({
    HomePage: () => <div data-testid="home-page" />,
}))

vi.mock('@/pages/EveningHubPage.tsx', () => ({
    EveningHubPage: ({ onHistory }: { onHistory?: () => void }) => (
        <div data-testid="evening-hub-page">
            {onHistory && <button onClick={onHistory}>hub-history</button>}
        </div>
    ),
}))

vi.mock('@/pages/EveningPage.tsx', () => ({
    EveningPage: () => <div data-testid="evening-page" />,
}))

vi.mock('@/pages/TreasuryPage.tsx', () => ({
    TreasuryPage: () => <div data-testid="treasury-page" />,
}))

vi.mock('@/pages/StatsPage.tsx', () => ({
    StatsPage: () => <div data-testid="stats-page" />,
}))

vi.mock('@/pages/ClubAdminPage.tsx', () => ({
    ClubAdminPage: () => <div data-testid="club-admin-page" />,
}))

vi.mock('@/pages/SchedulePage.tsx', () => ({
    SchedulePage: ({ onNavigate }: { onNavigate?: () => void }) => (
        <div data-testid="schedule-page">
            {onNavigate && <button onClick={onNavigate}>schedule-navigate</button>}
        </div>
    ),
}))

vi.mock('@/pages/CommitteePage.tsx', () => ({
    CommitteePage: () => <div data-testid="committee-page" />,
}))

vi.mock('@/pages/MembersPage.tsx', () => ({
    MembersPage: () => <div data-testid="members-page" />,
}))

vi.mock('@/pages/ProfilePage.tsx', () => ({
    ProfilePage: () => <div data-testid="profile-page" />,
}))

vi.mock('@/hooks/useEvening.ts', () => ({
    useActiveEvening: vi.fn(() => ({
        evening: null,
        invalidate: vi.fn(),
        activeEveningId: null,
        isPending: false,
    })),
}))

vi.mock('@/hooks/usePage.ts', () => ({
    usePage: vi.fn(() => ['evening', vi.fn()]),
    useHashTab: vi.fn(() => ['season', vi.fn()]),
    clearAuthParams: vi.fn(),
}))

vi.mock('@/store/notifications.ts', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/store/notifications.ts')>()
    return {
        ...actual,
        useNotificationStore: vi.fn(() => ({
            notifications: [],
            addNotification: vi.fn(),
        })),
        unreadCount: vi.fn(() => 0),
    }
})

// Mutable store state so tests can inject a user
const storeState = {
    user: null as any,
    activeEveningId: null as any,
    setUser: vi.fn(),
    setPenaltyTypes: vi.fn(),
    setRegularMembers: vi.fn(),
    setGameTemplates: vi.fn(),
    setGuestPenaltyCap: vi.fn(),
    setActiveEveningId: vi.fn(),
}

vi.mock('@/store/app.ts', async (importOriginal) => ({
    hasRole: (await importOriginal<typeof import('@/store/app.ts')>()).hasRole,
    useAppStore: Object.assign(
        vi.fn((sel?: any) => (sel ? sel(storeState) : storeState)),
        { getState: () => storeState },
    ),
    isAdmin: vi.fn(() => false),
}))

// Mock authState so we can control isLoggedIn()
const mockAuthState = {
    isLoggedIn: vi.fn(() => false),
    setToken: vi.fn(),
    setSession: vi.fn(),
    clearSession: vi.fn(),
    onUnauthorized: vi.fn(() => () => {}),
    getToken: vi.fn(() => null),
}

vi.mock('@/api/client.ts', () => ({
    authState: mockAuthState,
    SYNC_FINISHED_EVENT: 'kegelkasse:sync-finished',
    flushOfflineQueue: vi.fn().mockResolvedValue({ applied: 0, errors: 0 }),
    pruneForeignQueueItems: vi.fn().mockResolvedValue(undefined),
    NetworkError: class NetworkError extends Error {
        constructor() { super('network'); this.name = 'NetworkError' }
    },
    UnauthorizedError: class UnauthorizedError extends Error {
        constructor() { super('unauthorized'); this.name = 'UnauthorizedError' }
    },
    api: {
        me: vi.fn(),
        listPenaltyTypes: vi.fn().mockResolvedValue([]),
        listRegularMembers: vi.fn().mockResolvedValue([]),
        listGameTemplates: vi.fn().mockResolvedValue([]),
        getClub: vi.fn().mockResolvedValue({ id: 1, name: 'TestClub', slug: 'tc', settings: null }),
        listEvenings: vi.fn().mockResolvedValue([]),
        getRecentNotifications: vi.fn().mockResolvedValue([]),
        markNotificationsRead: vi.fn().mockResolvedValue(undefined),
    },
}))

// ── helpers ───────────────────────────────────────────────────────────────────

function makeQueryClient() {
    return new QueryClient({
        defaultOptions: { queries: { retry: false } },
    })
}

async function renderApp() {
    const App = (await import('../App')).default
    const qc = makeQueryClient()
    return render(
        <QueryClientProvider client={qc}>
            <App />
        </QueryClientProvider>
    )
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('App — loading splash', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        storeState.user = null
        // isLoggedIn=true means boot query runs, which keeps bootDone=false initially
        mockAuthState.isLoggedIn.mockReturnValue(true)
        // Make api.me never resolve so we stay in loading state
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.me).mockReturnValue(new Promise(() => {}))
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('shows loading logo while booting', async () => {
        await renderApp()
        // The loading splash renders the animated logo
        expect(screen.getByTestId('app-logo-animated')).toBeInTheDocument()
        expect(screen.getByText('error.connecting')).toBeInTheDocument()
    })
})

describe('App — not authenticated (no token)', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = null
        // No token → bootDone starts true, skip boot query
        mockAuthState.isLoggedIn.mockReturnValue(false)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('shows LoginPage when not authenticated', async () => {
        await renderApp()
        await waitFor(() => {
            expect(screen.getByTestId('login-page')).toBeInTheDocument()
        })
    })

    it('does not show the nav when unauthenticated', async () => {
        await renderApp()
        await waitFor(() => {
            expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
        })
    })
})

describe('App — authenticated', () => {
    const mockUser = {
        id: 1,
        email: 'u@example.com',
        name: 'Rudi',
        username: null,
        role: 'member' as const,
        club_id: 1,
        preferred_locale: 'de',
        avatar: null,
        regular_member_id: null,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        storeState.user = mockUser
        storeState.activeEveningId = null
        // No token in storage → bootDone=true immediately; user already in store
        mockAuthState.isLoggedIn.mockReturnValue(false)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('shows navigation when user is in store', async () => {
        await renderApp()
        await waitFor(() => {
            expect(screen.getByRole('navigation')).toBeInTheDocument()
        })
    })

    it('shows notification bell', async () => {
        await renderApp()
        await waitFor(() => {
            expect(screen.getByRole('button', { name: 'notifications.title' })).toBeInTheDocument()
        })
    })

    it('shows club name in header', async () => {
        await renderApp()
        await waitFor(() => {
            expect(screen.getByText('app.name')).toBeInTheDocument()
        })
    })

    it('does not show LoginPage when authenticated', async () => {
        await renderApp()
        await waitFor(() => {
            expect(screen.queryByTestId('login-page')).not.toBeInTheDocument()
        })
    })

    it('shows the same short primary nav for members and admins', async () => {
        // The primary bar is 4 tabs (Start/Kasse/Termine/Verein) for both roles — the
        // per-role members-vs-club split moved into the Verein hub. Committee/Stats/Members/Club
        // are no longer primary tabs (they live behind the Verein secondary strip).
        await renderApp()
        await waitFor(() => screen.getByText('nav.verein'))
        expect(screen.getByText('nav.home')).toBeInTheDocument()
        expect(screen.getByText('nav.treasury')).toBeInTheDocument()
        expect(screen.getByText('nav.schedule')).toBeInTheDocument()
        // Grouped pages are not primary tabs; on a non-group page the strip is hidden.
        expect(screen.queryByText('nav.club')).not.toBeInTheDocument()
        expect(screen.queryByText('nav.members')).not.toBeInTheDocument()
        expect(screen.queryByText('nav.stats')).not.toBeInTheDocument()
    })

    it('shows the Verein section strip (no Verwaltung) for members on a group page', async () => {
        const { usePage } = await import('@/hooks/usePage.ts')
        vi.mocked(usePage).mockReturnValue(['committee', vi.fn()] as any)
        await renderApp()
        await waitFor(() => screen.getByText('nav.committee'))
        // Member strip: Neuigkeiten / Mitglieder / Stats — but no admin Verwaltung
        expect(screen.getByText('nav.members')).toBeInTheDocument()
        expect(screen.getByText('nav.stats')).toBeInTheDocument()
        expect(screen.queryByText('nav.manage')).not.toBeInTheDocument()
    })

    it('shows the Verwaltung section for admins on a group page', async () => {
        storeState.user = { ...mockUser, role: 'admin' }
        const { usePage } = await import('@/hooks/usePage.ts')
        vi.mocked(usePage).mockReturnValue(['stats', vi.fn()] as any)
        await renderApp()
        await waitFor(() => screen.getByText('nav.manage'))
        expect(screen.getByText('nav.committee')).toBeInTheDocument()
    })

    // Roles come on top of "member", so the primary role alone says nothing
    it.each(['treasurer', 'it_admin'])('shows the Verwaltung section to a member who is also %s', async role => {
        storeState.user = { ...mockUser, role: 'member', roles: ['member', role] } as any
        const { usePage } = await import('@/hooks/usePage.ts')
        vi.mocked(usePage).mockReturnValue(['stats', vi.fn()] as any)
        await renderApp()
        await waitFor(() => expect(screen.getByText('nav.manage')).toBeInTheDocument())
    })

    it('hides the Verein section strip on a non-group page', async () => {
        const { usePage } = await import('@/hooks/usePage.ts')
        vi.mocked(usePage).mockReturnValue(['treasury', vi.fn()] as any)
        await renderApp()
        await waitFor(() => screen.getByText('nav.verein'))
        expect(screen.queryByText('nav.committee')).not.toBeInTheDocument()
    })

    it('hides the evening nav tab when no evening is active', async () => {
        storeState.activeEveningId = null
        await renderApp()
        await waitFor(() => {
            expect(screen.getByRole('navigation')).toBeInTheDocument()
        })
        expect(screen.queryByText('nav.evening')).not.toBeInTheDocument()
    })

    it('shows the evening nav tab while an evening is active', async () => {
        storeState.activeEveningId = 42
        await renderApp()
        await waitFor(() => {
            expect(screen.getByText('nav.evening')).toBeInTheDocument()
        })
    })

    it('resets a stale bowling Easter-egg discovery when a different user logs in on a shared device', async () => {
        // A previous member on this device already found the Easter egg and set a personal best.
        const { useBowlingStore } = await import('@/store/bowling')
        useBowlingStore.setState({ discovered: true, personalBest: 20, ownerUserId: 999 })

        await renderApp()
        await waitFor(() => {
            expect(screen.getByRole('navigation')).toBeInTheDocument()
        })

        // mockUser.id (1) differs from the previous owner (999) — the current member never
        // discovered the game themselves, so their profile must not inherit it.
        expect(useBowlingStore.getState().discovered).toBe(false)
        expect(useBowlingStore.getState().personalBest).toBe(0)
        expect(useBowlingStore.getState().ownerUserId).toBe(1)
    })

    it('keeps an existing bowling Easter-egg discovery for the same returning user', async () => {
        const { useBowlingStore } = await import('@/store/bowling')
        useBowlingStore.setState({ discovered: true, personalBest: 20, ownerUserId: mockUser.id })

        await renderApp()
        await waitFor(() => {
            expect(screen.getByRole('navigation')).toBeInTheDocument()
        })

        expect(useBowlingStore.getState().discovered).toBe(true)
        expect(useBowlingStore.getState().personalBest).toBe(20)
    })
})

describe('App — network error on boot', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = null
        mockAuthState.isLoggedIn.mockReturnValue(true)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('shows server-down screen when boot gets a NetworkError', async () => {
        const { api, NetworkError } = await import('@/api/client.ts')
        vi.mocked(api.me).mockRejectedValue(new NetworkError())

        await renderApp()

        await waitFor(() => {
            expect(screen.getByText('error.retry')).toBeInTheDocument()
        })
    })
})

// ── pure-function unit tests ──────────────────────────────────────────────────

describe('hexToHsl', () => {
    it('converts white to hsl(0, 0%, 100%)', async () => {
        const { hexToHsl } = await import('../App')
        const [h, s, l] = hexToHsl('#ffffff')
        expect(h).toBeCloseTo(0)
        expect(s).toBeCloseTo(0)
        expect(l).toBeCloseTo(100)
    })

    it('converts black to hsl(0, 0%, 0%)', async () => {
        const { hexToHsl } = await import('../App')
        const [h, s, l] = hexToHsl('#000000')
        expect(h).toBeCloseTo(0)
        expect(s).toBeCloseTo(0)
        expect(l).toBeCloseTo(0)
    })

    it('converts red to hsl(0, 100%, 50%)', async () => {
        const { hexToHsl } = await import('../App')
        const [h, s, l] = hexToHsl('#ff0000')
        expect(h).toBeCloseTo(0)
        expect(s).toBeCloseTo(100)
        expect(l).toBeCloseTo(50)
    })

    it('converts blue to hsl(240, 100%, 50%)', async () => {
        const { hexToHsl } = await import('../App')
        const [h, s, l] = hexToHsl('#0000ff')
        expect(h).toBeCloseTo(240)
        expect(s).toBeCloseTo(100)
        expect(l).toBeCloseTo(50)
    })
})

describe('applyClubTheme', () => {
    it('sets the accent fill token when club has primary_color', async () => {
        const { applyClubTheme } = await import('../App')
        applyClubTheme({ settings: { primary_color: '#c47a1a', secondary_color: null, bg_color: null } })
        expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#c47a1a')
    })

    it('derives the readable accent twin even when no bg_color is configured', async () => {
        // Regression: the old applyBgDerivations only ran when bg_color was set, so a club that
        // configured just a brand color got no derived pair at all.
        const { applyClubTheme } = await import('../App')
        applyClubTheme({ settings: { primary_color: '#c47a1a', secondary_color: null, bg_color: null } })
        expect(document.documentElement.style.getPropertyValue('--accent-fg')).toBeTruthy()
        expect(document.documentElement.style.getPropertyValue('--on-accent')).toBeTruthy()
    })

    it('sets the secondary accent token when club has secondary_color', async () => {
        const { applyClubTheme } = await import('../App')
        applyClubTheme({ settings: { primary_color: null, secondary_color: '#123456', bg_color: null } })
        expect(document.documentElement.style.getPropertyValue('--accent-2')).toBe('#123456')
    })

    it('sets bg and derived surface variables when bg_color is provided', async () => {
        const { applyClubTheme } = await import('../App')
        applyClubTheme({ settings: { primary_color: null, secondary_color: null, bg_color: '#1a1a2e' } })
        expect(document.documentElement.style.getPropertyValue('--canvas')).toBe('#1a1a2e')
        // Derived surface vars should also be set
        expect(document.documentElement.style.getPropertyValue('--surface')).toBeTruthy()
        expect(document.documentElement.style.getPropertyValue('--surface-2')).toBeTruthy()
        expect(document.documentElement.style.getPropertyValue('--line')).toBeTruthy()
    })

    it('does nothing when club is null', async () => {
        const { applyClubTheme } = await import('../App')
        // Should not throw
        expect(() => applyClubTheme(null)).not.toThrow()
    })

    it('does nothing when settings are null', async () => {
        const { applyClubTheme } = await import('../App')
        expect(() => applyClubTheme({ settings: null })).not.toThrow()
    })
})

describe('theme resolution', () => {
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    function stubMatchMedia(prefersLight: boolean) {
        vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
            matches: prefersLight,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        }))
    }

    it('resolveEffectiveMode passes dark/light through unchanged', async () => {
        const { resolveEffectiveMode } = await import('../App')
        expect(resolveEffectiveMode('dark')).toBe('dark')
        expect(resolveEffectiveMode('light')).toBe('light')
    })

    it('resolveEffectiveMode("system") follows prefers-color-scheme: light', async () => {
        stubMatchMedia(true)
        const { resolveEffectiveMode } = await import('../App')
        expect(resolveEffectiveMode('system')).toBe('light')
    })

    it('resolveEffectiveMode("system") defaults to dark when OS prefers dark', async () => {
        stubMatchMedia(false)
        const { resolveEffectiveMode } = await import('../App')
        expect(resolveEffectiveMode('system')).toBe('dark')
    })

    it('resolveThemedBg leaves a dark bg unchanged in dark mode', async () => {
        const { resolveThemedBg } = await import('../App')
        expect(resolveThemedBg('#1a1410', 'dark')).toBe('#1a1410')
    })

    it('resolveThemedBg mirrors lightness for light mode while keeping hue/saturation', async () => {
        const { resolveThemedBg, hexToHsl } = await import('../App')
        const lightBg = resolveThemedBg('#1a1410', 'light')
        const [dh, ds] = hexToHsl('#1a1410')
        const [lh, ls, ll] = hexToHsl(lightBg)
        expect(Math.round(lh)).toBe(Math.round(dh))
        expect(Math.round(ls)).toBe(Math.round(ds))
        expect(ll).toBeGreaterThanOrEqual(85)
    })

    it('applyTheme uses the default dark bg when the club has none set', async () => {
        const { applyTheme } = await import('../App')
        applyTheme(null, 'dark')
        expect(document.documentElement.style.getPropertyValue('--canvas')).toBe('#1a1410')
    })

    it('applyTheme flips the club bg to a light variant in light mode', async () => {
        const { applyTheme, hexToHsl } = await import('../App')
        applyTheme({ settings: { bg_color: '#1a1410' } }, 'light')
        const bg = document.documentElement.style.getPropertyValue('--canvas')
        const [, , l] = hexToHsl(bg)
        expect(l).toBeGreaterThanOrEqual(85)
    })

    it('applyTheme keeps the raw brand fills unchanged across modes', async () => {
        const { applyTheme } = await import('../App')
        applyTheme({ settings: { primary_color: '#e8a020', secondary_color: '#6b7c5a', bg_color: '#1a1410' } }, 'light')
        expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#e8a020')
        expect(document.documentElement.style.getPropertyValue('--accent-2')).toBe('#6b7c5a')
    })

    it('applyTheme darkens the readable accent twin in light mode (#70)', async () => {
        const { applyTheme } = await import('../App')
        const settings = { primary_color: '#e8a020', secondary_color: '#6b7c5a', bg_color: '#1a1410' }
        applyTheme({ settings }, 'dark')
        // Amber already passes on the dark background, so the twin equals the raw color...
        expect(document.documentElement.style.getPropertyValue('--accent-fg')).toBe('#e8a020')
        applyTheme({ settings }, 'light')
        // ...but on the mirrored light background it must be adjusted, or every section heading
        // and primary button would sit at ~1.8:1.
        expect(document.documentElement.style.getPropertyValue('--accent-fg')).not.toBe('#e8a020')
    })
})

// ── interaction / branch coverage ────────────────────────────────────────────

describe('App — authenticated interactions', () => {
    const mockUser = {
        id: 1,
        email: 'u@example.com',
        name: 'Rudi',
        username: null,
        role: 'member' as const,
        club_id: 1,
        preferred_locale: 'de',
        avatar: null,
        regular_member_id: null,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        storeState.user = mockUser
        storeState.activeEveningId = null
        mockAuthState.isLoggedIn.mockReturnValue(false)
        const { usePage } = await import('@/hooks/usePage.ts')
        vi.mocked(usePage).mockReturnValue(['evening', vi.fn()] as any)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('opens ProfileSheet when avatar button is clicked in classic design', async () => {
        storeState.user = { ...mockUser, ui_design: 'classic' }
        await renderApp()
        await waitFor(() => screen.getByRole('button', { name: 'profile.title' }))
        fireEvent.click(screen.getByRole('button', { name: 'profile.title' }))
        await waitFor(() => {
            expect(screen.getByTestId('profile-sheet')).toBeInTheDocument()
        })
    })

    it('goes to the profile page by default (new design) instead of the sheet', async () => {
        const {router} = await import('@/router')
        const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(undefined)
        storeState.user = { ...mockUser }
        await renderApp()
        await waitFor(() => screen.getByRole('button', { name: 'profile.title' }))
        fireEvent.click(screen.getByRole('button', { name: 'profile.title' }))
        expect(navigate).toHaveBeenCalledWith({ to: '/profile', search: {} })
        expect(screen.queryByTestId('profile-sheet')).not.toBeInTheDocument()
        navigate.mockRestore()
    })

    it.each([['season', 'season'], ['settings', 'account'], ['notifications', 'notifications']])(
        'leads a profile link for %s to that area of the page', async (tab, area) => {
            const {router} = await import('@/router')
            const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(undefined)
            storeState.user = { ...mockUser, ui_design: 'new' }
            await renderApp()
            await waitFor(() => screen.getByRole('button', { name: 'profile.title' }))
            act(() => {
                window.dispatchEvent(new CustomEvent('kegelkasse:open-profile', { detail: { tab } }))
            })
            expect(navigate).toHaveBeenCalledWith({ to: '/profile', search: { tab: area } })
            navigate.mockRestore()
        })

    it('closes ProfileSheet and navigates to /profile?tab=account when switching from classic to new while open', async () => {
        const {router} = await import('@/router')
        const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(undefined)
        storeState.user = { ...mockUser, ui_design: 'classic' }
        const {rerender} = await renderApp()
        await waitFor(() => screen.getByRole('button', { name: 'profile.title' }))
        fireEvent.click(screen.getByRole('button', { name: 'profile.title' }))
        await waitFor(() => expect(screen.getByTestId('profile-sheet')).toBeInTheDocument())
        storeState.user = { ...mockUser, ui_design: 'new' }
        const App = (await import('../App')).default
        const qc = makeQueryClient()
        rerender(<QueryClientProvider client={qc}><App /></QueryClientProvider>)
        await waitFor(() => {
            expect(screen.queryByTestId('profile-sheet')).not.toBeInTheDocument()
        })
        expect(navigate).toHaveBeenCalledWith({ to: '/profile', search: { tab: 'account' } })
        navigate.mockRestore()
    })

    it('opens ProfileSheet and navigates off /profile when switching from new to classic', async () => {
        const {router} = await import('@/router')
        const {usePage} = await import('@/hooks/usePage.ts')
        storeState.user = { ...mockUser, ui_design: 'new' }
        vi.mocked(usePage).mockReturnValue(['profile', vi.fn()] as any)
        const {rerender, unmount} = await renderApp()
        await waitFor(() => screen.getByRole('button', { name: 'profile.title' }))
        const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(undefined)
        try {
            storeState.user = { ...mockUser, ui_design: 'classic' }
            const App = (await import('../App')).default
            const qc = makeQueryClient()
            rerender(<QueryClientProvider client={qc}><App /></QueryClientProvider>)
            await waitFor(() => {
                expect(screen.getByTestId('profile-sheet')).toBeInTheDocument()
            })
            expect(navigate).toHaveBeenCalledWith({ to: '/home', replace: true })
        } finally {
            navigate.mockRestore()
            vi.mocked(usePage).mockReturnValue(['evening', vi.fn()] as any)
            unmount()
        }
    })

    it('opens NotificationPanel when bell button is clicked', async () => {
        await renderApp()
        await waitFor(() => screen.getByRole('button', { name: 'notifications.title' }))
        fireEvent.click(screen.getByRole('button', { name: 'notifications.title' }))
        await waitFor(() => {
            expect(screen.getByTestId('notification-panel')).toBeInTheDocument()
        })
    })

    it('shows active evening button when activeEveningId is set', async () => {
        storeState.activeEveningId = 42
        await renderApp()
        await waitFor(() => {
            expect(screen.getByText(/evening\.active/)).toBeInTheDocument()
        })
    })

    it('deep-links to the evening manage sub-tab when active evening button is clicked', async () => {
        storeState.activeEveningId = 42
        const { router } = await import('@/router')
        await renderApp()
        await waitFor(() => screen.getByText(/evening\.active/))
        fireEvent.click(screen.getByText(/evening\.active/))
        await waitFor(() => {
            expect(router.state.location.pathname).toBe('/evening')
            expect((router.state.location.search as Record<string, unknown>).tab).toBe('manage')
        })
    })

    it('navigates to another page when nav button is clicked', async () => {
        const setPageMock = vi.fn()
        const { usePage } = await import('@/hooks/usePage.ts')
        vi.mocked(usePage).mockReturnValue(['evening', setPageMock] as any)
        await renderApp()
        await waitFor(() => screen.getByText('nav.treasury'))
        fireEvent.click(screen.getByText('nav.treasury'))
        expect(setPageMock).toHaveBeenCalledWith('treasury')
    })

    it('clicking the Verein hub tab lands on the first section route', async () => {
        const { router } = await import('@/router')
        await renderApp()
        await waitFor(() => screen.getByText('nav.verein'))
        fireEvent.click(screen.getByText('nav.verein'))
        await waitFor(() => {
            expect(router.state.location.pathname).toBe('/committee')
        })
    })

    it('clicking a Verein section switches pages via setPage', async () => {
        const setPageMock = vi.fn()
        const { usePage } = await import('@/hooks/usePage.ts')
        vi.mocked(usePage).mockReturnValue(['committee', setPageMock] as any)
        await renderApp()
        await waitFor(() => screen.getByText('nav.stats'))
        fireEvent.click(screen.getByText('nav.stats'))
        expect(setPageMock).toHaveBeenCalledWith('stats')
    })

    it('renders nav outside the header, after main (bottom-bar / side-rail shell)', async () => {
        await renderApp()
        await waitFor(() => screen.getByRole('navigation'))
        const nav = screen.getByRole('navigation')
        // No longer nested inside the header bar
        expect(document.querySelector('header nav')).toBeNull()
        expect(nav.classList.contains('app-nav')).toBe(true)
        // In DOM order the nav follows <main>, so on mobile it renders as a bottom bar
        const main = document.querySelector('main')!
        expect(main.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('wraps the active page in a page-pane for the page-switch enter transition', async () => {
        await renderApp()
        await waitFor(() => screen.getByRole('navigation'))
        // The router mounts only the active page; its Outlet is wrapped in a single
        // page-pane (keyed by page) so the enter animation restarts on each navigation.
        expect(document.querySelectorAll('main .page-pane')).toHaveLength(1)
    })

    it('uses the grid app-shell as the root layout', async () => {
        await renderApp()
        await waitFor(() => screen.getByRole('navigation'))
        const shell = document.querySelector('.app-shell')
        expect(shell).not.toBeNull()
        expect(shell!.querySelector('.app-header')).not.toBeNull()
        expect(shell!.querySelector('main.app-main')).not.toBeNull()
    })

    describe('desktop/tablet side-rail collapse', () => {
        afterEach(async () => {
            const { useNavCollapsedStore } = await import('@/store/navCollapsed.ts')
            useNavCollapsedStore.setState({ collapsed: false })
        })

        it('rail is expanded by default and can be collapsed for full-width content', async () => {
            await renderApp()
            await waitFor(() => screen.getByRole('navigation'))
            expect(document.querySelector('.app-shell')!.classList.contains('nav-collapsed')).toBe(false)

            const toggle = screen.getByRole('button', { name: 'nav.collapse' })
            fireEvent.click(toggle)

            await waitFor(() => {
                expect(document.querySelector('.app-shell')!.classList.contains('nav-collapsed')).toBe(true)
            })
            // Accessible name flips so a screen reader / next click knows it now expands.
            expect(screen.getByRole('button', { name: 'nav.expand' })).toBeInTheDocument()
        })

        it('clicking the toggle again re-expands the rail', async () => {
            await renderApp()
            await waitFor(() => screen.getByRole('navigation'))
            fireEvent.click(screen.getByRole('button', { name: 'nav.collapse' }))
            await waitFor(() => screen.getByRole('button', { name: 'nav.expand' }))
            fireEvent.click(screen.getByRole('button', { name: 'nav.expand' }))
            await waitFor(() => {
                expect(document.querySelector('.app-shell')!.classList.contains('nav-collapsed')).toBe(false)
            })
            expect(screen.getByRole('button', { name: 'nav.collapse' })).toBeInTheDocument()
        })
    })

    it('shows club logo img when club has logo_url', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({
            id: 1, name: 'TestClub', slug: 'tc',
            settings: { logo_url: '/uploads/logo.png', primary_color: null, secondary_color: null, bg_color: null },
        } as any)
        await renderApp()
        await waitFor(() => {
            const img = document.querySelector('img[alt="TestClub"]')
            expect(img).toBeInTheDocument()
        })
    })

    it('shows notification badge when badgeCount > 0', async () => {
        const { unreadCount } = await import('@/store/notifications.ts')
        vi.mocked(unreadCount).mockReturnValue(3)
        await renderApp()
        await waitFor(() => {
            expect(screen.getByText('3')).toBeInTheDocument()
        })
    })

    it('shows 9+ badge when badgeCount > 9', async () => {
        const { unreadCount } = await import('@/store/notifications.ts')
        vi.mocked(unreadCount).mockReturnValue(12)
        await renderApp()
        await waitFor(() => {
            expect(screen.getByText('9+')).toBeInTheDocument()
        })
    })

    it('shows user avatar img when user has avatar', async () => {
        storeState.user = { ...mockUser, avatar: '/avatars/me.jpg' }
        await renderApp()
        await waitFor(() => {
            const img = document.querySelector('img[alt=""]')
            expect(img).toBeInTheDocument()
        })
    })

    it('closes ProfileSheet when onClose is called', async () => {
        storeState.user = { ...mockUser, ui_design: 'classic' }
        await renderApp()
        await waitFor(() => screen.getByRole('button', { name: 'profile.title' }))
        fireEvent.click(screen.getByRole('button', { name: 'profile.title' }))
        await waitFor(() => screen.getByTestId('profile-sheet'))
        fireEvent.click(screen.getByText('close-profile'))
        await waitFor(() => {
            expect(screen.queryByTestId('profile-sheet')).not.toBeInTheDocument()
        })
    })

    it('closes NotificationPanel when onClose is called', async () => {
        await renderApp()
        await waitFor(() => screen.getByRole('button', { name: 'notifications.title' }))
        fireEvent.click(screen.getByRole('button', { name: 'notifications.title' }))
        await waitFor(() => screen.getByTestId('notification-panel'))
        fireEvent.click(screen.getByText('close-notif'))
        await waitFor(() => {
            expect(screen.queryByTestId('notification-panel')).not.toBeInTheDocument()
        })
    })

    // Cross-page navigation (evening → schedule and back) is no longer prop-drilled from the
    // shell; each page routes itself via the router, covered in the page-level suites.

    it('clicking the search button opens GlobalSearch', async () => {
        await renderApp()
        expect(screen.queryByTestId('global-search')).not.toBeInTheDocument()
        const searchBtn = await screen.findByRole('button', { name: 'search.title' })
        fireEvent.click(searchBtn)
        expect(screen.getByTestId('global-search')).toBeInTheDocument()
        fireEvent.click(screen.getByText('close-search'))
        expect(screen.queryByTestId('global-search')).not.toBeInTheDocument()
    })

    it('Cmd/Ctrl+K opens GlobalSearch from anywhere', async () => {
        await renderApp()
        expect(screen.queryByTestId('global-search')).not.toBeInTheDocument()
        fireEvent.keyDown(document, { key: 'k', ctrlKey: true })
        expect(screen.getByTestId('global-search')).toBeInTheDocument()
    })
})

describe('App — retry boot button', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = null
        mockAuthState.isLoggedIn.mockReturnValue(true)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('clicking retry button resets boot state and triggers refetch', async () => {
        const { api, NetworkError } = await import('@/api/client.ts')
        // First call: network error. Second call: success (resolve to null-like).
        vi.mocked(api.me)
            .mockRejectedValueOnce(new NetworkError())
            .mockReturnValue(new Promise(() => {})) // second call hangs (stays loading)
        await renderApp()
        // Wait for retry button to appear
        await waitFor(() => screen.getByText('error.retry'))
        fireEvent.click(screen.getByText('error.retry'))
        // After clicking, the loading splash should re-appear (bootDone=false)
        await waitFor(() => {
            expect(screen.getByText('error.connecting')).toBeInTheDocument()
        })
    })
})

describe('App — boot success path', () => {
    const mockUser = {
        id: 1,
        email: 'u@example.com',
        name: 'Rudi',
        username: null,
        role: 'member' as const,
        club_id: 1,
        preferred_locale: 'de',
        avatar: null,
        regular_member_id: null,
    }

    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = null
        storeState.activeEveningId = null
        mockAuthState.isLoggedIn.mockReturnValue(true)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('calls setUser and setPenaltyTypes when boot succeeds', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.me).mockResolvedValue(mockUser as any)
        vi.mocked(api.listPenaltyTypes).mockResolvedValue([{ id: 1, name: 'Beer' }] as any)
        vi.mocked(api.listRegularMembers).mockResolvedValue([])
        vi.mocked(api.listGameTemplates).mockResolvedValue([])
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', slug: 'tc', settings: null } as any)
        vi.mocked(api.listEvenings).mockResolvedValue([])

        await renderApp()

        await waitFor(() => {
            expect(storeState.setUser).toHaveBeenCalledWith(mockUser)
            expect(storeState.setPenaltyTypes).toHaveBeenCalledWith([{ id: 1, name: 'Beer' }])
        })
    })

    it('auto-sets activeEveningId when exactly one open evening exists', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.me).mockResolvedValue(mockUser as any)
        vi.mocked(api.listPenaltyTypes).mockResolvedValue([])
        vi.mocked(api.listRegularMembers).mockResolvedValue([])
        vi.mocked(api.listGameTemplates).mockResolvedValue([])
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', slug: 'tc', settings: null } as any)
        vi.mocked(api.listEvenings).mockResolvedValue([{ id: 7, is_closed: false }] as any)

        await renderApp()

        await waitFor(() => {
            expect(storeState.setActiveEveningId).toHaveBeenCalledWith(7)
        })
    })

    it('clears stale activeEveningId when evening no longer exists', async () => {
        storeState.activeEveningId = 99
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.me).mockResolvedValue(mockUser as any)
        vi.mocked(api.listPenaltyTypes).mockResolvedValue([])
        vi.mocked(api.listRegularMembers).mockResolvedValue([])
        vi.mocked(api.listGameTemplates).mockResolvedValue([])
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', slug: 'tc', settings: null } as any)
        // Return empty list — the stale ID 99 is gone
        vi.mocked(api.listEvenings).mockResolvedValue([])

        await renderApp()

        await waitFor(() => {
            expect(storeState.setActiveEveningId).toHaveBeenCalledWith(null)
        })
    })

    it('clears token and user on generic boot error', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.me).mockRejectedValue(new Error('something broke'))

        await renderApp()

        await waitFor(() => {
            expect(mockAuthState.clearSession).toHaveBeenCalled()
            expect(storeState.setUser).toHaveBeenCalledWith(null)
        })
    })

    it('does NOT clear token on UnauthorizedError during boot', async () => {
        const { api, UnauthorizedError } = await import('@/api/client.ts')
        vi.mocked(api.me).mockRejectedValue(new UnauthorizedError())

        await renderApp()

        await waitFor(() => {
            // setBootDone(true) eventually shows LoginPage (no user)
            expect(screen.queryByTestId('login-page')).toBeInTheDocument()
        })
        // Token must NOT be cleared — onUnauthorized handles it
        expect(mockAuthState.clearSession).not.toHaveBeenCalled()
    })
})

describe('App — onUnauthorized callback', () => {
    const mockUser = {
        id: 1,
        email: 'u@example.com',
        name: 'Rudi',
        username: null,
        role: 'member' as const,
        club_id: 1,
        preferred_locale: 'de',
        avatar: null,
        regular_member_id: null,
    }

    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = mockUser
        storeState.activeEveningId = null
        mockAuthState.isLoggedIn.mockReturnValue(false)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('clears the session and user and shows toast when user was logged in', async () => {
        let capturedCallback: (() => void) | null = null
        mockAuthState.onUnauthorized.mockImplementation(((cb: () => void) => {
            capturedCallback = cb
            return () => {}
        }) as any)

        await renderApp()
        await waitFor(() => expect(capturedCallback).not.toBeNull())

        // User is in store, so wasLoggedIn = true
        act(() => { capturedCallback!() })

        expect(mockAuthState.clearSession).toHaveBeenCalled()
        expect(storeState.setUser).toHaveBeenCalledWith(null)
        const { showToast } = await import('@/components/ui/Toast.tsx')
        expect(showToast).toHaveBeenCalledWith('error.session', 'error')
    })

    it('does NOT show toast when user was already null', async () => {
        storeState.user = null
        let capturedCallback: (() => void) | null = null
        mockAuthState.onUnauthorized.mockImplementation(((cb: () => void) => {
            capturedCallback = cb
            return () => {}
        }) as any)

        await renderApp()
        await waitFor(() => expect(capturedCallback).not.toBeNull())

        act(() => { capturedCallback!() })

        expect(mockAuthState.clearSession).toHaveBeenCalled()
        const { showToast } = await import('@/components/ui/Toast.tsx')
        expect(showToast).not.toHaveBeenCalled()
    })
})

describe('App — service worker message handler', () => {
    const mockUser = {
        id: 1,
        email: 'u@example.com',
        name: 'Rudi',
        username: null,
        role: 'member' as const,
        club_id: 1,
        preferred_locale: 'de',
        avatar: null,
        regular_member_id: null,
    }

    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = mockUser
        storeState.activeEveningId = null
        mockAuthState.isLoggedIn.mockReturnValue(false)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('adds notification when service worker sends push-received message', async () => {
        const addNotification = vi.fn()
        const { useNotificationStore } = await import('@/store/notifications.ts')
        vi.mocked(useNotificationStore).mockReturnValue({ notifications: [], addNotification } as any)

        const listeners: { [evt: string]: ((e: any) => void)[] } = {}
        const swMock = {
            addEventListener: vi.fn((evt: string, handler: (e: any) => void) => {
                if (!listeners[evt]) listeners[evt] = []
                listeners[evt].push(handler)
            }),
            removeEventListener: vi.fn(),
        }
        // Define serviceWorker directly on navigator (jsdom doesn't have it)
        Object.defineProperty(navigator, 'serviceWorker', {
            value: swMock,
            writable: true,
            configurable: true,
        })

        const { unmount } = await renderApp()

        act(() => {
            ;(listeners['message'] ?? []).forEach(h =>
                h({ data: { type: 'push-received', title: 'Test', body: 'Body', url: '/test' } })
            )
        })

        expect(addNotification).toHaveBeenCalledWith(
            expect.objectContaining({ title: 'Test', body: 'Body', url: '/test' })
        )

        // Unmount before removing the mock so cleanup can call removeEventListener
        unmount()
        delete (navigator as any).serviceWorker
    })

    it('skips SW setup when serviceWorker not in navigator', async () => {
        // jsdom has no serviceWorker by default → the useEffect returns early, no crash
        await expect(renderApp()).resolves.not.toThrow()
    })
})
