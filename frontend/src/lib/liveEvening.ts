/**
 * Pure helpers for the live evening cockpit (#65, "Abend-Modus").
 *
 * The Live view is a read-only, always-fresh cockpit over the active evening (the
 * `useActiveEvening` hook already keeps `Evening` live via SSE + polling). These functions
 * derive the scoreboard state and the chronological event ticker so the view stays a thin
 * component and the logic is unit-testable.
 *
 * Note on the ticker: penalties, drink rounds, highlights and throws all carry timestamps
 * (`client_timestamp` / `created_at`), so they interleave chronologically. Only *milestone* throws
 * (Alle Neune) enter the feed — an evening produces hundreds of throws, and the full stream would
 * push everything else out of the capped ticker within a single game. The running throw state stays
 * in the scoreboard header, which answers "what's the score" while the ticker answers "what just
 * happened".
 */
import type {Evening, EveningPlayer, Game, Team} from '../types'
import { gameBandIndex } from './protocolTimeline'
import {buildTurnOrder} from './turnOrder'
import {parseAmount} from '../utils/parse'

/** Euro value of a penalty log entry (count-mode = count × unit_amount, euro-mode = amount). */
export function penaltyEuro(unit_amount: number | null, amount: number): number {
    return unit_amount != null ? amount * unit_amount : amount
}

/** The evening without sums carried over from before: they are owed, but were no penalties of that evening. */
export function countedEvening<T extends Pick<Evening, 'penalty_log'>>(evening: T): T {
    const penalty_log = evening.penalty_log.filter(l => l.correction_kind !== 'opening')
    return penalty_log.length === evening.penalty_log.length ? evening : {...evening, penalty_log}
}

/** Whether the evening already has a non-deleted opener (König) game. */
export function hasOpenerGame(evening: Pick<Evening, 'games'> | null | undefined): boolean {
    return (evening?.games ?? []).some(g => g.is_opener && !g.is_deleted)
}

/**
 * Manual-penalties game: the amounts are typed per team in a team game (each member pays it, as with
 * any team penalty) and per player otherwise. Returns the `t:<id>` / `p:<id>` key of every field.
 */
export function manualPenaltyRefs(
    game: Pick<Game, 'winner_type'>, players: Pick<EveningPlayer, 'id'>[], teams: Pick<Team, 'id'>[],
): string[] {
    return game.winner_type === 'team' ? teams.map(t => `t:${t.id}`) : players.map(p => `p:${p.id}`)
}

/**
 * The amounts already booked for a manual-penalties game, keyed like `manualPenaltyRefs`. A finished
 * game was already settled, so a field without a booked penalty starts at 0.
 */
export function bookedManualPenalties(
    game: Pick<Game, 'id' | 'winner_type' | 'status'>,
    evening: Pick<Evening, 'players' | 'teams' | 'penalty_log'>,
): Record<string, string> {
    const teamOf = new Map(evening.players.map(p => [p.id, p.team_id]))
    const out: Record<string, string> = game.status === 'finished'
        ? Object.fromEntries(manualPenaltyRefs(game, evening.players, evening.teams).map(ref => [ref, '0']))
        : {}
    for (const l of evening.penalty_log ?? []) {
        if (l.game_id !== game.id || l.player_id == null) continue
        const teamId = l.team_id ?? teamOf.get(l.player_id) ?? null
        const ref = game.winner_type === 'team' ? (teamId != null ? `t:${teamId}` : null) : `p:${l.player_id}`
        if (ref) out[ref] = String(l.amount)
    }
    return out
}

/** Whether every field has an amount typed in (0 counts), so a game is never finished with fields nobody filled in. */
export function manualPenaltiesComplete(refs: string[], inputs: Record<string, string>): boolean {
    return refs.every(ref => (inputs[ref] ?? '').trim() !== '')
}

