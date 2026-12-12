import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'

// ── mocks ────────────────────────────────────────────────────────────────────

vi.mock('@/api/client.ts', () => ({
    HttpError: class HttpError extends Error {
        status: number
        constructor(message: string, status: number) { super(message); this.status = status }
    },
    UnauthorizedError: class UnauthorizedError extends Error {
        constructor() { super('unauthorized') }
    },
    api: {
        login: vi.fn(),
        getInviteInfo: vi.fn(),
        register: vi.fn(),
        resetPassword: vi.fn(),
        requestPasswordReset: vi.fn(),
        beginPasskeyLogin: vi.fn(),
        finishPasskeyLogin: vi.fn(),
    },
    authState: {
        setToken: vi.fn(),
        setSession: vi.fn(),
    },
}))

vi.mock('@/store/app.ts', () => ({
    useAppStore: vi.fn((sel: any) => sel({ setUser: vi.fn() })),
}))

const mockSetLocale = vi.fn()

vi.mock('@/i18n', () => ({
    useT: () => (key: string) => key,
    useI18n: () => ({ locale: 'de', setLocale: mockSetLocale }),
}))

vi.mock('@/components/Logo.tsx', () => ({
    AppLogo: ({ size }: { size?: number }) => <svg data-testid="app-logo" width={size} />,
}))

vi.mock('@/hooks/usePage.ts', () => ({
    clearAuthParams: vi.fn(),
}))

// ── helpers ───────────────────────────────────────────────────────────────────

async function renderLoginPage(props = {}) {
    const { LoginPage } = await import('../LoginPage')
    return render(<LoginPage {...props} />)
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('LoginPage — login mode', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        window.location.search = ''
    })

    it('renders login form by default', async () => {
        await renderLoginPage()
        expect(screen.getByText('auth.login')).toBeInTheDocument()
        expect(screen.getByPlaceholderText('auth.emailPlaceholder')).toBeInTheDocument()
    })

    it('renders logo', async () => {
        await renderLoginPage()
        expect(screen.getByTestId('app-logo')).toBeInTheDocument()
    })

    it('renders language toggle buttons', async () => {
        await renderLoginPage()
        expect(screen.getByText('DE')).toBeInTheDocument()
        expect(screen.getByText('EN')).toBeInTheDocument()
    })

    it('shows error when login fails', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.login).mockRejectedValueOnce(new Error('Invalid credentials'))
        await renderLoginPage()

        fireEvent.change(screen.getByPlaceholderText('auth.emailPlaceholder'), {
            target: { value: 'user@example.com' },
        })
        fireEvent.change(screen.getByPlaceholderText('••••••••'), {
            target: { value: 'wrongpass' },
        })
        fireEvent.submit(screen.getByText('auth.loginButton').closest('form')!)

        await waitFor(() => {
            expect(screen.getByText('Invalid credentials')).toBeInTheDocument()
        })
    })

    it('calls onLogin callback on successful login', async () => {
        const { api, authState } = await import('@/api/client.ts')
        const { useAppStore } = await import('@/store/app.ts')
        const setUser = vi.fn()
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ setUser }))
        vi.mocked(api.login).mockResolvedValueOnce({
            access_token: 'tok-123', refresh_token: 'refresh-tok-123',
            user: { id: 1, email: 'u@e.de', name: 'U', username: null, role: 'member', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: null },
        })
        const onLogin = vi.fn()
        sessionStorage.clear()
        await renderLoginPage({ onLogin })

        fireEvent.change(screen.getByPlaceholderText('auth.emailPlaceholder'), {
            target: { value: 'u@e.de' },
        })
        fireEvent.change(screen.getByPlaceholderText('••••••••'), {
            target: { value: 'password' },
        })
        fireEvent.submit(screen.getByText('auth.loginButton').closest('form')!)

        const { hasPasswordLoginForPasskeyPrompt } = await import('@/lib/passkeyOnboarding')
        await waitFor(() => {
            expect(authState.setSession).toHaveBeenCalledWith('tok-123', 'refresh-tok-123')
            expect(onLogin).toHaveBeenCalledOnce()
            expect(hasPasswordLoginForPasskeyPrompt()).toBe(true)
        })
    })

    it('switches to register mode when invite link is clicked', async () => {
        await renderLoginPage()
        fireEvent.click(screen.getByText('auth.clickHere'))
        await waitFor(() => {
            expect(screen.getByText('auth.register.title')).toBeInTheDocument()
        })
    })

    it('exposes autofill attributes so Android/browser password managers detect the fields', async () => {
        await renderLoginPage()
        const username = screen.getByPlaceholderText('auth.emailPlaceholder')
        expect(username).toHaveAttribute('autocomplete', 'username')
        expect(username).toHaveAttribute('name', 'username')
        const password = screen.getByPlaceholderText('••••••••')
        expect(password).toHaveAttribute('autocomplete', 'current-password')
        expect(password).toHaveAttribute('name', 'password')
    })
})

