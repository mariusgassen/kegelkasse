import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import type {WrappedCard} from '@/lib/wrapped'

const {t, overview, highlight, shareImage} = vi.hoisted(() => ({
    t: (key: string) => key, overview: vi.fn(), highlight: vi.fn(), shareImage: vi.fn(),
}))
vi.mock('@/i18n', () => ({useT: () => t}))
vi.mock('@/hooks/useClub.ts', () => ({useClub: () => ({data: {name: 'KC Test', settings: {}}, isLoading: false})}))
vi.mock('@/lib/recapCard', () => ({shareOrDownloadRecapImage: shareImage}))
vi.mock('@/lib/wrappedCard', () => ({
    renderWrappedCardImage: overview, renderWrappedHighlightImage: highlight,
}))

import {WrappedShare} from '../WrappedShare'

const card = (id: string, over: Partial<WrappedCard> = {}): WrappedCard =>
    ({id, emoji: '🎳', headlineKey: `head.${id}`, value: '1', tone: 'cream', art: {kind: 'crown'}, rows: [], ...over})
const CARDS = [card('intro'), card('king'), card('rank', {shareHeadlineKey: 'neutral.rank'}), card('wins'), card('finale')]
const OVERVIEW = new Blob(['overview'])
const HIGHLIGHT = new Blob(['highlight'])

const onBack = vi.fn()
const open = (initialId = 'intro', cards = CARDS, discreetCards = cards) => render(
    <WrappedShare title="Review 2025" name="Hansi" fileName="review-2025" cards={cards} discreetCards={discreetCards}
                  initialId={initialId} onBack={onBack}/>)
const shareButton = () => screen.getByRole('button', {name: 'wrapped.share.image'})
async function share() {
    await waitFor(() => expect(shareButton()).toBeEnabled())
    fireEvent.click(shareButton())
}

beforeEach(() => {
    vi.clearAllMocks()
    overview.mockResolvedValue(OVERVIEW)
    highlight.mockResolvedValue(HIGHLIGHT)
    shareImage.mockResolvedValue('shared')
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:image')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('WrappedShare', () => {
    it('offers the overview and every highlight, but not the intro', () => {
        open()
        const choices = ['wrapped.share.overview', 'head.king', 'neutral.rank', 'head.wins', 'head.finale']
        for (const name of choices) expect(screen.getByRole('button', {name})).toBeInTheDocument()
        expect(screen.queryByRole('button', {name: 'head.intro'})).toBeNull()
        expect(screen.getByRole('button', {name: 'wrapped.share.overview'})).toHaveAttribute('aria-pressed', 'true')
    })

    it('shares the overview as a story by default', async () => {
        open()
        await share()
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('recap.shared'))
        expect(shareImage).toHaveBeenCalledWith(OVERVIEW, 'review-2025-story.png', 'Review 2025', 'Review 2025')
        expect(overview.mock.calls[0][1]).toMatchObject({format: 'story', title: 'Review 2025', name: 'Hansi', club: 'KC Test'})
    })

    it('starts on the card the member was looking at', async () => {
        open('rank')
        expect(screen.getByRole('button', {name: 'neutral.rank'})).toHaveAttribute('aria-pressed', 'true')
        await share()
        await waitFor(() => expect(shareImage).toHaveBeenCalledWith(HIGHLIGHT, 'review-2025-rank-story.png', 'Review 2025', 'Review 2025'))
    })

    it('shares the picked highlight as a square', async () => {
        open()
        fireEvent.click(screen.getByRole('button', {name: 'head.wins'}))
        fireEvent.click(screen.getByRole('button', {name: 'wrapped.share.square'}))
        await share()
        await waitFor(() => expect(shareImage).toHaveBeenCalledWith(HIGHLIGHT, 'review-2025-wins-square.png', 'Review 2025', 'Review 2025'))
    })

    it('draws only the picked image and its neighbours, each once', async () => {
        open()
        await waitFor(() => expect(shareButton()).toBeEnabled())
        expect(highlight.mock.calls.map(c => c[0].id)).toEqual(['king'])
        fireEvent.click(screen.getByRole('button', {name: 'head.king'}))
        await waitFor(() => expect(highlight.mock.calls.map(c => c[0].id)).toEqual(['king', 'rank']))
        expect(overview).toHaveBeenCalledTimes(1)
    })

    it('leaves the amounts out on request', async () => {
        const discreet = [card('penalties', {value: '4'}), card('finale')]
        open('intro', [card('penalties', {value: '9 €'}), card('finale')], discreet)
        await waitFor(() => expect(shareButton()).toBeEnabled())
        fireEvent.click(screen.getByRole('switch', {name: 'wrapped.share.amounts'}))
        await waitFor(() => expect(overview).toHaveBeenLastCalledWith(discreet, expect.anything()))
        expect(highlight).toHaveBeenLastCalledWith(discreet[0], expect.anything())
    })

    it('offers no such choice when there are no amounts', () => {
        open()
        expect(screen.queryByRole('switch')).toBeNull()
    })

    it('says so when the image was downloaded instead', async () => {
        shareImage.mockResolvedValue('downloaded')
        open()
        await share()
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('recap.downloaded'))
    })

    it('stays silent when the share dialog is dismissed', async () => {
        shareImage.mockRejectedValue(new DOMException('dismissed', 'AbortError'))
        open()
        await share()
        await waitFor(() => expect(shareImage).toHaveBeenCalled())
        await waitFor(() => expect(shareButton()).toBeEnabled())
        expect(screen.getByRole('status')).toBeEmptyDOMElement()
    })

    it('reports an image that cannot be drawn', async () => {
        overview.mockRejectedValue(new Error('no canvas'))
        open()
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('error.generic'))
        expect(shareButton()).toBeDisabled()
    })

    it('goes back', () => {
        open()
        fireEvent.click(screen.getByRole('button', {name: 'wrapped.share.back'}))
        expect(onBack).toHaveBeenCalled()
    })
})
