import {beforeAll, beforeEach, describe, expect, it, vi} from 'vitest'
import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import React from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

vi.mock('@/i18n', () => ({
    useT: () => (key: string) => key,
    useI18n: () => ({locale: 'de', setLocale: vi.fn()}),
}))
let startArea = 'season'
vi.mock('@/hooks/usePage.ts', () => ({useHashTab: () => React.useState(startArea)}))
const navigate = vi.fn(() => Promise.resolve())
vi.mock('@/router', () => ({router: {navigate}}))
let user: Record<string, unknown> = {}
const setUser = vi.fn()
vi.mock('@/store/app.ts', () => ({
    useAppStore: (sel?: (s: unknown) => unknown) => {
        const state = {user, setUser, regularMembers: [{id: 5, name: 'Hans Schmidt', nickname: 'Hansi'}]}
        return sel ? sel(state) : state
    },
    isAdmin: () => false,
    isSuperadmin: (u: {role?: string} | null) => u?.role === 'superadmin',
}))
vi.mock('@/api/client.ts', () => ({
    HttpError: class HttpError extends Error {
        status: number
        constructor(message: string, status: number) { super(message); this.status = status }
    },
    authState: {setToken: vi.fn()},
    api: {
        getMyStats: vi.fn(), getMyThrowStats: vi.fn(), getMyAchievements: vi.fn(), getMyWrapped: vi.fn(),
        getMyBalance: vi.fn(), getClub: vi.fn(), getBowlingLeaderboard: vi.fn(), getMyPaymentRequests: vi.fn(),
        getPushStatus: vi.fn(), getPushPreferences: vi.fn(), updatePushPreferences: vi.fn(),
        updateProfile: vi.fn(), updateAvatar: vi.fn(), updateLocale: vi.fn(), updateDesign: vi.fn(), me: vi.fn(),
        testPush: vi.fn(), sendDigestNow: vi.fn(), logout: vi.fn(), deleteAccount: vi.fn(),
        startTelegramLink: vi.fn(), unlinkTelegram: vi.fn(),
        listPasskeys: vi.fn(), beginPasskeyRegistration: vi.fn(), finishPasskeyRegistration: vi.fn(),
        renamePasskey: vi.fn(), deletePasskey: vi.fn(),
        getActiveSessions: vi.fn(), revokeSession: vi.fn(), revokeOtherSessions: vi.fn(),
    },
}))
vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))
vi.mock('@/components/ui/Toast.tsx', () => ({showToast: vi.fn()}))
vi.mock('@/components/WhatsNewSheet', () => ({
    ALL_RELEASES: [],
    WhatsNewSheet: ({open}: {open: boolean}) => open ? <div>whats-new-sheet</div> : null,
}))

const MEMBER = {
    id: 2, role: 'member', email: 'member@test.de', name: 'Hans Schmidt', username: 'hans', club_id: 1,
    avatar: null, regular_member_id: 5, ui_design: 'new',
}

beforeAll(() => {
    vi.stubGlobal('__APP_VERSION__', '0.0.0-test')
})

beforeEach(async () => {
    vi.clearAllMocks()
    startArea = 'season'
    user = {...MEMBER}
    const {api} = await import('@/api/client.ts')
    vi.mocked(api.getMyBalance).mockResolvedValue({balance: -3, penalty_total: 3, payments_total: 0} as any)
    vi.mocked(api.getClub).mockResolvedValue({id: 1, name: 'Club', settings: {}} as any)
    vi.mocked(api.getMyPaymentRequests).mockResolvedValue([])
    vi.mocked(api.getBowlingLeaderboard).mockResolvedValue([])
    vi.mocked(api.getPushStatus).mockResolvedValue({configured: false, email_configured: true} as any)
    vi.mocked(api.getPushPreferences).mockResolvedValue({
        penalties: ['push'], reminder_debt: [], reminder_schedule: [], digest_frequency: 'off',
    } as any)
    vi.mocked(api.updatePushPreferences).mockResolvedValue({ok: true} as any)
    vi.mocked(api.listPasskeys).mockResolvedValue([])
    vi.mocked(api.getActiveSessions).mockResolvedValue([])
})

async function open(area = 'season') {
    startArea = area
    const {ProfilePage} = await import('../ProfilePage')
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
    render(<QueryClientProvider client={qc}><ProfilePage/></QueryClientProvider>)
    const {api} = await import('@/api/client.ts')
    return api
}

async function switchTo(area: string) {
    fireEvent.click(screen.getByRole('button', {name: /^profile\.title/}))
    await act(async () => {
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {name: area}))
    })
}

