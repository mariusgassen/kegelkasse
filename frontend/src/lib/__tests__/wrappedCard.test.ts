import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {renderWrappedCardImage, renderWrappedHighlightImage, wrappedTheme, type WrappedFormat, type WrappedImageContext} from '../wrappedCard'
import type {WrappedCard} from '../wrapped'

const context = (format: WrappedFormat = 'story'): WrappedImageContext => ({
    format,
    theme: wrappedTheme({}),
    branding: {clubName: 'KC Test', logoUrl: null},
    labels: {title: 'Review 2025', name: 'Hansi', year: 2025},
    t: key => `t:${key}`,
})

const card = (over: Partial<WrappedCard>): WrappedCard =>
    ({id: 'x', emoji: '🎳', headlineKey: 'headline', value: '1', accent: 'cream', ...over})

let texts: string[]
let lowest: number
let sizes: string[]

beforeEach(() => {
    texts = []
    sizes = []
    lowest = 0
    const known: Record<string, unknown> = {
        fillText: (text: string, _x: number, y: number) => {
            texts.push(text)
            lowest = Math.max(lowest, y)
        },
        measureText: (text: string) => ({width: text.length * 10}),
        createRadialGradient: () => ({addColorStop: vi.fn()}),
    }
    // Everything else on the context is a call without a result
    const ctx = new Proxy(known, {
        get: (target, key: string) => key in target ? target[key] : vi.fn(),
        set: (target, key: string, value) => { target[key] = value; return true },
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb) {
        sizes.push(`${this.width}x${this.height}`)
        cb(new Blob(['png']))
    })
})

afterEach(() => {
    vi.restoreAllMocks()
})

const figures = (n: number) => Array.from({length: n}, (_, i) => card({id: `c${i}`, value: `v${i}`, subtextValue: `s${i}`}))

describe('renderWrappedCardImage', () => {
    it('draws name, type and figures, but not the intro card', async () => {
        await renderWrappedCardImage([
            card({id: 'intro', value: 'intro-value'}),
            card({id: 'attendance', value: '9 / 12', subtextKey: 'sub', subtextValue: '75%'}),
            card({id: 'finale', value: '', subtextKey: 'type'}),
        ], context())
        expect(texts).toEqual(expect.arrayContaining(['KC Test', 'Review 2025', 'Hansi', 't:type', '9 / 12', 't:headline', 't:sub 75%']))
        expect(texts).not.toContain('intro-value')
    })

    it.each([['story', '1080x1920', 1920], ['square', '1080x1080', 1080]] as const)(
        'fits every figure into a %s', async (format, size, height) => {
            await renderWrappedCardImage([...figures(12), card({id: 'finale', subtextKey: 'type'})], context(format))
            expect(sizes).toEqual([size])
            expect(texts).toEqual(expect.arrayContaining(['v0', 'v11', 's11']))
            expect(lowest).toBeLessThan(height)
        })

    it('shortens a text that does not fit its column', async () => {
        await renderWrappedCardImage([card({subtextValue: 'x'.repeat(100)}), card({id: 'y'})], context())
        expect(texts.some(text => /^x+…$/.test(text) && text.length < 50)).toBe(true)
    })

    it('draws without any figures', async () => {
        await expect(renderWrappedCardImage([card({id: 'finale', subtextKey: 'type'})], context())).resolves.toBeInstanceOf(Blob)
    })
})

describe('renderWrappedHighlightImage', () => {
    it('draws the card with the neutral headline', async () => {
        await renderWrappedHighlightImage(card({value: '3×', shareHeadlineKey: 'neutral', subtextValue: 'Pudel'}), context('square'))
        expect(sizes).toEqual(['1080x1080'])
        expect(texts).toEqual(expect.arrayContaining(['Hansi', '3×', 't:neutral', 'Pudel', '2025']))
        expect(texts).not.toContain('t:headline')
    })

    it('draws the type and its line for the finale', async () => {
        await renderWrappedHighlightImage(card({id: 'finale', value: '', subtextKey: 'type'}), context())
        expect(texts).toEqual(expect.arrayContaining(['t:type', 't:type.sub']))
    })
})
