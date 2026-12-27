import type {ClubWrappedStats, EveningListItem, WrappedStats} from '../types'
import type {WrappedTone} from './wrappedPaint'

/** A translated text; `vars` fill its `{…}`. */
export interface WrappedText {
    key: string
    vars?: Record<string, string | number>
}

export type WrappedT = (key: string) => string

export const say = (t: WrappedT, text: WrappedText) =>
    Object.entries(text.vars ?? {}).reduce((s, [name, v]) => s.replace(`{${name}}`, () => String(v)), t(text.key))

/** A line on the slate of the overview. */
export interface WrappedRow {
    label: WrappedText
    value: string | WrappedText
}

/** What a card shows, with the figures its picture is drawn from. */
export type WrappedArt =
    | {kind: 'lane'}
    /** Slate: a tally stroke per penalty, under it single penalties. */
    | {kind: 'board'; count: number; label: WrappedText; rows: WrappedRow[]}
    | {kind: 'crown'}
    /** Betting slip with a box per tip. */
    | {kind: 'slip'; hits: number; tips: number}
    | {kind: 'cup'}
    /** Beer mat: a stroke per beer, a cross per shot. */
    | {kind: 'coaster'; beers: number; shots: number; evenings: number}
    | {kind: 'suitcase'; count: number}
    | {kind: 'ticket'; destination: string}
    /** The nine pins from above, the first `down` of them hit. */
    | {kind: 'pins'; down: number}
    | {kind: 'ladder'; rank: number; of: number}
    | {kind: 'calendar'}
    | {kind: 'badge'}
    | {kind: 'pennant'; crest: string; title: WrappedText}

export interface WrappedCard {
    id: string
    tone: WrappedTone
    art: WrappedArt
    /** Stands for the card where the images to share are picked. */
    emoji: string
    /** i18n key for the card headline. */
    headlineKey: string
    /** Headline on the shared image, where the `headlineKey` addresses the member ("Your …"). */
    shareHeadlineKey?: string
    /** Pre-formatted big value (numbers/€ already formatted). */
    value: string
    sub?: WrappedText
    /** For a value that is one number: lets the deck count up to it. */
    count?: { value: number; format: (v: number) => string }
    /** The card's lines in the overview. */
    rows: WrappedRow[]
}

export interface WrappedOptions {
    throwTracking?: boolean
    /** Off: the cards name no sums of money. */
    amounts?: boolean
}

/** How long a new review stays in the news, so that whoever missed the first evening finds it at the next one. */
const NEWS_DAYS = 31

/**
 * The latest year review that is out, and since when. A year's review comes out with the first
 * closed evening of a later year, so that nobody knows the results before that evening.
 */
export function wrappedRelease(evenings: Pick<EveningListItem, 'date' | 'is_closed'>[]): {year: number; since: string} | null {
    const closed = evenings.filter(e => e.is_closed && e.date).map(e => e.date).sort()
    if (closed.length === 0) return null
    const latest = closed[closed.length - 1].slice(0, 4)
    return {year: Number(latest) - 1, since: closed.find(d => d.startsWith(latest))!}
}

/** The year whose review belongs in the news now, or null. `years` lists the member's reviews. */
export function wrappedNewsYear(years: number[], release: ReturnType<typeof wrappedRelease>, now: Date = new Date()): number | null {
    if (!release || !years.includes(release.year)) return null
    const until = new Date(release.since)
    until.setDate(until.getDate() + NEWS_DAYS)
    return now < until ? release.year : null
}

/** From December on, a year's review can be prepared for the first evening of the next year. */
export function wrappedPrepOpen(year: number, now: Date = new Date()): boolean {
    return now >= new Date(year, 11, 1) && year >= now.getFullYear() - 1
}

/** `value` and `count` of a card, formatted the same way. */
function counted(value: number, format: (v: number) => string) {
    return {value: format(value), count: {value, format}}
}

const whole = (v: number) => Math.round(v).toLocaleString('de-DE')
const times = (v: number) => `${Math.round(v)}×`
const decimal = (v: number) => v.toLocaleString('de-DE')
const outOf = (n: number, m: number): WrappedText => ({key: 'wrapped.of', vars: {n, m}})

/** The first three names, and how many more there are. */
function shortList(names: string[] = []): string {
    const more = names.length - 3
    return names.slice(0, 3).join(', ') + (more > 0 ? ` +${more}` : '')
}

interface PenaltyFigures {
    penalty_total: number
    penalty_count: number
    top_penalty_type: { name: string; count: number } | null
    biggest_penalty?: { amount: number; name: string } | null
}

