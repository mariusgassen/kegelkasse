import type {QueryClient} from '@tanstack/react-query'
import type {Evening} from '@/types.ts'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/**
 * When a penalty booked after the evening happened, unless told otherwise: in its last minute. An evening
 * entered days later was also ended days later, so an end that far off does not count.
 */
export function lateEntryTime(evening: Pick<Evening, 'date' | 'ended_at'>): number {
    const start = new Date(evening.date).getTime()
    const end = evening.ended_at ? new Date(evening.ended_at).getTime() : NaN
    return Math.abs(end - start) < DAY ? end - MINUTE : start
}

/** Everything that adds up penalties: the evening itself, balances, treasury and statistics. */
const PENALTY_QUERIES = [
    'member-balances', 'guest-balances', 'member-penalties', 'my-balance', 'treasury-debt-timeline',
    'season-balance-preview', 'treasury-audit-preview', 'stats', 'stats-records', 'my-stats', 'my-achievements',
    'my-wrapped', 'club-wrapped', 'correlation-stats', 'evening-correlation', 'audit-log', 'wrapped-prep', 'corrections',
]

export function invalidatePastEvening(qc: QueryClient, eveningId: number) {
    void qc.invalidateQueries({queryKey: ['evening', eveningId]})
    for (const key of PENALTY_QUERIES) void qc.invalidateQueries({queryKey: [key]})
}
