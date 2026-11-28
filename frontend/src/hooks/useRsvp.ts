import {useState} from 'react'
import {api} from '@/api/client.ts'
import {toastError} from '@/utils/error.ts'
import type {RsvpStatus, ScheduledEvening} from '@/types.ts'

/** Answering a scheduled evening; giving the same answer again takes it back. */
export function useRsvp(se: ScheduledEvening, onChanged: () => void) {
    const [busy, setBusy] = useState(false)

    async function setStatus(status: RsvpStatus) {
        setBusy(true)
        try {
            if (se.my_rsvp === status) await api.removeRsvp(se.id)
            else await api.setRsvp(se.id, status)
            onChanged()
        } catch (e) {
            toastError(e)
        } finally {
            setBusy(false)
        }
    }

    return {busy, setStatus}
}
