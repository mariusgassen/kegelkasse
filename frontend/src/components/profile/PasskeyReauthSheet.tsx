import {useState} from 'react'
import {useT} from '@/i18n'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {InlineError} from '@/components/ui/InlineError.tsx'
import {Sheet} from '@/components/ui/Sheet'

interface PasskeyReauthSheetProps {
    open: boolean
    onClose: () => void
    onSubmit: (currentPassword: string) => Promise<void>
    error: string
    busy: boolean
}

/** Shared password confirmation sheet for passkey changes when recent auth expired. */
export function PasskeyReauthSheet({open, onClose, onSubmit, error, busy}: PasskeyReauthSheetProps) {
    const t = useT()
    const [password, setPassword] = useState('')
    const [prevOpen, setPrevOpen] = useState(open)
    if (open !== prevOpen) {
        setPrevOpen(open)
        if (!open) setPassword('')
    }

    function handleSubmit(e: React.FormEvent) {
        e.preventDefault()
        if (!password) return
        void onSubmit(password)
    }

    return (
        <Sheet open={open} onClose={onClose} title={t('profile.passkeys.reauthTitle')}>
            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
                <p className="text-xs text-muted">{t('profile.passkeys.reauthHint')}</p>
                <Field label={t('profile.currentPassword')} htmlFor="passkey-reauth-pw">
                    <input
                        id="passkey-reauth-pw"
                        className="kce-input"
                        type="password"
                        autoComplete="current-password"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        placeholder="••••••••"
                        required
                        autoFocus
                    />
                </Field>
                <InlineError text={error}/>
                <Button type="submit" variant="primary" block disabled={busy || !password}>
                    {busy ? t('action.loading') : t('action.save')}
                </Button>
            </form>
        </Sheet>
    )
}