/** The `player_penalties` payload for finishing a manual-penalties game; zero amounts are left out. */
export function manualPenaltyPayload(inputs: Record<string, string>): Record<string, number> {
    const out: Record<string, number> = {}
    for (const [ref, v] of Object.entries(inputs)) {
        const amount = parseAmount(v)
        if (amount > 0) out[ref] = amount
    }
    return out
}

/**
 * The winner the scores point to: the single best of the scores typed so far (lowest when
 * `lowerWins`), or `null` while nothing is typed or the best is shared — then a person decides.
 */
export function scoreLeader(scores: Record<string, string>, refs: string[], lowerWins: boolean): string | null {
    const typed = refs
        .filter(ref => (scores[ref] ?? '').trim() !== '')
        .map(ref => ({ref, score: parseAmount(scores[ref])}))
    if (typed.length === 0) return null
    const best = lowerWins ? Math.min(...typed.map(s => s.score)) : Math.max(...typed.map(s => s.score))
    const leaders = typed.filter(s => s.score === best)
    return leaders.length === 1 ? leaders[0].ref : null
}

/** Whether finishing `game` with `winnerRef` crowns (or re-crowns) the evening's king. */
export function shouldCelebrateKing(
    evening: Pick<Evening, 'players' | 'games'> | null | undefined,
    game: Pick<Game, 'id' | 'is_opener'>,
    winnerRef: string,
): boolean {
    if (!evening || !game.is_opener || !winnerRef.startsWith('p:')) return false
    const ts = (g: Game) => {
        const ms = g.finished_at ? Date.parse(g.finished_at) : NaN
        return Number.isFinite(ms) ? ms : Number.MAX_SAFE_INTEGER
    }
    const firstFinishedOpener = evening.games
        .filter(g => g.is_opener && g.status === 'finished' && !g.is_deleted)
        .sort((a, b) => ts(a) - ts(b) || a.id - b.id)[0]
    const kingAlreadyCrowned = evening.players.some(p => p.is_king)
        && !!firstFinishedOpener && firstFinishedOpener.id !== game.id
    return !kingAlreadyCrowned
}

export interface LiveThrow {
    pins: number
    cumulative: number | null
    playerName: string | null
}

export interface LiveGameState {
    /** The currently running game, or null when none is running. */
    game: Game | null
    activePlayer: EveningPlayer | null
    nextPlayer: EveningPlayer | null
    lastThrow: LiveThrow | null
}

function displayName(p: EveningPlayer): string {
    return p.nickname || p.name
}

/**
 * Derive the live scoreboard state from the evening: the running game, whose turn it is
 * (`active_player_id`), the next player in throw order, and the most recent throw.
 *
 * Next-player order reuses the shared `buildTurnOrder`. In block mode the block is the active
 * player's team, so the block index is taken from that team's position; in alternating mode the
 * index is unused.
 */
export function currentGameState(evening: Evening | null): LiveGameState {
    const empty: LiveGameState = {game: null, activePlayer: null, nextPlayer: null, lastThrow: null}
    if (!evening) return empty

    const game = evening.games.find(g => g.status === 'running') ?? null
    if (!game) return empty

    const byId = new Map(evening.players.map(p => [p.id, p]))
    const activePlayer = game.active_player_id != null ? byId.get(game.active_player_id) ?? null : null

    let nextPlayer: EveningPlayer | null = null
    if (activePlayer) {
        const mode = game.turn_mode ?? 'alternating'
        const blockIdx = activePlayer.team_id != null
            ? Math.max(0, evening.teams.findIndex(t => t.id === activePlayer.team_id))
            : 0
        const order = buildTurnOrder(evening.players, evening.teams, mode, blockIdx)
        const idx = order.findIndex(p => p.id === activePlayer.id)
        if (idx >= 0 && order.length > 1) nextPlayer = order[(idx + 1) % order.length]
    }

    let lastThrow: LiveThrow | null = null
    if (game.throws.length > 0) {
        const t = game.throws.reduce((a, b) => (b.throw_num >= a.throw_num ? b : a))
        const thrower = t.player_id != null ? byId.get(t.player_id) : undefined
        lastThrow = {pins: t.pins, cumulative: t.cumulative, playerName: thrower ? displayName(thrower) : null}
    }

    return {game, activePlayer, nextPlayer, lastThrow}
}

