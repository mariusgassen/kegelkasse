import {useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {api} from '@/api/client'
import {useT} from '@/i18n'
import {createPasskeyCredential, isPasskeyCancelledError} from '@/lib/webauthn'
import {isPasskeyReauthRequired, isPasskeyWrongPassword} from '@/lib/passkeyOnboarding'
import {showToast} from '@/components/ui/Toast'
import {toastError} from '@/utils/error'

interface UsePasskeyRegisterOptions {
    onSuccess?: () => void
    onReauthRequired?: () => void
}

/**
 * Shared registration flow for creating a passkey from Settings, Login onboarding, or Home nudge.
 * Handles backend 403 `reauth_required`, password validation errors, and user-cancelled WebAuthn.
 */
export function usePasskeyRegister(options: UsePasskeyRegisterOptions = {}) {
    const t = useT()
    const qc = useQueryClient()
    const [adding, setAdding] = useState(false)
    const [reauthOpen, setReauthOpen] = useState(false)
    const [reauthError, setReauthError] = useState('')
    const [busyReauth, setBusyReauth] = useState(false)

    async function runRegister(currentPassword?: string): Promise<boolean> {
        setAdding(true)
        try {
            const {challenge_id, options: webauthnOptions} = await api.beginPasskeyRegistration(currentPassword)
            const credential = await createPasskeyCredential(webauthnOptions)
            await api.finishPasskeyRegistration(challenge_id, credential, undefined, currentPassword)
            await qc.invalidateQueries({queryKey: ['passkeys']})
            showToast(t('profile.passkeys.added'))
            options.onSuccess?.()
            return true
        } catch (err: unknown) {
            if (isPasskeyReauthRequired(err)) {
                setReauthError('')
                setReauthOpen(true)
                options.onReauthRequired?.()
                return false
            }
            if (isPasskeyWrongPassword(err)) throw err
            if (!isPasskeyCancelledError(err)) toastError(err)
            return false
        } finally {
            setAdding(false)
        }
    }

    async function submitReauth(currentPassword: string): Promise<void> {
        setReauthError('')
        setBusyReauth(true)
        try {
            const ok = await runRegister(currentPassword)
            if (ok) setReauthOpen(false)
        } catch (err: unknown) {
            if (isPasskeyWrongPassword(err)) {
                setReauthError(t('profile.passkeys.wrongPassword'))
            } else {
                toastError(err)
            }
        } finally {
            setBusyReauth(false)
        }
    }

    function closeReauth() {
        setReauthOpen(false)
        setReauthError('')
    }

    return {
        adding,
        reauthOpen,
        reauthError,
        busyReauth,
        registerPasskey: () => runRegister(),
        submitReauth,
        closeReauth,
    }
}
