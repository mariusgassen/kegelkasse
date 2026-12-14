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
    const [birthDate, setBirthDate] = useState(() => (user?.birth_date ? user.birth_date.slice(0, 10) : ''))
    const [birthdayOptOut, setBirthdayOptOut] = useState(() => Boolean(user?.birthday_opt_out))
    const [currentPw, setCurrentPw] = useState('')
    const [newPw, setNewPw] = useState('')
    const [saving, setSaving] = useState(false)
    const syncedRef = useRef({
        id: user?.id,
        name: user?.name || '',
        username: user?.username || '',
        email: (user?.email ?? ''),
        birthDate: (user?.birth_date ? user.birth_date.slice(0, 10) : ''),
        birthdayOptOut: Boolean(user?.birthday_opt_out),
    })

    // Sync when another user signs in or server-side account details change while untouched
    useEffect(() => {
        const next = {
            id: user?.id,
            name: user?.name || '',
            username: user?.username || '',
            email: (user?.email ?? ''),
            birthDate: (user?.birth_date ? user.birth_date.slice(0, 10) : ''),
            birthdayOptOut: Boolean(user?.birthday_opt_out),
        }
        const prev = syncedRef.current
        syncedRef.current = next
        if (next.id !== prev.id) {
            setName(next.name)
            setUsername(next.username)
            setEmail(next.email)
            setBirthDate(next.birthDate)
            setBirthdayOptOut(next.birthdayOptOut)
            setCurrentPw('')
            setNewPw('')
            return
        }
        if (next.name !== prev.name && name === prev.name) setName(next.name)
        if (next.username !== prev.username && username === prev.username) setUsername(next.username)
        if (next.email !== prev.email && email === prev.email) setEmail(next.email)
        if (next.birthDate !== prev.birthDate && birthDate === prev.birthDate) setBirthDate(next.birthDate)
        if (next.birthdayOptOut !== prev.birthdayOptOut && birthdayOptOut === prev.birthdayOptOut) {
            setBirthdayOptOut(next.birthdayOptOut)
        }
    }, [user, name, username, email, birthDate, birthdayOptOut])

    const noEmail = !user?.email
    const hasMember = user?.regular_member_id != null

    async function save() {
        setSaving(true)
        try {
            const payload: {
                name?: string
                username?: string
                email?: string
                current_password?: string
                new_password?: string
                birth_date?: string
                birthday_opt_out?: boolean
            } = {}
            if (name.trim() !== user?.name) payload.name = name.trim()
            if (username.trim() !== (user?.username ?? '')) payload.username = username.trim()
            if (email.trim()) payload.email = email.trim()
            if (hasMember && birthDate !== (user?.birth_date?.slice(0, 10) ?? '')) payload.birth_date = birthDate
            if (hasMember && birthdayOptOut !== Boolean(user?.birthday_opt_out)) payload.birthday_opt_out = birthdayOptOut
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
                if ('birth_date' in payload || 'birthday_opt_out' in payload) {
                    void qc.invalidateQueries({queryKey: ['club-celebrations']})
                    void qc.invalidateQueries({queryKey: ['schedule']})
                    void qc.invalidateQueries({queryKey: ['regular-members']})
                    void qc.invalidateQueries({queryKey: ['evening']})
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
        name, setName, username, setUsername, email, setEmail,
        birthDate, setBirthDate, birthdayOptOut, setBirthdayOptOut, hasMember,
        currentPw, setCurrentPw, newPw, setNewPw,
        saving, save, noEmail,
    }
}

export type AccountForm = ReturnType<typeof useAccountForm>
