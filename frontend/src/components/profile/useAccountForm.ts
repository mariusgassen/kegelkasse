import {useState} from 'react'
import {api} from '@/api/client'
import {useAppStore} from '@/store/app'
import {useT} from '@/i18n'
import {showToast} from '@/components/ui/Toast'
import {toastError} from '@/utils/error'

/**
 * The editable account fields. Called by the profile's shell (sheet or page), so switching between its
 * sections keeps what was typed.
 */
export function useAccountForm(onSaved?: () => void) {
    const t = useT()
    const {user, setUser} = useAppStore()
    const [name, setName] = useState(user?.name || '')
    const [username, setUsername] = useState(user?.username || '')
    const [email, setEmail] = useState(() => {
        const e = user?.email || ''
        return e.endsWith('@kegelkasse.internal') ? '' : e
    })
    const [currentPw, setCurrentPw] = useState('')
    const [newPw, setNewPw] = useState('')
    const [saving, setSaving] = useState(false)
    const isFakeEmail = user?.email?.endsWith('@kegelkasse.internal') ?? false

    async function save() {
        setSaving(true)
        try {
            const payload: Record<string, string> = {}
            if (name.trim() !== user?.name) payload.name = name.trim()
            if (username.trim() !== (user?.username ?? '')) payload.username = username.trim()
            if (email.trim()) payload.email = email.trim()
            if (newPw) {
                payload.new_password = newPw
                if (currentPw) payload.current_password = currentPw
            }
            if (Object.keys(payload).length) {
                const updated = await api.updateProfile(payload)
                setUser(updated)
            }
            setCurrentPw('')
            setNewPw('')
            showToast(t('club.savedOk'))
            onSaved?.()
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    return {
        name, setName, username, setUsername, email, setEmail, currentPw, setCurrentPw, newPw, setNewPw,
        saving, save, isFakeEmail,
    }
}

export type AccountForm = ReturnType<typeof useAccountForm>
