import {useEffect, useState} from 'react'
import {Fingerprint} from 'lucide-react'
import {api, authState, HttpError, UnauthorizedError} from '@/api/client.ts'
import {clearPasswordLoginForPasskeyPrompt, markPasswordLoginForPasskeyPrompt} from '@/lib/passkeyOnboarding'
import {getPasskeyCredential, isPasskeyCancelledError, isPasskeySupported} from '@/lib/webauthn.ts'
import {useAppStore} from '@/store/app.ts'
import {useI18n, useT} from '@/i18n'
import {AppLogo} from '@/components/Logo.tsx'
import {InlineError} from '@/components/ui/InlineError.tsx'
import {clearAuthParams} from '@/hooks/usePage.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {Deco} from '@/components/ui/Deco.tsx'

interface LoginPageProps {
    onLogin?: () => void
}

export function LoginPage({onLogin}: LoginPageProps) {
    const [email, setEmail] = useState('')
    const [pw, setPw] = useState('')
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const [mode, setMode] = useState<'login' | 'register' | 'reset' | 'forgot'>('login')
    const [inviteToken, setInviteToken] = useState('')
    const [name, setName] = useState('')
    const [username, setUsername] = useState('')
    const [prefilledName, setPrefilledName] = useState<string | null>(null)
    const [resetToken, setResetToken] = useState('')
    const [resetDone, setResetDone] = useState(false)
    const [forgotDone, setForgotDone] = useState(false)
    const [passkeyLoading, setPasskeyLoading] = useState(false)
    const setUser = useAppStore(s => s.setUser)
    const t = useT()
    const {setLocale, locale} = useI18n()
    const passkeySupported = isPasskeySupported()

    // Auto-fill token from URL
    useEffect(() => {
        const params = new URLSearchParams(window.location.search)
        const invite = params.get('token')
        const reset = params.get('reset')
        if (invite) {
            setInviteToken(invite)
            setMode('register')
            api.getInviteInfo(invite).then(info => {
                if (info.member_name) setPrefilledName(info.member_name)
            }).catch(() => {
            })
        } else if (reset) {
            setResetToken(reset)
            setMode('reset')
        }
    }, [])

    function applyLoginSession(res: Awaited<ReturnType<typeof api.login>>) {
        authState.setSession(res.access_token, res.refresh_token)
        clearAuthParams()
        setUser(res.user)
        if (res.user.preferred_locale) setLocale(res.user.preferred_locale as any)
        onLogin?.()
    }

    async function handleLogin(e: React.FormEvent) {
        e.preventDefault();
        setError('');
        setLoading(true)
        try {
            const session = await api.login(email, pw)
            markPasswordLoginForPasskeyPrompt()
            applyLoginSession(session)
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : t('auth.error.invalid'))
        } finally {
            setLoading(false)
        }
    }

    async function handleDevLogin() {
        setError('');
        setLoading(true)
        try {
            const session = await api.login(
                import.meta.env.VITE_DEV_EMAIL ?? 'admin@kegelkasse.de',
                import.meta.env.VITE_DEV_PASSWORD ?? 'change_after_first_login',
            )
            markPasswordLoginForPasskeyPrompt()
            applyLoginSession(session)
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : t('auth.error.invalid'))
        } finally {
            setLoading(false)
        }
    }

    async function handlePasskeyLogin() {
        setError('')
        setPasskeyLoading(true)
        try {
            const {challenge_id, options} = await api.beginPasskeyLogin()
            const credential = await getPasskeyCredential(options)
            const session = await api.finishPasskeyLogin(challenge_id, credential)
            clearPasswordLoginForPasskeyPrompt()
            applyLoginSession(session)
        } catch (e: unknown) {
            if (isPasskeyCancelledError(e)) {
                setError(t('auth.passkey.cancelled'))
            } else if (e instanceof HttpError || e instanceof UnauthorizedError) {
                setError(t('auth.passkey.failed'))
            } else {
                setError(e instanceof Error ? e.message : t('auth.passkey.failed'))
            }
        } finally {
            setPasskeyLoading(false)
        }
    }

    async function handleRegister(e: React.FormEvent) {
        e.preventDefault();
        setError('');
        setLoading(true)
        try {
            const res = await api.register(inviteToken, pw, username, prefilledName ? undefined : name)
            markPasswordLoginForPasskeyPrompt()
            authState.setSession(res.access_token, res.refresh_token)
            clearAuthParams()
            setUser(res.user)
            onLogin?.()
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : t('error.generic'))
        } finally {
            setLoading(false)
        }
    }

    async function handleForgot(e: React.FormEvent) {
        e.preventDefault();
        setError('');
        setLoading(true)
        try {
            await api.requestPasswordReset(email)
            setForgotDone(true)
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : t('error.generic'))
        } finally {
            setLoading(false)
        }
    }

    async function handleReset(e: React.FormEvent) {
        e.preventDefault();
        setError('');
        setLoading(true)
        try {
            await api.resetPassword(resetToken, pw)
            clearAuthParams()
            setResetDone(true)
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : t('auth.reset.invalid'))
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="min-h-screen flex flex-col items-center justify-center px-4 py-8"
             style={{background: 'linear-gradient(160deg,var(--canvas) 0%,var(--surface) 60%,var(--surface-2) 100%)'}}>
            {/* Language toggle */}
            <div className="absolute right-4 flex gap-1" style={{top: 'max(env(safe-area-inset-top, 0px), 1rem)'}}>
                {(['de', 'en'] as const).map(l => (
                    <button key={l} onClick={() => setLocale(l)}
                            className={`text-xs font-bold px-2 py-1 rounded ${locale === l ? 'bg-accent text-on-accent' : 'text-muted'}`}>
                        {l.toUpperCase()}
                    </button>
                ))}
            </div>

            {/* Logo */}
            <div className="mb-6 flex flex-col items-center gap-3">
                <AppLogo size={80}/>
                <div className="text-center">
                    <h1 className="font-display font-bold text-accent-fg text-2xl leading-tight">{t('app.name')}</h1>
                    <p className="text-muted text-xs font-bold tracking-widest mt-0.5">{t('app.subtitle')}</p>
                </div>
            </div>

            <div className="kce-card bg-surface w-full max-w-sm p-6">
                {mode === 'login' ? (
                    <>
                        <h2 className="font-display font-bold text-ink text-lg mb-5">{t('auth.login')}</h2>
                        <form onSubmit={handleLogin} className="flex flex-col gap-3">
                            <Field label={<>{t('auth.email')} / {t('auth.username')}</>} htmlFor="login-username">
                                <input className="kce-input"
                                       id="login-username"
                                       name="username"
                                       type="text"
                                       autoComplete="username"
                                       autoCapitalize="none"
                                       autoCorrect="off"
                                       spellCheck={false}
                                       value={email}
                                       onChange={e => setEmail(e.target.value)}
                                       placeholder={t('auth.emailPlaceholder')} required/>
                            </Field>
                            <Field label={t('auth.password')} htmlFor="login-password">
                                <input className="kce-input" type="password"
                                       id="login-password"
                                       name="password"
                                       autoComplete="current-password"
                                       value={pw}
                                       onChange={e => setPw(e.target.value)}
                                       placeholder="••••••••" required/>
                            </Field>
                            <InlineError text={error}/>
                            <Button type="submit" variant="primary" className="mt-1" disabled={loading || passkeyLoading}>
                                {loading ? t('action.loading') : <><Deco>🎳</Deco> <span>{t('auth.loginButton')}</span></>}
                            </Button>
                            {passkeySupported && (
                                <Button type="button" variant="secondary" disabled={loading || passkeyLoading}
                                        onClick={() => void handlePasskeyLogin()}>
                                    <Fingerprint size={16} strokeWidth={2} aria-hidden="true"/>
                                    <span>{passkeyLoading ? t('auth.passkey.loading') : t('auth.passkey.button')}</span>
                                </Button>
                            )}
                        </form>
                        <p className="text-center text-muted text-xs mt-4">
                            {t('auth.haveInvite')}{' '}
                            <button onClick={() => setMode('register')}
                                    className="text-accent-fg font-bold">{t('auth.clickHere')}</button>
                        </p>
                        <p className="text-center text-muted text-xs mt-2">
                            <button onClick={() => {
                                setError('');
                                setMode('forgot')
                            }} className="text-accent-fg font-bold">{t('auth.forgot.link')}</button>
                        </p>
                        {import.meta.env.DEV && (
                            <button type="button" onClick={handleDevLogin} disabled={loading}
                                    className="mt-3 w-full text-xs py-1.5 rounded border border-dashed border-muted text-muted hover:border-accent hover:text-accent-fg transition-colors">
                                ⚡ Dev Login
                            </button>
                        )}
                    </>
                ) : mode === 'forgot' ? (
                    <>
                        <h2 className="font-display font-bold text-ink text-lg mb-4">{t('auth.forgot.title')}</h2>
                        {forgotDone ? (
                            <p className="text-positive-fg text-sm mb-4">{t('auth.forgot.done')}</p>
                        ) : (
                            <form onSubmit={handleForgot} className="flex flex-col gap-3">
                                <p className="text-muted text-xs">{t('auth.forgot.intro')}</p>
                                <Field label={t('auth.forgot.emailLabel')} htmlFor="forgot-email">
                                    <input className="kce-input" type="email" value={email}
                                           id="forgot-email"
                                           name="email"
                                           autoComplete="email"
                                           autoCapitalize="none"
                                           autoCorrect="off"
                                           spellCheck={false}
                                           onChange={e => setEmail(e.target.value)}
                                           placeholder="name@example.de" required autoFocus/>
                                </Field>
                                <InlineError text={error}/>
                                <Button type="submit" variant="primary" className="mt-1" disabled={loading}>
                                    {loading ? t('action.loading') : t('auth.forgot.button')}
                                </Button>
                            </form>
                        )}
                        <p className="text-center text-muted text-xs mt-4">
                            <button onClick={() => {
                                setMode('login');
                                setForgotDone(false);
                                setError('')
                            }} className="text-accent-fg font-bold">
                                ← {t('auth.login')}
                            </button>
                        </p>
                    </>
                ) : mode === 'reset' ? (
                    <>
                        <h2 className="font-display font-bold text-ink text-lg mb-4">{t('auth.reset.title')}</h2>
                        {resetDone ? (
                            <>
                                <p className="text-positive-fg text-sm mb-4">{t('auth.reset.success')}</p>
                                <Button variant="primary" block onClick={() => {
                                    setMode('login');
                                    setResetDone(false)
                                }}>
                                    {t('auth.login')}
                                </Button>
                            </>
                        ) : (
                            <form onSubmit={handleReset} className="flex flex-col gap-3">
                                <input type="text" name="username" autoComplete="username" hidden
                                       readOnly value={email} aria-hidden="true" tabIndex={-1}/>
                                <Field label={t('auth.password')} htmlFor="reset-password">
                                    <input className="kce-input" type="password" value={pw}
                                           id="reset-password"
                                           name="new-password"
                                           autoComplete="new-password"
                                           onChange={e => setPw(e.target.value)} placeholder="••••••••" required
                                           autoFocus/>
                                </Field>
                                <InlineError text={error}/>
                                <Button type="submit" variant="primary" className="mt-1" disabled={loading}>
                                    {loading ? t('action.loading') : t('auth.reset.button')}
                                </Button>
                            </form>
                        )}
                        <p className="text-center text-muted text-xs mt-4">
                            <button onClick={() => setMode('login')} className="text-accent-fg font-bold">
                                ← {t('auth.login')}
                            </button>
                        </p>
                    </>
                ) : (
                    <>
                        <h2 className="font-display font-bold text-ink text-lg mb-1">{t('auth.register.title')}</h2>
                        {prefilledName && (
                            <p className="text-muted text-xs mb-4">
                                {t('auth.register.welcome')} <span className="text-ink font-bold">{prefilledName}</span>! {t('auth.register.welcomeSuffix')}
                            </p>
                        )}
                        <form onSubmit={handleRegister} className="flex flex-col gap-3">
                            {!prefilledName && (
                                <>
                                    <Field label={t('auth.invite.tokenLabel')}>
                                        <input className="kce-input" value={inviteToken}
                                               onChange={e => setInviteToken(e.target.value)}
                                               placeholder={t('auth.invite.tokenPlaceholder')} required/>
                                    </Field>
                                    <Field label={t('auth.name')}>
                                        <input className="kce-input" value={name}
                                               onChange={e => setName(e.target.value)}
                                               placeholder={t('auth.namePlaceholder')} required/>
                                    </Field>
                                </>
                            )}
                            <Field label={t('auth.username')} htmlFor="register-username">
                                <div className="relative">
                                    <span
                                        className="absolute left-3 top-1/2 -translate-y-1/2 text-muted text-sm">@</span>
                                    <input className="kce-input pl-6" value={username}
                                           id="register-username"
                                           name="username"
                                           type="text"
                                           autoComplete="username"
                                           autoCapitalize="none"
                                           autoCorrect="off"
                                           spellCheck={false}
                                           onChange={e => setUsername(e.target.value.replace(/[^a-z0-9_]/gi, '').toLowerCase())}
                                           placeholder={t('auth.usernamePlaceholder')} autoFocus={!!prefilledName} required/>
                                </div>
                            </Field>
                            <Field label={t('auth.password')} htmlFor="register-password">
                                <input className="kce-input" type="password" value={pw}
                                       id="register-password"
                                       name="new-password"
                                       autoComplete="new-password"
                                       onChange={e => setPw(e.target.value)} placeholder="••••••••" required/>
                            </Field>
                            <InlineError text={error}/>
                            <Button type="submit" variant="primary" className="mt-1" disabled={loading}>
                                {loading ? t('action.loading') : t('auth.register.button')}
                            </Button>
                        </form>
                        <p className="text-center text-muted text-xs mt-4">
                            <button onClick={() => setMode('login')}
                                    className="text-accent-fg font-bold">← {t('auth.login')}</button>
                        </p>
                    </>
                )}
            </div>

            <p className="text-muted text-xs mt-6 italic tracking-wider">{t('app.motto')}</p>
        </div>
    )
}
