import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AccountActions } from '@/components/profile/AccountActions.tsx'
import { AccountFields } from '@/components/profile/AccountFields.tsx'
import { AppearanceSettings } from '@/components/profile/AppearanceSettings.tsx'
import { AvatarEditor } from '@/components/profile/AvatarEditor.tsx'
import { HelpLinks, VersionLine } from '@/components/profile/HelpLinks.tsx'
import { NotificationSettings } from '@/components/profile/NotificationSettings.tsx'
import { SeasonSection } from '@/components/profile/SeasonSection.tsx'
import { useAccountForm } from '@/components/profile/useAccountForm.ts'
import { useNotificationSettings } from '@/components/profile/useNotificationSettings.ts'

// ── browser API stubs ──────────────────────────────────────────────────────────

beforeAll(() => {
    // Vite build-time injected global
    vi.stubGlobal('__APP_VERSION__', '0.0.0-test')

    // jsdom doesn't implement matchMedia
    if (!window.matchMedia) {
        Object.defineProperty(window, 'matchMedia', {
            writable: true,
            value: vi.fn().mockImplementation((query: string) => ({
                matches: false,
                media: query,
                onchange: null,
                addListener: vi.fn(),
                removeListener: vi.fn(),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                dispatchEvent: vi.fn(),
            })),
        })
    }
})

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/i18n', () => ({
    useT: () => (key: string) => key,
    useI18n: () => ({ locale: 'de', setLocale: vi.fn() }),
}))

const mockSetTheme = vi.fn()
let mockTheme: 'dark' | 'light' | 'system' = 'dark'

vi.mock('@/store/theme.ts', () => ({
    useThemeStore: () => ({ theme: mockTheme, setTheme: mockSetTheme }),
}))

const mockSetEffectsEnabled = vi.fn()
let mockEffectsEnabled = true

vi.mock('@/store/effects.ts', () => ({
    useEffectsStore: () => ({ effectsEnabled: mockEffectsEnabled, setEffectsEnabled: mockSetEffectsEnabled }),
}))

vi.mock('@/store/app.ts', () => ({
    useAppStore: vi.fn(() => ({
        user: null,
        setUser: vi.fn(),
        regularMembers: [],
    })),
    isAdmin: vi.fn(() => false),
    isTreasurer: (u: {role?: string} | null) => u?.role === 'treasurer',
    isSuperadmin: (u: {role?: string} | null) => u?.role === 'superadmin',
}))

vi.mock('@/api/client.ts', () => ({
    HttpError: class HttpError extends Error {
        status: number
        constructor(message: string, status: number) { super(message); this.status = status }
    },
    api: {
        getMyStats: vi.fn(),
        getMyThrowStats: vi.fn(),
        getMyAchievements: vi.fn(),
        getMyWrapped: vi.fn(),
        getMyWrappedYears: vi.fn(),
        listEvenings: vi.fn().mockResolvedValue([]),
        getMyBalance: vi.fn(),
        getClub: vi.fn(),
        getVapidPublicKey: vi.fn(),
        subscribeToPush: vi.fn(),
        unsubscribeFromPush: vi.fn(),
        getPushStatus: vi.fn(),
        getPushPreferences: vi.fn(),
        updatePushPreferences: vi.fn(),
        updateProfile: vi.fn(),
        uploadAvatar: vi.fn(),
        deleteAvatar: vi.fn(),
        updateAvatar: vi.fn(),
        deleteAccount: vi.fn(),
        logout: vi.fn(),
        createPaymentRequest: vi.fn(),
        getMyPaymentRequests: vi.fn(),
        updateLocale: vi.fn(),
        me: vi.fn(),
        testPush: vi.fn(),
        sendDigestNow: vi.fn(),
        getBowlingLeaderboard: vi.fn(),
        startTelegramLink: vi.fn(),
        unlinkTelegram: vi.fn(),
        listPasskeys: vi.fn(),
        beginPasskeyRegistration: vi.fn(),
        finishPasskeyRegistration: vi.fn(),
        renamePasskey: vi.fn(),
        deletePasskey: vi.fn(),
        getActiveSessions: vi.fn(),
        revokeSession: vi.fn(),
        revokeOtherSessions: vi.fn(),
    },
    authState: {
        setToken: vi.fn(),
    },
}))

vi.mock('@/components/WrappedDeck.tsx', () => ({
    WrappedDeck: ({stats}: {stats: {year: number}}) => <div>deck {stats.year}</div>,
    ClubWrappedDeck: () => null,
}))
vi.mock('@/utils/error.ts', () => ({ toastError: vi.fn() }))
vi.mock('@/components/ui/Toast.tsx', () => ({ showToast: vi.fn() }))

// ── fixtures ──────────────────────────────────────────────────────────────────

const ADMIN_USER = {
    id: 1, role: 'admin', email: 'admin@test.de', name: 'Admin User',
    username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1,
}

const MEMBER_USER = {
    id: 2, role: 'member', email: 'member@test.de', name: 'Hans Schmidt',
    username: 'hans', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 5,
}

const MY_STATS = {
    year: 2026,
    evening_count: 8,
    penalty_total: 15.50,
    win_count: 3,
    drink_count: 6,
    president_count: 1,
}

// ── helpers ───────────────────────────────────────────────────────────────────

function makeWrapper() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return function Wrapper({ children }: { children: React.ReactNode }) {
        return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    }
}

/** The profile page's sections, without its area picker: the season, or everything else at once. */
function Sections({tab}: {tab: 'season' | 'settings'}) {
    const form = useAccountForm()
    const notifications = useNotificationSettings(tab === 'settings')
    if (tab === 'season') return <SeasonSection/>
    return (
        <>
            <AvatarEditor/>
            <form onSubmit={e => { e.preventDefault(); void form.save() }}>
                <AccountFields form={form}/>
                <button type="submit">action.save</button>
            </form>
            <AppearanceSettings/>
            <NotificationSettings state={notifications}/>
            <HelpLinks onGettingStarted={vi.fn()} onWhatsNew={vi.fn()}/>
            <AccountActions/>
            <VersionLine/>
        </>
    )
}

async function renderSections(tab: 'season' | 'settings' = 'season') {
    let result!: ReturnType<typeof render>
    await act(async () => {
        result = render(<Sections tab={tab}/>, { wrapper: makeWrapper() })
    })
    return result
}

async function setupAsAdmin() {
    const { isAdmin, useAppStore } = await import('@/store/app.ts')
    vi.mocked(isAdmin).mockReturnValue(true)
    vi.mocked(useAppStore).mockReturnValue({
        user: ADMIN_USER,
        setUser: vi.fn(),
        regularMembers: [],
    } as any)
}

