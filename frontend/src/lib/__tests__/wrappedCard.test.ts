import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {renderWrappedCardImage} from '../wrappedCard'
import type {WrappedCard} from '../wrapped'

const THEME = {canvas: 'c', ink: 'i', muted: 'm', accent: 'a', onAccent: 'o', line: 'l'}
const BRANDING = {clubName: 'KC Test', logoUrl: null}
const LABELS = {title: 'Review 2025', name: 'Hansi'}

const card = (over: Partial<WrappedCard>): WrappedCard =>
    ({id: 'x', emoji: '🎳', headlineKey: 'headline', value: '1', accent: 'cream', ...over})

let texts: string[]

beforeEach(() => {
    texts = []
    const ctx = {
        fillRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(),
        fillText: (text: string) => { texts.push(text) },
        measureText: (text: string) => ({width: text.length * 10}),
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(new Blob(['png'])))
})

afterEach(() => {
    vi.restoreAllMocks()
})

const draw = (cards: WrappedCard[]) => renderWrappedCardImage(cards, THEME, BRANDING, LABELS, key => `t:${key}`)

describe('renderWrappedCardImage', () => {
    it('draws name, bowler type and figures, but not the intro card', async () => {
        const blob = await draw([
            card({id: 'intro', value: 'intro-value'}),
            card({id: 'attendance', value: '9 / 12', subtextKey: 'sub', subtextValue: '75%'}),
            card({id: 'finale', value: '', subtextKey: 'type'}),
        ])
        expect(blob).toBeInstanceOf(Blob)
        expect(texts).toEqual(expect.arrayContaining(['KC Test', 'Review 2025', 'Hansi', 't:type', '9 / 12', 't:headline', 't:sub 75%']))
        expect(texts).not.toContain('intro-value')
    })

    it('prefers the neutral headline over the one addressing the member', async () => {
        await draw([card({shareHeadlineKey: 'neutral'})])
        expect(texts).toContain('t:neutral')
        expect(texts).not.toContain('t:headline')
    })

    it('shortens a text that does not fit its column', async () => {
        await draw([card({subtextValue: 'x'.repeat(100)})])
        expect(texts.some(text => /^x+…$/.test(text) && text.length < 50)).toBe(true)
    })

    it('draws without any figures', async () => {
        await expect(draw([card({id: 'finale', subtextKey: 'type'})])).resolves.toBeInstanceOf(Blob)
    })
})