describe('LoginPage — register mode', () => {
    beforeEach(() => {
        vi.resetAllMocks()
    })

    it('shows register form when switching mode', async () => {
        await renderLoginPage()
        fireEvent.click(screen.getByText('auth.clickHere'))
        await waitFor(() => {
            expect(screen.getByText('auth.register.button')).toBeInTheDocument()
        })
    })

    it('shows error when registration fails', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.register).mockRejectedValueOnce(new Error('Token invalid'))
        await renderLoginPage()

        fireEvent.click(screen.getByText('auth.clickHere'))
        await waitFor(() => screen.getByText('auth.register.button'))

        fireEvent.submit(screen.getByText('auth.register.button').closest('form')!)

        await waitFor(() => {
            expect(screen.getByText('Token invalid')).toBeInTheDocument()
        })
    })

    it('can switch back to login mode', async () => {
        await renderLoginPage()
        fireEvent.click(screen.getByText('auth.clickHere'))
        await waitFor(() => screen.getByText('auth.register.button'))

        fireEvent.click(screen.getByText('← auth.login'))
        await waitFor(() => {
            expect(screen.getByText('auth.loginButton')).toBeInTheDocument()
        })
    })
})

describe('LoginPage — reset mode (via URL param)', () => {
    beforeEach(() => {
        vi.resetAllMocks()
    })

    it('shows reset form when reset param in search', async () => {
        Object.defineProperty(window, 'location', {
            value: { search: '?reset=mytoken', hash: '', pathname: '/' },
            configurable: true,
        })
        await renderLoginPage()
        await waitFor(() => {
            expect(screen.getByText('auth.reset.title')).toBeInTheDocument()
        })
    })

    it('shows success message after reset', async () => {
        Object.defineProperty(window, 'location', {
            value: { search: '?reset=mytoken', hash: '', pathname: '/' },
            configurable: true,
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.resetPassword).mockResolvedValueOnce(undefined as any)
        await renderLoginPage()

        await waitFor(() => screen.getByText('auth.reset.button'))
        fireEvent.submit(screen.getByText('auth.reset.button').closest('form')!)

        await waitFor(() => {
            expect(screen.getByText('auth.reset.success')).toBeInTheDocument()
        })
    })

    it('shows error when reset fails', async () => {
        Object.defineProperty(window, 'location', {
            value: { search: '?reset=badtoken', hash: '', pathname: '/' },
            configurable: true,
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.resetPassword).mockRejectedValueOnce(new Error('Token expired'))
        await renderLoginPage()

        await waitFor(() => screen.getByText('auth.reset.button'))
        fireEvent.submit(screen.getByText('auth.reset.button').closest('form')!)

        await waitFor(() => {
            expect(screen.getByText('Token expired')).toBeInTheDocument()
        })
    })

    it('can navigate back to login from reset success screen', async () => {
        Object.defineProperty(window, 'location', {
            value: { search: '?reset=mytoken', hash: '', pathname: '/' },
            configurable: true,
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.resetPassword).mockResolvedValueOnce(undefined as any)
        await renderLoginPage()

        await waitFor(() => screen.getByText('auth.reset.button'))
        fireEvent.submit(screen.getByText('auth.reset.button').closest('form')!)

        await waitFor(() => screen.getByText('auth.reset.success'))
        // Click the login button shown after success
        fireEvent.click(screen.getByText('auth.login'))

        await waitFor(() => {
            expect(screen.getByText('auth.loginButton')).toBeInTheDocument()
        })
    })

    it('can navigate back to login from reset form', async () => {
        Object.defineProperty(window, 'location', {
            value: { search: '?reset=mytoken', hash: '', pathname: '/' },
            configurable: true,
        })
        await renderLoginPage()
        await waitFor(() => screen.getByText('auth.reset.title'))
        // The back button text is "← auth.login"
        fireEvent.click(screen.getByText(/← auth\.login/))
        await waitFor(() => {
            expect(screen.getByText('auth.loginButton')).toBeInTheDocument()
        })
    })
})

describe('LoginPage — register success', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        Object.defineProperty(window, 'location', {
            value: { search: '', hash: '', pathname: '/' },
            configurable: true,
        })
    })

    it('calls api.register, sets token and user, calls onLogin on success', async () => {
        const { api, authState } = await import('@/api/client.ts')
        const { useAppStore } = await import('@/store/app.ts')
        const setUser = vi.fn()
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ setUser }))
        vi.mocked(api.register).mockResolvedValueOnce({
            access_token: 'reg-tok', refresh_token: 'refresh-reg-tok',
            user: { id: 2, email: 'new@e.de', name: 'New', username: 'newbie', role: 'member', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: null },
        })
        const onLogin = vi.fn()
        await renderLoginPage({ onLogin })

        // Switch to register mode
        fireEvent.click(screen.getByText('auth.clickHere'))
        await waitFor(() => screen.getByText('auth.register.button'))

        // Fill in the form fields
        fireEvent.change(screen.getByPlaceholderText('auth.invite.tokenPlaceholder'), {
            target: { value: 'tok-abc' },
        })
        fireEvent.change(screen.getByPlaceholderText('auth.namePlaceholder'), {
            target: { value: 'My Name' },
        })
        fireEvent.change(screen.getByPlaceholderText('auth.usernamePlaceholder'), {
            target: { value: 'myuser' },
        })
        fireEvent.change(screen.getByPlaceholderText('••••••••'), {
            target: { value: 'securepass' },
        })
        fireEvent.submit(screen.getByText('auth.register.button').closest('form')!)

        await waitFor(() => {
            expect(authState.setSession).toHaveBeenCalledWith('reg-tok', 'refresh-reg-tok')
            expect(setUser).toHaveBeenCalled()
            expect(onLogin).toHaveBeenCalled()
        })
    })

    it('shows generic error when registration fails without message', async () => {
        const { api } = await import('@/api/client.ts')
        // Throw a non-Error object
        vi.mocked(api.register).mockRejectedValueOnce('unknown error')
        await renderLoginPage()

        fireEvent.click(screen.getByText('auth.clickHere'))
        await waitFor(() => screen.getByText('auth.register.button'))

        fireEvent.submit(screen.getByText('auth.register.button').closest('form')!)
        await waitFor(() => {
            expect(screen.getByText('error.generic')).toBeInTheDocument()
        })
    })
})

