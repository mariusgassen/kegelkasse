import {entryValue} from '@/components/capture/captureView.ts'
import {countedEvening} from '@/lib/liveEvening.ts'
import type {Evening, RegularMember} from '@/types.ts'

type GuestStatus = Pick<RegularMember, 'id' | 'is_guest' | 'deactivated_at' | 'joined_at' | 'memberships'>

/** What decides whether the guest cap applies; without it all amounts count in full. */
export interface GuestRules {
    cap: number | null | undefined
    members: GuestStatus[]
}

export interface PlayerTotal {
    name: string
    memberId: number | null
    /** What the player owes for the evening, after the guest cap. */
    amount: number
    /** What was booked, before the guest cap. */
    booked: number
}

/** Whether guest rules applied to a member on that evening (same rule as the backend's `was_guest`). */
function wasGuest(member: GuestStatus, eveningDate: string): boolean {
    const isBefore = (date: string | null | undefined) => !!date && new Date(eveningDate) < new Date(date)
    const day = eveningDate.slice(0, 10)
    // The last spell is what `joined_at` and `deactivated_at` say
    if (member.memberships?.slice(0, -1).some(({from, to}) => (!from || from <= day) && !!to && day < to)) return false
    if (member.is_guest && !isBefore(member.deactivated_at)) return true
    return isBefore(member.joined_at)
}

/** What a past evening cost, in total and per player (most expensive first). */
export function penaltyTotals(evening: Pick<Evening, 'date' | 'players' | 'penalty_log'>, guests?: GuestRules) {
    const memberOf = new Map(evening.players.map(p => [p.id, p.regular_member_id]))
    const totals = new Map<string, PlayerTotal & {present: boolean}>()
    for (const l of countedEvening(evening).penalty_log) {
        const present = l.player_id != null
        const key = present ? `p${l.player_id}` : `n${l.player_name}`
        const total = totals.get(key) ?? {
            name: l.player_name, amount: 0, booked: 0, present,
            memberId: (present ? memberOf.get(l.player_id!) : l.regular_member_id) ?? null,
        }
        total.booked += entryValue(l)
        totals.set(key, total)
    }
    const byPlayer: PlayerTotal[] = [...totals.values()].map(({present, ...p}) => {
        const member = guests?.members.find(m => m.id === p.memberId)
        // Fees for being absent are not capped, as in the running evening's log
        const capped = present && guests?.cap != null && member && wasGuest(member, evening.date)
        return {...p, amount: capped ? Math.min(p.booked, guests.cap!) : p.booked}
    }).sort((a, b) => b.amount - a.amount)
    return {sum: byPlayer.reduce((sum, p) => sum + p.amount, 0), byPlayer}
}

export interface MyPenalty {
    icon: string
    name: string
    count: number
    value: number
}

/**
 * The member's own part of a past evening: penalties by type and what they add up to.
 * Null when they were not there or the account belongs to no member.
 */
export function myEvening(
    evening: Pick<Evening, 'date' | 'players' | 'penalty_log'>, memberId: number | null | undefined, guests?: GuestRules,
) {
    if (memberId == null) return null
    const mine = new Set(evening.players.filter(p => p.regular_member_id === memberId).map(p => p.id))
    if (mine.size === 0) return null
    const log = countedEvening(evening).penalty_log.filter(l => l.player_id != null && mine.has(l.player_id))
    const byType = new Map<string, MyPenalty>()
    for (const l of log) {
        const line = byType.get(l.penalty_type_name) ?? {icon: l.icon, name: l.penalty_type_name, count: 0, value: 0}
        line.count += l.mode === 'count' ? l.amount : 1
        line.value += entryValue(l)
        byType.set(l.penalty_type_name, line)
    }
    const {sum, byPlayer} = penaltyTotals({...evening, penalty_log: log}, guests)
    return {
        lines: [...byType.values()].sort((a, b) => b.value - a.value),
        sum,
        /** What the guest cap takes off, so that the lines add up to the sum. */
        capped: byPlayer.reduce((off, p) => off + p.booked - p.amount, 0),
    }
}

/** A past evening's finished games in the order they were played. */
export function finishedGames(evening: Pick<Evening, 'games'>) {
    return evening.games
        .filter(g => g.status === 'finished')
        .sort((a, b) => (a.started_at ?? '').localeCompare(b.started_at ?? '') || a.sort_order - b.sort_order)
}