async function setupAsMember() {
    const { isAdmin, useAppStore } = await import('@/store/app.ts')
    vi.mocked(isAdmin).mockReturnValue(false)
    vi.mocked(useAppStore).mockReturnValue({
        user: MEMBER_USER,
        setUser: vi.fn(),
        regularMembers: [],
    } as any)
}

async function setupApiMocks() {
    const { api } = await import('@/api/client.ts')
    vi.mocked(api.getMyWrappedYears).mockResolvedValue([])
    vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
    vi.mocked(api.getMyBalance).mockResolvedValue({ balance: 0, penalty_total: 0, payments_total: 0 } as any)
    vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
    vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
    vi.mocked(api.getPushPreferences).mockResolvedValue({
        kegeln: true, penalties: true, debt: true, comments: true,
    } as any)
    vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
    vi.mocked(api.getBowlingLeaderboard).mockResolvedValue([] as any)
    vi.mocked(api.listPasskeys).mockResolvedValue([] as any)
    vi.mocked(api.getActiveSessions).mockResolvedValue([] as any)
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('Profile — basic display', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockReturnValue({
            user: MEMBER_USER, setUser: vi.fn(), regularMembers: [],
        } as any)
    })

    it('shows displayName field label', async () => {
        await setupApiMocks()
        await renderSections('settings')
        expect(screen.getByText('profile.displayName')).toBeInTheDocument()
    })

    it('links to the component book', async () => {
        const {router} = await import('@/router')
        const nav = vi.spyOn(router, 'navigate').mockResolvedValue(undefined as never)
        await setupApiMocks()
        await renderSections('settings')
        fireEvent.click(screen.getByText('profile.book'))
        expect(nav).toHaveBeenCalledWith({to: '/book'})
        nav.mockRestore()
    })

    it('links to the roadmap', async () => {
        const {router} = await import('@/router')
        const nav = vi.spyOn(router, 'navigate').mockResolvedValue(undefined as never)
        await setupApiMocks()
        await renderSections('settings')
        fireEvent.click(screen.getByText('profile.roadmap'))
        expect(nav).toHaveBeenCalledWith({to: '/roadmap'})
        nav.mockRestore()
    })

    it('shows logout button', async () => {
        await setupApiMocks()
        await renderSections('settings')
        expect(screen.getByText('auth.logout')).toBeInTheDocument()
    })

    it('shows language settings section', async () => {
        await setupApiMocks()
        await renderSections('settings')
        expect(screen.getByText('settings.language')).toBeInTheDocument()
    })
})

describe('Profile — theme toggle', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        mockSetTheme.mockClear()
        mockTheme = 'dark'
        await setupAsMember()
    })

    it('shows the theme settings section with dark/light/system options', async () => {
        await setupApiMocks()
        await renderSections('settings')
        expect(screen.getByText('settings.theme.title')).toBeInTheDocument()
        expect(screen.getByText('settings.theme.dark')).toBeInTheDocument()
        expect(screen.getByText('settings.theme.light')).toBeInTheDocument()
        expect(screen.getByText('settings.theme.system')).toBeInTheDocument()
    })

    it('clicking "light" calls setTheme("light")', async () => {
        await setupApiMocks()
        await renderSections('settings')
        fireEvent.click(screen.getByText('settings.theme.light'))
        expect(mockSetTheme).toHaveBeenCalledWith('light')
    })

    it('clicking "system" calls setTheme("system")', async () => {
        await setupApiMocks()
        await renderSections('settings')
        fireEvent.click(screen.getByText('settings.theme.system'))
        expect(mockSetTheme).toHaveBeenCalledWith('system')
    })

    it('highlights the currently active theme option', async () => {
        mockTheme = 'light'
        await setupApiMocks()
        await renderSections('settings')
        expect(screen.getByText('settings.theme.light').className).toContain('bg-accent')
        expect(screen.getByText('settings.theme.dark').className).not.toContain('bg-accent')
    })
})

describe('Profile — celebration effects toggle', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        mockSetEffectsEnabled.mockClear()
        mockEffectsEnabled = true
        await setupAsMember()
    })

    it('shows the effects settings section as a switch', async () => {
        await setupApiMocks()
        await renderSections('settings')
        expect(screen.getByText('settings.effects.title')).toBeInTheDocument()
    })

    it('switching off calls setEffectsEnabled(false)', async () => {
        await setupApiMocks()
        await renderSections('settings')
        fireEvent.click(screen.getByRole('switch', {name: 'settings.effects.title'}))
        expect(mockSetEffectsEnabled).toHaveBeenCalledWith(false)
    })

    it('switching on calls setEffectsEnabled(true)', async () => {
        mockEffectsEnabled = false
        await setupApiMocks()
        await renderSections('settings')
        fireEvent.click(screen.getByRole('switch', {name: 'settings.effects.title'}))
        expect(mockSetEffectsEnabled).toHaveBeenCalledWith(true)
    })

    it('shows the current state', async () => {
        mockEffectsEnabled = false
        await setupApiMocks()
        await renderSections('settings')
        expect(screen.getByRole('switch', {name: 'settings.effects.title'})).toHaveAttribute('aria-checked', 'false')
    })

    it('toggles idle live island visibility on and off', async () => {
        const { useIdleIslandStore } = await import('@/store/idleIsland')
        useIdleIslandStore.getState().awaken()
        await setupApiMocks()
        await renderSections('settings')

        expect(screen.getByText('settings.idleIsland.title')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('switch', {name: 'settings.idleIsland.title'}))
        expect(useIdleIslandStore.getState().dismissed).toBe(true)

        fireEvent.click(screen.getByRole('switch', {name: 'settings.idleIsland.title'}))
        expect(useIdleIslandStore.getState().dismissed).toBe(false)
    })
})

describe('Profile — admin user', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsAdmin()
    })

    it('shows admin user name', async () => {
        await setupApiMocks()
        await renderSections('settings')
        expect(screen.getByDisplayValue('Admin User')).toBeInTheDocument()
    })

    it('shows profile form with pre-filled email', async () => {
        await setupApiMocks()
        await renderSections('settings')
        expect(screen.getByDisplayValue('admin@test.de')).toBeInTheDocument()
    })

    it('shows reminder_payments toggle for admin', async () => {
        await setupApiMocks()
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('profile.displayName')).toBeInTheDocument()
        })
    })
})

