/**
 * Shareable image of a member's year review: the whole {@link buildWrappedCards} deck on one card,
 * with the bowler type as the hero and the figures in a two-column grid. Shares canvas, header and
 * delivery with the evening recap card.
 */
import type {WrappedCard} from '@/lib/wrapped'
import {CARD_HEIGHT, CARD_WIDTH, canvasToPng, createRecapCanvas, type RecapBranding, type RecapTheme} from '@/lib/recapCard'

const MARGIN = 60
const BAND_HEIGHT = 510
const GRID_TOP = 545
const GRID_BOTTOM = 1270
const MAX_ROW_HEIGHT = 170
const COLUMN_WIDTH = (CARD_WIDTH - 2 * MARGIN) / 2
const TEXT_OFFSET = 85

/** Cuts a text with an ellipsis so that it fits the width in the current font. */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
    if (ctx.measureText(text).width <= maxWidth) return text
    const chars = [...text]
    while (chars.length > 0 && ctx.measureText(`${chars.join('')}…`).width > maxWidth) chars.pop()
    return `${chars.join('').trimEnd()}…`
}

export async function renderWrappedCardImage(
    cards: WrappedCard[],
    theme: RecapTheme,
    branding: RecapBranding,
    labels: { title: string; name: string },
    t: (key: string) => string,
): Promise<Blob> {
    const {canvas, ctx} = await createRecapCanvas(theme, branding, labels.title, BAND_HEIGHT)
    const text = (value: string, x: number, y: number, maxWidth: number) =>
        ctx.fillText(fitText(ctx, value, maxWidth), x, y)

    const finale = cards.find(c => c.id === 'finale')
    ctx.textAlign = 'center'
    ctx.fillStyle = theme.onAccent
    if (finale) {
        ctx.font = '120px sans-serif'
        ctx.fillText(finale.emoji, CARD_WIDTH / 2, 310)
    }
    ctx.font = '40px sans-serif'
    text(labels.name, CARD_WIDTH / 2, 385, CARD_WIDTH - 2 * MARGIN)
    if (finale?.subtextKey) {
        ctx.font = 'bold 72px sans-serif'
        text(t(finale.subtextKey), CARD_WIDTH / 2, 465, CARD_WIDTH - 2 * MARGIN)
    }

    const figures = cards.filter(c => c.id !== 'intro' && c.id !== 'finale')
    const rowHeight = Math.min(MAX_ROW_HEIGHT, (GRID_BOTTOM - GRID_TOP) / Math.ceil(figures.length / 2))
    ctx.textAlign = 'left'
    figures.forEach((card, i) => {
        const x = MARGIN + (i % 2) * COLUMN_WIDTH
        const y = GRID_TOP + Math.floor(i / 2) * rowHeight
        const textX = x + TEXT_OFFSET
        const maxWidth = COLUMN_WIDTH - TEXT_OFFSET - 20
        ctx.fillStyle = theme.ink
        ctx.font = '52px sans-serif'
        ctx.fillText(card.emoji, x, y + 75)
        ctx.font = 'bold 44px sans-serif'
        text(card.value, textX, y + 74, maxWidth)
        ctx.fillStyle = theme.muted
        ctx.font = 'bold 26px sans-serif'
        text(t(card.shareHeadlineKey ?? card.headlineKey), textX, y + 28, maxWidth)
        const sub = [card.subtextKey && t(card.subtextKey), card.subtextValue].filter(Boolean).join(' ')
        if (sub) {
            ctx.font = '26px sans-serif'
            text(sub, textX, y + 108, maxWidth)
        }
    })

    ctx.font = '24px sans-serif'
    ctx.fillStyle = theme.muted
    ctx.textAlign = 'center'
    ctx.fillText('Kegelkasse', CARD_WIDTH / 2, CARD_HEIGHT - 40)

    return canvasToPng(canvas)
}