export type LiveEventKind = 'penalty' | 'drink' | 'highlight' | 'throw' | 'game_started' | 'game_finished'

/** Pin count that makes a throw a milestone worth its own ticker entry ("Alle Neune"). */
export const ALL_NINE = 9

export interface LiveEvent {
    kind: LiveEventKind
    /** Stable, unique key (`kind-id`). */
    key: string
    /** Sort timestamp (ms). */
    ts: number
    icon: string
    title: string
    subtitle: string | null
    /** Euro amount for penalties; null otherwise. */
    amount: number | null
    /** Game colour-band index when the event falls within / belongs to a game. */
    band?: number | null
}

export interface EventFeedOptions {
    /** Maximum number of entries. Default 30. */
    limit?: number
    /**
     * Include milestone throws (Alle Neune). Off by default so the caller has to opt in with the
     * club's throw-tracking setting (#78) — a club that records no throws never sees the kind.
     */
    throws?: boolean
    /**
     * Translator for the drink-round fallback label (used when the round has no `variety`).
     * Optional so the function stays callable without an i18n context (e.g. plain unit tests);
     * omitting it falls back to the German label, matching the feed's pre-i18n behavior.
     */
    t?: (key: 'drinks.beer' | 'drinks.shots') => string
}

/**
 * Build the chronological event ticker (newest first) from penalties, drink rounds, highlights,
 * game start/finish markers, and — when `throws` is set — milestone throws. Capped at `limit`.
 * Player/participant names use the Kegelname convention.
 */
export function buildEventFeed(evening: Evening | null, opts: EventFeedOptions = {}): LiveEvent[] {
    const {limit = 30, throws = false, t} = opts
    if (!evening) return []
    const byId = new Map(evening.players.map(p => [p.id, p]))
    const events: LiveEvent[] = []

    for (const p of evening.penalty_log) {
        const isAbsence = p.player_id === null && p.penalty_type_name === 'Abwesenheit'
        events.push({
            kind: 'penalty',
            key: `penalty-${p.id}`,
            ts: p.client_timestamp,
            icon: p.icon || '⚖️',
            title: p.player_name,
            subtitle: p.penalty_type_name,
            amount: penaltyEuro(p.unit_amount, p.amount),
            band: isAbsence ? null : gameBandIndex(evening.games, p.client_timestamp, p.game_id),
        })
    }

    for (const d of evening.drink_rounds) {
        const names = d.participant_ids
            .map(id => byId.get(id))
            .filter((p): p is EveningPlayer => !!p)
            .map(displayName)
        events.push({
            kind: 'drink',
            key: `drink-${d.id}`,
            ts: d.client_timestamp,
            icon: d.drink_type === 'shots' ? '🥃' : '🍺',
            title: d.variety || (t
                ? (d.drink_type === 'shots' ? t('drinks.shots') : t('drinks.beer'))
                : (d.drink_type === 'shots' ? 'Schnaps' : 'Bier')),
            subtitle: names.length > 0 ? names.join(', ') : null,
            amount: null,
            band: gameBandIndex(evening.games, d.client_timestamp, null),
        })
    }

    for (const h of evening.highlights) {
        const ts = h.created_at ? Date.parse(h.created_at) : NaN
        events.push({
            kind: 'highlight',
            key: `highlight-${h.id}`,
            ts: Number.isNaN(ts) ? 0 : ts,
            icon: '✨',
            title: h.text || (h.media_url ? '📷' : '✨'),
            subtitle: null,
            amount: null,
            band: Number.isNaN(ts) ? null : gameBandIndex(evening.games, ts, null),
        })
    }

    for (const g of evening.games) {
        if (g.started_at) {
            const startTs = Date.parse(g.started_at)
            if (!Number.isNaN(startTs)) {
                events.push({
                    kind: 'game_started',
                    key: `gs-${g.id}`,
                    ts: startTs,
                    icon: '▶',
                    title: g.name,
                    subtitle: null,
                    amount: null,
                    band: gameBandIndex(evening.games, startTs, g.id),
                })
            }
        }
        if (g.finished_at) {
            const finishTs = Date.parse(g.finished_at)
            if (!Number.isNaN(finishTs)) {
                events.push({
                    kind: 'game_finished',
                    key: `gf-${g.id}`,
                    ts: finishTs,
                    icon: '🏁',
                    title: g.name,
                    subtitle: g.winner_name || null,
                    amount: null,
                    band: gameBandIndex(evening.games, finishTs, g.id),
                })
            }
        }
    }

    if (throws) {
        for (const g of evening.games) {
            for (const th of g.throws) {
                if (th.pins < ALL_NINE) continue
                // No parseable timestamp (legacy row, offline-queued throw) — a made-up position in
                // a chronological feed is worse than leaving it out; the scoreboard still shows it.
                const ts = th.created_at ? Date.parse(th.created_at) : NaN
                if (Number.isNaN(ts)) continue
                const thrower = th.player_id != null ? byId.get(th.player_id) : undefined
                events.push({
                    kind: 'throw',
                    key: `throw-${th.id}`,
                    ts,
                    icon: '🎳',
                    title: thrower ? displayName(thrower) : g.name,
                    subtitle: null,
                    amount: null,
                    band: gameBandIndex(evening.games, ts, g.id),
                })
            }
        }
    }

    return events.sort((a, b) => b.ts - a.ts).slice(0, limit)
}

