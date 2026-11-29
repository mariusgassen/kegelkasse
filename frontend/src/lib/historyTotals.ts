import {entryValue} from '@/components/capture/captureView.ts'
import type {Evening} from '@/types.ts'

/** What a past evening cost, in total and per player (most expensive first). */
export function penaltyTotals(evening: Pick<Evening, 'penalty_log'>) {
    const byName = new Map<string, number>()
    for (const l of evening.penalty_log) byName.set(l.player_name, (byName.get(l.player_name) ?? 0) + entryValue(l))
    const byPlayer = [...byName].map(([name, amount]) => ({name, amount})).sort((a, b) => b.amount - a.amount)
    return {sum: byPlayer.reduce((sum, p) => sum + p.amount, 0), byPlayer}
}

/** A past evening's finished games in the order they were played. */
export function finishedGames(evening: Pick<Evening, 'games'>) {
    return evening.games
        .filter(g => g.status === 'finished')
        .sort((a, b) => (a.started_at ?? '').localeCompare(b.started_at ?? '') || a.sort_order - b.sort_order)
}