describe('ProfilePage', () => {
    it('shows who is signed in and the season first', async () => {
        const api = await open()
        expect(screen.getByText('Hansi')).toBeInTheDocument()
        expect(screen.getByRole('button', {name: /^profile\.title/})).toHaveTextContent('profile.area.season')
        expect(await screen.findByText('profile.myBalance')).toBeInTheDocument()
        expect(screen.queryByText('💳')).not.toBeInTheDocument()
        expect(api.getPushStatus).not.toHaveBeenCalled()
    })

    it('says so when the login has no member to show a season for', async () => {
        user = {...MEMBER, regular_member_id: null}
        const api = await open()
        expect(screen.getByText('profile.noMember')).toBeInTheDocument()
        expect(api.getMyBalance).not.toHaveBeenCalled()
    })

    it('defaults to the new design in account settings and allows switching to classic on demand', async () => {
        const {api} = await import('@/api/client.ts')
        const unchosen = { ...MEMBER, ui_design: undefined }
        user = unchosen
        vi.mocked(api.updateDesign).mockResolvedValue({ok: true})
        vi.mocked(api.me).mockResolvedValue({...unchosen, ui_design: 'classic'} as any)
        await open('account')
        const group = screen.getByRole('group', {name: 'settings.design.title'})
        const buttons = within(group).getAllByRole('button')
        expect(buttons.map(b => b.textContent)).toEqual(['settings.design.new', 'settings.design.classic'])
        expect(buttons[0]).toHaveAttribute('aria-pressed', 'true')
        expect(buttons[1]).toHaveAttribute('aria-pressed', 'false')

        await act(async () => { fireEvent.click(buttons[1]) })
        expect(api.updateDesign).toHaveBeenCalledWith('classic')
        expect(setUser).toHaveBeenLastCalledWith({...unchosen, ui_design: 'classic'})
    })

    it('keeps typed input while looking at another area, and saves it', async () => {
        const api = await open('account')
        vi.mocked(api.updateProfile).mockResolvedValue({...MEMBER, name: 'Hans Neu'} as any)
        fireEvent.change(screen.getByDisplayValue('Hans Schmidt'), {target: {value: 'Hans Neu'}})
        await switchTo('profile.area.app')
        expect(screen.queryByDisplayValue('Hans Neu')).not.toBeInTheDocument()
        await switchTo('profile.area.account')
        expect(screen.getByDisplayValue('Hans Neu')).toBeInTheDocument()
        await act(async () => { fireEvent.click(screen.getByText('action.save')) })
        expect(api.updateProfile).toHaveBeenCalledWith(expect.objectContaining({name: 'Hans Neu'}))
        // A page stays where it is after saving
        expect(screen.getByDisplayValue('Hans Neu')).toBeInTheDocument()
        expect(navigate).not.toHaveBeenCalled()
    })

    it('turns the extras on and off with switches', async () => {
        await open('account')
        const effects = screen.getByRole('switch', {name: 'settings.effects.title'})
        const before = effects.getAttribute('aria-checked')
        fireEvent.click(effects)
        expect(effects.getAttribute('aria-checked')).not.toBe(before)
        expect(screen.queryByText('settings.effects.hint')).not.toBeInTheDocument()
    })

    it('deletes the account only after the second question', async () => {
        const api = await open('account')
        fireEvent.click(screen.getByText('profile.deleteAccount'))
        expect(api.deleteAccount).not.toHaveBeenCalled()
        await act(async () => {
            fireEvent.click(within(screen.getByRole('dialog')).getByText('action.confirmDelete'))
        })
        expect(api.deleteAccount).toHaveBeenCalled()
        expect(setUser).toHaveBeenCalledWith(null)
    })

    it('stays signed in when deleting fails', async () => {
        const api = await open('account')
        vi.mocked(api.deleteAccount).mockRejectedValue(new Error('nope'))
        fireEvent.click(screen.getByText('profile.deleteAccount'))
        await act(async () => {
            fireEvent.click(within(screen.getByRole('dialog')).getByText('action.confirmDelete'))
        })
        expect(api.logout).not.toHaveBeenCalled()
        expect(setUser).not.toHaveBeenCalled()
    })

    it('sets the channels per event', async () => {
        const api = await open('notifications')
        const row = (await screen.findByText('push.pref.penalties')).parentElement!
        const mail = within(row).getByRole('button', {name: 'push.channel.email'})
        expect(mail).not.toHaveTextContent('✉️')
        await act(async () => { fireEvent.click(mail) })
        expect(api.updatePushPreferences).toHaveBeenCalledWith({penalties: ['push', 'email']})
        expect(mail).toHaveAttribute('aria-pressed', 'true')
    })

    it('offers one switch per event while push is the only channel', async () => {
        const {api} = await import('@/api/client.ts')
        vi.mocked(api.getPushStatus).mockResolvedValue({configured: true, email_configured: false} as any)
        await open('notifications')
        const penalties = await screen.findByRole('switch', {name: 'push.pref.penalties'})
        expect(penalties).toHaveAttribute('aria-checked', 'true')
        expect(screen.getByRole('switch', {name: 'push.pref.committee'})).toBeDisabled()
        await act(async () => { fireEvent.click(penalties) })
        expect(api.updatePushPreferences).toHaveBeenCalledWith({penalties: []})
    })

    it('offers push on this device as a switch', async () => {
        const original = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')
        vi.stubGlobal('PushManager', class {})
        Object.defineProperty(navigator, 'serviceWorker', {
            configurable: true,
            value: {ready: Promise.resolve({pushManager: {getSubscription: async () => null}})},
        })
        try {
            const api = await open('notifications')
            vi.mocked(api.getPushStatus).mockResolvedValue({configured: true} as any)
            await switchTo('profile.area.season')
            await switchTo('profile.area.notifications')
            expect(await screen.findByRole('switch', {name: 'push.thisDevice'})).toHaveAttribute('aria-checked', 'false')
        } finally {
            if (original) Object.defineProperty(navigator, 'serviceWorker', original)
            else delete (navigator as unknown as {serviceWorker?: unknown}).serviceWorker
            vi.unstubAllGlobals()
            vi.stubGlobal('__APP_VERSION__', '0.0.0-test')
        }
    })

    it('leads to what is new, the roadmap and the documentation', async () => {
        await open('app')
        fireEvent.click(screen.getByText('profile.whatsNew'))
        expect(screen.getByText('whats-new-sheet')).toBeInTheDocument()
        fireEvent.click(screen.getByText('profile.roadmap'))
        expect(navigate).toHaveBeenCalledWith({to: '/roadmap'})
        expect(screen.getByRole('link', {name: /profile\.docs/})).toHaveAttribute('target', '_blank')
        expect(screen.getByText('v0.0.0-test', {exact: false})).toBeInTheDocument()
    })

    it('has no way to the operator area for members', async () => {
        await open('app')
        fireEvent.click(screen.getByRole('button', {name: /^profile\.title/}))
        expect(within(screen.getByRole('dialog')).queryByRole('button', {name: 'profile.area.operator'})).not.toBeInTheDocument()
    })

    it.each(['season', 'account', 'notifications', 'app'])('offers operators their area as an entry of the menu (from %s)', async area => {
        user = {...MEMBER, role: 'superadmin'}
        await open(area)
        await switchTo('profile.area.operator')
        await waitFor(() => expect(navigate).toHaveBeenCalledWith({to: '/operator'}))
    })

    it('preserves hidden non-push channels when toggling a pushOnly switch', async () => {
        const {api} = await import('@/api/client.ts')
        vi.mocked(api.getPushStatus).mockResolvedValue({configured: true, email_configured: false, telegram_configured: false} as any)
        vi.mocked(api.getPushPreferences).mockResolvedValue({
            penalties: ['push', 'email'], reminder_debt: [], reminder_schedule: ['email'], digest_frequency: 'off',
        } as any)
        await open('notifications')
        const penalties = await screen.findByRole('switch', {name: 'push.pref.penalties'})
        // Reminder days stay hidden while only a non-push channel is saved and pushOnly switch is off
        expect(screen.queryByLabelText('push.reminder_schedule_days')).not.toBeInTheDocument()
        await act(async () => { fireEvent.click(penalties) })
        expect(api.updatePushPreferences).toHaveBeenCalledWith({penalties: ['email']})
        await act(async () => { fireEvent.click(screen.getByRole('switch', {name: 'push.pref.penalties'})) })
        expect(api.updatePushPreferences).toHaveBeenCalledWith({penalties: ['email', 'push']})
    })

    it('shows retry when push preferences fail to load and recovers on click', async () => {
        const {api} = await import('@/api/client.ts')
        vi.mocked(api.getPushStatus)
            .mockRejectedValueOnce(new Error('network'))
            .mockResolvedValueOnce({configured: true, email_configured: true} as any)
        vi.mocked(api.getPushPreferences)
            .mockRejectedValueOnce(new Error('network'))
            .mockResolvedValueOnce({penalties: ['push'], reminder_debt: [], reminder_schedule: [], digest_frequency: 'off'} as any)
        await open('notifications')
        expect(await screen.findByText('error.serverDown')).toBeInTheDocument()
        // Initial mount only fires getPushStatus once — not doubled
        expect(api.getPushStatus).toHaveBeenCalledTimes(1)
        await act(async () => { fireEvent.click(screen.getByRole('button', {name: 'error.retry'})) })
        expect(await screen.findByText('push.pref.penalties')).toBeInTheDocument()
        expect(api.getPushStatus).toHaveBeenCalledTimes(2)
    })

    it('syncs account form fields when user changes', async () => {
        const {ProfilePage} = await import('../ProfilePage')
        startArea = 'account'
        const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
        const {rerender} = render(<QueryClientProvider client={qc}><ProfilePage/></QueryClientProvider>)
        expect(screen.getByDisplayValue('Hans Schmidt')).toBeInTheDocument()
        user = {...MEMBER, id: 9, name: 'Neuer Name'}
        rerender(<QueryClientProvider client={qc}><ProfilePage/></QueryClientProvider>)
        expect(screen.getByDisplayValue('Neuer Name')).toBeInTheDocument()
    })

    it('maps legacy ?tab=settings to the account area', async () => {
        const routerMod = await import('@/router')
        ;(routerMod.router as {state?: unknown}).state = {location: {search: {tab: 'settings'}}}
        try {
            await open('season')
            expect(screen.getByRole('button', {name: /^profile\.title/})).toHaveTextContent('profile.area.account')
            expect(navigate).not.toHaveBeenCalled()
        } finally {
            delete (routerMod.router as {state?: unknown}).state
        }
    })

    it('replaces legacy /profile?tab=settings via router without pushing history', async () => {
        const routerMod = await import('@/router')
        ;(routerMod.router as {state?: unknown}).state = {location: {pathname: '/profile', search: {tab: 'settings'}}}
        try {
            await open('season')
            expect(navigate).toHaveBeenCalledTimes(1)
            expect(navigate).toHaveBeenCalledWith({to: '/profile', search: {tab: 'account'}, replace: true})
        } finally {
            delete (routerMod.router as {state?: unknown}).state
        }
    })

    it('cancels an in-flight Telegram link when switching areas away and back', async () => {
        const {api} = await import('@/api/client.ts')
        const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
        let resolveLink!: (v: {deep_link: string; expires_in: number}) => void
        vi.mocked(api.getPushStatus).mockResolvedValue({
            configured: true, email_configured: true, telegram_configured: true, telegram_linked: false,
        } as any)
        vi.mocked(api.startTelegramLink).mockImplementation(() => new Promise(r => { resolveLink = r }))
        try {
            await open('notifications')
            const connectBtn = await screen.findByRole('button', {name: 'telegram.connect'})
            fireEvent.click(connectBtn)
            await switchTo('profile.area.season')
            await switchTo('profile.area.notifications')
            await act(async () => { resolveLink({deep_link: 'https://t.me/bot?start=1', expires_in: 300}) })
            expect(openSpy).not.toHaveBeenCalled()
        } finally {
            openSpy.mockRestore()
        }
    })

    it('keeps a newer same-key preference edit when an older request fails', async () => {
        const {api} = await import('@/api/client.ts')
        vi.mocked(api.getPushPreferences).mockResolvedValue({
            penalties: ['push'], reminder_debt: [], reminder_schedule: ['push'],
            reminder_schedule_days: 5, digest_frequency: 'off',
        } as any)
        let rejectFirst!: (err: Error) => void
        let resolveSecond!: (v: any) => void
        vi.mocked(api.updatePushPreferences)
            .mockImplementationOnce(() => new Promise((_, rej) => { rejectFirst = rej }))
            .mockImplementationOnce(() => new Promise(res => { resolveSecond = res }))
        await open('notifications')
        const input = (await screen.findByLabelText('push.reminder_schedule_days')) as HTMLInputElement
        fireEvent.change(input, {target: {value: '7'}})
        fireEvent.change(input, {target: {value: '10'}})
        expect(input.value).toBe('10')
        await act(async () => { resolveSecond({ok: true}) })
        await act(async () => { rejectFirst(new Error('stale fail')) })
        expect((screen.getByLabelText('push.reminder_schedule_days') as HTMLInputElement).value).toBe('10')
    })
})