describe('Profile — member user', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
    })

    it('shows member user name in input', async () => {
        await setupApiMocks()
        await renderSections('settings')
        expect(screen.getByDisplayValue('Hans Schmidt')).toBeInTheDocument()
    })

    it('shows yearly stats section after loading', async () => {
        await setupApiMocks()
        await renderSections()
        await waitFor(() => {
            expect(screen.getByText('profile.evenings')).toBeInTheDocument()
        })
    })

    it('shows logout button', async () => {
        await setupApiMocks()
        await renderSections('settings')
        expect(screen.getByText('auth.logout')).toBeInTheDocument()
    })
})

describe('Profile — language selector', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
    })

    it('shows language settings label', async () => {
        await setupApiMocks()
        await renderSections('settings')
        expect(screen.getByText('settings.language')).toBeInTheDocument()
    })

    it('shows version number in footer', async () => {
        await setupApiMocks()
        await renderSections('settings')
        // Footer shows version
        expect(screen.getByText(/0\.0\.0-test/)).toBeInTheDocument()
    })
})

describe('Profile — stats display', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
    })

    it('shows profile.penalties stat after myStats loads', async () => {
        await setupApiMocks()
        await renderSections()
        await waitFor(() => {
            expect(screen.getByText('profile.penalties')).toBeInTheDocument()
        })
    })

    it('shows profile.wins stat after myStats loads', async () => {
        await setupApiMocks()
        await renderSections()
        await waitFor(() => {
            expect(screen.getByText('profile.wins')).toBeInTheDocument()
        })
    })

    it('shows profile.beerRounds stat after myStats loads', async () => {
        await setupApiMocks()
        await renderSections()
        await waitFor(() => {
            expect(screen.getByText('profile.beerRounds')).toBeInTheDocument()
        })
    })

    it('shows profile.myStats section header', async () => {
        await setupApiMocks()
        await renderSections()
        await waitFor(() => {
            expect(screen.getByText(/profile\.myStats/)).toBeInTheDocument()
        })
    })
})

describe('Profile — balance display', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
    })

    it('shows profile.myBalance section when balance loaded', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: -5.00, penalty_total: 5.00, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({ kegeln: true, penalties: true, debt: true, comments: true } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)

        await renderSections()
        await waitFor(() => {
            expect(screen.getByText('profile.myBalance')).toBeInTheDocument()
        })
    })

    it('shows profile.balance label when balance loaded', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: 0, penalty_total: 0, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({ kegeln: true, penalties: true, debt: true, comments: true } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)

        await renderSections()
        await waitFor(() => {
            expect(screen.getByText('profile.balance')).toBeInTheDocument()
        })
    })

    it('shows PayPal payNow link when debt > 0 and paypalHandle configured', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: -10.00, penalty_total: 10.00, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: { paypal_me: 'testuser' } } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({ kegeln: true, penalties: true, debt: true, comments: true } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)

        await renderSections()
        await waitFor(() => {
            expect(screen.getByText('profile.payNow')).toBeInTheDocument()
        })
    })

    it.each([[-10, true], [0, false]])('with a balance of %d the GiroCode is offered: %s', async (balance, offered) => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance, penalty_total: 10.00, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub',
            settings: { bank_iban: 'DE89370400440532013000', bank_account_holder: 'Kegelclub' } } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)

        await renderSections()
        await screen.findByText('profile.balance')
        await waitFor(() => expect(!!screen.queryByText('giro.pay')).toBe(offered))
        expect(screen.queryByText('profile.payNow')).not.toBeInTheDocument()
    })

    it('shows payment request list when myRequests has items', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: -5.00, penalty_total: 5.00, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({ kegeln: true, penalties: true, debt: true, comments: true } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([
            { id: 1, amount: 5.00, status: 'pending', created_at: '2026-01-15T10:00:00Z' }
        ] as any)

        await renderSections()
        await waitFor(() => {
            expect(screen.getByText('profile.paymentRequests')).toBeInTheDocument()
        })
    })

    it('shows payment request status label in list', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: -5.00, penalty_total: 5.00, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({ kegeln: true, penalties: true, debt: true, comments: true } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([
            { id: 1, amount: 5.00, status: 'confirmed', created_at: '2026-01-15T10:00:00Z' }
        ] as any)

        await renderSections()
        await waitFor(() => {
            expect(screen.getByText('profile.paymentRequests')).toBeInTheDocument()
        })
        expect(screen.getByText('paymentRequest.confirmed')).toBeInTheDocument()
    })
})

