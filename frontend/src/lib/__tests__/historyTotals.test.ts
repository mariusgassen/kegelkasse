import {describe, expect, it} from 'vitest'
import {finishedGames, myEvening, penaltyTotals} from '../historyTotals'

const PLAYERS = [
    {id: 11, name: 'Hans', regular_member_id: 1},
    {id: 12, name: 'Klaus', regular_member_id: 2},
    {id: 13, name: 'Gerd', regular_member_id: null},
]
const penalty = (player_id: number | null, amount: number, extra: Record<string, unknown> = {}) => ({
    player_id, amount, mode: 'euro', unit_amount: null, icon: '🔔', penalty_type_name: 'Klingel', regular_member_id: null,
    player_name: PLAYERS.find(p => p.id === player_id)?.name ?? 'Rita', ...extra,
})
const count = (n: number, unit_amount: number | null) => ({mode: 'count', amount: n, unit_amount})
const evening = (...penalty_log: unknown[]) => ({date: '2026-03-10T19:00:00', players: PLAYERS, penalty_log}) as any
const member = (id: number, extra: Record<string, unknown> = {}) =>
    ({id, is_guest: false, deactivated_at: null, joined_at: null, ...extra})

describe('penaltyTotals', () => {
    it('adds up per player, most expensive first, and counts quantities by their unit price', () => {
        const totals = penaltyTotals(evening(
            penalty(12, 1), penalty(11, 2), penalty(11, 0, count(3, 0.5)), penalty(12, 0, count(4, null)),
        ))
        expect(totals.byPlayer.map(p => [p.name, p.memberId, p.amount])).toEqual([['Hans', 1, 3.5], ['Klaus', 2, 1]])
        expect(totals.sum).toBe(4.5)
    })

    it('leaves out what was carried over from before the year', () => {
        const log = evening(penalty(11, 2), penalty(11, 90, {correction_kind: 'opening'}), penalty(11, 5, {correction_kind: 'paper'}))
        expect(penaltyTotals(log).sum).toBe(7)
        expect(myEvening(log, 1)?.sum).toBe(7)
    })

    it('is empty for an evening without penalties', () => {
        expect(penaltyTotals(evening())).toEqual({sum: 0, byPlayer: []})
    })

    it('caps guests but neither members nor absence fees', () => {
        const totals = penaltyTotals(
            evening(penalty(11, 9), penalty(12, 9), penalty(null, 9, {regular_member_id: 3})),
            {cap: 5, members: [member(1, {is_guest: true}), member(2), member(3, {is_guest: true})]},
        )
        expect(Object.fromEntries(totals.byPlayer.map(p => [p.name, p.amount]))).toEqual({Hans: 5, Klaus: 9, Rita: 9})
        expect(totals.sum).toBe(23)
    })

    it.each([
        ['guest who joined later', {joined_at: '2026-04-01T00:00:00'}, 5],
        ['guest who had joined before', {joined_at: '2026-01-01T00:00:00'}, 9],
        ['member who left later', {is_guest: true, deactivated_at: '2026-04-01T00:00:00'}, 9],
        ['member who had left before', {is_guest: true, deactivated_at: '2026-01-01T00:00:00'}, 5],
    ])('goes by the status on that evening: %s', (_label, status, expected) => {
        expect(penaltyTotals(evening(penalty(11, 9)), {cap: 5, members: [member(1, status)]}).sum).toBe(expected)
    })
})

describe('myEvening', () => {
    it('groups my penalties by type and matches my line in the list', () => {
        const e = evening(
            penalty(11, 1), penalty(12, 7), penalty(11, 1),
            penalty(11, 0, {...count(3, 1), penalty_type_name: 'Pudel', icon: '🐩'}),
        )
        const mine = myEvening(e, 1)!
        expect(mine.lines).toEqual([
            {icon: '🐩', name: 'Pudel', count: 3, value: 3}, {icon: '🔔', name: 'Klingel', count: 2, value: 2},
        ])
        expect(mine.sum).toBe(penaltyTotals(e).byPlayer.find(p => p.memberId === 1)!.amount)
        expect(mine.capped).toBe(0)
    })

    it('says what the guest cap takes off', () => {
        const mine = myEvening(evening(penalty(11, 9)), 1, {cap: 5, members: [member(1, {is_guest: true})]})
        expect(mine).toMatchObject({sum: 5, capped: 4})
    })

    it('is there without penalties, but not for the absent or an account without a member', () => {
        expect(myEvening(evening(), 1)).toEqual({lines: [], sum: 0, capped: 0})
        expect(myEvening(evening(penalty(null, 5, {regular_member_id: 3})), 3)).toBeNull()
        // Gerd has no member either; that must not count as a match
        expect(myEvening(evening(penalty(13, 5)), null)).toBeNull()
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
