/**
 * Shareable images of a year review: the same artwork as in the deck (see `components/wrapped/art`),
 * drawn as SVG and turned into a PNG. An SVG used as an image loads nothing by itself, so fonts and
 * logo are put into it.
 */
import {createElement, type ReactElement} from 'react'
import {flushSync} from 'react-dom'
import {createRoot} from 'react-dom/client'
import {CardPoster, OverviewPoster, POSTER_WIDTH, posterHeight, type PosterProps} from '@/components/wrapped/art/posters.tsx'
import {CARD_WIDTH, canvasToPng, newCardCanvas} from '@/lib/recapCard'
import type {WrappedCard} from '@/lib/wrapped'

export type {WrappedFormat} from '@/components/wrapped/art/posters.tsx'

export interface WrappedImageContext extends Omit<PosterProps, 'logo'> {
    logoUrl: string | null
}

// Not the address index.html uses: what the service worker keeps for that one cannot be read here
const FONTS_URL = 'https://fonts.googleapis.com/css2?family=Lora:wght@700&family=Nunito:wght@800&display=block'

async function dataUrl(url: string): Promise<string> {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`year review image: ${url} answered ${response.status}`)
    const blob = await response.blob()
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as string)
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(blob)
    })
}

/** The Latin parts of the app's fonts as CSS with the files in it. */
async function loadFontCss(): Promise<string> {
    const response = await fetch(FONTS_URL)
    if (!response.ok) throw new Error(`year review image: fonts answered ${response.status}`)
    const faces = (await response.text()).match(/\/\* latin(-ext)? \*\/\s*@font-face\s*{[^}]*}/g) ?? []
    return (await Promise.all(faces.map(async face => {
        const url = face.match(/url\(([^)]+)\)/)?.[1]
        return url ? face.replace(url, await dataUrl(url)) : ''
    }))).join('\n')
}

let fontCss: Promise<string> | null = null

/** Without them (offline) the fallback fonts are drawn, and the next image tries again. */
function fonts(): Promise<string> {
    fontCss ??= loadFontCss().catch(() => {
        fontCss = null
        return ''
    })
    return fontCss
}

/** Logos by address; a broken one must not cost the image. */
const logos = new Map<string, Promise<string | null>>()

function logoData(url: string | null): Promise<string | null> {
    if (!url) return Promise.resolve(null)
    let logo = logos.get(url)
    if (!logo) {
        logo = dataUrl(url).catch(() => {
            logos.delete(url)
            return null
        })
        logos.set(url, logo)
    }
    return logo
}

function toSvg(poster: ReactElement, css: string, height: number): string {
    const host = document.createElement('div')
    const root = createRoot(host)
    flushSync(() => root.render(poster))
    const svg = host.querySelector('svg')!
    svg.setAttribute('width', String(CARD_WIDTH))
    svg.setAttribute('height', String(height))
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
    style.textContent = css
    svg.prepend(style)
    const xml = new XMLSerializer().serializeToString(svg)
    root.unmount()
    return xml
}

async function toPng(poster: ReactElement, format: WrappedImageContext['format'], background: string): Promise<Blob> {
    const height = posterHeight(format) * CARD_WIDTH / POSTER_WIDTH
    const image = new Image()
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(toSvg(poster, await fonts(), height))}`
    await image.decode()
    const {canvas, ctx} = newCardCanvas(background, height)
    ctx.drawImage(image, 0, 0, CARD_WIDTH, height)
    // Safari has the embedded fonts ready only after an image was drawn once
    await new Promise(resolve => setTimeout(resolve, 60))
    ctx.drawImage(image, 0, 0, CARD_WIDTH, height)
    return canvasToPng(canvas)
}

async function posterProps({logoUrl, ...context}: WrappedImageContext): Promise<PosterProps> {
    const [logo] = await Promise.all([
        logoData(logoUrl),
        // The texts are measured before they are drawn
        Promise.all(['700 40px Lora', '800 40px Nunito'].map(font => document.fonts?.load(font))).catch(() => undefined),
    ])
    return {...context, logo}
}

/** One card of the deck as a poster of its own. */
export async function renderWrappedHighlightImage(card: WrappedCard, context: WrappedImageContext): Promise<Blob> {
    return toPng(createElement(CardPoster, {...await posterProps(context), card}), context.format, context.paint.tones[card.tone].bg)
}

/** All figures of the year on one image. */
export async function renderWrappedCardImage(cards: WrappedCard[], context: WrappedImageContext): Promise<Blob> {
    return toPng(createElement(OverviewPoster, {...await posterProps(context), cards}), context.format, context.paint.accent)
}
