import {useEffect, useMemo, useRef, useState} from 'react'
import {ArrowLeft, Share2} from 'lucide-react'
import {useT} from '@/i18n'
import type {WrappedCard} from '@/lib/wrapped'
import {useClub} from '@/hooks/useClub.ts'
import {Button} from '@/components/ui/Button'
import {ModeToggle} from '@/components/ui/ModeToggle'
import {Switch} from '@/components/ui/Switch'
import {shareOrDownloadRecapImage} from '@/lib/recapCard'
import {renderWrappedCardImage, renderWrappedHighlightImage, type WrappedFormat} from '@/lib/wrappedCard'
import {wrappedPaint} from '@/lib/wrappedPaint'
import {prefersReducedMotion} from '@/lib/motion'

const OVERVIEW = 'overview'

interface WrappedShareProps {
    /** See the deck: heading, whose it is and how the files are called. */
    title: string
    name: string
    fileName: string
    cards: WrappedCard[]
    /** The same cards without sums of money. */
    discreetCards: WrappedCard[]
    /** The card the member was looking at; it is offered first. */
    initialId: string
    onBack: () => void
}

type Rendered = {blob: Blob; url: string} | 'failed'

/**
 * Picks the image to share: the overview or a single highlight, as a story or a square post, each
 * shown as it will be sent.
 * The images are drawn ahead, so that the tap on "share" opens the system dialog right away
 * (browsers only allow that shortly after a tap).
 */