describe('LoginPage — register mode with invite token in URL', () => {
    afterEach(() => {
        vi.resetAllMocks()
        Object.defineProperty(window, 'location', {
            value: { search: '', hash: '', pathname: '/' },
            configurable: true,
        })
    })

    it('auto-fills invite token from URL and shows register mode', async () => {
        Object.defineProperty(window, 'location', {
            value: { search: '?token=invite-xyz', hash: '', pathname: '/' },
            configurable: true,
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getInviteInfo).mockResolvedValueOnce({ member_name: null } as any)
        await renderLoginPage()
        await waitFor(() => {
            expect(screen.getByText('auth.register.title')).toBeInTheDocument()
        })
    })

    it('shows welcome message when invite has a member_name', async () => {
        Object.defineProperty(window, 'location', {
            value: { search: '?token=invite-abc', hash: '', pathname: '/' },
            configurable: true,
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getInviteInfo).mockResolvedValueOnce({ member_name: 'Klaus' } as any)
        await renderLoginPage()
        await waitFor(() => {
            expect(screen.getByText(/Klaus/)).toBeInTheDocument()
            // The welcome paragraph is split across nodes — look for the container text
            expect(document.body.textContent).toContain('auth.register.welcome')
        })
    })

    it('hides token and name fields when prefilledName is set', async () => {
        Object.defineProperty(window, 'location', {
            value: { search: '?token=invite-abc', hash: '', pathname: '/' },
            configurable: true,
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getInviteInfo).mockResolvedValueOnce({ member_name: 'Klaus' } as any)
        await renderLoginPage()
        await waitFor(() => screen.getByText(/Klaus/))
        // Token and name inputs should not be visible when prefilledName is set
        expect(screen.queryByPlaceholderText('auth.invite.tokenPlaceholder')).not.toBeInTheDocument()
        expect(screen.queryByPlaceholderText('auth.namePlaceholder')).not.toBeInTheDocument()
    })

    it('shows token and name fields when no prefilledName', async () => {
        Object.defineProperty(window, 'location', {
            value: { search: '?token=invite-abc', hash: '', pathname: '/' },
            configurable: true,
        })
        const { api } = await import('@/api/client.ts')
        // No member_name → prefilledName stays null
        vi.mocked(api.getInviteInfo).mockResolvedValueOnce({ member_name: null } as any)
        await renderLoginPage()
        await waitFor(() => screen.getByText('auth.register.title'))
        // Wait for getInviteInfo to settle (no member_name → fields remain visible)
        await waitFor(() => {
            expect(screen.getByPlaceholderText('auth.invite.tokenPlaceholder')).toBeInTheDocument()
            expect(screen.getByPlaceholderText('auth.namePlaceholder')).toBeInTheDocument()
        })
    })

    it('registers successfully with prefilledName (no name field sent)', async () => {
        Object.defineProperty(window, 'location', {
            value: { search: '?token=invite-pf', hash: '', pathname: '/' },
            configurable: true,
        })
        const { api, authState } = await import('@/api/client.ts')
        const { useAppStore } = await import('@/store/app.ts')
        const setUser = vi.fn()
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ setUser }))
        vi.mocked(api.getInviteInfo).mockResolvedValueOnce({ member_name: 'Franz' } as any)
        vi.mocked(api.register).mockResolvedValueOnce({
            access_token: 'tok-pf', refresh_token: 'refresh-tok-pf',
            user: { id: 3, email: 'f@e.de', name: 'Franz', username: 'franz', role: 'member', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: null },
        })
        const onLogin = vi.fn()
        await renderLoginPage({ onLogin })

        await waitFor(() => screen.getByText(/Franz/))

        // Only username and password fields visible
        fireEvent.change(screen.getByPlaceholderText('auth.usernamePlaceholder'), {
            target: { value: 'franz99' },
        })
        fireEvent.change(screen.getByPlaceholderText('••••••••'), {
            target: { value: 'pass123' },
        })
        fireEvent.submit(screen.getByText('auth.register.button').closest('form')!)

        await waitFor(() => {
            expect(authState.setSession).toHaveBeenCalledWith('tok-pf', 'refresh-tok-pf')
            expect(onLogin).toHaveBeenCalled()
        })
        // name should be undefined when prefilledName is set
        expect(api.register).toHaveBeenCalledWith(
            'invite-pf', 'pass123', 'franz99', undefined
        )
    })
})

