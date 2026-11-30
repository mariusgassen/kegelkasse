import {describe, it, expect, beforeEach, vi} from 'vitest'
import 'fake-indexeddb/auto'
import {QueryClient} from '@tanstack/react-query'
import {offlineQueue} from '@/offlineQueue'
import {
    appendPendingScheduleGuest,
    mergeQueuedScheduleGuests,
    removePendingScheduleGuest,
} from '../scheduleGuests'
import type {ScheduledEvening} from '@/types'

const BASE_SCHEDULE: ScheduledEvening = {
    id: 5,
    scheduled_at: '2026-12-01T20:00:00',
    venue: 'Heim',
    note: null,
    evening_id: null,
    guest_requests_enabled: true,
    attending_count: 3,
    absent_count: 0,
    guests: [{id: 10, name: 'Stammgast', regular_member_id: 20}],
    my_rsvp: null,
    created_at: null,
}

beforeEach(async () => {
    await offlineQueue.clear()
})

describe('appendPendingScheduleGuest', () => {
    it('appends an offline guest to the schedule cache and prevents duplicates', () => {
        const qc = new QueryClient()
        qc.setQueryData(['schedule'], [BASE_SCHEDULE])
        appendPendingScheduleGuest(qc, 5, {id: -100, name: 'Neu', regular_member_id: null})
        appendPendingScheduleGuest(qc, 5, {id: -101, name: 'neu', regular_member_id: null})

        const updated = qc.getQueryData<ScheduledEvening[]>(['schedule'])!
        expect(updated[0].guests).toEqual([
            {id: 10, name: 'Stammgast', regular_member_id: 20},
            {id: -100, name: 'Neu', regular_member_id: null},
        ])
    })

    it('skips a known guest that is already on the schedule', () => {
        const qc = new QueryClient()
        qc.setQueryData(['schedule'], [BASE_SCHEDULE])
        appendPendingScheduleGuest(qc, 5, {id: -100, name: 'Stammgast', regular_member_id: 20})
        expect(qc.getQueryData<ScheduledEvening[]>(['schedule'])![0].guests).toHaveLength(1)
    })
})

describe('mergeQueuedScheduleGuests', () => {
    it('overlays queued guests without duplicating optimistic or synced entries', async () => {
        await offlineQueue.enqueue('POST', '/schedule/5/guests', {name: 'OfflineGast', regular_member_id: null})
        await offlineQueue.enqueue('POST', '/schedule/5/guests', {name: 'Stammgast', regular_member_id: 20})
        const items = await offlineQueue.getAll()

        const merged = mergeQueuedScheduleGuests([BASE_SCHEDULE], items)!
        expect(merged[0].guests).toHaveLength(2)
        expect(merged[0].guests[1]).toMatchObject({name: 'OfflineGast', regular_member_id: null})
        expect(merged[0].guests[1].id).toBeLessThan(0)

        // When optimistic guest with same name is already in cache, merge does not duplicate
        const withOptimistic = [{
            ...BASE_SCHEDULE,
            guests: [...BASE_SCHEDULE.guests, {id: -999, name: 'OfflineGast', regular_member_id: null}],
        }]
        const mergedAgain = mergeQueuedScheduleGuests(withOptimistic, items)!
        expect(mergedAgain[0].guests).toHaveLength(2)
    })
})

describe('removePendingScheduleGuest', () => {
    it('removes the queued request and updates the schedule cache', async () => {
        await offlineQueue.enqueue('POST', '/schedule/5/guests', {name: 'OfflineGast', regular_member_id: null})
        const item = (await offlineQueue.getAll())[0]
        const qc = new QueryClient()
        const guest = {id: -(item.id!), name: 'OfflineGast', regular_member_id: null}
        qc.setQueryData(['schedule'], [{...BASE_SCHEDULE, guests: [...BASE_SCHEDULE.guests, guest]}])
        const spy = vi.spyOn(window, 'dispatchEvent')

        await removePendingScheduleGuest(qc, 5, guest)

        expect(await offlineQueue.getAll()).toEqual([])
        expect(qc.getQueryData<ScheduledEvening[]>(['schedule'])![0].guests).toEqual(BASE_SCHEDULE.guests)
        expect(spy).toHaveBeenCalled()
        spy.mockRestore()
    })
})
