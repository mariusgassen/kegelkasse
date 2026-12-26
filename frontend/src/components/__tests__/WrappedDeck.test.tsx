import {describe, it, expect, vi, beforeEach} from 'vitest'
import {render, screen, fireEvent, waitFor} from '@testing-library/react'
import type {WrappedStats} from '@/types.ts'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
// The deck gates its throws card on the club's throw-tracking flag; default it on.
const throwTrackingMock = vi.fn(() => true)
vi.mock('@/hooks/useClub.ts', () => ({
    useThrowTracking: () => throwTrackingMock(),
    useClub: () => ({data: {name: 'KC Test', settings: {}}}),
}))
vi.mock('@/store/app', () => ({
    useAppStore: () => ({user: {name: 'Account'}, regularMembers: [{id: 1, name: 'Hans', nickname: 'Hansi'}]}),
}))
const {renderImage, shareImage} = vi.hoisted(() => ({renderImage: vi.fn(), shareImage: vi.fn()}))
vi.mock('@/lib/wrappedCard', () => ({renderWrappedCardImage: renderImage}))
vi.mock('@/lib/recapCard', () => ({recapTheme: () => ({}), shareOrDownloadRecapImage: shareImage}))

const {burstConfetti, flourish} = vi.hoisted(() => ({burstConfetti: vi.fn(), flourish: vi.fn(() => true)}))
vi.mock('@/lib/celebrate', () => ({burstConfetti}))
vi.mock('@/lib/motion', async original => ({...await original<typeof import('@/lib/motion')>(), flourishEnabled: flourish}))

import {WrappedDeck} from '../WrappedDeck'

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

let onClose: ReturnType<typeof vi.fn<() => void>>

beforeEach(() => {
    onClose = vi.fn<() => void>()
    throwTrackingMock.mockReturnValue(true)
    vi.clearAllMocks()
    flourish.mockReturnValue(true)
    renderImage.mockResolvedValue(new Blob(['png']))
    shareImage.mockResolvedValue('shared')
})

/** Body renders only the *current* card's headline as visible text. */
function currentHeadline(): string | null {
    for (const key of ['wrapped.card.intro', 'wrapped.card.penalties', 'wrapped.card.king', 'wrapped.card.finale']) {
        // The dialog title / progress aria-labels are not text nodes, so getAllByText only
        // returns body text; the current card is the one present.
        if (screen.queryAllByText(key).length > 0) return key
    }
    return null
}