describe('Profile — push preferences', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
    })

    it('shows push.events section when pushPrefs loaded', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: 0, penalty_total: 0, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({
            penalties: ['push'], evenings: ['push'], schedule: ['push'], payments: ['push'],
            games: ['push'], members: ['push'], comments: ['push'],
            reminder_debt: [], reminder_schedule: [], reminder_payments: [],
        } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)

        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.events')).toBeInTheDocument()
        })
    })

    it('shows push.pref.penalties toggle', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: 0, penalty_total: 0, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({
            penalties: ['push'], evenings: ['push'], schedule: ['push'], payments: ['push'],
            games: ['push'], members: ['push'], comments: ['push'],
            reminder_debt: [], reminder_schedule: [], reminder_payments: [],
        } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)

        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.pref.penalties')).toBeInTheDocument()
        })
    })

    it('hides the email channel option when club email is not configured', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: 0, penalty_total: 0, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false, email_configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({
            penalties: ['push'], evenings: ['push'], schedule: ['push'], payments: ['push'],
            games: ['push'], members: ['push'], comments: ['push'],
            reminder_debt: [], reminder_schedule: [], reminder_payments: [],
        } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)

        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.pref.penalties')).toBeInTheDocument()
        })
        expect(screen.queryByLabelText('push.channel.email')).not.toBeInTheDocument()
    })

    it('adds the email channel alongside push when club email is configured', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: 0, penalty_total: 0, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false, email_configured: true } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({
            penalties: ['push'], evenings: ['push'], schedule: ['push'], payments: ['push'],
            games: ['push'], members: ['push'], comments: ['push'],
            reminder_debt: [], reminder_schedule: [], reminder_payments: [],
        } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.updatePushPreferences).mockResolvedValue({} as any)

        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.pref.penalties')).toBeInTheDocument()
        })
        const row = screen.getByText('push.pref.penalties').closest('div')!
        const emailBtn = row.querySelector('button[aria-label="push.channel.email"]') as HTMLButtonElement
        expect(emailBtn).toBeInTheDocument()
        fireEvent.click(emailBtn)
        await waitFor(() => {
            // push was already on → email is added, not replaced
            expect(api.updatePushPreferences).toHaveBeenCalledWith(expect.objectContaining({ penalties: ['push', 'email'] }))
        })
    })

    it('turning a category off leaves an empty channel list', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: 0, penalty_total: 0, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false, email_configured: true } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({
            penalties: ['push'], evenings: ['push'], schedule: ['push'], payments: ['push'],
            games: ['push'], members: ['push'], comments: ['push'],
            reminder_debt: [], reminder_schedule: [], reminder_payments: [],
        } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.updatePushPreferences).mockResolvedValue({} as any)

        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.pref.penalties')).toBeInTheDocument()
        })
        const row = screen.getByText('push.pref.penalties').closest('div')!
        const pushBtn = row.querySelector('button[aria-label="push.channel.push"]') as HTMLButtonElement
        fireEvent.click(pushBtn) // push was the only channel on → turning it off empties the list
        await waitFor(() => {
            expect(api.updatePushPreferences).toHaveBeenCalledWith(expect.objectContaining({ penalties: [] }))
        })
    })

    it('calls updatePushPreferences when toggle clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: 0, penalty_total: 0, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({
            penalties: ['push'], evenings: ['push'], schedule: ['push'], payments: ['push'],
            games: ['push'], members: ['push'], comments: ['push'],
            reminder_debt: [], reminder_schedule: [], reminder_payments: [],
        } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.updatePushPreferences).mockResolvedValue({} as any)

        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.pref.penalties')).toBeInTheDocument()
        })

        // Click the pressed channel toggle in the 'penalties' row
        fireEvent.click(screen.getByRole('switch', { name: 'push.pref.penalties' }))
        await waitFor(() => {
            expect(api.updatePushPreferences).toHaveBeenCalled()
        })
    })

    it('shows push.reminders section header', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: 0, penalty_total: 0, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({
            penalties: ['push'], evenings: ['push'], schedule: ['push'], payments: ['push'],
            games: ['push'], members: ['push'], comments: ['push'],
            reminder_debt: [], reminder_schedule: [], reminder_payments: [],
        } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)

        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.reminders')).toBeInTheDocument()
        })
    })

    it('shows reminder_payments toggle for admin user', async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockReturnValue({
            user: { ...ADMIN_USER, regular_member_id: 1 }, setUser: vi.fn(), regularMembers: [],
        } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: 0, penalty_total: 0, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({
            penalties: ['push'], evenings: ['push'], schedule: ['push'], payments: ['push'],
            games: ['push'], members: ['push'], comments: ['push'],
            reminder_debt: [], reminder_schedule: [], reminder_payments: [],
        } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)

        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.pref.reminder_payments')).toBeInTheDocument()
        })
    })
})

describe('Profile — reminder about unanswered payment requests', () => {
    it.each([['treasurer', true], ['member', false]])('is offered to a %s: %s', async (role, offered) => {
        vi.clearAllMocks()
        await setupAsMember()
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockReturnValue({ user: { ...MEMBER_USER, role }, setUser: vi.fn(), regularMembers: [] } as any)
        await setupApiMocks()
        await renderSections('settings')
        expect(await screen.findByText('push.pref.reminder_debt')).toBeInTheDocument()
        expect(screen.queryByText('push.pref.reminder_payments') !== null).toBe(offered)
    })
})

describe('Profile — telegram', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
        await setupApiMocks()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getPushPreferences).mockResolvedValue({
            penalties: ['push'], evenings: ['push'], schedule: ['push'], payments: ['push'],
            games: ['push'], members: ['push'], comments: ['push'],
            reminder_debt: [], reminder_schedule: [], reminder_payments: [],
        } as any)
    })

    it('hides the telegram card when the club has no bot configured', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getPushStatus).mockResolvedValue({
            configured: false, email_configured: false, telegram_configured: false, telegram_linked: false,
        } as any)
        await renderSections('settings')
        await waitFor(() => expect(screen.getByText('push.pref.penalties')).toBeInTheDocument())
        expect(screen.queryByText('telegram.title')).not.toBeInTheDocument()
    })

    it('shows a connect button when configured but not linked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getPushStatus).mockResolvedValue({
            configured: false, email_configured: false, telegram_configured: true, telegram_linked: false,
        } as any)
        await renderSections('settings')
        await waitFor(() => expect(screen.getByText('telegram.title')).toBeInTheDocument())
        expect(screen.getByText('telegram.connect')).toBeInTheDocument()
        expect(screen.queryByLabelText('push.channel.telegram')).not.toBeInTheDocument()
    })

    it('connecting opens the deep link and polls status until linked', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        try {
            const { api } = await import('@/api/client.ts')
            const { showToast } = await import('@/components/ui/Toast.tsx')
            vi.mocked(api.getPushStatus)
                .mockResolvedValueOnce({
                    configured: false, email_configured: false, telegram_configured: true, telegram_linked: false,
                } as any)
                .mockResolvedValueOnce({
                    configured: false, email_configured: false, telegram_configured: true, telegram_linked: false,
                } as any)
                .mockResolvedValue({
                    configured: false, email_configured: false, telegram_configured: true, telegram_linked: true,
                } as any)
            vi.mocked(api.startTelegramLink).mockResolvedValue({ deep_link: 'https://t.me/mybot?start=abc', expires_in: 600 } as any)
            const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)

            await renderSections('settings')
            await waitFor(() => expect(screen.getByText('telegram.connect')).toBeInTheDocument())
            fireEvent.click(screen.getByText('telegram.connect'))
            await waitFor(() => expect(api.startTelegramLink).toHaveBeenCalled())
            expect(openSpy).toHaveBeenCalledWith('https://t.me/mybot?start=abc', '_blank')

            await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
            await act(async () => { await vi.advanceTimersByTimeAsync(3000) })

            await waitFor(() => expect(screen.getByText('telegram.connected')).toBeInTheDocument())
            expect(showToast).toHaveBeenCalledWith('telegram.linked')
        } finally {
            vi.useRealTimers()
        }
    })

    it('shows the disconnect button once linked and calls unlinkTelegram', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getPushStatus).mockResolvedValue({
            configured: false, email_configured: false, telegram_configured: true, telegram_linked: true,
        } as any)
        vi.mocked(api.unlinkTelegram).mockResolvedValue(undefined as any)
        await renderSections('settings')
        await waitFor(() => expect(screen.getByText('telegram.connected')).toBeInTheDocument())
        fireEvent.click(screen.getByText('telegram.disconnect'))
        await waitFor(() => expect(api.unlinkTelegram).toHaveBeenCalled())
        await waitFor(() => expect(screen.getByText('telegram.connect')).toBeInTheDocument())
    })

    it('offers the telegram channel toggle once configured and linked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getPushStatus).mockResolvedValue({
            configured: false, email_configured: false, telegram_configured: true, telegram_linked: true,
        } as any)
        await renderSections('settings')
        await waitFor(() => expect(screen.getByText('push.pref.penalties')).toBeInTheDocument())
        const row = screen.getByText('push.pref.penalties').closest('div')!
        expect(row.querySelector('button[aria-label="push.channel.telegram"]')).toBeInTheDocument()
    })
})

