import {describe, it, expect} from 'vitest'
import {
    buildPenaltyTimeline, gameBandColor, gameBandIndex, gamesWithPenalties, hasManualPenalties, protocolSections,
} from '../protocolTimeline'
import type {Evening, Game, PenaltyLogEntry} from '../../types'

function game(id: number, overrides: Partial<Game> = {}): Game {
    return {
        id, name: `Spiel ${id}`, template_id: null, is_opener: false, winner_type: 'individual',
        turn_mode: 'alternating', winner_ref: null, winner_name: null, scores: {}, loser_penalty: 0,
        per_point_penalty: 0, note: null, sort_order: 0, status: 'finished', started_at: null,
        finished_at: null, client_timestamp: 0, active_player_id: null, throws: [], ...overrides,
    }
}

function penalty(id: number, overrides: Partial<PenaltyLogEntry> = {}): PenaltyLogEntry {
    return {
        id, player_id: 1, team_id: null, player_name: 'Rudi', penalty_type_name: 'Pudel', icon: '🎳',
        amount: 1, mode: 'euro', unit_amount: null, regular_member_id: null, game_id: null,
        client_timestamp: 1000, ...overrides,
    }
}

function evening(overrides: Partial<Evening> = {}): Evening {
    return {
        id: 1, date: '2026-07-23', venue: null, note: null, is_closed: true, ended_at: null,
        season_closed: false, players: [], teams: [], penalty_log: [], games: [], drink_rounds: [],
        highlights: [], ...overrides,
    }
}

describe('buildPenaltyTimeline', () => {
    it('returns penalty entries newest-first', () => {
        const ev = evening({penalty_log: [
            penalty(1, {client_timestamp: 1000}),
            penalty(2, {client_timestamp: 2000}),
        ]})
        const timeline = buildPenaltyTimeline(ev)
        expect(timeline.map(e => e.kind === 'penalty' ? e.entry.id : null)).toEqual([2, 1])
    })

    it('adds game start/finish dividers sorted into the timeline', () => {
        const ev = evening({
            penalty_log: [penalty(1, {client_timestamp: 1500})],
            games: [game(1, {
                started_at: '1970-01-01T00:00:01Z',
                finished_at: '1970-01-01T00:00:02Z',
            })],
        })
        const timeline = buildPenaltyTimeline(ev)
        expect(timeline.map(e => e.kind)).toEqual(['game_finished', 'penalty', 'game_started'])
    })

    it('resolves the game name on a penalty tied to a game', () => {
        const ev = evening({
            penalty_log: [penalty(1, {game_id: 5})],
            games: [game(5, {name: 'Bundeskegeln'})],
        })
        expect(buildPenaltyTimeline(ev)[0]).toMatchObject({gameName: 'Bundeskegeln'})
    })

    it('leaves gameName null for a manual (non-game) entry', () => {
        const ev = evening({penalty_log: [penalty(1, {game_id: null})]})
        expect(buildPenaltyTimeline(ev)[0]).toMatchObject({gameName: null})
    })

    it('filters by player', () => {
        const ev = evening({penalty_log: [
            penalty(1, {player_id: 1, player_name: 'Rudi'}),
            penalty(2, {player_id: 2, player_name: 'Otto'}),
        ]})
        const timeline = buildPenaltyTimeline(ev, {filterPlayerId: 2})
        expect(timeline).toHaveLength(1)
        expect(timeline[0]).toMatchObject({kind: 'penalty', entry: {player_name: 'Otto'}})
    })

    it('drops game dividers when a player filter is active', () => {
        const ev = evening({
            penalty_log: [penalty(1, {player_id: 1})],
            games: [game(1, {started_at: '1970-01-01T00:00:01Z'})],
        })
        const timeline = buildPenaltyTimeline(ev, {filterPlayerId: 1})
        expect(timeline.every(e => e.kind === 'penalty')).toBe(true)
    })

    it('filters by game', () => {
        const ev = evening({penalty_log: [
            penalty(1, {game_id: 1}),
            penalty(2, {game_id: 2}),
        ]})
        const timeline = buildPenaltyTimeline(ev, {filterGameId: 1})
        expect(timeline.map(e => e.kind === 'penalty' ? e.entry.id : null)).toEqual([1])
    })

    it('filters to manual (non-game) entries with gameId -1', () => {
        const ev = evening({penalty_log: [
            penalty(1, {game_id: 1}),
            penalty(2, {game_id: null}),
        ]})
        const timeline = buildPenaltyTimeline(ev, {filterGameId: -1})
        expect(timeline.map(e => e.kind === 'penalty' ? e.entry.id : null)).toEqual([2])
    })
})