describe('WrappedDeck', () => {
    it('renders nothing when closed', () => {
        const {container} = render(<WrappedDeck open={false} onClose={onClose} stats={stats()}/>)
        expect(container.firstChild).toBeNull()
    })

    it('tapping a progress segment navigates back and forth', () => {
        // cards: intro, penalties, king, finale
        render(<WrappedDeck open onClose={onClose} stats={stats({penalty_count: 1, king_count: 1})}/>)
        expect(currentHeadline()).toBe('wrapped.card.intro')

        fireEvent.click(screen.getByRole('button', {name: 'wrapped.card.king'}))
        expect(currentHeadline()).toBe('wrapped.card.king')

        // Jump back to an earlier segment — this is the breadcrumb back-navigation.
        fireEvent.click(screen.getByRole('button', {name: 'wrapped.card.penalties'}))
        expect(currentHeadline()).toBe('wrapped.card.penalties')
    })

    it('tapping the last (finale) slide closes the deck', () => {
        render(<WrappedDeck open onClose={onClose} stats={stats({penalty_count: 1})}/>)
        // Jump straight to the finale via its progress segment.
        fireEvent.click(screen.getByRole('button', {name: 'wrapped.card.finale'}))
        expect(currentHeadline()).toBe('wrapped.card.finale')

        // A tap on the card body (advance region in jsdom) past the last card closes it.
        fireEvent.click(screen.getByText('wrapped.card.finale'))
        expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('omits the throws card when throw tracking is disabled', () => {
        throwTrackingMock.mockReturnValue(false)
        render(<WrappedDeck open onClose={onClose} stats={stats({avg_pins: 6.4, best_avg_pins: 8.1})}/>)
        // Progress segments enumerate every card; no throws segment means no throws card.
        expect(screen.queryByRole('button', {name: 'wrapped.card.throws'})).toBeNull()
    })

    it('includes the throws card when throw tracking is enabled', () => {
        throwTrackingMock.mockReturnValue(true)
        render(<WrappedDeck open onClose={onClose} stats={stats({avg_pins: 6.4, best_avg_pins: 8.1})}/>)
        expect(screen.getByRole('button', {name: 'wrapped.card.throws'})).toBeTruthy()
    })

    it('renders the king prediction card when prediction_hits > 0', () => {
        render(<WrappedDeck open onClose={onClose} stats={stats({prediction_tips: 5, prediction_hits: 3, prediction_points: 9})}/>)
        expect(screen.getByRole('button', {name: 'wrapped.card.prediction'})).toBeTruthy()
    })

    describe('motion', () => {
        const show = (card: string) => {
            render(<WrappedDeck open onClose={onClose} stats={stats({king_count: 3})}/>)
            fireEvent.click(screen.getByRole('button', {name: card}))
        }

        it('counts up to the figure', async () => {
            show('wrapped.card.king')
            expect(screen.getByText('0×')).toBeInTheDocument()
            expect(await screen.findByText('3×', {}, {timeout: 2000})).toBeInTheDocument()
        })

        it('throws confetti once at the finale', () => {
            show('wrapped.card.king')
            expect(burstConfetti).not.toHaveBeenCalled()
            fireEvent.click(screen.getByRole('button', {name: 'wrapped.card.finale'}))
            expect(burstConfetti).toHaveBeenCalledTimes(1)
        })

        it('holds still when effects are off', () => {
            flourish.mockReturnValue(false)
            show('wrapped.card.king')
            expect(screen.getByText('3×')).toBeInTheDocument()
            expect(document.querySelector('.kce-wrapped-float')).toBeNull()
            fireEvent.click(screen.getByRole('button', {name: 'wrapped.card.finale'}))
            expect(burstConfetti).not.toHaveBeenCalled()
        })
    })

    describe('sharing', () => {
        const share = () => {
            render(<WrappedDeck open onClose={onClose} stats={stats({king_count: 1})}/>)
            fireEvent.click(screen.getByRole('button', {name: 'wrapped.share'}))
        }

        it('shares one image of all cards under the display name and keeps the deck open', async () => {
            share()
            await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('recap.shared'))
            const [cards, , branding, labels] = renderImage.mock.calls[0]
            expect(cards.map((c: {id: string}) => c.id)).toEqual(['intro', 'king', 'finale'])
            expect(branding).toEqual({clubName: 'KC Test', logoUrl: null})
            expect(labels).toEqual({title: 'wrapped.title 2025', name: 'Hansi'})
            expect(shareImage.mock.calls[0][1]).toBe('jahresrueckblick-2025.png')
            expect(onClose).not.toHaveBeenCalled()
        })

        it('says so when the image was downloaded instead', async () => {
            shareImage.mockResolvedValue('downloaded')
            share()
            await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('recap.downloaded'))
        })

        it('stays silent when the share dialog is dismissed', async () => {
            shareImage.mockRejectedValue(new DOMException('dismissed', 'AbortError'))
            share()
            await waitFor(() => expect(shareImage).toHaveBeenCalled())
            await waitFor(() => expect(screen.getByRole('button', {name: 'wrapped.share'})).not.toBeDisabled())
            expect(screen.getByRole('status')).toBeEmptyDOMElement()
        })

        it('reports a failed render', async () => {
            renderImage.mockRejectedValue(new Error('no canvas'))
            share()
            await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('error.generic'))
        })
    })
})
