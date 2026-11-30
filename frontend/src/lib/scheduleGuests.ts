import {useEffect, useState} from 'react'
import type {QueryClient} from '@tanstack/react-query'
import {offlineQueue, SYNC_FLUSHED_EVENT, type QueuedRequest} from '@/offlineQueue.ts'
import {QUEUE_WAIT_MS, withQueueLock} from '@/lib/queueLock.ts'
import type {ScheduledEvening, ScheduledEveningGuest} from '@/types.ts'

interface QueuedGuestBody {
    name?: string
    regular_member_id?: number | null
}

function samePendingGuest(existing: ScheduledEveningGuest, candidate: QueuedGuestBody): boolean {
    if (candidate.regular_member_id != null && existing.regular_member_id === candidate.regular_member_id) {
        return true
    }
    if (existing.id >= 0 || candidate.regular_member_id != null || existing.regular_member_id != null) {
        return false
    }
    return existing.name.trim().toLowerCase() === (candidate.name ?? '').trim().toLowerCase()
}

/** Adds an offline-created guest (`id < 0`) to the cached `['schedule']` list without duplicating. */
export function appendPendingScheduleGuest(
    qc: QueryClient,
    scheduleId: number,
    guest: ScheduledEveningGuest,
): void {
    qc.setQueryData<ScheduledEvening[]>(['schedule'], prev => prev?.map(se => {
        if (se.id !== scheduleId) return se
        if (se.guests.some(g => g.id === guest.id || samePendingGuest(g, guest))) return se
        return {...se, guests: [...se.guests, guest]}
    }))
}

/** Cancels a pending (`id < 0`) scheduled guest from both the offline queue and the cached schedule list. */
export async function removePendingScheduleGuest(
    qc: QueryClient,
    scheduleId: number,
    guest: ScheduledEveningGuest,
): Promise<void> {
    const targetPath = `/schedule/${scheduleId}/guests`
    try {
        await withQueueLock(async () => {
            const all = await offlineQueue.getAll()
            const match = all.find(item => {
                if (item.method !== 'POST' || item.path !== targetPath) return false
                if (item.id !== undefined && -item.id === guest.id) return true
                return samePendingGuest(guest, (item.body ?? {}) as QueuedGuestBody)
            })
            if (match?.id !== undefined) {
                await offlineQueue.remove(match.id)
                window.dispatchEvent(new CustomEvent('kegelkasse:queue-changed'))
            }
        }, QUEUE_WAIT_MS)
    } catch {
        // IndexedDB unavailable (e.g. unit tests) — still update the cached list below
    }
    qc.setQueryData<ScheduledEvening[]>(['schedule'], prev => prev?.map(se =>
        se.id === scheduleId ? {...se, guests: se.guests.filter(g => g.id !== guest.id)} : se,
    ))
}

/** Overlays queued `POST /schedule/:id/guests` entries onto server schedules without duplicates. */
export function mergeQueuedScheduleGuests(
    schedules: ScheduledEvening[] | undefined,
    queueItems: QueuedRequest[],
): ScheduledEvening[] | undefined {
    if (!schedules || queueItems.length === 0) return schedules
    const pendingBySchedule = new Map<number, ScheduledEveningGuest[]>()
    for (const item of queueItems) {
        if (item.method !== 'POST') continue
        const match = item.path.match(/^\/schedule\/(\d+)\/guests$/)
        if (!match) continue
        const scheduleId = Number(match[1])
        const body = (item.body ?? {}) as QueuedGuestBody
        const guest: ScheduledEveningGuest = {
            id: -(item.id ?? item.timestamp),
            name: (body.name ?? '').trim(),
            regular_member_id: body.regular_member_id ?? null,
        }
        const list = pendingBySchedule.get(scheduleId) ?? []
        list.push(guest)
        pendingBySchedule.set(scheduleId, list)
    }
    if (pendingBySchedule.size === 0) return schedules

    return schedules.map(se => {
        const additions = pendingBySchedule.get(se.id)
        if (!additions?.length) return se
        const merged = [...se.guests]
        for (const guest of additions) {
            if (!merged.some(existing => samePendingGuest(existing, guest))) {
                merged.push(guest)
            }
        }
        return merged.length === se.guests.length ? se : {...se, guests: merged}
    })
}

/** Reads queued requests for schedule pages, reloading on queue changes and sync completion. */
export function useQueuedScheduleItems(): QueuedRequest[] {
    const [items, setItems] = useState<QueuedRequest[]>([])

    useEffect(() => {
        let cancelled = false
        async function reload() {
            try {
                const all = await offlineQueue.getAll()
                if (!cancelled) setItems(all)
            } catch {
                // IndexedDB unavailable
            }
        }
        reload()
        window.addEventListener('kegelkasse:queue-changed', reload)
        window.addEventListener(SYNC_FLUSHED_EVENT, reload)
        return () => {
            cancelled = true
            window.removeEventListener('kegelkasse:queue-changed', reload)
            window.removeEventListener(SYNC_FLUSHED_EVENT, reload)
        }
    }, [])

    return items
}