export interface EveningTotals {
    penaltyEuro: number
    beerRounds: number
    shotRounds: number
    gamesFinished: number
    gamesTotal: number
}

/** Headline totals for the live stat row. Penalty total is uncapped (a live tally, not a bill). */
export function eveningTotals(evening: Evening | null): EveningTotals {
    if (!evening) return {penaltyEuro: 0, beerRounds: 0, shotRounds: 0, gamesFinished: 0, gamesTotal: 0}
    return {
        penaltyEuro: countedEvening(evening).penalty_log.reduce((sum, p) => sum + penaltyEuro(p.unit_amount, p.amount), 0),
        beerRounds: evening.drink_rounds.filter(d => d.drink_type === 'beer').length,
        shotRounds: evening.drink_rounds.filter(d => d.drink_type === 'shots').length,
        gamesFinished: evening.games.filter(g => g.status === 'finished').length,
        gamesTotal: evening.games.length,
    }
}

export interface RankingRow {
    player: EveningPlayer
    euro: number
}

/**
 * Tonight's penalty ranking for the live tab: every present player with their uncapped euro total,
 * highest first, name as tie-break. Absence entries (`player_id === null`) are left out — they belong
 * to members who aren't at the table.
 */
export function penaltyRanking(evening: Evening | null): RankingRow[] {
    if (!evening) return []
    const sums = new Map<number, number>()
    for (const p of evening.penalty_log) {
        if (p.player_id == null) continue
        sums.set(p.player_id, (sums.get(p.player_id) ?? 0) + penaltyEuro(p.unit_amount, p.amount))
    }
    return evening.players
        .map(player => ({player, euro: sums.get(player.id) ?? 0}))
        .sort((a, b) => b.euro - a.euro || displayName(a.player).localeCompare(displayName(b.player)))
}

export interface CurvePoint {
    ts: number
    euro: number
}

/**
 * The evening's penalty total over time — a running sum in timestamp order, starting at 0 just
 * before the first penalty so the line rises from the baseline. Empty without penalties.
 */
export function penaltyCurve(evening: Evening | null): CurvePoint[] {
    if (!evening || evening.penalty_log.length === 0) return []
    const sorted = [...evening.penalty_log].sort((a, b) => a.client_timestamp - b.client_timestamp)
    const points: CurvePoint[] = [{ts: sorted[0].client_timestamp, euro: 0}]
    let sum = 0
    for (const p of sorted) {
        sum += penaltyEuro(p.unit_amount, p.amount)
        points.push({ts: p.client_timestamp, euro: Math.round(sum * 100) / 100})
    }
    return points
}

