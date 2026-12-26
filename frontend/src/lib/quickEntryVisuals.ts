/** Pure derivations for the evening's live view. Kept free of React so they can be tested on their own. */
import type {PenaltyLogEntry} from '@/types.ts'

/**
 * How many times each penalty type was booked tonight, keyed by penalty name.
 *
 * Counts what a player actually received: one per log entry, or its `amount` for count-mode entries
 * (a "×3" entry is three). Absence entries (`player_id === null`) and automatic loser penalties
 * (`game_id !== null`) are left out — they aren't what someone tapped at the table.
 */
export function penaltyTypeCounts(log: PenaltyLogEntry[]): Map<string, number> {
    const counts = new Map<string, number>()
    for (const l of log) {
        if (l.player_id == null || l.game_id != null) continue
        const n = l.mode === 'count' ? Math.max(1, Math.round(l.amount)) : 1
        counts.set(l.penalty_type_name, (counts.get(l.penalty_type_name) ?? 0) + n)
    }
    return counts
}