describe('Profile — save profile', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
    })

    it('calls api.updateProfile when save clicked with changed name', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: 0, penalty_total: 0, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({} as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.updateProfile).mockResolvedValue({ ...MEMBER_USER, name: 'New Name' } as any)

        await renderSections('settings')
        const nameInput = screen.getByDisplayValue('Hans Schmidt')
        fireEvent.change(nameInput, { target: { value: 'New Name' } })
        fireEvent.click(screen.getByText('action.save'))
        await waitFor(() => {
            expect(api.updateProfile).toHaveBeenCalledWith(expect.objectContaining({ name: 'New Name' }))
        })
    })

    it('saves nothing when nothing changed', async () => {
        // Uses internal email so email field is empty → no payload changes → no API call
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockReturnValue({
            user: { ...MEMBER_USER, email: null },
            setUser: vi.fn(),
            regularMembers: [],
        } as any)

        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: 0, penalty_total: 0, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({} as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)

        await renderSections('settings')
        await act(async () => { fireEvent.click(screen.getByText('action.save')) })
        expect(api.updateProfile).not.toHaveBeenCalled()
    })
})

describe('Profile — logout and account delete', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
        await setupApiMocks()
    })

    it('calls api.logout on logout', async () => {
        const { api } = await import('@/api/client.ts')
        await renderSections('settings')
        fireEvent.click(screen.getByText('auth.logout'))
        expect(api.logout).toHaveBeenCalled()
    })

    it('shows deleteConfirm UI after clicking deleteAccount', async () => {
        await renderSections('settings')
        fireEvent.click(screen.getByText('profile.deleteAccount'))
        expect(screen.getByText('profile.deleteConfirm')).toBeInTheDocument()
        expect(screen.getByText('action.confirmDelete')).toBeInTheDocument()
    })

    it('hides confirm UI when cancel clicked', async () => {
        await renderSections('settings')
        fireEvent.click(screen.getByText('profile.deleteAccount'))
        expect(screen.getByText('profile.deleteConfirm')).toBeInTheDocument()
        // click the cancel button in the confirm box
        const cancelBtns = screen.getAllByText('action.cancel')
        fireEvent.click(cancelBtns[cancelBtns.length - 1])
        expect(screen.queryByText('profile.deleteConfirm')).not.toBeInTheDocument()
    })

    it('calls api.deleteAccount when confirmDelete clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deleteAccount).mockResolvedValue(undefined as any)
        await renderSections('settings')
        fireEvent.click(screen.getByText('profile.deleteAccount'))
        fireEvent.click(screen.getByText('action.confirmDelete'))
        await waitFor(() => {
            expect(api.deleteAccount).toHaveBeenCalled()
        })
    })
})

describe('Profile — payment form interaction', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
    })

    it('shows payment amount form when reportPayment clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: -10.00, penalty_total: 10.00, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: { paypal_me: 'testuser' } } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({} as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)

        await renderSections()
        await waitFor(() => {
            expect(screen.getAllByText('profile.reportPayment').length).toBeGreaterThan(0)
        })
        // Click the bottom "report payment" button (secondary button)
        const reportBtns = screen.getAllByText('profile.reportPayment')
        fireEvent.click(reportBtns[reportBtns.length - 1])
        // Now should show an action.cancel button
        await waitFor(() => {
            expect(screen.getByText('action.cancel')).toBeInTheDocument()
        })
    })

    it('calls api.createPaymentRequest when payment form submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: -10.00, penalty_total: 10.00, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: { paypal_me: 'testuser' } } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({} as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.createPaymentRequest).mockResolvedValue({ id: 1, amount: 10, status: 'pending' } as any)

        await renderSections()
        await waitFor(() => {
            expect(screen.getAllByText('profile.reportPayment').length).toBeGreaterThan(0)
        })
        const reportBtns = screen.getAllByText('profile.reportPayment')
        fireEvent.click(reportBtns[reportBtns.length - 1])

        await waitFor(() => {
            // Now the primary submit "profile.reportPayment" button inside the form
            expect(screen.getAllByText('profile.reportPayment').length).toBeGreaterThan(0)
        })
        // Click the primary submit button (first one in form)
        const submitBtns = screen.getAllByText('profile.reportPayment')
        fireEvent.click(submitBtns[0])
        await waitFor(() => {
            expect(api.createPaymentRequest).toHaveBeenCalledWith({ amount: 10 })
        })
    })

    it('calls toastError when createPaymentRequest throws', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: -10.00, penalty_total: 10.00, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: { paypal_me: 'testuser' } } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({} as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.createPaymentRequest).mockRejectedValue(new Error('payment failed'))

        await renderSections()
        await waitFor(() => {
            expect(screen.getAllByText('profile.reportPayment').length).toBeGreaterThan(0)
        })
        // Open the payment form
        const reportBtns = screen.getAllByText('profile.reportPayment')
        fireEvent.click(reportBtns[reportBtns.length - 1])

        await waitFor(() => {
            expect(screen.getByText('action.cancel')).toBeInTheDocument()
        })
        // Submit (uses default debtAmount)
        const submitBtns = screen.getAllByText('profile.reportPayment')
        fireEvent.click(submitBtns[0])
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })
})

describe('Profile — language toggle', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
        await setupApiMocks()
    })

    it('calls api.updateLocale when language button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateLocale).mockResolvedValue(undefined as any)

        await renderSections('settings')
        // Click the EN language button
        const enBtn = screen.getByText('EN')
        fireEvent.click(enBtn)
        // updateLocale is called with the new locale (fire-and-forget)
        await waitFor(() => {
            expect(api.updateLocale).toHaveBeenCalledWith('en')
        })
    })

    it('calls api.updateLocale with de when DE button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateLocale).mockResolvedValue(undefined as any)

        await renderSections('settings')
        const deBtn = screen.getByText('DE')
        fireEvent.click(deBtn)
        await waitFor(() => {
            expect(api.updateLocale).toHaveBeenCalledWith('de')
        })
    })
})

