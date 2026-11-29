import {useState} from 'react'
import {api} from '@/api/client'
import {useAppStore} from '@/store/app'
import {useT} from '@/i18n'
import {toastError} from '@/utils/error'
import {useUiDesign} from '@/lib/design'
import {Button} from '@/components/ui/Button.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'

/** Signing out, and deleting the account after a second question. */
export function AccountActions() {
    const t = useT()
    const isNew = useUiDesign() === 'new'
    const setUser = useAppStore().setUser
    const [confirmDelete, setConfirmDelete] = useState(false)
    const [deleting, setDeleting] = useState(false)

    async function logout() {
        await api.logout()
        setUser(null)
    }

    async function deleteAccount() {
        setDeleting(true)
        try {
            await api.deleteAccount()
            await logout()
        } catch (e) {
            toastError(e)
        } finally {
            setDeleting(false)
        }
    }

    if (isNew) return (
        <div className="mt-6 flex flex-col gap-2">
            <Button type="button" variant="secondary" block onClick={logout}>{t('auth.logout')}</Button>
            <button type="button" className="w-full text-sm text-muted" onClick={() => setConfirmDelete(true)}>
                {t('profile.deleteAccount')}
            </button>
            <ConfirmSheet open={confirmDelete} onClose={() => setConfirmDelete(false)} withCancel warning
                          title={t('profile.deleteAccount')} message={t('profile.deleteConfirm')}
                          busy={deleting} onConfirm={deleteAccount}/>
        </div>
    )

    return (
        <>
            <button
                type="button"
                className="w-full py-2.5 text-sm font-bold text-muted bg-surface-2 border border-line rounded-lg transition-all active:scale-95"
                onClick={logout}>
                {t('auth.logout')}
            </button>

            {/* Account delete */}
            {!confirmDelete ? (
                <button type="button" className="text-sm text-muted/50 text-center py-1 w-full"
                        onClick={() => setConfirmDelete(true)}>
                    {t('profile.deleteAccount')}
                </button>
            ) : (
                <div className="kce-card p-3 flex flex-col gap-2">
                    <p className="text-xs text-center text-muted">{t('profile.deleteConfirm')}</p>
                    <div className="flex gap-2">
                        <Button variant="secondary" size="sm" className="flex-1"
                                onClick={() => setConfirmDelete(false)}>{t('action.cancel')}
                        </Button>
                        <Button variant="secondary" size="sm" className="flex-1 text-danger-fg/70" disabled={deleting}
                                onClick={deleteAccount}>{t('action.confirmDelete')}
                        </Button>
                    </div>
                </div>
            )}
        </>
    )
}
