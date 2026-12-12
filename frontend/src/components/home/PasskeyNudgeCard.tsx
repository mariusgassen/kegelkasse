import {useState} from 'react'
import {Fingerprint, X} from 'lucide-react'
import {useT} from '@/i18n'
import {useAppStore} from '@/store/app'
import {isPasskeySupported} from '@/lib/webauthn'
import {
    isPasskeyCardDismissed,
    markPasskeyCardDismissed,
    markPasskeyPromptDone,
    usePasskeysQuery,
} from '@/lib/passkeyOnboarding'
import {usePasskeyRegister} from '@/hooks/usePasskeyRegister'
import {PasskeyReauthSheet} from '@/components/profile/PasskeyReauthSheet'
import {Button} from '@/components/ui/Button.tsx'

interface PasskeyNudgeCardProps {
    variant?: 'classic' | 'new'
}

/**
 * Dismissible start-page card inviting members without any passkey to set one up.
 * Hidden automatically when WebAuthn is unsupported, a passkey exists, or dismissed by the user.
 */
export function PasskeyNudgeCard({variant = 'classic'}: PasskeyNudgeCardProps) {
    const t = useT()
    const userId = useAppStore(s => s.user?.id ?? null)
    const [dismissedForUser, setDismissedForUser] = useState<number | null>(null)
    const supported = isPasskeySupported()
    const dismissed = userId == null
        || dismissedForUser === userId
        || isPasskeyCardDismissed(userId)

    const {data: passkeys, isSuccess} = usePasskeysQuery(supported && !dismissed)
    const {adding, reauthOpen, reauthError, busyReauth, registerPasskey, submitReauth, closeReauth} =
        usePasskeyRegister({
            onSuccess: () => {
                if (userId != null) markPasskeyPromptDone(userId)
            },
        })

    function handleDismiss() {
        if (userId == null) return
        markPasskeyCardDismissed(userId)
        setDismissedForUser(userId)
    }

    const visible = supported && !dismissed && isSuccess && passkeys?.length === 0

    return (
        <>
            {visible && (
                <div
                    data-testid="passkey-nudge-card"
                    className={variant === 'new'
                        ? 'border-b border-line/70 py-3 flex items-center gap-3'
                        : 'kce-card p-3 flex items-center gap-3'}
                    style={variant === 'classic' ? {
                        background: 'color-mix(in srgb, var(--accent) 10%, var(--surface))',
                        borderColor: 'color-mix(in srgb, var(--accent) 35%, transparent)',
                    } : undefined}>
                    <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
                        style={{background: 'color-mix(in srgb, var(--accent) 16%, transparent)'}}>
                        <Fingerprint size={20} strokeWidth={2} className="text-accent-fg" aria-hidden="true"/>
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-ink">{t('passkeyPrompt.cardTitle')}</div>
                        <div className="text-xs text-muted">{t('passkeyPrompt.cardBody')}</div>
                    </div>
                    <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        className="flex-shrink-0"
                        disabled={adding}
                        onClick={() => void registerPasskey()}>
                        {adding ? t('action.loading') : t('passkeyPrompt.cardAction')}
                    </Button>
                    <button
                        type="button"
                        onClick={handleDismiss}
                        aria-label={t('passkeyPrompt.dismissCard')}
                        className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-muted hover:text-ink active:opacity-60 flex-shrink-0">
                        <X size={16} strokeWidth={2.2} aria-hidden="true"/>
                    </button>
                </div>
            )}

            <PasskeyReauthSheet
                open={reauthOpen}
                onClose={closeReauth}
                onSubmit={submitReauth}
                error={reauthError}
                busy={busyReauth}
            />
        </>
    )
}