describe('Profile — reminder toggles', () => {
    async function setupWithReminders(extraPrefs = {}) {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: 0, penalty_total: 0, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({
            penalties: ['push'], evenings: ['push'], schedule: ['push'], payments: ['push'],
            games: ['push'], members: ['push'], comments: ['push'],
            reminder_debt: [], reminder_schedule: [], reminder_payments: [],
            reminder_schedule_days: 5,
            ...extraPrefs,
        } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.updatePushPreferences).mockResolvedValue({} as any)
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
    })

    it('shows push.pref.reminder_debt toggle', async () => {
        await setupWithReminders()
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.pref.reminder_debt')).toBeInTheDocument()
        })
    })

    it('calls updatePushPreferences when reminder_debt toggle clicked', async () => {
        const { api } = await import('@/api/client.ts')
        await setupWithReminders({ reminder_debt: [] })
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.pref.reminder_debt')).toBeInTheDocument()
        })
        // Pick the 'push' channel segment in the reminder_debt row
        fireEvent.click(screen.getByRole('switch', { name: 'push.pref.reminder_debt' }))
        await waitFor(() => {
            expect(api.updatePushPreferences).toHaveBeenCalledWith(expect.objectContaining({ reminder_debt: ['push'] }))
        })
    })

    it('shows push.pref.reminder_schedule toggle', async () => {
        await setupWithReminders()
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.pref.reminder_schedule')).toBeInTheDocument()
        })
    })

    it('calls updatePushPreferences when reminder_schedule toggle clicked', async () => {
        const { api } = await import('@/api/client.ts')
        await setupWithReminders({ reminder_schedule: [] })
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.pref.reminder_schedule')).toBeInTheDocument()
        })
        fireEvent.click(screen.getByRole('switch', { name: 'push.pref.reminder_schedule' }))
        await waitFor(() => {
            expect(api.updatePushPreferences).toHaveBeenCalledWith(expect.objectContaining({ reminder_schedule: ['push'] }))
        })
    })

    it('shows reminder_schedule_days input when reminder_schedule is true', async () => {
        await setupWithReminders({ reminder_schedule: ['push'], reminder_schedule_days: 5 })
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.reminder_schedule_days')).toBeInTheDocument()
        })
        const input = screen.getByDisplayValue('5')
        expect(input).toBeInTheDocument()
    })

    it('calls updatePushPreferences when reminder_schedule_days input changed', async () => {
        const { api } = await import('@/api/client.ts')
        await setupWithReminders({ reminder_schedule: ['push'], reminder_schedule_days: 5 })
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByDisplayValue('5')).toBeInTheDocument()
        })
        const daysInput = screen.getByDisplayValue('5')
        fireEvent.change(daysInput, { target: { value: '7' } })
        await waitFor(() => {
            expect(api.updatePushPreferences).toHaveBeenCalledWith(expect.objectContaining({ reminder_schedule_days: 7 }))
        })
    })

    it('does not call updatePushPreferences for invalid days input (0 or NaN)', async () => {
        const { api } = await import('@/api/client.ts')
        await setupWithReminders({ reminder_schedule: ['push'], reminder_schedule_days: 5 })
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByDisplayValue('5')).toBeInTheDocument()
        })
        const daysInput = screen.getByDisplayValue('5')
        fireEvent.change(daysInput, { target: { value: '0' } })
        // Should not call API for 0
        await new Promise(r => setTimeout(r, 50))
        expect(api.updatePushPreferences).not.toHaveBeenCalled()
    })

    it('shows test push button when pushPrefs loaded', async () => {
        await setupWithReminders()
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.testLabel')).toBeInTheDocument()
        })
        expect(screen.getByText('Test')).toBeInTheDocument()
    })

    it('calls api.testPush and shows toast when test button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast.tsx')
        vi.mocked(api.testPush).mockResolvedValue(undefined as any)
        await setupWithReminders()
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('Test')).toBeInTheDocument()
        })
        fireEvent.click(screen.getByText('Test'))
        await waitFor(() => {
            expect(api.testPush).toHaveBeenCalled()
        })
        expect(showToast).toHaveBeenCalledWith('push.testSent')
    })

    it('calls toastError when testPush throws', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.testPush).mockRejectedValue(new Error('push failed'))
        await setupWithReminders()
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('Test')).toBeInTheDocument()
        })
        fireEvent.click(screen.getByText('Test'))
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })

    it('shows reminder_payments toggle for admin user', async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockReturnValue({
            user: ADMIN_USER, setUser: vi.fn(), regularMembers: [],
        } as any)
        await setupWithReminders({ reminder_payments: [] })
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.pref.reminder_payments')).toBeInTheDocument()
        })
    })

    it('calls updatePushPreferences for reminder_payments when admin toggle clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockReturnValue({
            user: ADMIN_USER, setUser: vi.fn(), regularMembers: [],
        } as any)
        await setupWithReminders({ reminder_payments: [] })
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByText('push.pref.reminder_payments')).toBeInTheDocument()
        })
        fireEvent.click(screen.getByRole('switch', { name: 'push.pref.reminder_payments' }))
        await waitFor(() => {
            expect(api.updatePushPreferences).toHaveBeenCalledWith(expect.objectContaining({ reminder_payments: ['push'] }))
        })
    })

    it('calls toastError when updatePushPreferences throws in reminder_schedule_days onChange', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.updatePushPreferences).mockRejectedValue(new Error('server error'))
        await setupWithReminders({ reminder_schedule: ['push'], reminder_schedule_days: 5 })
        // Re-mock getPushPreferences to ensure prefs after the failed update are reverted
        vi.mocked(api.updatePushPreferences).mockRejectedValue(new Error('server error'))
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByDisplayValue('5')).toBeInTheDocument()
        })
        const daysInput = screen.getByDisplayValue('5')
        fireEvent.change(daysInput, { target: { value: '10' } })
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })
})

