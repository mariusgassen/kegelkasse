import type {WrappedStats} from '../types'

export type WrappedAccent = 'primary' | 'amber' | 'red' | 'green' | 'cream'

export interface WrappedCard {
    id: string
    emoji: string
    /** i18n key for the card headline. */
    headlineKey: string
    /** Headline on the shared image, where the `headlineKey` addresses the member ("Your …"). */
    shareHeadlineKey?: string
    /** Pre-formatted big value (numbers/€ already formatted). */
    value: string
    /** Optional i18n key rendered below the value. */
    subtextKey?: string
    /** Optional dynamic text appended to / used instead of the subtext key. */
    subtextValue?: string
    accent: WrappedAccent
    /** For a value that is one number: lets the deck count up to it. */
    count?: { value: number; format: (v: number) => string }
}

/** `value` and `count` of a card, formatted the same way. */
function counted(value: number, format: (v: number) => string) {
    return {value: format(value), count: {value, format}}
}

const whole = (v: number) => String(Math.round(v))
const times = (v: number) => `${Math.round(v)}×`

/** The first three names, and how many more there are. */
function shortList(names: string[] = []): string {
    const more = names.length - 3
    return names.slice(0, 3).join(', ') + (more > 0 ? ` +${more}` : '')
}

/**
 * Build the ordered card deck for a member's Kegel-Wrapped year recap.
 *
 * Pure transform of {@link WrappedStats} → cards. Cards with no underlying data
 * are skipped (e.g. no throws → no pins card), so the deck only ever shows
 * meaningful pages. The intro card is always first and the title finale last.
 *
 * i18n keys are returned rather than resolved strings so the function stays
 * pure and unit-testable; the component resolves `headlineKey` / `subtextKey`
 * via `t()` and renders `value` / `subtextValue` verbatim.
 */
export function buildWrappedCards(
    s: WrappedStats,
    fe: (v: number) => string,
    throwTracking = true,
): WrappedCard[] {
    const cards: WrappedCard[] = []

    cards.push({
        id: 'intro',
        emoji: '🎳',
        headlineKey: 'wrapped.card.intro',
        value: String(s.year),
        subtextKey: 'wrapped.card.intro.sub',
        accent: 'primary',
    })

    if (s.evenings_attended > 0) {
        cards.push({
            id: 'attendance',
            emoji: '📅',
            headlineKey: 'wrapped.card.attendance',
            ...counted(s.evenings_attended, v => `${Math.round(v)} / ${s.total_evenings}`),
            subtextKey: 'wrapped.card.attendance.sub',
            subtextValue: `${s.attendance_pct}%`,
            accent: 'cream',
        })
    }

    if (s.penalty_count > 0) {
        cards.push({
            id: 'penalties',
            emoji: '💸',
            headlineKey: 'wrapped.card.penalties',
            ...counted(s.penalty_total, fe),
            subtextKey: 'wrapped.card.penalties.sub',
            subtextValue: String(s.penalty_count),
            accent: 'red',
        })
    }

    if (s.biggest_penalty) {
        cards.push({
            id: 'biggest',
            emoji: '💥',
            headlineKey: 'wrapped.card.biggest',
            shareHeadlineKey: 'recap.topPenalty',
            ...counted(s.biggest_penalty.amount, fe),
            subtextValue: `${s.biggest_penalty.icon} ${s.biggest_penalty.name}`,
            accent: 'red',
        })
    }

    if (s.top_penalty_type) {
        cards.push({
            id: 'favorite',
            emoji: s.top_penalty_type.icon,
            headlineKey: 'wrapped.card.favorite',
            shareHeadlineKey: 'wrapped.share.favorite',
            ...counted(s.top_penalty_type.count, times),
            subtextValue: s.top_penalty_type.name,
            accent: 'amber',
        })
    }

    if (s.king_count > 0) {
        cards.push({
            id: 'king',
            emoji: '👑',
            headlineKey: 'wrapped.card.king',
            ...counted(s.king_count, times),
            subtextKey: 'wrapped.card.king.sub',
            accent: 'amber',
        })
    }

    if ((s.prediction_hits ?? 0) > 0) {
        cards.push({
            id: 'prediction',
            emoji: '🔮',
            headlineKey: 'wrapped.card.prediction',
            ...counted(s.prediction_points ?? 0, v => `+${Math.round(v)}`),
            subtextKey: 'wrapped.card.prediction.sub',
            subtextValue: `${s.prediction_hits}/${s.prediction_tips ?? s.prediction_hits}`,
            accent: 'amber',
        })
    }

    if (s.game_wins > 0) {
        cards.push({
            id: 'wins',
            emoji: '🏆',
            headlineKey: 'wrapped.card.wins',
            ...counted(s.game_wins, whole),
            subtextKey: 'wrapped.card.wins.sub',
            accent: 'amber',
        })
    }

    if (s.total_beers + s.total_shots > 0) {
        cards.push({
            id: 'drinks',
            emoji: '🍻',
            headlineKey: 'wrapped.card.drinks',
            value: `🍺 ${s.total_beers}  🥃 ${s.total_shots}`,
            subtextKey: 'wrapped.card.drinks.sub',
            accent: 'green',
        })
    }

    if ((s.sticker_count ?? 0) > 0) {
        cards.push({
            id: 'stickers',
            emoji: '📍',
            headlineKey: 'wrapped.card.stickers',
            ...counted(s.sticker_count!, whole),
            subtextValue: shortList(s.sticker_places),
            accent: 'green',
        })
    }

    if ((s.trip_count ?? 0) > 0) {
        cards.push({
            id: 'trips',
            emoji: '🧳',
            headlineKey: 'wrapped.card.trips',
            ...counted(s.trip_count!, whole),
            subtextValue: shortList(s.trip_destinations),
            accent: 'primary',
        })
    }

    if (throwTracking && s.avg_pins !== null) {
        cards.push({
            id: 'throws',
            emoji: '🎳',
            headlineKey: 'wrapped.card.throws',
            value: String(s.avg_pins),
            subtextKey: 'wrapped.card.throws.sub',
            subtextValue: s.best_avg_pins !== null ? String(s.best_avg_pins) : undefined,
            accent: 'cream',
        })
    }

    if (s.penalty_rank !== null) {
        cards.push({
            id: 'rank',
            emoji: '🏅',
            headlineKey: 'wrapped.card.rank',
            shareHeadlineKey: 'wrapped.share.rank',
            value: `#${s.penalty_rank}`,
            subtextKey: 'wrapped.card.rank.sub',
            subtextValue: String(s.ranked_members),
            accent: 'primary',
        })
    }

    cards.push({
        id: 'finale',
        emoji: s.title_icon,
        headlineKey: 'wrapped.card.finale',
        value: '',
        subtextKey: `wrapped.title.${s.title_key}`,
        accent: 'primary',
    })

    return cards
}
