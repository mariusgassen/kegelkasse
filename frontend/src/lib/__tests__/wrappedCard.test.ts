import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {wrappedPaint} from '../wrappedPaint'
import type {WrappedCard} from '../wrapped'
import type {WrappedFormat, WrappedImageContext} from '../wrappedCard'

const context = (over: Partial<WrappedImageContext> = {}): WrappedImageContext => ({
    format: 'story', paint: wrappedPaint({}), club: 'KC Test', logoUrl: null, title: 'Review 2025', name: 'Hansi',
    t: key => `t:${key}`, ...over,
})
const KING: WrappedCard = {
    id: 'king', tone: 'cream', emoji: '👑', art: {kind: 'crown'}, headlineKey: 'headline', shareHeadlineKey: 'neutral', value: '3×',
    rows: [{label: {key: 'king'}, value: '3×'}],
}

const FONT_CSS = `/* cyrillic */
@font-face { font-family: 'Lora'; src: url(https://fonts.test/cyrillic.woff2) format('woff2'); }
/* latin */
@font-face { font-family: 'Lora'; src: url(https://fonts.test/latin.woff2) format('woff2'); }`

let sources: string[]
let sizes: string[]
let fetched: string[]
let online: boolean

beforeEach(() => {
    vi.resetModules()
    sources = []
    sizes = []
    fetched = []
    online = true
    vi.stubGlobal('Image', class {
        set src(url: string) { sources.push(decodeURIComponent(url)) }
        decode() { return Promise.resolve() }
    })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        fetched.push(url)
        if (!online) throw new TypeError('offline')
        if (url.includes('missing')) return {ok: false, status: 404}
        return {ok: true, text: async () => FONT_CSS, blob: async () => new Blob(['file'], {type: 'font/woff2'})}
    }))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        fillRect: vi.fn(), drawImage: vi.fn(), measureText: (text: string) => ({width: text.length * 10}),
    } as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb) {
        sizes.push(`${this.width}x${this.height}`)
        cb(new Blob(['png']))
    })
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('year review images', () => {
    it.each([['story', '1080x1920'], ['square', '1080x1080']] as [WrappedFormat, string][])('draws a card as a %s', async (format, size) => {
        const {renderWrappedHighlightImage} = await import('../wrappedCard')
        await renderWrappedHighlightImage(KING, context({format}))
        expect(sizes).toEqual([size])
        for (const text of ['Review 2025', 'KC Test', 'Hansi: t:neutral', '3×']) expect(sources[0]).toContain(text)
    })

    it('puts the Latin fonts into the image, fetched once', async () => {
        const {renderWrappedCardImage, renderWrappedHighlightImage} = await import('../wrappedCard')
        await renderWrappedCardImage([KING], context())
        await renderWrappedHighlightImage(KING, context())
        expect(sources[1]).toContain('url(data:font/woff2;base64,')
        expect(sources[1]).not.toContain('fonts.test')
        expect(fetched).toHaveLength(2)
    })

    it('draws offline, and tries the fonts again next time', async () => {
        online = false
        const {renderWrappedCardImage} = await import('../wrappedCard')
        await expect(renderWrappedCardImage([KING], context())).resolves.toBeInstanceOf(Blob)
        online = true
        await renderWrappedCardImage([KING], context())
        expect(sources[1]).toContain('data:font/woff2')
    })

    it('embeds the logo and does without a broken one', async () => {
        const {renderWrappedCardImage} = await import('../wrappedCard')
        await renderWrappedCardImage([KING], context({logoUrl: '/uploads/logo.png'}))
        await renderWrappedCardImage([KING], context({logoUrl: '/uploads/missing.png'}))
        expect(sources[0]).toMatch(/<image href="data:/)
        expect(sources[1]).not.toContain('<image')
    })
})