export function WrappedShare({title, name, fileName, cards, discreetCards, initialId, onBack}: WrappedShareProps) {
    const t = useT()
    const {data: club, isLoading: clubLoading} = useClub()
    const items = useMemo(() => [
        {id: OVERVIEW, emoji: '🗂️', label: t('wrapped.share.overview')},
        ...cards.filter(c => c.id !== 'intro').map(c => ({
            id: c.id, emoji: c.emoji, label: t((c.shareHeadlineKey ?? c.headlineKey) as never),
        })),
    ], [cards, t])
    const [selected, setSelected] = useState(() => Math.max(0, items.findIndex(i => i.id === initialId)))
    const [format, setFormat] = useState<WrappedFormat>('story')
    const [amounts, setAmounts] = useState(true)
    // By what is picked, see imageKey
    const [images, setImages] = useState<Record<string, Rendered>>({})
    const [sharing, setSharing] = useState(false)
    // Shown here: the deck covers the island that renders toasts
    const [note, setNote] = useState<{text: string; failed?: boolean} | null>(null)
    const stripRef = useRef<HTMLDivElement>(null)
    const chipsRef = useRef<HTMLDivElement>(null)
    const backRef = useRef<HTMLButtonElement>(null)
    const startedRef = useRef(new Set<string>())
    const urlsRef = useRef<string[]>([])
    const aliveRef = useRef(true)

    const imageKey = (id: string) => `${format}-${amounts}-${id}`
    const hasAmounts = cards.some(c => c.id === 'penalties' || (c.id === 'trip' && !!c.value))
    const item = items[selected]
    const image = images[imageKey(item.id)]

    useEffect(() => {
        aliveRef.current = true
        backRef.current?.focus()
        scrollTo(selected, 'auto')
        return () => {
            aliveRef.current = false
            urlsRef.current.forEach(url => URL.revokeObjectURL(url))
            urlsRef.current = []
            startedRef.current.clear()
        }
    }, []) // eslint-disable-line react-hooks/exhaustive-deps

    // Draw the selected image and its neighbours
    useEffect(() => {
        if (clubLoading) return
        const context = {
            format,
            paint: wrappedPaint(club?.settings),
            club: club?.name ?? 'Kegelkasse',
            logoUrl: club?.settings?.logo_url ?? null,
            title, name,
            t: (key: string) => t(key as never),
        }
        for (const {id} of [items[selected], items[selected + 1], items[selected - 1]].filter(Boolean)) {
            const key = imageKey(id)
            if (startedRef.current.has(key)) continue
            startedRef.current.add(key)
            const shown = amounts ? cards : discreetCards
            const card = shown.find(c => c.id === id)
            const drawing = card ? renderWrappedHighlightImage(card, context) : renderWrappedCardImage(shown, context)
            drawing.then(blob => {
                if (!aliveRef.current) return
                const url = URL.createObjectURL(blob)
                urlsRef.current.push(url)
                setImages(prev => ({...prev, [key]: {blob, url}}))
            }).catch(() => {
                if (aliveRef.current) setImages(prev => ({...prev, [key]: 'failed'}))
            })
        }
    }, [selected, format, amounts, clubLoading]) // eslint-disable-line react-hooks/exhaustive-deps

    // Keep the picked chip in view
    useEffect(() => {
        const chips = chipsRef.current
        const chip = chips?.children[selected] as HTMLElement | undefined
        if (chips && chip) chips.scrollLeft = chip.offsetLeft - (chips.clientWidth - chip.clientWidth) / 2
    }, [selected])

    function scrollTo(index: number, behavior: ScrollBehavior) {
        const strip = stripRef.current
        const slide = strip?.children[index] as HTMLElement | undefined
        if (strip && slide) strip.scrollTo?.({left: slide.offsetLeft - (strip.clientWidth - slide.clientWidth) / 2, behavior})
    }

    function pick(index: number) {
        setSelected(index)
        setNote(null)
        // Straight there: a smooth scroll would pass, and draw, everything in between
        scrollTo(index, Math.abs(index - selected) > 1 || prefersReducedMotion() ? 'auto' : 'smooth')
    }

    /** The slide in the middle of the strip is the picked one. */
    function onScroll() {
        const strip = stripRef.current
        if (!strip) return
        const middle = strip.scrollLeft + strip.clientWidth / 2
        const index = [...strip.children].findIndex(el => {
            const {offsetLeft, offsetWidth} = el as HTMLElement
            return middle >= offsetLeft && middle < offsetLeft + offsetWidth
        })
        if (index >= 0 && index !== selected) {
            setSelected(index)
            setNote(null)
        }
    }

    async function share() {
        if (!image || image === 'failed') return
        setSharing(true)
        setNote(null)
        try {
            const file = `${fileName}${item.id === OVERVIEW ? '' : `-${item.id}`}-${format}.png`
            const result = await shareOrDownloadRecapImage(image.blob, file, title, title)
            setNote({text: t(result === 'shared' ? 'recap.shared' : 'recap.downloaded')})
        } catch (e) {
            // Closing the system share dialog is not a failure
            if ((e as Error)?.name !== 'AbortError') setNote({text: t('error.generic'), failed: true})
        } finally {
            setSharing(false)
        }
    }

    return (
        <div className="flex min-h-0 flex-1 flex-col animate-fade-in">
            <div className="flex items-center gap-2 px-2 pt-2">
                <button ref={backRef} type="button" onClick={onBack} aria-label={t('wrapped.share.back')}
                        className="flex h-11 w-11 items-center justify-center text-ink active:opacity-60">
                    <ArrowLeft size={22} aria-hidden="true"/>
                </button>
                <h2 className="font-display text-xl font-bold text-ink">{t('wrapped.share.title')}</h2>
            </div>

            <div className="mx-auto w-full max-w-sm px-4 pt-2">
                <ModeToggle value={format} onChange={v => { setFormat(v as WrappedFormat); setNote(null) }} options={[
                    {value: 'story', label: t('wrapped.share.story')},
                    {value: 'square', label: t('wrapped.share.square')},
                ]}/>
                {hasAmounts && (
                    <div className="pt-3">
                        <Switch checked={amounts} onChange={v => { setAmounts(v); setNote(null) }} label={t('wrapped.share.amounts')}/>
                    </div>
                )}
            </div>

            <div ref={stripRef} onScroll={onScroll} data-testid="wrapped-share-strip"
                 style={{scrollbarWidth: 'none'}}
                 className="kce-photos relative flex min-h-0 flex-1 snap-x snap-mandatory items-center gap-4 overflow-x-auto overscroll-x-contain px-[14vw] py-4">
                {items.map((it, i) => {
                    const shown = images[imageKey(it.id)]
                    return (
                        <div key={it.id} onClick={() => { if (i !== selected) pick(i) }}
                             className={`flex h-full w-[72vw] max-w-sm flex-shrink-0 snap-center items-center justify-center transition-[transform,opacity] duration-(--motion-base) ${i === selected ? '' : 'scale-90 opacity-50'}`}>
                            {shown && shown !== 'failed' ? (
                                <img src={shown.url} alt={it.label} draggable={false}
                                     className="max-h-full max-w-full rounded-2xl shadow-2xl"/>
                            ) : (
                                <div className={`flex ${format === 'story' ? 'aspect-[9/16] h-full' : 'aspect-square w-full'} max-h-full max-w-full items-center justify-center rounded-2xl bg-surface-2 text-6xl ${shown ? '' : 'kce-skeleton'}`}>
                                    <span aria-hidden="true">{it.emoji}</span>
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>

            <p className="px-4 text-center text-base font-bold text-ink">{item.label}</p>
            <div ref={chipsRef} role="group" aria-label={t('wrapped.share.title')}
                 style={{scrollbarWidth: 'none'}}
                 className="kce-photos relative flex gap-2 overflow-x-auto overscroll-x-contain px-4 py-3">
                {items.map((it, i) => (
                    <button key={it.id} type="button" aria-label={it.label} aria-pressed={i === selected} onClick={() => pick(i)}
                            className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full border-2 text-2xl transition-colors ${i === selected ? 'border-accent bg-surface-2' : 'border-transparent bg-surface'}`}>
                        <span aria-hidden="true">{it.emoji}</span>
                    </button>
                ))}
            </div>

            <div className="px-4 pb-4">
                <div role="status" className={`text-center text-sm ${note?.failed || image === 'failed' ? 'text-danger-fg' : 'text-positive-fg'}`}>
                    {(note || image === 'failed') && <p className="pb-2">{note?.text ?? t('error.generic')}</p>}
                </div>
                <Button type="button" variant="primary" block disabled={sharing || !image || image === 'failed'}
                        onClick={() => void share()} className="flex items-center justify-center gap-2">
                    <Share2 size={16} aria-hidden="true"/>
                    {t('wrapped.share.image')}
                </Button>
            </div>
        </div>
    )
}
