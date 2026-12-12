import {useEffect, useRef, useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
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
    const qc = useQueryClient()
    const {user, setUser} = useAppStore()
    const [name, setName] = useState(user?.name || '')
    const [username, setUsername] = useState(user?.username || '')
    const [email, setEmail] = useState(() => (user?.email ?? ''))
    const [currentPw, setCurrentPw] = useState('')
    const [newPw, setNewPw] = useState('')
    const [saving, setSaving] = useState(false)
    const syncedRef = useRef({
        id: user?.id,
        name: user?.name || '',
        username: user?.username || '',
        email: (user?.email ?? ''),
    })

    // Sync when another user signs in or server-side account details change while untouched
    useEffect(() => {
        const next = {
            id: user?.id,
            name: user?.name || '',
            username: user?.username || '',
            email: (user?.email ?? ''),
        }
        const prev = syncedRef.current
        syncedRef.current = next
        if (next.id !== prev.id) {
            setName(next.name)
            setUsername(next.username)
            setEmail(next.email)
            setCurrentPw('')
            setNewPw('')
            return
        }
        if (next.name !== prev.name && name === prev.name) setName(next.name)
        if (next.username !== prev.username && username === prev.username) setUsername(next.username)
        if (next.email !== prev.email && email === prev.email) setEmail(next.email)
    }, [user, name, username, email])

    const noEmail = !user?.email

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
                if (payload.new_password) {
                    await qc.invalidateQueries({queryKey: ['auth-sessions']})
                }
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
        saving, save, noEmail,
    }
}

export type AccountForm = ReturnType<typeof useAccountForm>