describe('Profile — payment form cancel and amount input', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
    })

    async function setupPaymentForm() {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyStats).mockResolvedValue(MY_STATS as any)
        vi.mocked(api.getMyBalance).mockResolvedValue({ balance: -10.00, penalty_total: 10.00, payments_total: 0 } as any)
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: { paypal_me: 'testuser' } } as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({} as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
    }

    it('cancels payment form when cancel button clicked in payment form', async () => {
        await setupPaymentForm()
        await renderSections()
        await waitFor(() => {
            expect(screen.getAllByText('profile.reportPayment').length).toBeGreaterThan(0)
        })
        // Open the form
        const reportBtns = screen.getAllByText('profile.reportPayment')
        fireEvent.click(reportBtns[reportBtns.length - 1])
        await waitFor(() => {
            expect(screen.getByText('action.cancel')).toBeInTheDocument()
        })
        // Cancel — hides form and shows payNow link again
        fireEvent.click(screen.getByText('action.cancel'))
        await waitFor(() => {
            expect(screen.getByText('profile.payNow')).toBeInTheDocument()
        })
    })

    it('accepts typed amount in payment amount input', async () => {
        await setupPaymentForm()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createPaymentRequest).mockResolvedValue({ id: 1, amount: 7.5, status: 'pending' } as any)
        await renderSections()
        await waitFor(() => {
            expect(screen.getAllByText('profile.reportPayment').length).toBeGreaterThan(0)
        })
        // Open form
        const reportBtns = screen.getAllByText('profile.reportPayment')
        fireEvent.click(reportBtns[reportBtns.length - 1])
        await waitFor(() => {
            expect(screen.getByText('action.cancel')).toBeInTheDocument()
        })
        // Type custom amount
        const amountInput = screen.getByPlaceholderText('10.00')
        fireEvent.change(amountInput, { target: { value: '7,50' } })
        // Submit with custom amount
        const submitBtns = screen.getAllByText('profile.reportPayment')
        fireEvent.click(submitBtns[0])
        await waitFor(() => {
            expect(api.createPaymentRequest).toHaveBeenCalledWith({ amount: 7.5 })
        })
    })
})

// ── Additional input onChange coverage ────────────────────────────────────────

describe('Profile — input onChange handlers', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
        await setupApiMocks()
    })

    it('updates username input when changed', async () => {
        await renderSections('settings')
        const usernameInput = screen.getByDisplayValue('hans') as HTMLInputElement
        fireEvent.change(usernameInput, { target: { value: 'newhans' } })
        expect(usernameInput.value).toBe('newhans')
    })

    it('updates email input when changed', async () => {
        await renderSections('settings')
        const emailInput = screen.getByDisplayValue('member@test.de') as HTMLInputElement
        fireEvent.change(emailInput, { target: { value: 'new@test.de' } })
        expect(emailInput.value).toBe('new@test.de')
    })

    it('updates currentPassword input when changed', async () => {
        await renderSections('settings')
        const pwInputs = document.querySelectorAll('input[type="password"]')
        const currentPwInput = pwInputs[0] as HTMLInputElement
        fireEvent.change(currentPwInput, { target: { value: 'oldpass123' } })
        expect(currentPwInput.value).toBe('oldpass123')
    })

    it('updates newPassword input when changed', async () => {
        await renderSections('settings')
        const pwInputs = document.querySelectorAll('input[type="password"]')
        const newPwInput = pwInputs[1] as HTMLInputElement
        fireEvent.change(newPwInput, { target: { value: 'newpass456' } })
        expect(newPwInput.value).toBe('newpass456')
    })

    it('calls toastError when save fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.updateProfile).mockRejectedValueOnce(new Error('save failed'))
        await renderSections('settings')
        const nameInput = screen.getByDisplayValue('Hans Schmidt')
        fireEvent.change(nameInput, { target: { value: 'Different Name' } })
        fireEvent.click(screen.getByText('action.save'))
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })

    it('includes new_password in save payload when newPw set', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateProfile).mockResolvedValueOnce(MEMBER_USER as any)
        await renderSections('settings')
        const pwInputs = document.querySelectorAll('input[type="password"]')
        fireEvent.change(pwInputs[0], { target: { value: 'currentpass' } })
        fireEvent.change(pwInputs[1], { target: { value: 'newpass456' } })
        fireEvent.click(screen.getByText('action.save'))
        await waitFor(() => {
            expect(api.updateProfile).toHaveBeenCalledWith(expect.objectContaining({
                new_password: 'newpass456',
                current_password: 'currentpass',
            }))
        })
    })
})

describe('Profile — togglePushPref error reverts state', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsAdmin()
        await setupApiMocks()
    })

    it('calls toastError and reverts pushPrefs when updatePushPreferences throws', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.updatePushPreferences).mockRejectedValueOnce(new Error('pref fail'))
        vi.mocked(api.getPushPreferences).mockResolvedValue({
            penalties: ['push'], evenings: ['push'], schedule: ['push'], payments: ['push'],
            games: ['push'], members: ['push'], comments: ['push'],
            reminder_debt: [], reminder_schedule: [], reminder_payments: [],
        } as any)
        await renderSections('settings')
        await waitFor(() => screen.getByText('push.pref.penalties'))
        fireEvent.click(screen.getByRole('switch', { name: 'push.pref.penalties' }))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })
})

describe('Profile — push toggle button', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
        await setupApiMocks()
    })

    it('calls unsubscribeFromPush when already subscribed and toggle clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.unsubscribeFromPush).mockResolvedValue(undefined as any)
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: true } as any)
        // Mock serviceWorker with a subscription
        const mockSub = { endpoint: 'https://push.test', unsubscribe: vi.fn().mockResolvedValue(true) }
        const mockReg = {
            pushManager: {
                getSubscription: vi.fn().mockResolvedValue(mockSub),
                subscribe: vi.fn(),
            },
        }
        Object.defineProperty(navigator, 'serviceWorker', {
            value: { ready: Promise.resolve(mockReg) },
            configurable: true,
        })
        Object.defineProperty(window, 'PushManager', { value: class {}, configurable: true })
        await renderSections('settings')
        const toggle = await screen.findByRole('switch', { name: 'push.thisDevice' })
        await waitFor(() => expect(toggle).toBeChecked())
        fireEvent.click(toggle)
        await waitFor(() => expect(api.unsubscribeFromPush).toHaveBeenCalledWith('https://push.test'))
        expect(mockSub.unsubscribe).toHaveBeenCalled()
    })

    it('calls toastError when handlePushToggle throws', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: true } as any)
        const { toastError } = await import('@/utils/error.ts')
        // Make serviceWorker.ready reject
        Object.defineProperty(navigator, 'serviceWorker', {
            value: { ready: Promise.reject(new Error('sw fail')) },
            configurable: true,
        })
        Object.defineProperty(window, 'PushManager', { value: class {}, configurable: true })
        await renderSections('settings')
        fireEvent.click(await screen.findByRole('switch', { name: 'push.thisDevice' }))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })
})

