import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import React from 'react'

vi.mock('@/i18n', () => ({
    useT: () => (key: string) => key,
    useI18n: () => ({locale: 'de', setLocale: vi.fn()}),
}))

let design: 'new' | 'classic' = 'new'
vi.mock('@/lib/design', () => ({
    useUiDesign: () => design,
}))

vi.mock('@/utils/error', () => ({toastError: vi.fn()}))
vi.mock('@/components/ui/Toast', () => ({showToast: vi.fn()}))

vi.mock('@/api/client', () => ({
    HttpError: class HttpError extends Error {
        status: number
        constructor(message: string, status: number) { super(message); this.status = status }
    },
    api: {
        listPasskeys: vi.fn(),
        beginPasskeyRegistration: vi.fn(),
        finishPasskeyRegistration: vi.fn(),
        renamePasskey: vi.fn(),
        deletePasskey: vi.fn(),
        getActiveSessions: vi.fn(),
        revokeSession: vi.fn(),
        revokeOtherSessions: vi.fn(),
    },
}))

function wrap(node: React.ReactNode) {
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
    return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>)
}

beforeEach(async () => {
    vi.clearAllMocks()
    design = 'new'
    const enc = (s: string) => new TextEncoder().encode(s).buffer
    vi.stubGlobal('PublicKeyCredential', function () {})
    Object.defineProperty(navigator, 'credentials', {
        configurable: true,
        value: {
            create: vi.fn().mockResolvedValue({
                id: 'new-cred',
                rawId: enc('new-cred'),
                type: 'public-key',
                response: {
                    clientDataJSON: enc('c'),
                    attestationObject: enc('a'),
                    getTransports: () => ['internal'],
                },
            }),
        },
    })
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('PasskeySettings', () => {
    it('lists, adds, renames, and deletes a passkey', async () => {
        const {api} = await import('@/api/client')
        vi.mocked(api.listPasskeys).mockResolvedValue([
            {
                id: 7,
                name: 'iPhone FaceID',
                transports: ['internal'],
                backup_eligible: true,
                backup_state: true,
                created_at: '2026-12-01T10:00:00Z',
                last_used_at: null,
            },
        ])
        vi.mocked(api.beginPasskeyRegistration).mockResolvedValue({
            challenge_id: 'ch-reg',
            options: {
                challenge: 'Y2hhbGxlbmdl',
                rp: {id: 'localhost', name: 'Kegelkasse'},
                user: {id: 'MQ', name: 'hans', displayName: 'Hans'},
            },
        })
        vi.mocked(api.finishPasskeyRegistration).mockResolvedValue({
            id: 8, name: 'MacBook', transports: ['internal'],
            backup_eligible: true, backup_state: false,
            created_at: '2026-12-12T10:00:00Z', last_used_at: null,
        })
        vi.mocked(api.renamePasskey).mockResolvedValue({
            id: 7, name: 'Privat-iPhone', transports: ['internal'],
            backup_eligible: true, backup_state: true,
            created_at: '2026-12-01T10:00:00Z', last_used_at: null,
        })
        vi.mocked(api.deletePasskey).mockResolvedValue({ok: true})

        const {PasskeySettings} = await import('../PasskeySettings')
        wrap(<PasskeySettings/>)

        expect(await screen.findByText('iPhone FaceID')).toBeInTheDocument()

        // Add passkey
        fireEvent.click(screen.getByRole('button', {name: /profile\.passkeys\.add/}))
        await waitFor(() => {
            expect(api.finishPasskeyRegistration).toHaveBeenCalledWith(
                'ch-reg',
                expect.objectContaining({id: 'new-cred'}),
                undefined,
                undefined,
            )
        })

        // Open action menu -> rename
        fireEvent.click(screen.getByRole('button', {name: 'action.more'}))
        fireEvent.click(screen.getByText('profile.passkeys.renameTitle'))
        const input = screen.getByLabelText('profile.passkeys.nameLabel')
        fireEvent.change(input, {target: {value: 'Privat-iPhone'}})
        fireEvent.click(screen.getByRole('button', {name: 'action.save'}))
        await waitFor(() => {
            expect(api.renamePasskey).toHaveBeenCalledWith(7, 'Privat-iPhone', undefined)
        })

        // Open action menu -> delete
        fireEvent.click(screen.getByRole('button', {name: 'action.more'}))
        fireEvent.click(screen.getByText('action.delete'))
        const dialog = screen.getByRole('dialog')
        fireEvent.click(within(dialog).getByRole('button', {name: 'action.confirmDelete'}))
        await waitFor(() => {
            expect(api.deletePasskey).toHaveBeenCalledWith(7, undefined)
        })
    })

    it('prompts for current password when server responds with reauth_required', async () => {
        const {api, HttpError} = await import('@/api/client')
        vi.mocked(api.listPasskeys).mockResolvedValue([])
        vi.mocked(api.beginPasskeyRegistration)
            .mockRejectedValueOnce(new HttpError('reauth_required', 403))
            .mockResolvedValueOnce({
                challenge_id: 'ch-reauth',
                options: {
                    challenge: 'Y2hhbGxlbmdl',
                    rp: {id: 'localhost', name: 'Kegelkasse'},
                    user: {id: 'MQ', name: 'hans', displayName: 'Hans'},
                },
            })
        vi.mocked(api.finishPasskeyRegistration).mockResolvedValue({
            id: 9, name: 'Linux', transports: ['internal'],
            backup_eligible: false, backup_state: false,
            created_at: '2026-12-12T10:00:00Z', last_used_at: null,
        })

        const {PasskeySettings} = await import('../PasskeySettings')
        wrap(<PasskeySettings/>)

        expect(await screen.findByText('profile.passkeys.empty')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', {name: /profile\.passkeys\.add/}))

        const pwInput = await screen.findByLabelText('profile.currentPassword')
        fireEvent.change(pwInput, {target: {value: 'secret123'}})
        fireEvent.click(screen.getByRole('button', {name: 'action.save'}))

        await waitFor(() => {
            expect(api.beginPasskeyRegistration).toHaveBeenLastCalledWith('secret123')
            expect(api.finishPasskeyRegistration).toHaveBeenCalledWith(
                'ch-reauth',
                expect.objectContaining({id: 'new-cred'}),
                undefined,
                'secret123',
            )
        })
    })
})

describe('ActiveSessions', () => {
    it('renders current and other sessions and supports single + bulk sign-out', async () => {
        const {api} = await import('@/api/client')
        vi.mocked(api.getActiveSessions).mockResolvedValue([
            {
                id: 'fam-1',
                user_agent: 'Safari',
                browser: 'Safari',
                os: 'iPhone',
                device_type: 'mobile',
                created_at: '2026-12-01T10:00:00Z',
                last_active_at: '2026-12-12T10:00:00Z',
                expires_at: '2027-12-12T10:00:00Z',
                is_current: true,
            },
            {
                id: 'fam-2',
                user_agent: 'Chrome',
                browser: 'Chrome',
                os: 'Linux',
                device_type: 'desktop',
                created_at: '2026-12-02T10:00:00Z',
                last_active_at: '2026-12-10T10:00:00Z',
                expires_at: '2027-12-10T10:00:00Z',
                is_current: false,
            },
        ])
        vi.mocked(api.revokeSession).mockResolvedValue({ok: true, revoked: 1})
        vi.mocked(api.revokeOtherSessions).mockResolvedValue({ok: true, revoked: 1})

        design = 'classic'
        const {ActiveSessions} = await import('../ActiveSessions')
        wrap(<ActiveSessions/>)

        expect(await screen.findByText('iPhone · Safari')).toBeInTheDocument()
        expect(screen.getByText('profile.sessions.current')).toBeInTheDocument()
        expect(screen.getByText('Linux · Chrome')).toBeInTheDocument()

        // Revoke single other session
        fireEvent.click(screen.getByRole('button', {name: 'profile.sessions.revoke'}))
        await waitFor(() => {
            expect(api.revokeSession).toHaveBeenCalledWith('fam-2')
        })

        // Revoke all others via confirm sheet
        fireEvent.click(screen.getByRole('button', {name: 'profile.sessions.revokeOthers'}))
        const dialog = screen.getByRole('dialog')
        fireEvent.click(within(dialog).getByRole('button', {name: 'profile.sessions.revokeOthers'}))
        await waitFor(() => {
            expect(api.revokeOtherSessions).toHaveBeenCalledTimes(1)
        })
    })
})
