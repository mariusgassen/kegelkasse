import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {Fingerprint, KeyRound, Pencil, Plus, Trash2} from 'lucide-react'
import {api, HttpError} from '@/api/client'
import {useI18n, useT} from '@/i18n'
import {formatShortDate} from '@/lib/datetime'
import {useUiDesign} from '@/lib/design'
import {createPasskeyCredential, isPasskeyCancelledError, isPasskeySupported} from '@/lib/webauthn'
import {showToast} from '@/components/ui/Toast'
import {toastError} from '@/utils/error'
import {CardActionMenu} from '@/components/ui/ActionSheet.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {Caption} from '@/components/ui/Caption.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {InlineError} from '@/components/ui/InlineError.tsx'
import {LedgerHeading} from '@/components/ui/LedgerRow.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import type {UserPasskey} from '@/types'

type PendingReauthAction =
    | { kind: 'add' }
    | { kind: 'rename'; passkey: UserPasskey; name: string }
    | { kind: 'delete'; passkey: UserPasskey }

function isReauthRequired(err: unknown): boolean {
    return err instanceof HttpError && err.status === 403 && err.message === 'reauth_required'
}

function isWrongPassword(err: unknown): boolean {
    return err instanceof HttpError && err.status === 403 && err.message === 'invalid_password'
}

