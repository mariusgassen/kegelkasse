import {describe, expect, it} from 'vitest'
import {finishedGames, penaltyTotals} from '../historyTotals'

const penalty = (player_name: string, amount: number, mode = 'euro', unit_amount: number | null = null) =>
    ({player_name, amount, mode, unit_amount}) as any

describe('penaltyTotals', () => {
    it('adds up per player, most expensive first, and counts quantities by their unit price', () => {
        const totals = penaltyTotals({penalty_log: [
            penalty('Klaus', 1), penalty('Hans', 2), penalty('Hans', 3, 'count', 0.5), penalty('Klaus', 4, 'count', null),
        ]})
        expect(totals.byPlayer).toEqual([{name: 'Hans', amount: 3.5}, {name: 'Klaus', amount: 1}])
        expect(totals.sum).toBe(4.5)
    })

    it('is empty for an evening without penalties', () => {
        expect(penaltyTotals({penalty_log: []})).toEqual({sum: 0, byPlayer: []})
    })
})

describe('finishedGames', () => {
    it('keeps finished games in the order they were played', () => {
        const games = finishedGames({games: [
            {id: 1, status: 'finished', started_at: '2026-01-01T21:00', sort_order: 1},
            {id: 2, status: 'running', started_at: '2026-01-01T19:00', sort_order: 2},
            {id: 3, status: 'finished', started_at: '2026-01-01T20:00', sort_order: 3},
        ] as any})
        expect(games.map(g => g.id)).toEqual([3, 1])
    })
})