describe('LoginPage — login with preferred_locale', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        mockSetLocale.mockReset()
        Object.defineProperty(window, 'location', {
            value: { search: '', hash: '', pathname: '/' },
            configurable: true,
        })
    })

    it('sets locale when user has preferred_locale', async () => {
        const { api, authState } = await import('@/api/client.ts')
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ setUser: vi.fn() }))
        vi.mocked(api.login).mockResolvedValueOnce({
            access_token: 'tok-en', refresh_token: 'refresh-tok-en',
            user: { id: 1, email: 'u@e.de', name: 'U', username: null, role: 'member', club_id: 1, preferred_locale: 'en', avatar: null, regular_member_id: null },
        })
        await renderLoginPage()
        fireEvent.change(screen.getByPlaceholderText('auth.emailPlaceholder'), { target: { value: 'u@e.de' } })
        fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'pass' } })
        fireEvent.submit(screen.getByText('auth.loginButton').closest('form')!)
        await waitFor(() => {
            expect(authState.setSession).toHaveBeenCalledWith('tok-en', 'refresh-tok-en')
            expect(mockSetLocale).toHaveBeenCalledWith('en')
        })
    })

    it('shows generic error when login fails without Error instance', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.login).mockRejectedValueOnce('bad string error')
        await renderLoginPage()
        fireEvent.change(screen.getByPlaceholderText('auth.emailPlaceholder'), { target: { value: 'x@x.de' } })
        fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'pw' } })
        fireEvent.submit(screen.getByText('auth.loginButton').closest('form')!)
        await waitFor(() => {
            expect(screen.getByText('auth.error.invalid')).toBeInTheDocument()
        })
    })
})

