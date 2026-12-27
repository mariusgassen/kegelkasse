import {render} from '@testing-library/react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {CardPoster, OverviewPoster, type PosterProps} from '@/components/wrapped/art/posters.tsx'
import {buildClubWrappedCards, buildWrappedCards} from '@/lib/wrapped.ts'
import {wrappedPaint} from '@/lib/wrappedPaint.ts'
import {de} from '@/i18n/de.ts'
import type {WrappedStats} from '@/types.ts'
import {breakText, fitText, perStroke} from '../kit.tsx'

const fe = (v: number) => `${v.toFixed(2)} €`
const FULL: WrappedStats = {
    year: 2026, regular_member_id: 1, has_data: true, evenings_attended: 21, total_evenings: 24, attendance_pct: 88,
    penalty_total: 86.5, penalty_count: 47, biggest_penalty: {amount: 5, name: 'Pudelkönig', icon: '', date: ''},
    top_penalty_type: {name: 'Klingel', icon: '', count: 14}, king_count: 2, prediction_tips: 5, prediction_hits: 3, prediction_points: 9,
    sticker_count: 5, sticker_places: ['Rom'], trip: {destination: 'Winterberg', cost_per_head: 148}, game_wins: 6,
    total_beers: 34, total_shots: 9, avg_pins: 6.4, best_avg_pins: 7.2, penalty_rank: 4, ranked_members: 12,
    title_key: 'beerbaron', title_icon: '',
}
const props: PosterProps = {
    format: 'story', paint: wrappedPaint({}), t: key => (de as Record<string, string>)[key] ?? `MISSING ${key}`,
    title: 'Jahresrückblick 2026', name: 'Kalle', club: 'KC Test', logo: null,
}

beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
    vi.restoreAllMocks()
})

describe('year review artwork', () => {
    const club = buildClubWrappedCards({
        year: 2026, evening_count: 24, avg_players: 8.5, guest_count: 11, penalty_total: 1200, penalty_count: 1410, top_penalty_type: null,
        game_count: 130, king_count: 7, total_beers: 940, total_shots: 210, total_pins: 12345, throw_count: 9, sticker_count: 30,
        sticker_places: [], trip_destination: 'Winterberg',
    }, fe)

    it.each([...buildWrappedCards(FULL, fe), ...club].map(card => [card.id, card] as const))('draws %s with its figure and every text filled in', (_, card) => {
        const {container} = render(<CardPoster {...props} card={card}/>)
        expect(container.textContent).toContain(card.value)
        expect(container.innerHTML).not.toMatch(/MISSING|\{\w+\}|NaN|undefined/)
    })

    it('draws one stroke per penalty, and one for several where there are too many', () => {
        const strokes = (cards: typeof club) => render(<CardPoster {...props} card={cards.find(c => c.id === 'penalties')!}/>)
            .container.querySelectorAll('.kce-scene-draw').length
        expect(strokes(buildWrappedCards(FULL, fe))).toBe(47)
        expect(strokes(club)).toBe(282)
    })

    it.each(['story', 'square'] as const)('puts every figure on the %s overview', format => {
        const {container} = render(<OverviewPoster {...props} format={format} cards={buildWrappedCards(FULL, fe)}/>)
        for (const text of ['Bierbaron', 'Kalle', '34', '9 Schnaps', '21 von 24', '86.50 €', '14×', '5.00 €', '2×', '+9', '6,4', '148.00 €', '4 von 12']) {
            expect(container.textContent).toContain(text)
        }
    })

    it('leaves out mat and slate without anything on them', () => {
        const empty = {...FULL, evenings_attended: 0, penalty_count: 0, king_count: 0, prediction_hits: 0, sticker_count: 0, trip: null,
            game_wins: 0, total_beers: 0, total_shots: 0, avg_pins: null, penalty_rank: null}
        const {container} = render(<OverviewPoster {...props} cards={buildWrappedCards(empty, fe)}/>)
        expect(container.textContent).toBe('Jahresrückblick 2026KC TestBierbaronKalleKegelkasse')
    })
})

describe('fitText', () => {
    it('shrinks a text to its place, and cuts it when it would get too small', () => {
        expect(fitText('kurz', 20, 200)).toEqual({text: 'kurz', size: 20})
        expect(fitText('x'.repeat(20), 20, 200).size).toBeLessThan(20)
        const cut = fitText('x'.repeat(100), 20, 200)
        expect(cut.size).toBe(12)
        expect(cut.text).toMatch(/^x+…$/)
    })
})

describe('perStroke', () => {
    it('takes round steps', () => {
        expect([300, 301, 1410, 2900, 9000].map(n => perStroke(n, 300))).toEqual([1, 2, 5, 10, 50])
    })
})

describe('breakText', () => {
    it('breaks only what does not fit, into lines of like length', () => {
        expect(breakText('Der Heilige', 20, 300, 15)).toEqual(['Der Heilige'])
        expect(breakText('Sieht jeden neuen König kommen', 20, 160, 15)).toEqual(['Sieht jeden neuen', 'König kommen'])
        expect(breakText('Donaudampfschifffahrt', 20, 100, 15)).toEqual(['Donaudampfschifffahrt'])
    })
})
