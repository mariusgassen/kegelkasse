import {useState} from 'react'
import {api} from '@/api/client'
import {useAppStore} from '@/store/app'
import {useT} from '@/i18n'
import {toastError} from '@/utils/error'
import {Button} from '@/components/ui/Button.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'

/** Signing out, and deleting the account after a second question. */
export function AccountActions() {
    const t = useT()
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

    return (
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
}