/** Sum, favourite and dearest penalty share one slate. */
function penaltyCard(s: PenaltyFigures, fe: (v: number) => string, amounts: boolean): WrappedCard {
    const plain: WrappedText = {key: 'wrapped.row.penalties'}
    const label = !amounts ? plain
        : s.penalty_count === 1 ? {key: 'wrapped.row.penaltyOne'} : {key: 'wrapped.row.penaltyCount', vars: {n: whole(s.penalty_count)}}
    const rows: WrappedRow[] = []
    if (s.top_penalty_type) rows.push({
        label: {key: 'wrapped.row.favorite', vars: {name: s.top_penalty_type.name}}, value: times(s.top_penalty_type.count),
    })
    if (s.biggest_penalty) rows.push({
        label: {key: 'wrapped.row.biggest', vars: {name: s.biggest_penalty.name}}, value: amounts ? fe(s.biggest_penalty.amount) : '',
    })
    const big = amounts ? counted(s.penalty_total, fe) : counted(s.penalty_count, whole)
    return {
        id: 'penalties', tone: 'dark', emoji: '💸', headlineKey: amounts ? 'wrapped.card.penalties' : 'wrapped.card.penalties.plain', ...big,
        art: {kind: 'board', count: s.penalty_count, label, rows},
        rows: [{label, value: big.value}, ...rows],
    }
}

function drinksCard(beers: number, shots: number, evenings: number, headline: Pick<WrappedCard, 'headlineKey' | 'shareHeadlineKey'>): WrappedCard {
    return {
        id: 'drinks', tone: 'cloth', emoji: '🍻', ...headline, ...counted(beers || shots, whole),
        art: {kind: 'coaster', beers, shots, evenings},
        rows: [], // the overview shows the beer mat itself
    }
}

function stickerCard(count: number, places?: string[]): WrappedCard {
    const list = shortList(places)
    return {
        id: 'stickers', tone: 'dark', emoji: '📍', headlineKey: 'wrapped.card.stickers', ...counted(count, whole),
        sub: list ? {key: 'wrapped.plain', vars: {text: list}} : undefined,
        art: {kind: 'suitcase', count}, rows: [{label: {key: 'wrapped.card.stickers'}, value: whole(count)}],
    }
}

/**
 * Build the ordered card deck for a member's Kegel-Wrapped year recap.
 *
 * Pure transform of {@link WrappedStats} → cards. Cards with no underlying data
 * are skipped (e.g. no throws → no pins card), so the deck only ever shows
 * meaningful pages. The intro card is always first and the title finale last.
 *
 * i18n keys are returned rather than resolved strings so the function stays
 * pure and unit-testable; the artwork resolves them with {@link say}.
 */
export function buildWrappedCards(s: WrappedStats, fe: (v: number) => string, {throwTracking = true, amounts = true}: WrappedOptions = {}): WrappedCard[] {
    const attended = s.evenings_attended > 0
    const cards: (WrappedCard | false | null | undefined)[] = [
        {
            id: 'intro', tone: 'accent', emoji: '🎳', headlineKey: 'wrapped.card.intro', value: String(s.year), art: {kind: 'lane'},
            sub: attended ? {key: 'wrapped.card.attendance.sub', vars: {n: s.evenings_attended, m: s.total_evenings}} : undefined,
            rows: attended ? [{label: {key: 'wrapped.card.attendance'}, value: outOf(s.evenings_attended, s.total_evenings)}] : [],
        },
        s.penalty_count > 0 && penaltyCard(s, fe, amounts),
        s.king_count > 0 && {
            id: 'king', tone: 'cream', emoji: '👑', headlineKey: 'wrapped.card.king', ...counted(s.king_count, times),
            sub: {key: 'wrapped.card.king.sub'}, art: {kind: 'crown'}, rows: [{label: {key: 'wrapped.card.king'}, value: times(s.king_count)}],
        },
        (s.prediction_hits ?? 0) > 0 && {
            id: 'prediction', tone: 'cloth', emoji: '🔮', headlineKey: 'wrapped.card.prediction',
            ...counted(s.prediction_points ?? 0, v => `+${Math.round(v)}`),
            sub: {key: 'wrapped.card.prediction.sub', vars: {n: s.prediction_hits!, m: s.prediction_tips ?? s.prediction_hits!}},
            art: {kind: 'slip', hits: s.prediction_hits!, tips: s.prediction_tips ?? s.prediction_hits!},
            rows: [{label: {key: 'wrapped.card.prediction'}, value: `+${s.prediction_points ?? 0}`}],
        },
        s.game_wins > 0 && {
            id: 'wins', tone: 'accent', emoji: '🏆', headlineKey: 'wrapped.card.wins', ...counted(s.game_wins, whole),
            sub: {key: 'wrapped.card.wins.sub'}, art: {kind: 'cup'}, rows: [{label: {key: 'wrapped.card.wins'}, value: whole(s.game_wins)}],
        },
        s.total_beers + s.total_shots > 0 && drinksCard(s.total_beers, s.total_shots, s.evenings_attended,
            {headlineKey: 'wrapped.card.drinks', shareHeadlineKey: 'wrapped.share.drinks'}),
        (s.sticker_count ?? 0) > 0 && stickerCard(s.sticker_count!, s.sticker_places),
        s.trip && {
            id: 'trip', tone: 'cream', emoji: '🚌', headlineKey: 'wrapped.card.trip',
            ...(amounts ? counted(s.trip.cost_per_head, fe) : {value: ''}),
            sub: amounts ? {key: 'wrapped.card.trip.sub'} : undefined,
            art: {kind: 'ticket', destination: s.trip.destination},
            rows: [amounts
                ? {label: {key: 'wrapped.row.trip', vars: {name: s.trip.destination}}, value: fe(s.trip.cost_per_head)}
                : {label: {key: 'wrapped.card.trip'}, value: s.trip.destination}],
        },
        throwTracking && s.avg_pins !== null && {
            id: 'throws', tone: 'accent', emoji: '🎳', headlineKey: 'wrapped.card.throws', value: decimal(s.avg_pins),
            sub: s.best_avg_pins !== null ? {key: 'wrapped.card.throws.sub', vars: {v: decimal(s.best_avg_pins)}} : undefined,
            art: {kind: 'pins', down: Math.round(s.avg_pins)}, rows: [{label: {key: 'wrapped.card.throws'}, value: decimal(s.avg_pins)}],
        },
        s.penalty_rank !== null && {
            id: 'rank', tone: 'dark', emoji: '🏅', headlineKey: 'wrapped.card.rank', shareHeadlineKey: 'wrapped.share.rank',
            value: `#${s.penalty_rank}`, sub: {key: 'wrapped.card.rank.sub', vars: {m: s.ranked_members}},
            art: {kind: 'ladder', rank: s.penalty_rank, of: s.ranked_members},
            rows: [{label: {key: 'wrapped.share.rank'}, value: outOf(s.penalty_rank, s.ranked_members)}],
        },
        {
            id: 'finale', tone: 'cream', emoji: s.title_icon, headlineKey: 'wrapped.card.finale', shareHeadlineKey: 'wrapped.share.type', value: '',
            sub: {key: `wrapped.title.${s.title_key}.sub`}, art: {kind: 'pennant', crest: s.title_key, title: {key: `wrapped.title.${s.title_key}`}}, rows: [],
        },
    ]
    return cards.filter(c => !!c)
}