describe('gamesWithPenalties', () => {
    it('only returns games that have at least one penalty entry', () => {
        const ev = evening({
            games: [game(1), game(2)],
            penalty_log: [penalty(1, {game_id: 1})],
        })
        expect(gamesWithPenalties(ev).map(g => g.id)).toEqual([1])
    })
})

describe('hasManualPenalties', () => {
    it('is true when any entry has no game_id', () => {
        expect(hasManualPenalties(evening({penalty_log: [penalty(1, {game_id: null})]}))).toBe(true)
    })

    it('is false when every entry belongs to a game', () => {
        expect(hasManualPenalties(evening({penalty_log: [penalty(1, {game_id: 1})]}))).toBe(false)
    })
})

describe('gameBandIndex', () => {
    const iso = (ms: number) => new Date(ms).toISOString()
    const games = [
        game(2, {started_at: iso(5000), finished_at: null}),
        game(1, {started_at: iso(1000), finished_at: iso(3000)}),
        game(3, {started_at: null}),
    ]

    it('numbers games in start order and uses game_id when present', () => {
        expect(gameBandIndex(games, 0, 1)).toBe(0)
        expect(gameBandIndex(games, 0, 2)).toBe(1)
        expect(gameBandIndex(games, 0, 3)).toBeNull()
    })

    it('finds the game running at the timestamp', () => {
        expect(gameBandIndex(games, 2000, null)).toBe(0)
        expect(gameBandIndex(games, 4000, null)).toBeNull()
        expect(gameBandIndex(games, 9000, null)).toBe(1)
    })

    it('cycles through the six team colours', () => {
        expect(gameBandColor(0)).toBe('var(--team-0)')
        expect(gameBandColor(7)).toBe('var(--team-1)')
    })
})

describe('protocolSections', () => {
    const at = (seconds: number) => new Date(seconds * 1000).toISOString()
    const GAMES = [
        game(1, {started_at: at(10), finished_at: at(20)}),
        game(2, {started_at: at(30), status: 'running'}),
    ]
    const shape = (sections: ReturnType<typeof protocolSections>) =>
        sections.map(s => [s.kind, s.game?.id ?? null, s.entries.map(e => e.id)])

    it('heads the entries, newest first, with the game they happened in', () => {
        const log = [
            penalty(1, {client_timestamp: 15_000}),
            penalty(2, {client_timestamp: 20_000, game_id: 1}),
            penalty(3, {client_timestamp: 25_000}),
            penalty(4, {client_timestamp: 40_000}),
        ]
        expect(shape(protocolSections(GAMES, log))).toEqual([
            ['game', 2, [4]],
            ['between', null, [3]],
            ['game', 1, [2, 1]],
        ])
    })

    it('keeps absence penalties apart, also when they fall into a running game', () => {
        const log = [
            penalty(1, {client_timestamp: 35_000}),
            penalty(2, {client_timestamp: 36_000, player_id: null, penalty_type_name: 'Abwesenheit'}),
        ]
        expect(shape(protocolSections(GAMES, log))).toEqual([['absence', null, [2]], ['game', 2, [1]]])
    })

    it('keeps the key of a section while entries arrive and ids change on sync', () => {
        const first = penalty(-1, {client_timestamp: 35_000})
        const before = protocolSections(GAMES, [first])[0].key
        const after = protocolSections(GAMES, [penalty(7, {client_timestamp: 35_000}), penalty(8, {client_timestamp: 37_000})])
        expect(after[0].key).toBe(before)
    })

    it('tells runs of the same kind apart', () => {
        const log = [penalty(1, {client_timestamp: 5_000}), penalty(2, {client_timestamp: 15_000}),
            penalty(3, {client_timestamp: 25_000})]
        const keys = protocolSections(GAMES, log).map(s => s.key)
        expect(new Set(keys).size).toBe(keys.length)
    })

    it('heads started games without entries too, in their place, when asked to', () => {
        const log = [penalty(1, {client_timestamp: 25_000}), penalty(2, {client_timestamp: 5_000})]
        expect(shape(protocolSections(GAMES, log))).toEqual([['between', null, [1, 2]]])
        const apart = [penalty(1, {client_timestamp: 25_000}), penalty(2, {client_timestamp: 5_000, game_id: 9})]
        expect(shape(protocolSections([...GAMES, game(9, {started_at: at(1), finished_at: at(6)})], apart, {emptyGames: true})))
            .toEqual([['game', 2, []], ['between', null, [1]], ['game', 1, []], ['game', 9, [2]]])
    })
})
