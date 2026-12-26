/**
 * Shareable images of a member's year review, drawn from the {@link buildWrappedCards} deck: one
 * overview of all figures, and one poster per highlight, each as a story (9:16) or a square post.
 * They stand on the same backdrop (glow, rays, scattered emoji) and share canvas, header and
 * delivery with the evening recap card.
 */
import type {WrappedAccent, WrappedCard} from '@/lib/wrapped'
import {
    CARD_WIDTH, canvasToPng, drawCardHeader, newCardCanvas, recapTheme,
    type RecapBranding, type RecapTheme,
} from '@/lib/recapCard'
import {DEFAULT_DARK_BG, deriveTokens} from '@/lib/tokens'

export interface WrappedTheme extends RecapTheme {
    surface: string
    /** Text and glow colour per card accent. */
    accents: Record<WrappedAccent, string>
}

export function wrappedTheme(settings: Parameters<typeof recapTheme>[0]): WrappedTheme {
    const tokens = deriveTokens({
        primary: settings?.primary_color, secondary: settings?.secondary_color, bg: DEFAULT_DARK_BG,
    })
    return {
        ...recapTheme(settings),
        surface: tokens['--surface'],
        accents: {
            primary: tokens['--accent-fg'], amber: tokens['--accent-fg'], red: tokens['--danger-fg'],
            green: tokens['--positive-fg'], cream: tokens['--ink'],
        },
    }
}

export type WrappedFormat = 'story' | 'square'

/**
 * Vertical positions (text baselines unless named otherwise) and font sizes per format. Stories
 * keep clear of the top and bottom, where Instagram and WhatsApp lay their own controls.
 */
const LAYOUT = {
    story: {
        height: 1920, header: 190, footer: 1690,
        poster: {emojiCenter: 700, emoji: 340, name: 1010, headline: 1080, value: 1300, valueSize: 220, subline: 1395, year: 1590},
        overview: {emojiCenter: 440, emoji: 180, name: 600, nameSize: 44, type: 700, typeSize: 92, tilesTop: 755, tilesBottom: 1625},
    },
    square: {
        height: 1080, header: 40, footer: 1052,
        poster: {emojiCenter: 330, emoji: 230, name: 535, headline: 597, value: 780, valueSize: 180, subline: 868, year: 985},
        overview: {emojiCenter: 200, emoji: 96, name: 292, nameSize: 32, type: 352, typeSize: 60, tilesTop: 380, tilesBottom: 1010},
    },
} as const

export interface WrappedImageContext {
    format: WrappedFormat
    theme: WrappedTheme
    branding: RecapBranding
    labels: { title: string; name: string; year: number }
    t: (key: string) => string
}

const MARGIN = 60
const CENTER = CARD_WIDTH / 2
const INNER_WIDTH = CARD_WIDTH - 2 * MARGIN
const display = (size: number) => `700 ${size}px Lora, Georgia, serif`
const BODY_FAMILY = 'Nunito, system-ui, sans-serif'
const body = (size: number, weight = 400) => `${weight} ${size}px ${BODY_FAMILY}`

/** Where the emoji is scattered in the backdrop, `y` as a share of the height. */
const SCATTER = [
    {x: 110, y: .25, size: 90, turn: -20}, {x: 965, y: .21, size: 110, turn: 18},
    {x: 215, y: .42, size: 60, turn: 25}, {x: 890, y: .42, size: 70, turn: -28},
    {x: 80, y: .64, size: 80, turn: 12}, {x: 1005, y: .66, size: 95, turn: -14},
    {x: 150, y: .89, size: 110, turn: -24}, {x: 930, y: .88, size: 85, turn: 22},
]

/** Cuts a text with an ellipsis so that it fits the width in the current font. */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
    if (ctx.measureText(text).width <= maxWidth) return text
    const chars = [...text]
    while (chars.length > 0 && ctx.measureText(`${chars.join('')}…`).width > maxWidth) chars.pop()
    return `${chars.join('').trimEnd()}…`
}

/** Sets the largest display font up to `size` in which the text fits the width. */
function fitDisplayFont(ctx: CanvasRenderingContext2D, text: string, size: number, maxWidth: number) {
    ctx.font = display(size)
    const width = ctx.measureText(text).width
    if (width > maxWidth) ctx.font = display(Math.floor(size * maxWidth / width))
}