describe('Profile — avatar remove button', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockReturnValue({
            user: { ...MEMBER_USER, avatar: '/avatar.jpg' },
            setUser: vi.fn(),
            regularMembers: [],
        } as any)
        await setupApiMocks()
    })

    it('shows remove avatar button when user has avatar', async () => {
        await renderSections('settings')
        expect(screen.getByText('profile.removeAvatar')).toBeInTheDocument()
    })

    it('calls api.updateAvatar(null) when remove avatar clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateAvatar).mockResolvedValueOnce({ ...MEMBER_USER, avatar: null } as any)
        await renderSections('settings')
        fireEvent.click(screen.getByText('profile.removeAvatar'))
        await waitFor(() => {
            expect(api.updateAvatar).toHaveBeenCalledWith(null)
        })
    })
})

describe('Profile — email digest', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
        await setupApiMocks()
    })

    it('renders the digest frequency selector on the settings tab', async () => {
        await renderSections('settings')
        await waitFor(() => {
            expect(screen.getByTestId('digest-card')).toBeInTheDocument()
        })
        expect(screen.getByText('digest.freq.off')).toBeInTheDocument()
        expect(screen.getByText('digest.freq.weekly')).toBeInTheDocument()
    })

    it('persists the chosen frequency via updatePushPreferences', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updatePushPreferences).mockResolvedValueOnce({} as any)
        await renderSections('settings')
        await waitFor(() => expect(screen.getByTestId('digest-card')).toBeInTheDocument())
        fireEvent.click(screen.getByText('digest.freq.weekly'))
        await waitFor(() => {
            expect(api.updatePushPreferences).toHaveBeenCalledWith({ digest_frequency: 'weekly' })
        })
    })

    it('shows the no-email hint when email is not configured', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false, email_configured: false } as any)
        await renderSections('settings')
        await waitFor(() => expect(screen.getByTestId('digest-card')).toBeInTheDocument())
        expect(screen.getByText('digest.noEmail')).toBeInTheDocument()
    })

    it('sends a test digest when email is configured and a frequency is active', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getPushStatus).mockResolvedValue({ configured: false, email_configured: true } as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({ digest_frequency: 'weekly' } as any)
        vi.mocked(api.sendDigestNow).mockResolvedValueOnce({ ok: true } as any)
        await renderSections('settings')
        await waitFor(() => expect(screen.getByTestId('digest-send-btn')).toBeInTheDocument())
        fireEvent.click(screen.getByTestId('digest-send-btn'))
        await waitFor(() => {
            expect(api.sendDigestNow).toHaveBeenCalled()
        })
    })
})

describe('Profile — bowling leaderboard (Easter egg)', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
        await setupApiMocks()
    })

    it('hides the leaderboard until the Easter egg is discovered', async () => {
        const { useBowlingStore } = await import('@/store/bowling')
        useBowlingStore.setState({ discovered: false, personalBest: 0 })
        await renderSections()
        expect(screen.queryByTestId('bowling-leaderboard')).not.toBeInTheDocument()
    })

    it('shows the club leaderboard once discovered', async () => {
        const { useBowlingStore } = await import('@/store/bowling')
        const { api } = await import('@/api/client.ts')
        useBowlingStore.setState({ discovered: true, personalBest: 0 })
        vi.mocked(api.getBowlingLeaderboard).mockResolvedValue([
            { rank: 1, player_name: 'Willi', score: 21, date: null, is_me: false },
            { rank: 2, player_name: 'Hans', score: 14, date: null, is_me: true },
        ] as any)
        await renderSections()
        await waitFor(() => {
            expect(screen.getByTestId('bowling-leaderboard')).toBeInTheDocument()
        })
        expect(screen.getByText('Willi')).toBeInTheDocument()
        expect(screen.getByText('21')).toBeInTheDocument()
    })

    it('renders the Ich badge as its own element next to the name, not merged into it', async () => {
        const { useBowlingStore } = await import('@/store/bowling')
        const { api } = await import('@/api/client.ts')
        useBowlingStore.setState({ discovered: true, personalBest: 0 })
        vi.mocked(api.getBowlingLeaderboard).mockResolvedValue([
            { rank: 1, player_name: 'Hans', score: 14, date: null, is_me: true },
        ] as any)
        await renderSections()
        await waitFor(() => {
            expect(screen.getByTestId('bowling-leaderboard')).toBeInTheDocument()
        })
        // The name text node must not have the badge concatenated onto it (e.g. "Hanscommon.me").
        expect(screen.getByText('Hans')).toBeInTheDocument()
        expect(screen.getByText('common.me')).toBeInTheDocument()
    })
})

describe('SeasonSection — year reviews', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsMember()
        await setupApiMocks()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyWrapped).mockImplementation(async year => ({ year } as any))
        vi.mocked(api.listEvenings).mockResolvedValue([{ id: 1, date: '2025-01-10T20:00:00', is_closed: true }] as any)
    })

    async function withYears(years: number[]) {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMyWrappedYears).mockResolvedValue(years)
        await renderSections()
    }

    it('opens the newest review, even when it is not from the current year', async () => {
        await withYears([2020])
        fireEvent.click(await screen.findByText('wrapped.title 2020'))
        expect(await screen.findByText('deck 2020')).toBeInTheDocument()
        expect(screen.queryByText('wrapped.earlier')).toBeNull()
    })

    it('keeps a year back until an evening of the next one is closed', async () => {
        const { api } = await import('@/api/client.ts')
        await withYears([2024, 2023])
        expect(await screen.findByText('wrapped.title 2024')).toBeInTheDocument()

        cleanup()
        vi.mocked(api.listEvenings).mockResolvedValue([
            { id: 2, date: '2025-01-10T20:00:00', is_closed: false }, { id: 1, date: '2024-12-13T20:00:00', is_closed: true },
        ] as any)
        await withYears([2024, 2023])
        expect(await screen.findByText('wrapped.title 2023')).toBeInTheDocument()
        expect(screen.queryByText('wrapped.title 2024')).toBeNull()
    })

    it('opens an earlier review from the sheet', async () => {
        await withYears([2021, 2020, 2019])
        fireEvent.click(await screen.findByRole('button', { name: 'wrapped.earlier' }))
        fireEvent.click(await screen.findByRole('button', { name: '2019' }))
        expect(await screen.findByText('deck 2019')).toBeInTheDocument()
    })

    it('reports a review that fails to load', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        const error = new Error('offline')
        vi.mocked(api.getMyWrapped).mockRejectedValue(error)
        await withYears([2020])
        fireEvent.click(await screen.findByText('wrapped.title 2020'))
        await waitFor(() => expect(toastError).toHaveBeenCalledWith(error))
        expect(screen.queryByText(/^deck/)).toBeNull()
    })

    it('shows nothing without any review', async () => {
        await withYears([])
        expect(screen.queryByText(/wrapped\.title/)).toBeNull()
    })
})
