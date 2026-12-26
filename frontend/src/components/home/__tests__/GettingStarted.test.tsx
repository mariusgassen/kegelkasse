import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {api} from '@/api/client'
import {subscribeThisDevice} from '@/lib/pushSubscribe'
import {router} from '@/router'
import {useAppStore} from '@/store/app'
import {GettingStartedCard} from '../GettingStartedCard'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key, t: (key: string) => key}))
vi.mock('@/router', () => ({router: {navigate: vi.fn(() => Promise.resolve())}}))
vi.mock('@/api/client', () => ({
    api: {getPushStatus: vi.fn(), listPasskeys: vi.fn(), listScheduledEvenings: vi.fn()},
    HttpError: class extends Error {},
}))
vi.mock('@/lib/pushSubscribe', () => ({pushSupported: () => true, subscribeThisDevice: vi.fn()}))
vi.mock('@/lib/webauthn', () => ({
    isPasskeySupported: () => true, createPasskeyCredential: vi.fn(), isPasskeyCancelledError: () => false,
}))
vi.mock('@/components/ui/Toast', () => ({showToast: vi.fn()}))

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
const setUser = (overrides = {}) => useAppStore.setState({
    user: {id: 5, name: 'Neu', regular_member_id: 7, avatar: null, created_at: daysAgo(1), ...overrides} as never,
})
const show = () => render(
    <QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
        <GettingStartedCard/>
    </QueryClientProvider>,
)
const card = () => screen.findByTestId('getting-started-card')

beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    vi.mocked(api.getPushStatus).mockResolvedValue({configured: true, subscribed: false} as never)
    vi.mocked(api.listPasskeys).mockResolvedValue([])
    vi.mocked(api.listScheduledEvenings).mockResolvedValue([
        {id: 1, scheduled_at: '2999-01-01T20:00', evening_id: null, my_rsvp: 'attending'},
    ] as never)
    setUser()
})
afterEach(() => useAppStore.setState({user: null, activeEveningId: null}))

describe('GettingStartedCard', () => {
    it('shows new members the next step instead of the passkey hint', async () => {
        show()
        expect(await card()).toHaveTextContent('gettingStarted.step.push')
        expect(screen.queryByTestId('passkey-nudge-card')).not.toBeInTheDocument()
    })

    it('leaves members of long standing alone; they keep the passkey hint', async () => {
        setUser({created_at: daysAgo(200)})
        show()
        expect(await screen.findByTestId('passkey-nudge-card')).toBeInTheDocument()
        expect(screen.queryByTestId('getting-started-card')).not.toBeInTheDocument()
    })

    it('is gone once everything is set up', async () => {
        vi.mocked(api.getPushStatus).mockResolvedValue({configured: true, subscribed: true} as never)
        vi.mocked(api.listPasskeys).mockResolvedValue([{id: 1}] as never)
        setUser({avatar: '/uploads/a.png'})
        show()
        await waitFor(() => expect(api.listPasskeys).toHaveBeenCalled())
        await waitFor(() => expect(screen.queryByTestId('getting-started-card')).not.toBeInTheDocument())
    })

    it('stays away after it was dismissed', async () => {
        const {unmount} = show()
        await card()
        fireEvent.click(screen.getByRole('button', {name: 'gettingStarted.dismiss'}))
        expect(screen.queryByTestId('getting-started-card')).not.toBeInTheDocument()
        unmount()
        show()
        expect(await screen.findByTestId('passkey-nudge-card')).toBeInTheDocument()
    })
})

describe('GettingStartedSheet', () => {
    const open = async () => {
        show()
        fireEvent.click((await card()).querySelector('button')!)
    }

    it('ticks off notifications once they are on', async () => {
        vi.mocked(subscribeThisDevice).mockImplementation(async () => {
            vi.mocked(api.getPushStatus).mockResolvedValue({configured: true, subscribed: true} as never)
            return 'granted'
        })
        await open()
        fireEvent.click(screen.getByRole('button', {name: 'gettingStarted.step.push'}))
        await waitFor(() =>
            expect(screen.queryByRole('button', {name: 'gettingStarted.step.push'})).not.toBeInTheDocument())
    })

    it('leads to the profile picture and to the areas of the app', async () => {
        await open()
        fireEvent.click(screen.getByRole('button', {name: 'gettingStarted.step.photo'}))
        expect(router.navigate).toHaveBeenCalledWith({to: '/profile', search: {tab: 'account'}})
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

        fireEvent.click((await card()).querySelector('button')!)
        fireEvent.click(screen.getByRole('button', {name: /nav\.treasury/}))
        expect(router.navigate).toHaveBeenCalledWith({to: '/treasury'})
        // No evening is running, so there is nowhere to go
        fireEvent.click((await card()).querySelector('button')!)
        expect(screen.queryByRole('button', {name: /nav\.evening/})).not.toBeInTheDocument()
    })
})