/** A canvas does not wait for web fonts; without them (offline) the fallbacks are drawn. */
async function loadFonts() {
    try {
        await Promise.all([display(40), body(40), body(40, 800)].map(font => document.fonts?.load(font)))
    } catch {
        // the fallback fonts are fine
    }
}

function drawBackdrop(ctx: CanvasRenderingContext2D, color: string, emoji: string, height: number, centerY: number, scatter: number) {
    ctx.save()
    const glow = ctx.createRadialGradient(CENTER, centerY, 0, CENTER, centerY, height * .65)
    glow.addColorStop(0, color)
    glow.addColorStop(1, 'transparent')
    ctx.fillStyle = glow
    ctx.globalAlpha = 0.42
    ctx.fillRect(0, 0, CARD_WIDTH, height)

    // Rays fanning out from behind the hero, fading with the glow
    ctx.globalAlpha = 0.13
    const rays = 14
    for (let i = 0; i < rays; i++) {
        const from = (i / rays) * Math.PI * 2 - 0.12
        ctx.beginPath()
        ctx.moveTo(CENTER, centerY)
        ctx.arc(CENTER, centerY, height * 1.1, from, from + Math.PI / rays)
        ctx.closePath()
        ctx.fill()
    }

    ctx.globalAlpha = scatter
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const spot of SCATTER) {
        ctx.save()
        ctx.translate(spot.x, spot.y * height)
        ctx.rotate(spot.turn * Math.PI / 180)
        ctx.font = body(spot.size)
        ctx.fillText(emoji, 0, 0)
        ctx.restore()
    }
    ctx.restore()
}

async function startImage({format, theme, branding, labels}: WrappedImageContext, color: string, emoji: string, centerY: number, scatter: number) {
    await loadFonts()
    const {canvas, ctx} = newCardCanvas(theme.canvas, LAYOUT[format].height)
    drawBackdrop(ctx, color, emoji, LAYOUT[format].height, centerY, scatter)
    await drawCardHeader(ctx, branding, labels.title, {text: theme.ink, badge: theme.accent, onBadge: theme.onAccent},
        LAYOUT[format].header, BODY_FAMILY)
    return {canvas, ctx}
}

function drawFooter(ctx: CanvasRenderingContext2D, {format, theme}: WrappedImageContext) {
    ctx.textAlign = 'center'
    ctx.fillStyle = theme.muted
    ctx.font = body(26, 800)
    ctx.fillText('🎳 Kegelkasse', CENTER, LAYOUT[format].footer)
}

/** The big emoji with a halo in its own light. */
function drawHero(ctx: CanvasRenderingContext2D, emoji: string, size: number, centerY: number, color: string) {
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.shadowColor = color
    ctx.shadowBlur = size / 3
    ctx.font = body(size)
    ctx.fillStyle = color
    ctx.fillText(emoji, CENTER, centerY)
    ctx.restore()
}

const headlineOf = (card: WrappedCard, t: WrappedImageContext['t']) => t(card.shareHeadlineKey ?? card.headlineKey)
const sublineOf = (card: WrappedCard, t: WrappedImageContext['t']) =>
    [card.subtextKey && t(card.subtextKey), card.subtextValue].filter(Boolean).join(' ')

/** One card of the deck as a poster of its own. */
export async function renderWrappedHighlightImage(card: WrappedCard, context: WrappedImageContext): Promise<Blob> {
    const {theme, labels, t} = context
    const color = theme.accents[card.accent]
    const at = LAYOUT[context.format].poster
    const isFinale = card.id === 'finale'
    const {canvas, ctx} = await startImage(context, color, card.emoji, at.emojiCenter, 0.2)
    ctx.textAlign = 'center'

    // The year, huge and barely there, behind the texts
    ctx.save()
    ctx.globalAlpha = 0.07
    ctx.fillStyle = theme.ink
    ctx.font = display(430)
    ctx.fillText(String(labels.year), CENTER, at.year)
    ctx.restore()

    drawHero(ctx, card.emoji, at.emoji, at.emojiCenter, color)

    ctx.fillStyle = theme.ink
    ctx.font = body(46, 800)
    ctx.fillText(fitText(ctx, labels.name, INNER_WIDTH), CENTER, at.name)
    ctx.fillStyle = theme.muted
    ctx.font = body(42, 800)
    ctx.fillText(fitText(ctx, headlineOf(card, t), INNER_WIDTH), CENTER, at.headline)

    const value = isFinale && card.subtextKey ? t(card.subtextKey) : card.value
    ctx.fillStyle = color
    fitDisplayFont(ctx, value, at.valueSize, INNER_WIDTH)
    ctx.fillText(value, CENTER, at.value)

    const subline = isFinale && card.subtextKey ? t(`${card.subtextKey}.sub`) : sublineOf(card, t)
    if (subline) {
        ctx.fillStyle = theme.ink
        ctx.font = body(44)
        ctx.fillText(fitText(ctx, subline, INNER_WIDTH), CENTER, at.subline)
    }

    drawFooter(ctx, context)
    return canvasToPng(canvas)
}

