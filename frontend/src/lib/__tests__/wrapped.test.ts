import {describe, expect, it} from 'vitest'
import {buildClubWrappedCards, buildWrappedCards, wrappedNewsYear, wrappedPrepOpen, wrappedRelease} from '../wrapped'
import type {ClubWrappedStats, WrappedStats} from '../../types'

const fe = (v: number) => `€${v.toFixed(2)}`

function stats(over: Partial<WrappedStats> = {}): WrappedStats {
    return {
        year: 2025,
        regular_member_id: 1,
        has_data: true,
        evenings_attended: 0,
        total_evenings: 0,
        attendance_pct: 0,
        penalty_total: 0,
        penalty_count: 0,
        biggest_penalty: null,
        top_penalty_type: null,
        king_count: 0,
        game_wins: 0,
        total_beers: 0,
        total_shots: 0,
        avg_pins: null,
        best_avg_pins: null,
        penalty_rank: null,
        ranked_members: 0,
        title_key: 'allrounder',
        title_icon: '🎳',
        ...over,
    }
}

function ids(s: WrappedStats): string[] {
    return buildWrappedCards(s, fe).map(c => c.id)
}

describe('buildWrappedCards', () => {
    it('always starts with intro and ends with finale', () => {
        const cards = buildWrappedCards(stats(), fe)
        expect(cards[0].id).toBe('intro')
        expect(cards[cards.length - 1].id).toBe('finale')
    })

    it('empty year shows only intro + finale', () => {
        expect(ids(stats())).toEqual(['intro', 'finale'])
    })

    it('skips attendance card when nothing attended', () => {
        expect(ids(stats())).not.toContain('attendance')
    })

    it('includes attendance card with fraction value', () => {
        const cards = buildWrappedCards(stats({evenings_attended: 8, total_evenings: 10, attendance_pct: 80}), fe)
        const att = cards.find(c => c.id === 'attendance')!
        expect(att.value).toBe('8 / 10')
        expect(att.subtextValue).toBe('80%')
    })

    it('includes penalties card with formatted euro', () => {
        const cards = buildWrappedCards(stats({penalty_count: 4, penalty_total: 12.5}), fe)
        const p = cards.find(c => c.id === 'penalties')!
        expect(p.value).toBe('€12.50')
        expect(p.subtextValue).toBe('4')
    })

    it('includes biggest penalty card with icon + name subtext', () => {
        const cards = buildWrappedCards(stats({
            biggest_penalty: {amount: 9, name: 'Pumpe', icon: '💥', date: '2025-06-01'},
        }), fe)
        const b = cards.find(c => c.id === 'biggest')!
        expect(b.value).toBe('€9.00')
        expect(b.subtextValue).toBe('💥 Pumpe')
    })

    it('includes favorite penalty card using its icon as emoji', () => {
        const cards = buildWrappedCards(stats({
            top_penalty_type: {name: 'Null', icon: '🥚', count: 7},
        }), fe)
        const f = cards.find(c => c.id === 'favorite')!
        expect(f.emoji).toBe('🥚')
        expect(f.value).toBe('7×')
        expect(f.subtextValue).toBe('Null')
    })

    it('includes king / wins / drinks cards only when > 0', () => {
        expect(ids(stats({king_count: 2}))).toContain('king')
        expect(ids(stats({game_wins: 3}))).toContain('wins')
        expect(ids(stats({total_beers: 1}))).toContain('drinks')
        expect(ids(stats({total_shots: 1}))).toContain('drinks')
        expect(ids(stats())).not.toContain('drinks')
    })

    it('includes throws card only when avg_pins present', () => {
        expect(ids(stats({avg_pins: 6.4, best_avg_pins: 8.1}))).toContain('throws')
        expect(ids(stats({avg_pins: null}))).not.toContain('throws')
    })

    it('omits the throws card when throw tracking is disabled', () => {
        const withThrows = stats({avg_pins: 6.4, best_avg_pins: 8.1})
        expect(buildWrappedCards(withThrows, fe, false).map(c => c.id)).not.toContain('throws')
        // Other cards are unaffected.
        expect(buildWrappedCards(withThrows, fe, false).map(c => c.id)).toContain('intro')
    })

    it('includes rank card with #-prefixed value', () => {
        const cards = buildWrappedCards(stats({penalty_rank: 2, ranked_members: 9}), fe)
        const r = cards.find(c => c.id === 'rank')!
        expect(r.value).toBe('#2')
        expect(r.subtextValue).toBe('9')
    })

    it('finale headline key maps to the title', () => {
        const cards = buildWrappedCards(stats({title_key: 'sinner', title_icon: '😈'}), fe)
        const finale = cards[cards.length - 1]
        expect(finale.emoji).toBe('😈')
        expect(finale.subtextKey).toBe('wrapped.title.sinner')
    })

    it('includes prediction card only when prediction_hits > 0', () => {
        expect(ids(stats({prediction_tips: 4, prediction_hits: 0, prediction_points: 0}))).not.toContain('prediction')
        const cards = buildWrappedCards(stats({prediction_tips: 4, prediction_hits: 2, prediction_points: 6}), fe)
        const pred = cards.find(c => c.id === 'prediction')!
        expect(pred).toBeDefined()
        expect(pred.emoji).toBe('🔮')
        expect(pred.value).toBe('+6')
        expect(pred.subtextValue).toBe('2/4')
    })

    it('preserves card order (intro, attendance, penalties, ...)', () => {
        const s = stats({
            evenings_attended: 5, total_evenings: 6,
            penalty_count: 2, penalty_total: 3,
            king_count: 1, game_wins: 1,
        })
        expect(ids(s)).toEqual(['intro', 'attendance', 'penalties', 'king', 'wins', 'finale'])
    })

    it('includes stickers with the first three places', () => {
        const cards = buildWrappedCards(stats({
            sticker_count: 5, sticker_places: ['Rom', 'Oslo', 'Wien', 'Bonn', 'Kiel'],
        }), fe)
        expect(cards.find(c => c.id === 'stickers')).toMatchObject({value: '5', subtextValue: 'Rom, Oslo, Wien +2'})
    })

    it('includes what the trip cost per head', () => {
        const cards = buildWrappedCards(stats({trip: {destination: 'Mallorca', cost_per_head: 212.5}}), fe)
        expect(cards.find(c => c.id === 'trip')).toMatchObject({value: '€212.50', subtextValue: 'Mallorca'})
        expect(ids(stats({trip: null}))).not.toContain('trip')
    })

    it('counts up to exactly the shown value', () => {
        const cards = buildWrappedCards(stats({
            evenings_attended: 8, total_evenings: 10, penalty_count: 4, penalty_total: 12.5, king_count: 3,
        }), fe)
        const counting = cards.filter(c => c.count)
        expect(counting.map(c => c.id)).toEqual(['attendance', 'penalties', 'king'])
        for (const c of counting) expect(c.count!.format(c.count!.value)).toBe(c.value)
    })
})

