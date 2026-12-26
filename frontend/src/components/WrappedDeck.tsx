import {Caption} from '@/components/ui/Caption.tsx'
import {useEffect, useMemo, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {useT} from '@/i18n'
import type {ClubWrappedStats, WrappedStats} from '@/types'
import {useAppStore} from '@/store/app'
import {buildClubWrappedCards, buildWrappedCards, type WrappedAccent, type WrappedCard} from '@/lib/wrapped'
import {useThrowTracking} from '@/hooks/useClub.ts'
import {euro as fe} from '@/lib/format.ts'
import {WrappedShare} from '@/components/WrappedShare'
import {Button} from '@/components/ui/Button'
import {CountUp} from '@/components/ui/CountUp'
import {burstConfetti} from '@/lib/celebrate'
import {DURATION, flourishEnabled} from '@/lib/motion'
import {Share2} from 'lucide-react'

const ACCENT_CLASS: Record<WrappedAccent, string> = {
    primary: 'text-accent-fg',
    amber: 'text-accent-fg',
    red: 'text-danger-fg',
    green: 'text-positive-fg',
    cream: 'text-ink',
}

const ACCENT_GLOW: Record<WrappedAccent, string> = {
    primary: 'var(--accent-fg)',
    amber: 'var(--accent-fg)',
    red: 'var(--danger-fg)',
    green: 'var(--positive-fg)',
    cream: 'var(--ink)',
}

/** Where the card's emoji rises in the background; negative delays spread them over the height. */
const FLOATS = [
    {left: '6%', size: 'text-5xl', delay: -1},
    {left: '24%', size: 'text-3xl', delay: -5},
    {left: '44%', size: 'text-6xl', delay: -7},
    {left: '63%', size: 'text-3xl', delay: -3},
    {left: '82%', size: 'text-5xl', delay: -6},
]

/** The card's figure, counting up from zero when the card appears. */
function CardValue({card}: {card: WrappedCard}) {
    const [target, setTarget] = useState(() => flourishEnabled() ? 0 : card.count?.value ?? 0)
    useEffect(() => setTarget(card.count?.value ?? 0), [card])
    if (!card.count) return card.value
    return <CountUp value={target} format={card.count.format} duration={DURATION.slow * 2} className="tabular-nums"/>
}

interface WrappedStoryProps {
    open: boolean
    onClose: () => void
    /** What is being reviewed, e.g. "Year in Review 2026". */
    title: string
    year: number
    cards: WrappedCard[]
    /** Whose year it is, as written on the shared images. */
    name: string
    /** Start of the shared images' file names. */
    fileName: string
}

interface DeckProps<T> {
    open: boolean
    onClose: () => void
    stats: T
}

/** A member's own year review. */
export function WrappedDeck({open, onClose, stats}: DeckProps<WrappedStats>) {
    const t = useT()
    const throwTracking = useThrowTracking()
    const {user, regularMembers} = useAppStore()
    const cards = useMemo(() => buildWrappedCards(stats, fe, throwTracking), [stats, throwTracking])
    const member = regularMembers.find(m => m.id === stats.regular_member_id)
    return <WrappedStory open={open} onClose={onClose} cards={cards} year={stats.year}
                         title={`${t('wrapped.title')} ${stats.year}`} fileName={`jahresrueckblick-${stats.year}`}
                         name={member ? member.nickname || member.name : user?.name ?? ''}/>
}

/** The whole club's year review. */
export function ClubWrappedDeck({open, onClose, stats}: DeckProps<ClubWrappedStats>) {
    const t = useT()
    const throwTracking = useThrowTracking()
    const cards = useMemo(() => buildClubWrappedCards(stats, fe, throwTracking), [stats, throwTracking])
    return <WrappedStory open={open} onClose={onClose} cards={cards} year={stats.year}
                         title={`${t('wrapped.club.title')} ${stats.year}`} fileName={`vereinsrueckblick-${stats.year}`}
                         name={t('wrapped.club.card.intro')}/>
}

function WrappedStory({open, onClose, title, year, cards, name, fileName}: WrappedStoryProps) {
    const t = useT()
    const [sharing, setSharing] = useState(false)
    const [idx, setIdx] = useState(0)
    // The side a card comes in from
    const [back, setBack] = useState(false)
    const isFinale = cards[idx]?.id === 'finale'
    const touchStartX = useRef<number | null>(null)

    useEffect(() => {
        if (!open) return
        setIdx(0)
        setBack(false)
        setSharing(false)
    }, [open])

    useEffect(() => {
        if (open && isFinale && flourishEnabled()) burstConfetti()
    }, [open, isFinale])

    useEffect(() => {
        if (!open) return
        const onKey = (e: KeyboardEvent) => {
            if (sharing) {
                if (e.key === 'Escape') setSharing(false)
            } else if (e.key === 'Escape') onClose()
            else if (e.key === 'ArrowRight') {
                setBack(false)
                setIdx(i => Math.min(cards.length - 1, i + 1))
            } else if (e.key === 'ArrowLeft') {
                setBack(true)
                setIdx(i => Math.max(0, i - 1))
            }
        }
        document.addEventListener('keydown', onKey)
        document.body.style.overflow = 'hidden'
        return () => {
            document.removeEventListener('keydown', onKey)
            document.body.style.overflow = ''
        }
    }, [open, onClose, cards.length, sharing])

    if (!open) return null

    // Advancing past the final card closes the deck (the last slide reads "tap to finish").
    const goTo = (i: number) => {
        setBack(i < idx)
        setIdx(i)
    }
    const next = () => {
        if (idx >= cards.length - 1) onClose()
        else goTo(idx + 1)
    }
    const prev = () => goTo(Math.max(0, idx - 1))
    const card = cards[idx]
    const line = (n: number) => ({animationDelay: `calc(var(--motion-fast) * ${n})`})
    const accent = ACCENT_CLASS[card.accent]

    const onTouchStart = (e: React.TouchEvent) => {
        touchStartX.current = e.touches[0].clientX
    }
    const onTouchEnd = (e: React.TouchEvent) => {
        if (touchStartX.current === null) return
        const dx = e.changedTouches[0].clientX - touchStartX.current
        if (dx < -40) next()
        else if (dx > 40) prev()
        touchStartX.current = null
    }

    // Tap left third → prev, otherwise → next (Instagram-story style).
    const onTap = (e: React.MouseEvent) => {
        const {left, width} = e.currentTarget.getBoundingClientRect()
        const x = e.clientX - left
        if (x < width / 3) prev()
        else next()
    }

    // At the body: opened from a page it would otherwise lie below navigation and header
    return createPortal(
        <div
            data-no-ptr
            className="fixed inset-0 z-[60] isolate flex flex-col"
            style={{
                background: 'radial-gradient(circle at 50% 20%, var(--surface-2), var(--canvas) 70%)',
                paddingTop: 'env(safe-area-inset-top)',
                paddingBottom: 'env(safe-area-inset-bottom)',
            }}
            role="dialog"
            aria-modal="true"
            aria-label={title}
        >
            {/* Backdrop of the current card */}
            <div key={`backdrop-${card.id}`} aria-hidden="true"
                 className="absolute inset-0 -z-10 overflow-hidden pointer-events-none">
                <div className="kce-wrapped-glow absolute inset-0"
                     style={{background: `radial-gradient(circle at 50% 42%, color-mix(in srgb, ${ACCENT_GLOW[card.accent]} 24%, transparent), transparent 62%)`}}/>
                {flourishEnabled() && FLOATS.map(f => (
                    <span key={f.left} className={`kce-wrapped-float absolute -bottom-4 ${f.size}`}
                          style={{left: f.left, animationDelay: `calc(var(--motion-ambient) * ${f.delay})`}}>
                        {card.emoji}
                    </span>
                ))}
            </div>

            {sharing ? (
                <WrappedShare title={title} year={year} name={name} fileName={fileName} cards={cards} initialId={card.id} onBack={() => setSharing(false)}/>
            ) : <>
            {/* Progress segments — tappable to jump to any card (incl. back). */}
            <div className="flex gap-1 px-3 pt-3 pb-1">
                {cards.map((c, i) => (
                    <button
                        key={c.id}
                        type="button"
                        onClick={() => goTo(i)}
                        aria-label={t(c.headlineKey as never)}
                        className="flex-1 py-2 -my-1 cursor-pointer"
                    >
                        <div className="h-1 rounded-full overflow-hidden bg-line">
                            <div
                                className="h-full bg-ink transition-[width,opacity] duration-(--motion-slow)"
                                style={{width: i <= idx ? '100%' : '0%', opacity: i <= idx ? 1 : 0.3}}
                            />
                        </div>
                    </button>
                ))}
            </div>

            <div className="flex items-center justify-between px-4 pb-2">
                <Caption>
                    <span aria-hidden="true">🎁</span> {title}
                </Caption>
                <button
                    onClick={onClose}
                    aria-label={t('action.close')}
                    className="w-11 h-11 flex items-center justify-center text-ink text-2xl active:opacity-60"
                >
                    ✕
                </button>
            </div>

            {/* Card body — tap to advance */}
            <div
                className="flex-1 flex flex-col items-center justify-center px-8 text-center select-none cursor-pointer"
                onClick={onTap}
                onTouchStart={onTouchStart}
                onTouchEnd={onTouchEnd}
            >
                {/* Remounted per card, which starts its entrance */}
                <div key={card.id} className="kce-wrapped-card" data-back={back || undefined}>
                    <div className={`kce-wrapped-emoji mb-6 ${isFinale ? 'text-8xl' : 'text-7xl'}`}>{card.emoji}</div>
                    <div className="kce-wrapped-line text-xs font-bold text-muted uppercase tracking-[0.2em] mb-4" style={line(1)}>
                        {t(card.headlineKey as never)}
                    </div>
                    {isFinale ? (
                        <>
                            <div className={`kce-wrapped-line font-display font-bold text-4xl leading-tight ${accent}`} style={line(2)}>
                                {card.subtextKey ? t(card.subtextKey as never) : ''}
                            </div>
                            {card.subtextKey && (
                                <div className="kce-wrapped-line text-sm text-ink/80 mt-3 max-w-xs" style={line(3)}>
                                    {t(`${card.subtextKey}.sub` as never)}
                                </div>
                            )}
                        </>
                    ) : (
                        <>
                            <div className={`kce-wrapped-line font-display font-bold text-6xl leading-none ${accent}`} style={line(2)}>
                                <CardValue card={card}/>
                            </div>
                            {(card.subtextKey || card.subtextValue) && (
                                <div className="kce-wrapped-line text-sm text-ink/80 mt-4" style={line(3)}>
                                    {card.subtextKey ? t(card.subtextKey as never) : ''}
                                    {card.subtextKey && card.subtextValue ? ' ' : ''}
                                    {card.subtextValue ?? ''}
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>

            <div className="flex items-center justify-center gap-2 pb-4 text-sm text-muted">
                {idx < cards.length - 1 ? `${t('wrapped.tapNext')} →` : `${t('wrapped.tapDone')} ✓`}
            </div>
            <div className="px-4 pb-4">
                <Button type="button" variant={isFinale ? 'primary' : 'secondary'} block onClick={() => setSharing(true)}
                        className="flex items-center justify-center gap-2">
                    <Share2 size={16} aria-hidden="true"/>
                    {t('wrapped.share')}
                </Button>
            </div>
            </>}
        </div>,
        document.body,
    )
}