describe('LoginPage — dev login', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        Object.defineProperty(window, 'location', {
            value: { search: '', hash: '', pathname: '/' },
            configurable: true,
        })
    })

    it('calls api.login with dev credentials when Dev Login button clicked', async () => {
        const { api, authState } = await import('@/api/client.ts')
        const { useAppStore } = await import('@/store/app.ts')
        const setUser = vi.fn()
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ setUser }))
        vi.mocked(api.login).mockResolvedValueOnce({
            access_token: 'dev-tok', refresh_token: 'refresh-dev-tok',
            user: { id: 1, email: 'admin@kegelkasse.de', name: 'Admin', username: null, role: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: null },
        })
        await renderLoginPage()
        const devBtn = screen.queryByText('⚡ Dev Login')
        if (!devBtn) return // Only runs in DEV mode
        fireEvent.click(devBtn)
        await waitFor(() => {
            expect(api.login).toHaveBeenCalledWith(
                expect.any(String),
                expect.any(String),
            )
            expect(authState.setSession).toHaveBeenCalledWith('dev-tok', 'refresh-dev-tok')
        })
    })

    it('shows error when dev login fails', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.login).mockRejectedValueOnce(new Error('Dev login failed'))
        await renderLoginPage()
        const devBtn = screen.queryByText('⚡ Dev Login')
        if (!devBtn) return // Only runs in DEV mode
        fireEvent.click(devBtn)
        await waitFor(() => {
            expect(screen.getByText('Dev login failed')).toBeInTheDocument()
        })
    })
})

describe('LoginPage — reset form password input', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        Object.defineProperty(window, 'location', {
            value: { search: '?reset=mytoken', hash: '', pathname: '/' },
            configurable: true,
        })
    })

    it('updates password state when input changes in reset form', async () => {
        await renderLoginPage()
        await waitFor(() => screen.getByText('auth.reset.title'))
        const pwInput = screen.getByPlaceholderText('••••••••') as HTMLInputElement
        fireEvent.change(pwInput, { target: { value: 'newpass123' } })
        expect(pwInput.value).toBe('newpass123')
    })
})

describe('LoginPage — forgot password mode', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        Object.defineProperty(window, 'location', {
            value: { search: '', hash: '', pathname: '/' },
            configurable: true,
        })
    })

    it('switches to forgot mode from the login form', async () => {
        await renderLoginPage()
        fireEvent.click(screen.getByText('auth.forgot.link'))
        await waitFor(() => {
            expect(screen.getByText('auth.forgot.title')).toBeInTheDocument()
            expect(screen.getByText('auth.forgot.button')).toBeInTheDocument()
        })
    })

    it('calls api.requestPasswordReset and shows generic success', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.requestPasswordReset).mockResolvedValueOnce({ ok: true } as any)
        await renderLoginPage()

        fireEvent.click(screen.getByText('auth.forgot.link'))
        await waitFor(() => screen.getByText('auth.forgot.button'))

        fireEvent.change(screen.getByLabelText('auth.forgot.emailLabel'), {
            target: { value: 'me@example.de' },
        })
        fireEvent.submit(screen.getByText('auth.forgot.button').closest('form')!)

        await waitFor(() => {
            expect(api.requestPasswordReset).toHaveBeenCalledWith('me@example.de')
            expect(screen.getByText('auth.forgot.done')).toBeInTheDocument()
        })
    })

    it('shows error when the request throws', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.requestPasswordReset).mockRejectedValueOnce(new Error('Network down'))
        await renderLoginPage()

        fireEvent.click(screen.getByText('auth.forgot.link'))
        await waitFor(() => screen.getByText('auth.forgot.button'))

        fireEvent.change(screen.getByLabelText('auth.forgot.emailLabel'), {
            target: { value: 'me@example.de' },
        })
        fireEvent.submit(screen.getByText('auth.forgot.button').closest('form')!)

        await waitFor(() => {
            expect(screen.getByText('Network down')).toBeInTheDocument()
        })
    })

    it('can navigate back to login from forgot mode', async () => {
        await renderLoginPage()
        fireEvent.click(screen.getByText('auth.forgot.link'))
        await waitFor(() => screen.getByText('auth.forgot.title'))
        fireEvent.click(screen.getByText(/← auth\.login/))
        await waitFor(() => {
            expect(screen.getByText('auth.loginButton')).toBeInTheDocument()
        })
    })
})

