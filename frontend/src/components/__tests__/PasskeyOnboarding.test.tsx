import {useState} from 'react'
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {render, screen, fireEvent, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {NotificationPrompt} from '../NotificationPrompt'
import {PasskeyPrompt} from '../PasskeyPrompt'
import {PasskeyNudgeCard} from '../home/PasskeyNudgeCard'
import {useI18n} from '@/i18n'
import {
    clearPasswordLoginForPasskeyPrompt,
    isPasskeyCardDismissed,
    isPasskeyPromptBlocked,
    isPasskeyPromptDone,
    markPasskeyCardDismissed,
    markPasskeyPromptDone,
    markPasswordLoginForPasskeyPrompt,
} from '@/lib/passkeyOnboarding'

const mocks = vi.hoisted(() => ({
    listPasskeys: vi.fn(),
    beginPasskeyRegistration: vi.fn(),
    finishPasskeyRegistration: vi.fn(),
    getPushStatus: vi.fn(),
    subscribeThisDevice: vi.fn(),
    createPasskeyCredential: vi.fn(),
    isPasskeySupported: vi.fn(),
    showToast: vi.fn(),
    toastError: vi.fn(),
    user: {id: 42, name: 'Max'},
}))

vi.mock('@/store/app', () => ({
    useAppStore: (sel: (s: {user: {id: number; name: string} | null}) => unknown) =>
        sel({user: mocks.user}),
}))

vi.mock('@/api/client', () => {
    class HttpError extends Error {
        status: number
        constructor(message: string, status: number) {
            super(message)
            this.status = status
        }
    }
    return {
        HttpError,
        api: {
            listPasskeys: (...a: unknown[]) => mocks.listPasskeys(...a),
            beginPasskeyRegistration: (...a: unknown[]) => mocks.beginPasskeyRegistration(...a),
            finishPasskeyRegistration: (...a: unknown[]) => mocks.finishPasskeyRegistration(...a),
            getPushStatus: (...a: unknown[]) => mocks.getPushStatus(...a),
        },
    }
})

vi.mock('@/lib/pushSubscribe', () => ({
    pushSupported: () => true,
    subscribeThisDevice: (...a: unknown[]) => mocks.subscribeThisDevice(...a),
}))

vi.mock('@/lib/webauthn', () => ({
    isPasskeySupported: () => mocks.isPasskeySupported(),
    createPasskeyCredential: (...a: unknown[]) => mocks.createPasskeyCredential(...a),
    isPasskeyCancelledError: (err: unknown) =>
        Boolean(err && typeof err === 'object' && (err as {name?: string}).name === 'NotAllowedError'),
}))

vi.mock('@/components/ui/Toast', () => ({
    showToast: (...a: unknown[]) => mocks.showToast(...a),
}))

vi.mock('@/utils/error', () => ({
    toastError: (...a: unknown[]) => mocks.toastError(...a),
}))

function renderWithQuery(ui: React.ReactNode) {
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
    return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    useI18n.setState({locale: 'de'})
    vi.stubGlobal('Notification', {permission: 'default'})
    mocks.user = {id: 42, name: 'Max'}
    mocks.isPasskeySupported.mockReturnValue(true)
    mocks.listPasskeys.mockResolvedValue([])
    mocks.getPushStatus.mockResolvedValue({configured: true, subscribed: false})
    mocks.beginPasskeyRegistration.mockResolvedValue({
        challenge_id: 'ch-1',
        options: {challenge: 'abc', user: {id: 'NDI', name: 'max', displayName: 'Max'}},
    })
    mocks.createPasskeyCredential.mockResolvedValue({id: 'cred-new', type: 'public-key'})
    mocks.finishPasskeyRegistration.mockResolvedValue({id: 1, name: 'Passkey'})
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('PasskeyPrompt', () => {
    it('opens once after password login when user has no passkeys', async () => {
        markPasswordLoginForPasskeyPrompt()
        renderWithQuery(<PasskeyPrompt/>)
        expect(await screen.findByText('Schneller anmelden mit Passkey')).toBeTruthy()
        expect(mocks.listPasskeys).toHaveBeenCalledTimes(1)
    })

    it('stays silent without password-login flag or when blocked or unsupported', async () => {
        renderWithQuery(<PasskeyPrompt/>)
        await new Promise(r => setTimeout(r, 20))
        expect(mocks.listPasskeys).not.toHaveBeenCalled()

        markPasswordLoginForPasskeyPrompt()
        renderWithQuery(<PasskeyPrompt blocked/>)
        await new Promise(r => setTimeout(r, 20))
        expect(mocks.listPasskeys).not.toHaveBeenCalled()

        mocks.isPasskeySupported.mockReturnValue(false)
        renderWithQuery(<PasskeyPrompt/>)
        await new Promise(r => setTimeout(r, 20))
        expect(mocks.listPasskeys).not.toHaveBeenCalled()
    })

    it('stays silent and marks done when user already has a passkey', async () => {
        markPasswordLoginForPasskeyPrompt()
        mocks.listPasskeys.mockResolvedValue([{id: 7, name: 'iPhone'}])
        renderWithQuery(<PasskeyPrompt/>)
        await waitFor(() => expect(isPasskeyPromptDone(42)).toBe(true))
        expect(screen.queryByText('Schneller anmelden mit Passkey')).toBeNull()
    })

    it('dismissing with Later marks prompt done for that user', async () => {
        markPasswordLoginForPasskeyPrompt()
        renderWithQuery(<PasskeyPrompt/>)
        fireEvent.click(await screen.findByText('Später'))
        expect(isPasskeyPromptDone(42)).toBe(true)
        expect(screen.queryByText('Schneller anmelden mit Passkey')).toBeNull()
        expect(isPasskeyCardDismissed(42)).toBe(false)
    })

    it('registers passkey on accept without reauth inside fresh auth window', async () => {
        markPasswordLoginForPasskeyPrompt()
        renderWithQuery(<PasskeyPrompt/>)
        fireEvent.click(await screen.findByText('Passkey jetzt einrichten'))
        await waitFor(() =>
            expect(mocks.finishPasskeyRegistration).toHaveBeenCalledWith(
                'ch-1',
                {id: 'cred-new', type: 'public-key'},
                undefined,
                undefined,
            ),
        )
        expect(mocks.showToast).toHaveBeenCalledWith('Passkey gespeichert')
        expect(isPasskeyPromptDone(42)).toBe(true)
    })

    it('stays silent when user already answered prompt', async () => {
        markPasswordLoginForPasskeyPrompt()
        markPasskeyPromptDone(42)
        renderWithQuery(<PasskeyPrompt/>)
        await new Promise(r => setTimeout(r, 20))
        expect(mocks.listPasskeys).not.toHaveBeenCalled()
    })

    it('clearPasswordLoginForPasskeyPrompt stops prompt from appearing', async () => {
        markPasswordLoginForPasskeyPrompt()
        clearPasswordLoginForPasskeyPrompt()
        renderWithQuery(<PasskeyPrompt/>)
        await new Promise(r => setTimeout(r, 20))
        expect(mocks.listPasskeys).not.toHaveBeenCalled()
    })
})

describe('PasskeyNudgeCard', () => {
    it('renders on home when supported and user has 0 passkeys', async () => {
        renderWithQuery(<PasskeyNudgeCard variant="classic"/>)
        expect(await screen.findByTestId('passkey-nudge-card')).toBeTruthy()
        expect(screen.getByText('Passkey einrichten')).toBeTruthy()
    })

    it('stays hidden when user already has a passkey or card was dismissed', async () => {
        mocks.listPasskeys.mockResolvedValue([{id: 5, name: 'Mac'}])
        const {unmount} = renderWithQuery(<PasskeyNudgeCard variant="new"/>)
        await waitFor(() => expect(mocks.listPasskeys).toHaveBeenCalledTimes(1))
        expect(screen.queryByTestId('passkey-nudge-card')).toBeNull()
        unmount()

        mocks.listPasskeys.mockResolvedValue([])
        markPasskeyCardDismissed(42)
        renderWithQuery(<PasskeyNudgeCard variant="new"/>)
        await new Promise(r => setTimeout(r, 20))
        expect(screen.queryByTestId('passkey-nudge-card')).toBeNull()
    })

    it('dismiss button hides card persistently for that user', async () => {
        renderWithQuery(<PasskeyNudgeCard variant="new"/>)
        await screen.findByTestId('passkey-nudge-card')
        fireEvent.click(screen.getByLabelText('Hinweis schließen'))
        expect(isPasskeyCardDismissed(42)).toBe(true)
        expect(screen.queryByTestId('passkey-nudge-card')).toBeNull()
    })

    it('prompts for current password on reauth_required and completes setup', async () => {
        const {HttpError} = await import('@/api/client')
        mocks.beginPasskeyRegistration
            .mockRejectedValueOnce(new HttpError('reauth_required', 403))
            .mockRejectedValueOnce(new HttpError('invalid_password', 403))
            .mockResolvedValueOnce({
                challenge_id: 'ch-reauth',
                options: {challenge: 'abc', user: {id: 'NDI', name: 'max', displayName: 'Max'}},
            })

        renderWithQuery(<PasskeyNudgeCard variant="classic"/>)
        await screen.findByTestId('passkey-nudge-card')
        fireEvent.click(screen.getByText('Einrichten'))

        const pwInput = await screen.findByLabelText('Aktuelles Passwort')
        fireEvent.change(pwInput, {target: {value: 'wrong'}})
        fireEvent.click(screen.getByText('Speichern'))
        expect(await screen.findByText('Aktuelles Passwort falsch.')).toBeTruthy()

        fireEvent.change(pwInput, {target: {value: 'secret123'}})
        fireEvent.click(screen.getByText('Speichern'))

        await waitFor(() =>
            expect(mocks.finishPasskeyRegistration).toHaveBeenCalledWith(
                'ch-reauth',
                {id: 'cred-new', type: 'public-key'},
                undefined,
                'secret123',
            ),
        )
        expect(mocks.showToast).toHaveBeenCalledWith('Passkey gespeichert')
    })
})

describe('Passkey prompt coordination & multi-user cache isolation', () => {
    it('isolates passkey cache per user across logout/login in the same QueryClient', async () => {
        const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})

        // User 42 has a passkey -> cached under ['passkeys', 42]
        mocks.user = {id: 42, name: 'Max'}
        mocks.listPasskeys.mockResolvedValueOnce([{id: 7, name: 'iPhone'}])
        markPasswordLoginForPasskeyPrompt()
        const {unmount} = render(
            <QueryClientProvider client={qc}><PasskeyPrompt/></QueryClientProvider>,
        )
        await waitFor(() => expect(isPasskeyPromptDone(42)).toBe(true))
        unmount()

        // User 99 signs in on the same tab within 5 minutes and has no passkeys
        mocks.user = {id: 99, name: 'Lisa'}
        mocks.listPasskeys.mockResolvedValueOnce([])
        markPasswordLoginForPasskeyPrompt()
        render(
            <QueryClientProvider client={qc}><PasskeyPrompt/></QueryClientProvider>,
        )
        expect(await screen.findByText('Schneller anmelden mit Passkey')).toBeTruthy()
        expect(isPasskeyPromptDone(99)).toBe(false)
    })

    it('isPasskeyPromptBlocked blocks on active prompts, sheets, and the profile page', () => {
        const base = {
            notifPromptPhase: 'done' as const,
            profileOpen: false,
            notifOpen: false,
            searchOpen: false,
            bowlingOpen: false,
            page: 'home',
        }
        expect(isPasskeyPromptBlocked(base)).toBe(false)
        expect(isPasskeyPromptBlocked({...base, notifPromptPhase: 'pending'})).toBe(true)
        expect(isPasskeyPromptBlocked({...base, notifPromptPhase: 'open'})).toBe(true)
        expect(isPasskeyPromptBlocked({...base, profileOpen: true})).toBe(true)
        expect(isPasskeyPromptBlocked({...base, notifOpen: true})).toBe(true)
        expect(isPasskeyPromptBlocked({...base, searchOpen: true})).toBe(true)
        expect(isPasskeyPromptBlocked({...base, bowlingOpen: true})).toBe(true)
        expect(isPasskeyPromptBlocked({...base, page: 'profile'})).toBe(true)
    })

    it('defers PasskeyPrompt until NotificationPrompt finishes', async () => {
        markPasswordLoginForPasskeyPrompt()
        function Harness() {
            const [phase, setPhase] = useState<'pending' | 'open' | 'done'>('pending')
            return (
                <>
                    <NotificationPrompt onPhaseChange={setPhase}/>
                    <PasskeyPrompt blocked={isPasskeyPromptBlocked({
                        notifPromptPhase: phase,
                        profileOpen: false,
                        notifOpen: false,
                        searchOpen: false,
                        bowlingOpen: false,
                        page: 'home',
                    })}/>
                </>
            )
        }
        renderWithQuery(<Harness/>)

        expect(await screen.findByText('Benachrichtigungen aktivieren')).toBeTruthy()
        expect(screen.queryByText('Schneller anmelden mit Passkey')).toBeNull()
        expect(mocks.listPasskeys).not.toHaveBeenCalled()

        fireEvent.click(screen.getByText('Nicht jetzt'))
        expect(await screen.findByText('Schneller anmelden mit Passkey')).toBeTruthy()
    })
})