/** The deck of the club's own year review, see {@link buildWrappedCards}. */
export function buildClubWrappedCards(s: ClubWrappedStats, fe: (v: number) => string, {throwTracking = true, amounts = true}: WrappedOptions = {}): WrappedCard[] {
    /** A card that is just one figure. */
    const figure = (id: string, tone: WrappedTone, emoji: string, n: number, art: WrappedArt, sub?: WrappedText): WrappedCard => ({
        id, tone, emoji, art, sub, headlineKey: `wrapped.club.card.${id}`, ...counted(n, whole),
        rows: [{label: {key: `wrapped.club.card.${id}`}, value: whole(n)}],
    })
    const cards: (WrappedCard | false | null)[] = [
        {id: 'intro', tone: 'accent', emoji: '🎳', headlineKey: 'wrapped.club.card.intro', value: String(s.year), art: {kind: 'lane'}, rows: []},
        s.evening_count > 0 && figure('evenings', 'cream', '📅', s.evening_count, {kind: 'calendar'},
            {key: 'wrapped.club.card.evenings.sub', vars: {v: decimal(s.avg_players)}}),
        s.penalty_count > 0 && penaltyCard(s, fe, amounts),
        s.game_count > 0 && figure('games', 'accent', '🏆', s.game_count, {kind: 'cup'}),
        s.king_count > 0 && figure('kings', 'cream', '👑', s.king_count, {kind: 'crown'}, {key: 'wrapped.club.card.kings.sub'}),
        s.total_beers + s.total_shots > 0 && drinksCard(s.total_beers, s.total_shots, s.evening_count, {headlineKey: 'wrapped.club.card.drinks'}),
        throwTracking && s.throw_count > 0 && figure('pins', 'accent', '🎳', s.total_pins, {kind: 'pins', down: 9}),
        s.guest_count > 0 && figure('guests', 'cloth', '👋', s.guest_count, {kind: 'badge'}),
        s.sticker_count > 0 && stickerCard(s.sticker_count, s.sticker_places),
        s.trip_destination != null && {
            id: 'trip', tone: 'cream', emoji: '🚌', headlineKey: 'wrapped.club.card.trip', value: '',
            art: {kind: 'ticket', destination: s.trip_destination}, rows: [{label: {key: 'wrapped.card.trip'}, value: s.trip_destination}],
        },
        {
            id: 'finale', tone: 'cream', emoji: '🎳', headlineKey: 'wrapped.club.card.finale', value: '', sub: {key: 'wrapped.club.greeting.sub'},
            art: {kind: 'pennant', crest: 'allrounder', title: {key: 'wrapped.club.greeting'}}, rows: [],
        },
    ]
    return cards.filter(c => !!c)
}