describe('wrappedRelease', () => {
    const closed = (date: string) => ({date, is_closed: true})
    const open = (date: string) => ({date, is_closed: false})

    it('keeps a year back until the first evening of the next one is closed', () => {
        const old = [closed('2026-12-11T20:00:00'), closed('2025-12-12T20:00:00'), closed('2026-01-09T20:00:00')]
        expect(wrappedRelease(old)).toEqual({year: 2025, since: '2026-01-09T20:00:00'})
        expect(wrappedRelease([open('2027-01-08T20:00:00'), ...old])!.year).toBe(2025)
        expect(wrappedRelease([closed('2027-01-08T20:00:00'), ...old])).toEqual({year: 2026, since: '2027-01-08T20:00:00'})
    })

    it('counts from the first evening of the year, not the latest', () => {
        expect(wrappedRelease([closed('2027-02-05T20:00:00'), closed('2027-01-08T20:00:00')])!.since).toBe('2027-01-08T20:00:00')
    })

    it('has nothing without a closed evening', () => {
        expect(wrappedRelease([])).toBeNull()
        expect(wrappedRelease([open('2027-01-08T20:00:00')])).toBeNull()
    })
})

describe('wrappedNewsYear', () => {
    const release = {year: 2026, since: '2027-02-05T20:00:00'}

    it('shows the review for a month after the first evening', () => {
        expect(wrappedNewsYear([2026, 2025], release, new Date(2027, 1, 5, 23))).toBe(2026)
        expect(wrappedNewsYear([2026, 2025], release, new Date(2027, 2, 8, 12))).toBe(2026)
        expect(wrappedNewsYear([2026, 2025], release, new Date(2027, 2, 9))).toBeNull()
    })

    it('shows nothing before the release or without a review of that year', () => {
        expect(wrappedNewsYear([2026], null, new Date(2027, 1, 6))).toBeNull()
        expect(wrappedNewsYear([2025], release, new Date(2027, 1, 6))).toBeNull()
    })
})

describe('wrappedPrepOpen', () => {
    it('opens in December and covers the turn of the year', () => {
        expect(wrappedPrepOpen(2026, new Date(2026, 10, 30, 23))).toBe(false)
        expect(wrappedPrepOpen(2026, new Date(2026, 11, 1))).toBe(true)
        expect(wrappedPrepOpen(2026, new Date(2027, 0, 8))).toBe(true)
        expect(wrappedPrepOpen(2025, new Date(2027, 0, 8))).toBe(false)
    })
})

describe('buildClubWrappedCards', () => {
    const EMPTY: ClubWrappedStats = {
        year: 2026, evening_count: 0, avg_players: 0, guest_count: 0, penalty_total: 0, penalty_count: 0,
        top_penalty_type: null, game_count: 0, king_count: 0, total_beers: 0, total_shots: 0, total_pins: 0,
        throw_count: 0, sticker_count: 0, sticker_places: [], trip_destination: null,
    }

    it('skips everything without data', () => {
        expect(buildClubWrappedCards(EMPTY, fe).map(c => c.id)).toEqual(['intro', 'finale'])
    })

    it('shows the club figures', () => {
        const cards = buildClubWrappedCards({
            ...EMPTY, evening_count: 22, avg_players: 8.5, penalty_total: 1200, penalty_count: 1410, total_pins: 12345,
            throw_count: 2000, trip_destination: 'Mallorca', total_beers: 3,
        }, fe)
        expect(cards.map(c => c.id)).toEqual(['intro', 'evenings', 'penalties', 'drinks', 'pins', 'trip', 'finale'])
        expect(cards.find(c => c.id === 'evenings')).toMatchObject({value: '22', subtextValue: '8,5'})
        expect(cards.find(c => c.id === 'pins')!.value).toBe('12.345')
        expect(cards.find(c => c.id === 'trip')!.value).toBe('Mallorca')
    })

    it('leaves the pins out without throw tracking', () => {
        const cards = buildClubWrappedCards({...EMPTY, total_pins: 9, throw_count: 1}, fe, false)
        expect(cards.map(c => c.id)).not.toContain('pins')
    })
})