const TILE_GAP = 14
const TILE_MAX_HEIGHT = 160

function drawTile(ctx: CanvasRenderingContext2D, card: WrappedCard, x: number, y: number, width: number, height: number, context: WrappedImageContext) {
    const {theme, t} = context
    const color = theme.accents[card.accent]
    ctx.save()
    ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(x, y, width, height, 26)
    else ctx.rect(x, y, width, height)
    ctx.globalAlpha = 0.82
    ctx.fillStyle = theme.surface
    ctx.fill()
    ctx.globalAlpha = 0.45
    ctx.strokeStyle = color
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.restore()

    const middle = y + height / 2
    const scale = height / 120
    const textX = x + 108
    const maxWidth = width - 108 - 18
    ctx.textAlign = 'left'
    ctx.fillStyle = theme.ink
    ctx.font = body(56)
    ctx.fillText(card.emoji, x + 22, middle + 20)
    ctx.fillStyle = theme.muted
    ctx.font = body(22 * scale, 800)
    ctx.fillText(fitText(ctx, headlineOf(card, t), maxWidth), textX, middle - 26 * scale)
    ctx.fillStyle = color
    fitDisplayFont(ctx, card.value, 44 * scale, maxWidth)
    ctx.fillText(card.value, textX, middle + 16 * scale)
    const subline = sublineOf(card, t)
    if (subline) {
        ctx.fillStyle = theme.ink
        ctx.font = body(21 * scale)
        ctx.fillText(fitText(ctx, subline, maxWidth), textX, middle + 46 * scale)
    }
}

/** All figures of the year on one image, under the member's bowler type. */
export async function renderWrappedCardImage(cards: WrappedCard[], context: WrappedImageContext): Promise<Blob> {
    const {theme, labels, t} = context
    const finale = cards.find(c => c.id === 'finale')
    const emoji = finale?.emoji ?? '🎳'
    const at = LAYOUT[context.format].overview
    const {canvas, ctx} = await startImage(context, theme.accents.primary, emoji, at.emojiCenter, 0.1)

    drawHero(ctx, emoji, at.emoji, at.emojiCenter, theme.accents.primary)
    ctx.textAlign = 'center'
    ctx.fillStyle = theme.ink
    ctx.font = body(at.nameSize, 800)
    ctx.fillText(fitText(ctx, labels.name, INNER_WIDTH), CENTER, at.name)
    if (finale?.subtextKey) {
        const type = t(finale.subtextKey)
        ctx.fillStyle = theme.accents.primary
        fitDisplayFont(ctx, type, at.typeSize, INNER_WIDTH)
        ctx.fillText(type, CENTER, at.type)
    }

    const figures = cards.filter(c => c.id !== 'intro' && c.id !== 'finale')
    const rows = Math.ceil(figures.length / 2)
    const height = Math.min(TILE_MAX_HEIGHT, (at.tilesBottom - at.tilesTop + TILE_GAP) / rows - TILE_GAP)
    const top = at.tilesTop + (at.tilesBottom - at.tilesTop - rows * (height + TILE_GAP) + TILE_GAP) / 2
    const half = (INNER_WIDTH - TILE_GAP) / 2
    figures.forEach((card, i) => {
        // A last one without a partner takes the whole row
        const width = i === figures.length - 1 && i % 2 === 0 ? INNER_WIDTH : half
        drawTile(ctx, card, MARGIN + (i % 2) * (half + TILE_GAP), top + Math.floor(i / 2) * (height + TILE_GAP), width, height, context)
    })

    drawFooter(ctx, context)
    return canvasToPng(canvas)
}