describe('LoginPage — language toggle', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        mockSetLocale.mockReset()
        Object.defineProperty(window, 'location', {
            value: { search: '', hash: '', pathname: '/' },
            configurable: true,
        })
    })

    it('calls setLocale when language button is clicked', async () => {
        await renderLoginPage()
        fireEvent.click(screen.getByText('EN'))
        expect(mockSetLocale).toHaveBeenCalledWith('en')
    })
})

describe('LoginPage — passkey login', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        mockSetLocale.mockReset()
        Object.defineProperty(window, 'location', {
            value: { search: '', hash: '', pathname: '/' },
            configurable: true,
        })
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('signs in with passkey when PublicKeyCredential is supported', async () => {
        const enc = (s: string) => new TextEncoder().encode(s).buffer
        vi.stubGlobal('PublicKeyCredential', function () {})
        Object.defineProperty(navigator, 'credentials', {
            configurable: true,
            value: {
                get: vi.fn().mockResolvedValue({
                    id: 'cred-1',
                    rawId: enc('cred-1'),
                    type: 'public-key',
                    authenticatorAttachment: 'platform',
                    response: {
                        clientDataJSON: enc('client-data'),
                        authenticatorData: enc('auth-data'),
                        signature: enc('sig'),
                        userHandle: enc('1'),
                    },
                }),
            },
        })
        const { api, authState } = await import('@/api/client.ts')
        vi.mocked(api.beginPasskeyLogin).mockResolvedValue({
            challenge_id: 'ch-1',
            options: { challenge: 'Y2hhbGxlbmdl', rpId: 'localhost' },
        })
        vi.mocked(api.finishPasskeyLogin).mockResolvedValue({
            access_token: 'pk-tok',
            refresh_token: 'pk-ref',
            user: { id: 1, name: 'Test', preferred_locale: 'en' } as any,
        })
        const onLogin = vi.fn()
        await renderLoginPage({ onLogin })

        fireEvent.click(screen.getByRole('button', { name: /auth\.passkey\.button/ }))
        const { hasPasswordLoginForPasskeyPrompt } = await import('@/lib/passkeyOnboarding')
        await waitFor(() => {
            expect(api.finishPasskeyLogin).toHaveBeenCalledWith('ch-1', expect.objectContaining({ id: 'cred-1' }))
            expect(authState.setSession).toHaveBeenCalledWith('pk-tok', 'pk-ref')
            expect(mockSetLocale).toHaveBeenCalledWith('en')
            expect(onLogin).toHaveBeenCalled()
            expect(hasPasswordLoginForPasskeyPrompt()).toBe(false)
        })
    })

    it('maps passkey API 401/400 errors to auth.passkey.failed and NotAllowedError to auth.passkey.cancelled', async () => {
        vi.stubGlobal('PublicKeyCredential', function () {})
        const getMock = vi.fn().mockRejectedValueOnce(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
        Object.defineProperty(navigator, 'credentials', {
            configurable: true,
            value: { get: getMock },
        })
        const { api, UnauthorizedError } = await import('@/api/client.ts')
        vi.mocked(api.beginPasskeyLogin).mockResolvedValue({
            challenge_id: 'ch-1',
            options: { challenge: 'Y2hhbGxlbmdl', rpId: 'localhost' },
        })

        await renderLoginPage()
        fireEvent.click(screen.getByRole('button', { name: /auth\.passkey\.button/ }))
        await waitFor(() => {
            expect(screen.getByText('auth.passkey.cancelled')).toBeInTheDocument()
        })

        getMock.mockResolvedValueOnce({
            id: 'cred-1',
            rawId: new ArrayBuffer(1),
            type: 'public-key',
            response: {
                clientDataJSON: new ArrayBuffer(1),
                authenticatorData: new ArrayBuffer(1),
                signature: new ArrayBuffer(1),
            },
        })
        vi.mocked(api.finishPasskeyLogin).mockRejectedValueOnce(new UnauthorizedError())
        fireEvent.click(screen.getByRole('button', { name: /auth\.passkey\.button/ }))
        await waitFor(() => {
            expect(screen.getByText('auth.passkey.failed')).toBeInTheDocument()
        })
    })
})
