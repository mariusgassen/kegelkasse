import {useEffect, useState} from 'react'
import {Fingerprint} from 'lucide-react'
import {useT} from '@/i18n'
import {useAppStore} from '@/store/app'
import {isPasskeySupported} from '@/lib/webauthn'
import {
    hasPasswordLoginForPasskeyPrompt,
    isPasskeyPromptDone,
    markPasskeyPromptDone,
    usePasskeysQuery,
} from '@/lib/passkeyOnboarding'
import {usePasskeyRegister} from '@/hooks/usePasskeyRegister'
import {PasskeyReauthSheet} from '@/components/profile/PasskeyReauthSheet'
import {Sheet} from '@/components/ui/Sheet'
import {Button} from '@/components/ui/Button.tsx'

/**
 * One-time post-login prompt encouraging members without a passkey to create one right after
 * signing in with a password (inside the 5-minute recent-auth window, so no second password
 * confirmation is needed). Dismissing ("Later") hides this modal permanently per user while the
 * subtle home card remains until explicitly dismissed or a passkey is created.
 */
export function PasskeyPrompt({blocked = false}: { blocked?: boolean } = {}) {
    const t = useT()
    const userId = useAppStore(s => s.user?.id ?? null)
    const [open, setOpen] = useState(false)

    const supported = isPasskeySupported()
    const shouldCheck = !blocked
        && supported
        && userId != null
        && hasPasswordLoginForPasskeyPrompt()
        && !isPasskeyPromptDone(userId)

    const {data: passkeys, isSuccess, isFetching, isFetchedAfterMount} = usePasskeysQuery(shouldCheck)

    function finish() {
        if (userId != null) markPasskeyPromptDone(userId)
        setOpen(false)
    }

    const {adding, reauthOpen, reauthError, busyReauth, registerPasskey, submitReauth, closeReauth} =
        usePasskeyRegister({
            onSuccess: finish,
            onReauthRequired: () => setOpen(false),
        })

    useEffect(() => {
        if (!shouldCheck || !isSuccess || isFetching || !isFetchedAfterMount || !passkeys || userId == null) return
        if (passkeys.length > 0) {
            markPasskeyPromptDone(userId)
            return
        }
        setOpen(true)
    }, [shouldCheck, isSuccess, isFetching, isFetchedAfterMount, passkeys, userId])

    return (
        <>
            <Sheet open={open} onClose={finish} title={t('passkeyPrompt.title')}>
                <div className="flex items-start gap-3 mb-3">
                    <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                        style={{background: 'color-mix(in srgb, var(--accent) 16%, transparent)'}}>
                        <Fingerprint size={22} strokeWidth={2} className="text-accent-fg" aria-hidden="true"/>
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-sm mb-1.5">{t('passkeyPrompt.body')}</p>
                        <p className="text-xs text-muted">{t('passkeyPrompt.hint')}</p>
                    </div>
                </div>
                <div className="flex flex-col gap-2 mt-4">
                    <Button variant="primary" onClick={() => void registerPasskey()} disabled={adding}>
                        <Fingerprint size={16} strokeWidth={2} aria-hidden="true"/>
                        <span>{adding ? t('profile.passkeys.adding') : t('passkeyPrompt.accept')}</span>
                    </Button>
                    <Button variant="secondary" onClick={finish} disabled={adding}>
                        {t('passkeyPrompt.later')}
                    </Button>
                </div>
            </Sheet>

            <PasskeyReauthSheet
                open={reauthOpen}
                onClose={() => { closeReauth(); finish() }}
                onSubmit={submitReauth}
                error={reauthError}
                busy={busyReauth}
            />
        </>
    )
}
