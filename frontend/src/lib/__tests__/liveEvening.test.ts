import {describe, it, expect} from 'vitest'
import {
    penaltyEuro,
    currentGameState,
    buildEventFeed,
    eveningTotals,
    penaltyRanking,
    penaltyCurve,
    gameStandings,
    nextOpenGame,
    canStartGameInEvening,
    hasOpenerGame,
    shouldCelebrateKing,
    manualPenaltiesComplete,
    manualPenaltyPayload,
    manualPenaltyRefs,
    bookedManualPenalties,
    penaltiesWithoutGame,
    scoreLeader,
} from '../liveEvening'
import type {Evening, EveningPlayer, Game, PenaltyLogEntry, DrinkRound, GameThrowLog} from '../../types'

function player(id: number, name: string, team_id: number | null = null): EveningPlayer {
    return {id, name, nickname: null, regular_member_id: null, team_id, is_king: false}
}

function throwLog(throw_num: number, pins: number, player_id: number | null,
                  cumulative: number | null = null, created_at: string | null = null): GameThrowLog {
    return {id: throw_num, throw_num, pins, cumulative, pin_states: [], player_id, created_at}
}

function game(overrides: Partial<Game> = {}): Game {
    return {
        id: 1, name: 'Spiel', template_id: null, is_opener: false, winner_type: 'individual',
        turn_mode: 'alternating', winner_ref: null, winner_name: null, scores: {}, loser_penalty: 0,
        per_point_penalty: 0, note: null, sort_order: 0, status: 'running', started_at: null,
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

function drink(id: number, overrides: Partial<DrinkRound> = {}): DrinkRound {
    return {id, drink_type: 'beer', variety: null, participant_ids: [], client_timestamp: 2000, ...overrides}
}

function evening(overrides: Partial<Evening> = {}): Evening {
    return {
        id: 1, date: '2026-07-23', venue: null, note: null, is_closed: false, ended_at: null,
        season_closed: false, players: [], teams: [], penalty_log: [], games: [], drink_rounds: [],
        highlights: [], ...overrides,
    }
}

describe('penaltyEuro', () => {
    it('returns amount for euro mode (no unit)', () => {
        expect(penaltyEuro(null, 2.5)).toBe(2.5)
    })
    it('multiplies count × unit for count mode', () => {
        expect(penaltyEuro(0.5, 3)).toBe(1.5)
    })
})

describe('currentGameState', () => {
    it('returns empties when there is no evening', () => {
        expect(currentGameState(null)).toEqual({game: null, activePlayer: null, nextPlayer: null, lastThrow: null})
    })

    it('returns empties when no game is running', () => {
        const ev = evening({games: [game({status: 'finished'})]})
        expect(currentGameState(ev).game).toBeNull()
    })

    it('picks the running game and its active player', () => {
        const ev = evening({
            players: [player(1, 'A'), player(2, 'B')],
            games: [game({status: 'running', active_player_id: 1})],
        })
        const st = currentGameState(ev)
        expect(st.game?.id).toBe(1)
        expect(st.activePlayer?.id).toBe(1)
    })

    it('computes the next player in alternating order (no teams)', () => {
        const ev = evening({
            players: [player(1, 'A'), player(2, 'B'), player(3, 'C')],
            games: [game({active_player_id: 2})],
        })
        expect(currentGameState(ev).nextPlayer?.id).toBe(3)
    })

    it('wraps the next player around to the first', () => {
        const ev = evening({
            players: [player(1, 'A'), player(2, 'B')],
            games: [game({active_player_id: 2})],
        })
        expect(currentGameState(ev).nextPlayer?.id).toBe(1)
    })

    it('surfaces the most recent throw with the thrower name', () => {
        const ev = evening({
            players: [player(1, 'A')],
            games: [game({active_player_id: 1, throws: [throwLog(1, 5, 1), throwLog(2, 9, 1, 14)]})],
        })
        const st = currentGameState(ev)
        expect(st.lastThrow).toEqual({pins: 9, cumulative: 14, playerName: 'A'})
    })

    it('has no next player when nobody is active', () => {
        const ev = evening({players: [player(1, 'A')], games: [game({active_player_id: null})]})
        expect(currentGameState(ev).nextPlayer).toBeNull()
    })
})

describe('buildEventFeed', () => {
    it('merges penalties, drinks and highlights newest-first', () => {
        const ev = evening({
            players: [player(1, 'A'), player(2, 'B')],
            penalty_log: [penalty(1, {client_timestamp: 1000})],
            drink_rounds: [drink(1, {client_timestamp: 3000, participant_ids: [1, 2]})],
            highlights: [{id: 1, text: 'Alle Neune!', media_url: null, created_at: '1970-01-01T00:00:02Z'}],
        })
        const feed = buildEventFeed(ev)
        expect(feed.map(e => e.kind)).toEqual(['drink', 'highlight', 'penalty'])
    })

    it('computes the euro amount for a count-mode penalty', () => {
        const ev = evening({penalty_log: [penalty(1, {mode: 'count', amount: 3, unit_amount: 0.5})]})
        expect(buildEventFeed(ev)[0].amount).toBe(1.5)
    })

    it('lists drink participants by name', () => {
        const ev = evening({
            players: [player(1, 'Rudi'), player(2, 'Otto')],
            drink_rounds: [drink(1, {participant_ids: [1, 2]})],
        })
        expect(buildEventFeed(ev)[0].subtitle).toBe('Rudi, Otto')
    })

    it('uses the shot glass icon for shots', () => {
        const ev = evening({drink_rounds: [drink(1, {drink_type: 'shots'})]})
        expect(buildEventFeed(ev)[0].icon).toBe('🥃')
    })

    it('falls back to the German drink label without a translator', () => {
        const ev = evening({drink_rounds: [
            drink(1, {drink_type: 'beer', client_timestamp: 1000}),
            drink(2, {drink_type: 'shots', client_timestamp: 2000}),
        ]})
        const [shots, beer] = buildEventFeed(ev) // newest (2000) first
        expect(shots.title).toBe('Schnaps')
        expect(beer.title).toBe('Bier')
    })

    it('uses the given translator for the drink label when provided', () => {
        const ev = evening({drink_rounds: [
            drink(1, {drink_type: 'beer', client_timestamp: 1000}),
            drink(2, {drink_type: 'shots', client_timestamp: 2000}),
        ]})
        const t = (key: 'drinks.beer' | 'drinks.shots') => (key === 'drinks.beer' ? 'Beer' : 'Shots')
        const [shots, beer] = buildEventFeed(ev, {t})
        expect(shots.title).toBe('Shots')
        expect(beer.title).toBe('Beer')
    })

    it('prefers a custom variety over the translated fallback label', () => {
        const ev = evening({drink_rounds: [drink(1, {drink_type: 'beer', variety: 'Weizen'})]})
        const t = (key: 'drinks.beer' | 'drinks.shots') => (key === 'drinks.beer' ? 'Beer' : 'Shots')
        expect(buildEventFeed(ev, {t})[0].title).toBe('Weizen')
    })

    it('caps the feed at the given limit', () => {
        const ev = evening({penalty_log: [penalty(1), penalty(2), penalty(3)]})
        expect(buildEventFeed(ev, {limit: 2})).toHaveLength(2)
    })

    it('produces stable unique keys across kinds', () => {
        const ev = evening({penalty_log: [penalty(1)], drink_rounds: [drink(1)]})
        const keys = buildEventFeed(ev).map(e => e.key)
        expect(new Set(keys).size).toBe(keys.length)
    })

    it('returns [] for a null evening', () => {
        expect(buildEventFeed(null)).toEqual([])
    })

    it('adds an "Alle Neune" throw when throws are enabled', () => {
        const ev = evening({
            players: [player(1, 'Rudi')],
            games: [game({throws: [throwLog(1, 9, 1, 9, '1970-01-01T00:00:05Z')]})],
        })
        const [e] = buildEventFeed(ev, {throws: true})
        expect(e.kind).toBe('throw')
        expect(e.icon).toBe('🎳')
        expect(e.title).toBe('Rudi')
        expect(e.ts).toBe(5000)
    })

    it('leaves ordinary throws out of the ticker', () => {
        const ev = evening({
            players: [player(1, 'Rudi')],
            games: [game({throws: [throwLog(1, 8, 1, 8, '1970-01-01T00:00:05Z')]})],
        })
        expect(buildEventFeed(ev, {throws: true})).toEqual([])
    })

    it('omits throws entirely when the club records none', () => {
        const ev = evening({
            players: [player(1, 'Rudi')],
            games: [game({throws: [throwLog(1, 9, 1, 9, '1970-01-01T00:00:05Z')]})],
        })
        expect(buildEventFeed(ev)).toEqual([])
        expect(buildEventFeed(ev, {throws: false})).toEqual([])
    })

    it('skips a milestone throw without a parseable timestamp', () => {
        const ev = evening({
            players: [player(1, 'Rudi')],
            games: [game({throws: [throwLog(1, 9, 1, 9, null), throwLog(2, 9, 1, 18, 'nonsense')]})],
        })
        expect(buildEventFeed(ev, {throws: true})).toEqual([])
    })

    it('interleaves throws chronologically with the other kinds', () => {
        const ev = evening({
            players: [player(1, 'Rudi')],
            penalty_log: [penalty(1, {client_timestamp: 1000})],
            drink_rounds: [drink(1, {client_timestamp: 9000})],
            games: [game({throws: [throwLog(1, 9, 1, 9, '1970-01-01T00:00:05Z')]})],
        })
        expect(buildEventFeed(ev, {throws: true}).map(e => e.kind)).toEqual(['drink', 'throw', 'penalty'])
    })

    it('falls back to the game name when the thrower is unknown', () => {
        const ev = evening({
            games: [game({name: 'Eröffnung', throws: [throwLog(1, 9, null, 9, '1970-01-01T00:00:05Z')]})],
        })
        expect(buildEventFeed(ev, {throws: true})[0].title).toBe('Eröffnung')
    })

    it('emits game_started and game_finished events with winner subtitle and band index', () => {
        const ev = evening({
            games: [game({
                id: 7,
                name: 'Eröffnung',
                status: 'finished',
                winner_name: 'Rudi',
                started_at: '1970-01-01T00:00:01Z',
                finished_at: '1970-01-01T00:00:05Z',
            })],
        })
        const feed = buildEventFeed(ev)
        expect(feed).toEqual([
            {
                kind: 'game_finished',
                key: 'gf-7',
                ts: 5000,
                icon: '🏁',
                title: 'Eröffnung',
                subtitle: 'Rudi',
                amount: null,
                band: 0,
            },
            {
                kind: 'game_started',
                key: 'gs-7',
                ts: 1000,
                icon: '▶',
                title: 'Eröffnung',
                subtitle: null,
                amount: null,
                band: 0,
            },
        ])
    })

    it('assigns game band indices to events inside a game window and null to absence penalties', () => {
        const ev = evening({
            players: [player(1, 'Rudi')],
            games: [game({
                id: 10,
                name: 'Spiel 1',
                started_at: '1970-01-01T00:00:01Z',
                finished_at: '1970-01-01T00:00:06Z',
                throws: [throwLog(1, 9, 1, 9, '1970-01-01T00:00:04Z')],
            })],
            penalty_log: [
                penalty(1, {client_timestamp: 2000, game_id: 10}),
                penalty(2, {player_id: null, penalty_type_name: 'Abwesenheit', client_timestamp: 2500, game_id: 10}),
                penalty(3, {client_timestamp: 9000, game_id: null}),
            ],
            drink_rounds: [drink(1, {client_timestamp: 3000})],
            highlights: [{id: 1, text: 'Stark!', media_url: null, created_at: '1970-01-01T00:00:05Z'}],
        })
        const byKey = new Map(buildEventFeed(ev, {throws: true}).map(e => [e.key, e]))
        expect(byKey.get('penalty-1')?.band).toBe(0)
        expect(byKey.get('penalty-2')?.band).toBeNull()
        expect(byKey.get('penalty-3')?.band).toBeNull()
        expect(byKey.get('drink-1')?.band).toBe(0)
        expect(byKey.get('highlight-1')?.band).toBe(0)
        expect(byKey.get('throw-1')?.band).toBe(0)
    })
})

describe('eveningTotals', () => {
    it('sums penalties and counts drink rounds and games', () => {
        const ev = evening({
            penalty_log: [penalty(1, {amount: 2}), penalty(2, {mode: 'count', amount: 2, unit_amount: 1})],
            drink_rounds: [drink(1, {drink_type: 'beer'}), drink(2, {drink_type: 'shots'}), drink(3, {drink_type: 'beer'})],
            games: [game({status: 'finished'}), game({id: 2, status: 'running'})],
        })
        expect(eveningTotals(ev)).toEqual({
            penaltyEuro: 4, beerRounds: 2, shotRounds: 1, gamesFinished: 1, gamesTotal: 2,
        })
    })

    it('returns zeros for a null evening', () => {
        expect(eveningTotals(null)).toEqual({penaltyEuro: 0, beerRounds: 0, shotRounds: 0, gamesFinished: 0, gamesTotal: 0})
    })
})

describe('penaltyRanking', () => {
    it('ranks present players by uncapped euro total, ignoring absence entries', () => {
        const ev = evening({
            players: [player(1, 'Rudi'), player(2, 'Anna'), player(3, 'Bert')],
            penalty_log: [
                penalty(1, {player_id: 1, amount: 1}),
                penalty(2, {player_id: 2, amount: 3, unit_amount: 0.5}),
                penalty(3, {player_id: 2, amount: 1}),
                penalty(4, {player_id: null, amount: 9}),
            ],
        })
        expect(penaltyRanking(ev).map(r => [r.player.name, r.euro])).toEqual([['Anna', 2.5], ['Rudi', 1], ['Bert', 0]])
    })

    it('is empty without an evening', () => {
        expect(penaltyRanking(null)).toEqual([])
    })
})

describe('penaltyCurve', () => {
    it('is a running sum in time order starting at zero', () => {
        const ev = evening({penalty_log: [
            penalty(1, {client_timestamp: 300, amount: 2}),
            penalty(2, {client_timestamp: 100, amount: 1}),
        ]})
        expect(penaltyCurve(ev)).toEqual([{ts: 100, euro: 0}, {ts: 100, euro: 1}, {ts: 300, euro: 3}])
    })

    it('is empty without penalties', () => {
        expect(penaltyCurve(evening())).toEqual([])
    })
})

describe('gameStandings', () => {
    it('uses each player\'s latest cumulative, falling back to summed pins', () => {
        const g = game({throws: [throwLog(1, 5, 1, 5), throwLog(2, 7, 2), throwLog(3, 4, 1, 9), throwLog(4, 2, 2)]})
        const ev = evening({players: [player(1, 'Rudi'), player(2, 'Anna')], games: [g]})
        expect(gameStandings(ev, g)).toEqual([
            {key: 'p:2', name: 'Anna', pins: 9},
            {key: 'p:1', name: 'Rudi', pins: 9},
        ])
    })

    it('sums per team for a team game', () => {
        const g = game({winner_type: 'team', throws: [throwLog(1, 5, 1), throwLog(2, 7, 2), throwLog(3, 3, 3)]})
        const ev = evening({
            players: [player(1, 'Rudi', 10), player(2, 'Anna', 11), player(3, 'Bert', 10)],
            teams: [{id: 10, name: 'Blau'}, {id: 11, name: 'Rot'}],
            games: [g],
        })
        expect(gameStandings(ev, g)).toEqual([
            {key: 't:10', name: 'Blau', pins: 8},
            {key: 't:11', name: 'Rot', pins: 7},
        ])
    })

    it('is empty before the first throw', () => {
        const g = game()
        expect(gameStandings(evening({games: [g]}), g)).toEqual([])
    })
})

describe('nextOpenGame', () => {
    it('picks the first open game by sort_order', () => {
        const ev = evening({
            games: [
                game({id: 1, name: 'Done', status: 'finished', sort_order: 0}),
                game({id: 3, name: 'Second', status: 'open', sort_order: 3}),
                game({id: 4, name: 'First', status: 'open', sort_order: 2}),
            ],
        })
        expect(nextOpenGame(ev)?.id).toBe(4)
    })

    it('returns null when evening is null, closed, or has no open games', () => {
        expect(nextOpenGame(null)).toBeNull()
        expect(nextOpenGame(evening({is_closed: true, games: [game({status: 'open'})]}))).toBeNull()
        expect(nextOpenGame(evening({games: [game({status: 'running'})]}))).toBeNull()
    })
})

describe('canStartGameInEvening', () => {
    it('requires open evening, no running game, teams present, and all players assigned', () => {
        const ok = evening({
            teams: [{id: 10, name: 'Blau'}],
            players: [player(1, 'Rudi', 10)],
            games: [game({status: 'open'})],
        })
        expect(canStartGameInEvening(ok)).toBe(true)

        expect(canStartGameInEvening(null)).toBe(false)
        expect(canStartGameInEvening({...ok, is_closed: true})).toBe(false)
        expect(canStartGameInEvening({...ok, games: [game({status: 'running'})]})).toBe(false)
        expect(canStartGameInEvening({...ok, teams: []})).toBe(false)
        expect(canStartGameInEvening({...ok, players: [player(1, 'Rudi', null)]})).toBe(false)
    })
})

describe('hasOpenerGame & shouldCelebrateKing', () => {
    it('detects non-deleted opener games', () => {
        expect(hasOpenerGame(null)).toBe(false)
        expect(hasOpenerGame(evening({games: [game({id: 1, is_opener: true, is_deleted: true})]}))).toBe(false)
        expect(hasOpenerGame(evening({games: [game({id: 2, is_opener: true})]}))).toBe(true)
    })

    it('celebrates only the first finished opener game unless re-finishing that same game', () => {
        const g1 = game({id: 1, is_opener: true, status: 'finished', finished_at: '2026-07-23T20:00:00Z'})
        const g2 = game({id: 2, is_opener: true, status: 'finished', finished_at: '2026-07-23T21:00:00Z'})
        const king = {...player(1, 'Rudi'), is_king: true}

        // First opener finishing: celebrate
        expect(shouldCelebrateKing(evening({players: [player(1, 'Rudi')], games: [g1]}), g1, 'p:1')).toBe(true)
        // Re-finishing the first opener (even if a second opener finished later): celebrate
        expect(shouldCelebrateKing(evening({players: [king], games: [g1, g2]}), g1, 'p:1')).toBe(true)
        // Second opener finishing after a king was already crowned: do not celebrate
        expect(shouldCelebrateKing(evening({players: [king], games: [g1, g2]}), g2, 'p:2')).toBe(false)
        // Team winner never crowns a king
        expect(shouldCelebrateKing(evening({players: [player(1, 'Rudi')], games: [g2]}), g2, 't:1')).toBe(false)
    })
})


describe('manual penalties', () => {
    it('has one field per team in team games and one per player otherwise', () => {
        const players = [{id: 1}, {id: 2}]
        const teams = [{id: 7}]
        expect(manualPenaltyRefs({winner_type: 'team'}, players, teams)).toEqual(['t:7'])
        expect(manualPenaltyRefs({winner_type: 'individual'}, players, teams)).toEqual(['p:1', 'p:2'])
    })

    it('is complete only when every field has an amount, 0 included', () => {
        const refs = ['p:1', 'p:2']
        expect(manualPenaltiesComplete(refs, {})).toBe(false)
        expect(manualPenaltiesComplete(refs, {'p:1': '2,5', 'p:2': ' '})).toBe(false)
        expect(manualPenaltiesComplete(refs, {'p:1': '2,5', 'p:2': '0'})).toBe(true)
        expect(manualPenaltiesComplete([], {})).toBe(true)
    })

    it('builds the payload with comma decimals and without zero amounts', () => {
        expect(manualPenaltyPayload({'p:1': '2,5', 'p:2': '0', 't:3': '1', 'p:4': ''})).toEqual({'p:1': 2.5, 't:3': 1})
    })

    it('prefills the booked amounts, per team in team games and 0 for the rest of a finished game', () => {
        const pl = (id: number, team_id: number | null) => ({...player(id, `P${id}`, team_id)})
        const log = (player_id: number, amount: number, team_id: number | null = null, game_id = 5) =>
            ({player_id, amount, team_id, game_id}) as PenaltyLogEntry
        const ev = {
            players: [pl(1, 7), pl(2, 8), pl(3, 8)],
            teams: [{id: 7, name: 'A'}, {id: 8, name: 'B'}],
            penalty_log: [log(2, 1.5, 8), log(3, 1.5, 8), log(1, 9, null, 6)],
        }
        expect(bookedManualPenalties({id: 5, winner_type: 'team', status: 'finished'}, ev)).toEqual({'t:7': '0', 't:8': '1.5'})
        expect(bookedManualPenalties({id: 5, winner_type: 'individual', status: 'finished'}, ev))
            .toEqual({'p:1': '0', 'p:2': '1.5', 'p:3': '1.5'})
        expect(bookedManualPenalties({id: 5, winner_type: 'individual', status: 'running'}, ev))
            .toEqual({'p:2': '1.5', 'p:3': '1.5'})
    })
})

describe('penaltiesWithoutGame', () => {
    const pen = (client_timestamp: number, game_id: number | null = null, player_id: number | null = 1) =>
        ({client_timestamp, game_id, player_id, team_id: null}) as PenaltyLogEntry
    const g = (status: Game['status'], finished_at: string | null = null) => ({status, finished_at, is_deleted: false}) as Game

    it('finds penalties booked after `since` while no game runs', () => {
        const ev = {games: [g('open')], penalty_log: [pen(500), pen(1500), pen(2500), pen(3000, 7)]}
        expect(penaltiesWithoutGame(ev, 1000)).toEqual({first: 1500, latest: 2500})
    })

    it('is null while a game runs or nothing new was booked', () => {
        expect(penaltiesWithoutGame({games: [g('running')], penalty_log: [pen(1500)]}, 1000)).toBeNull()
        expect(penaltiesWithoutGame({games: [], penalty_log: [pen(500)]}, 1000)).toBeNull()
        expect(penaltiesWithoutGame(null, 0)).toBeNull()
    })

    it('ignores absence penalties, which have no player or team', () => {
        expect(penaltiesWithoutGame({games: [g('open')], penalty_log: [pen(1500, null, null)]}, 1000)).toBeNull()
    })

    it('ignores penalties from before the last finished game ended', () => {
        const end = new Date('2026-01-10T21:00:00Z').getTime()
        const ev = {games: [g('finished', '2026-01-10T21:00:00Z')], penalty_log: [pen(end - 1000), pen(end + 1000)]}
        expect(penaltiesWithoutGame(ev, 0)).toEqual({first: end + 1000, latest: end + 1000})
    })
})

describe('scoreLeader', () => {
    const refs = ['p:1', 'p:2', 'p:3']
    it('picks the single best score typed so far, highest or lowest', () => {
        expect(scoreLeader({'p:1': '12', 'p:2': '30', 'p:3': ''}, refs, false)).toBe('p:2')
        expect(scoreLeader({'p:1': '12', 'p:2': '30'}, refs, true)).toBe('p:1')
        expect(scoreLeader({'p:1': '2,5', 'p:2': '2.4'}, refs, false)).toBe('p:1')
    })

    it('leaves the choice to a person on a tie or without scores', () => {
        expect(scoreLeader({'p:1': '30', 'p:2': '30'}, refs, false)).toBeNull()
        expect(scoreLeader({}, refs, false)).toBeNull()
        expect(scoreLeader({'p:9': '50'}, refs, false)).toBeNull()
    })
})