/** Passkeys (FaceID / TouchID / device PIN) management inside the profile. */
export function PasskeySettings() {
    const t = useT()
    const {locale} = useI18n()
    const isNew = useUiDesign() === 'new'
    const qc = useQueryClient()
    const supported = isPasskeySupported()

    const {data: passkeys = [], isLoading, isError} = useQuery({
        queryKey: ['passkeys'],
        queryFn: () => api.listPasskeys(),
        staleTime: 30_000,
    })

    const [adding, setAdding] = useState(false)
    const [renaming, setRenaming] = useState<UserPasskey | null>(null)
    const [renameValue, setRenameValue] = useState('')
    const [savingRename, setSavingRename] = useState(false)
    const [deleting, setDeleting] = useState<UserPasskey | null>(null)
    const [busyDelete, setBusyDelete] = useState(false)

    const [reauthAction, setReauthAction] = useState<PendingReauthAction | null>(null)
    const [reauthPw, setReauthPw] = useState('')
    const [reauthError, setReauthError] = useState('')
    const [busyReauth, setBusyReauth] = useState(false)

    async function runAdd(currentPassword?: string) {
        setAdding(true)
        try {
            const {challenge_id, options} = await api.beginPasskeyRegistration(currentPassword)
            const credential = await createPasskeyCredential(options)
            await api.finishPasskeyRegistration(challenge_id, credential, undefined, currentPassword)
            await qc.invalidateQueries({queryKey: ['passkeys']})
            showToast(t('profile.passkeys.added'))
            return true
        } catch (e: unknown) {
            if (isReauthRequired(e)) {
                setReauthPw('')
                setReauthError('')
                setReauthAction({kind: 'add'})
                return false
            }
            if (isWrongPassword(e)) throw e
            if (!isPasskeyCancelledError(e)) toastError(e)
            return false
        } finally {
            setAdding(false)
        }
    }

    async function runRename(pk: UserPasskey, name: string, currentPassword?: string) {
        setSavingRename(true)
        try {
            await api.renamePasskey(pk.id, name, currentPassword)
            await qc.invalidateQueries({queryKey: ['passkeys']})
            setRenaming(null)
            showToast(t('profile.passkeys.renamed'))
            return true
        } catch (err: unknown) {
            if (isReauthRequired(err)) {
                setRenaming(null)
                setReauthPw('')
                setReauthError('')
                setReauthAction({kind: 'rename', passkey: pk, name})
                return false
            }
            if (isWrongPassword(err)) throw err
            toastError(err)
            return false
        } finally {
            setSavingRename(false)
        }
    }

    async function runDelete(pk: UserPasskey, currentPassword?: string) {
        setBusyDelete(true)
        try {
            await api.deletePasskey(pk.id, currentPassword)
            await qc.invalidateQueries({queryKey: ['passkeys']})
            setDeleting(null)
            showToast(t('profile.passkeys.deleted'))
            return true
        } catch (err: unknown) {
            if (isReauthRequired(err)) {
                setDeleting(null)
                setReauthPw('')
                setReauthError('')
                setReauthAction({kind: 'delete', passkey: pk})
                return false
            }
            if (isWrongPassword(err)) throw err
            toastError(err)
            return false
        } finally {
            setBusyDelete(false)
        }
    }

    async function handleRenameSubmit(e: React.FormEvent) {
        e.preventDefault()
        if (!renaming || !renameValue.trim()) return
        await runRename(renaming, renameValue.trim())
    }

    async function handleReauthSubmit(e: React.FormEvent) {
        e.preventDefault()
        if (!reauthAction || !reauthPw) return
        setReauthError('')
        setBusyReauth(true)
        try {
            let ok = false
            if (reauthAction.kind === 'add') {
                ok = await runAdd(reauthPw)
            } else if (reauthAction.kind === 'rename') {
                ok = await runRename(reauthAction.passkey, reauthAction.name, reauthPw)
            } else {
                ok = await runDelete(reauthAction.passkey, reauthPw)
            }
            if (ok) {
                setReauthAction(null)
                setReauthPw('')
            }
        } catch (err: unknown) {
            if (isWrongPassword(err)) {
                setReauthError(t('profile.passkeys.wrongPassword'))
            } else {
                toastError(err)
            }
        } finally {
            setBusyReauth(false)
        }
    }

    const listBody = (
        <>
            <p className="text-xs text-muted">{t('profile.passkeys.hint')}</p>
            {isLoading ? (
                <p className="text-sm text-muted py-1">{t('action.loading')}</p>
            ) : isError ? (
                <p className="text-sm text-danger-fg py-1">{t('error.generic')}</p>
            ) : passkeys.length === 0 ? (
                <p className="text-sm text-muted py-1">{t('profile.passkeys.empty')}</p>
            ) : (
                <div className="flex flex-col">
                    {passkeys.map(pk => {
                        const created = formatShortDate(pk.created_at, locale)
                        const lastUsed = formatShortDate(pk.last_used_at, locale)
                        const metaParts = [
                            lastUsed
                                ? t('profile.passkeys.lastUsed').replace('{date}', lastUsed)
                                : (created ? t('profile.passkeys.created').replace('{date}', created) : ''),
                            pk.backup_state ? t('profile.passkeys.synced') : '',
                        ].filter(Boolean)
                        return (
                            <div key={pk.id} className="flex items-center gap-3 py-2.5 border-b border-line/70 last:border-b-0">
                                <KeyRound size={18} strokeWidth={2} aria-hidden="true" className="text-accent-fg flex-shrink-0"/>
                                <div className="min-w-0 flex-1">
                                    <div className="text-sm font-bold text-ink truncate">{pk.name}</div>
                                    {metaParts.length > 0 && (
                                        <div className="text-xs text-muted truncate">{metaParts.join(' · ')}</div>
                                    )}
                                </div>
                                <CardActionMenu
                                    title={pk.name}
                                    actions={[
                                        {
                                            icon: <Pencil size={16} strokeWidth={2}/>,
                                            label: t('profile.passkeys.renameTitle'),
                                            onClick: () => {
                                                setRenaming(pk)
                                                setRenameValue(pk.name)
                                            },
                                        },
                                        {
                                            icon: <Trash2 size={16} strokeWidth={2}/>,
                                            label: t('action.delete'),
                                            danger: true,
                                            onClick: () => setDeleting(pk),
                                        },
                                    ]}
                                />
                            </div>
                        )
                    })}
                </div>
            )}

            {supported ? (
                <Button type="button" variant="secondary" block disabled={adding} onClick={() => void runAdd()}>
                    <Fingerprint size={16} strokeWidth={2} aria-hidden="true"/>
                    <span>{adding ? t('profile.passkeys.adding') : t('profile.passkeys.add')}</span>
                    <Plus size={14} strokeWidth={2.5} aria-hidden="true" className="opacity-70"/>
                </Button>
            ) : (
                <p className="text-xs text-muted">{t('profile.passkeys.unsupported')}</p>
            )}

            <Sheet open={!!renaming} onClose={() => setRenaming(null)} title={t('profile.passkeys.renameTitle')}>
                <form onSubmit={e => void handleRenameSubmit(e)} className="flex flex-col gap-3">
                    <Field label={t('profile.passkeys.nameLabel')} htmlFor="passkey-rename-input">
                        <input
                            id="passkey-rename-input"
                            className="kce-input"
                            value={renameValue}
                            maxLength={100}
                            onChange={e => setRenameValue(e.target.value)}
                            placeholder={t('profile.passkeys.namePlaceholder')}
                            required
                            autoFocus
                        />
                    </Field>
                    <Button type="submit" variant="primary" block disabled={savingRename || !renameValue.trim()}>
                        {savingRename ? t('action.saving') : t('action.save')}
                    </Button>
                </form>
            </Sheet>

            <ConfirmSheet
                open={!!deleting}
                onClose={() => setDeleting(null)}
                withCancel
                warning
                title={t('profile.passkeys.deleteTitle')}
                message={t('profile.passkeys.deleteConfirm')}
                busy={busyDelete}
                onConfirm={() => { if (deleting) void runDelete(deleting) }}
            />

            <Sheet open={!!reauthAction} onClose={() => setReauthAction(null)} title={t('profile.passkeys.reauthTitle')}>
                <form onSubmit={e => void handleReauthSubmit(e)} className="flex flex-col gap-3">
                    <p className="text-xs text-muted">{t('profile.passkeys.reauthHint')}</p>
                    <Field label={t('profile.currentPassword')} htmlFor="passkey-reauth-pw">
                        <input
                            id="passkey-reauth-pw"
                            className="kce-input"
                            type="password"
                            autoComplete="current-password"
                            value={reauthPw}
                            onChange={e => setReauthPw(e.target.value)}
                            placeholder="••••••••"
                            required
                            autoFocus
                        />
                    </Field>
                    <InlineError text={reauthError}/>
                    <Button type="submit" variant="primary" block disabled={busyReauth || !reauthPw}>
                        {busyReauth ? t('action.loading') : t('action.save')}
                    </Button>
                </form>
            </Sheet>
        </>
    )

    if (isNew) {
        return (
            <section className="flex flex-col gap-2">
                <LedgerHeading title={t('profile.passkeys.title')}/>
                {listBody}
            </section>
        )
    }

    return (
        <div className="kce-card p-4 flex flex-col gap-2.5">
            <Caption>{t('profile.passkeys.title')}</Caption>
            {listBody}
        </div>
    )
}