export interface StandingRow {
    key: string
    name: string
    pins: number
}

/**
 * Pins so far in the running game, per player — or per team for a team game with teams set up.
 * A player's score is their latest cumulative value, falling back to the sum of their pins (the same
 * rule the tablet overview uses). Highest first; empty when nothing has been thrown yet.
 */
export function gameStandings(evening: Evening | null, game: Game | null): StandingRow[] {
    if (!evening || !game || game.throws.length === 0) return []
    const perPlayer = new Map<number, number>()
    const byPlayer = new Map<number, typeof game.throws>()
    for (const th of game.throws) {
        if (th.player_id == null) continue
        const list = byPlayer.get(th.player_id) ?? []
        list.push(th)
        byPlayer.set(th.player_id, list)
    }
    for (const [pid, list] of byPlayer) {
        const sorted = [...list].sort((a, b) => a.throw_num - b.throw_num)
        const last = sorted[sorted.length - 1]
        perPlayer.set(pid, last.cumulative ?? sorted.reduce((s, th) => s + th.pins, 0))
    }
    let rows: StandingRow[]
    if (game.winner_type === 'team' && evening.teams.length > 0) {
        rows = evening.teams.map(team => ({
            key: `t:${team.id}`,
            name: team.name,
            pins: evening.players
                .filter(p => p.team_id === team.id)
                .reduce((s, p) => s + (perPlayer.get(p.id) ?? 0), 0),
        }))
    } else {
        rows = evening.players
            .filter(p => perPlayer.has(p.id))
            .map(p => ({key: `p:${p.id}`, name: displayName(p), pins: perPlayer.get(p.id)!}))
    }
    return rows.sort((a, b) => b.pins - a.pins || a.name.localeCompare(b.name))
}

/**
 * Penalties booked after `since` while no game runs — the sign that starting the game was forgotten.
 * Penalties from before the last finished game ended belong to that game or its gap and are not
 * counted, nor are absence penalties (no player or team), which are recalculated after every game. Returns the first and the latest booking time (ms), or `null` when there are none or a
 * game is running.
 */
export function penaltiesWithoutGame(
    evening: Pick<Evening, 'games' | 'penalty_log'> | null | undefined, since: number,
): {first: number; latest: number} | null {
    if (!evening) return null
    const games = evening.games.filter(g => !g.is_deleted)
    if (games.some(g => g.status === 'running')) return null
    const lastEnd = Math.max(0, ...games
        .filter(g => g.status === 'finished' && g.finished_at)
        .map(g => new Date(g.finished_at!).getTime()))
    const from = Math.max(since, lastEnd)
    const times = evening.penalty_log
        .filter(l => l.game_id == null && (l.player_id != null || l.team_id != null) && l.client_timestamp > from)
        .map(l => l.client_timestamp)
    return times.length ? {first: Math.min(...times), latest: Math.max(...times)} : null
}

/** First game with status `'open'`, ordered by `sort_order`, or `null`. */
export function nextOpenGame(evening: Evening | null): Game | null {
    if (!evening || evening.is_closed) return null
    return (
        [...evening.games]
            .filter(g => g.status === 'open')
            .sort((a, b) => a.sort_order - b.sort_order)[0] ?? null
    )
}

/**
 * Whether a queued open game can be started immediately without opening the setup tab first
 * (mirrors `GamesPage.tsx`: no other game running, at least one team, and every player assigned).
 */
export function canStartGameInEvening(evening: Evening | null): boolean {
    if (!evening || evening.is_closed) return false
    if (evening.games.some(g => g.status === 'running')) return false
    if (evening.teams.length === 0) return false
    if (evening.players.some(p => p.team_id === null)) return false
    return true
}

