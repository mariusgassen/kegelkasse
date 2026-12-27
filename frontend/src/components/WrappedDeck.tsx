import {useEffect, useMemo, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {Share2, X} from 'lucide-react'
import {useT} from '@/i18n'
import type {ClubWrappedStats, WrappedStats} from '@/types'
import {useAppStore} from '@/store/app'
import {buildClubWrappedCards, buildWrappedCards, type WrappedCard} from '@/lib/wrapped'
import {type WrappedPaint, wrappedPaint} from '@/lib/wrappedPaint'
import {useClub, useThrowTracking} from '@/hooks/useClub.ts'
import {useCountUp} from '@/hooks/useCountUp'
import {euro as fe} from '@/lib/format.ts'
import {WrappedShare} from '@/components/WrappedShare'
import {Scene, SceneBackground, STAGE} from '@/components/wrapped/art/scenes.tsx'
import {burstConfetti} from '@/lib/celebrate'
import {DURATION, flourishEnabled} from '@/lib/motion'

/** The picture of a card. Mounted anew for every card, which starts its animations and the counting. */
function CardStage({card, paint, name}: {card: WrappedCard; paint: WrappedPaint; name: string}) {
    const t = useT()
    const [lively] = useState(flourishEnabled)
    const [target, setTarget] = useState(lively ? 0 : card.count?.value ?? 0)
    useEffect(() => setTarget(card.count?.value ?? 0), [card])
    const shown = useCountUp(target, DURATION.slow * 2)
    const value = card.count ? card.count.format(shown) : card.value
    return (
        <svg viewBox={`0 0 ${STAGE.width} ${STAGE.height}`} className={`h-full w-full overflow-visible ${lively ? 'kce-scene' : ''}`}>
            <SceneBackground card={card} paint={paint}/>
            <Scene card={card} value={value} paint={paint} t={key => t(key as never)} name={name}/>
        </svg>
    )
}

interface WrappedStoryProps {
    open: boolean
    onClose: () => void
    /** What is being reviewed, e.g. "Year in Review 2026". */
    title: string
    cards: WrappedCard[]
    /** The same cards without sums of money, for sharing. */
    discreetCards: WrappedCard[]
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
    const cards = useMemo(() => buildWrappedCards(stats, fe, {throwTracking}), [stats, throwTracking])
    const discreetCards = useMemo(() => buildWrappedCards(stats, fe, {throwTracking, amounts: false}), [stats, throwTracking])
    const member = regularMembers.find(m => m.id === stats.regular_member_id)
    return <WrappedStory open={open} onClose={onClose} cards={cards} discreetCards={discreetCards}
                         title={`${t('wrapped.title')} ${stats.year}`} fileName={`jahresrueckblick-${stats.year}`}
                         name={member ? member.nickname || member.name : user?.name ?? ''}/>
}

/** The whole club's year review. */
export function ClubWrappedDeck({open, onClose, stats}: DeckProps<ClubWrappedStats>) {
    const t = useT()
    const throwTracking = useThrowTracking()
    const cards = useMemo(() => buildClubWrappedCards(stats, fe, {throwTracking}), [stats, throwTracking])
    const discreetCards = useMemo(() => buildClubWrappedCards(stats, fe, {throwTracking, amounts: false}), [stats, throwTracking])
    return <WrappedStory open={open} onClose={onClose} cards={cards} discreetCards={discreetCards}
                         title={`${t('wrapped.club.title')} ${stats.year}`} fileName={`vereinsrueckblick-${stats.year}`}
                         name={t('wrapped.club.card.intro')}/>
}

function WrappedStory({open, onClose, title, cards, discreetCards, name, fileName}: WrappedStoryProps) {
    const t = useT()
    const {data: club} = useClub()
    const paint = useMemo(() => wrappedPaint(club?.settings), [club?.settings])
    const [sharing, setSharing] = useState(false)
    const [idx, setIdx] = useState(0)
    const isFinale = cards[idx]?.id === 'finale'
    const touchStartX = useRef<number | null>(null)

    useEffect(() => {
        if (!open) return
        setIdx(0)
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
            else if (e.key === 'ArrowRight') setIdx(i => Math.min(cards.length - 1, i + 1))
            else if (e.key === 'ArrowLeft') setIdx(i => Math.max(0, i - 1))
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
    const next = () => {
        if (idx >= cards.length - 1) onClose()
        else setIdx(idx + 1)
    }
    const prev = () => setIdx(Math.max(0, idx - 1))
    const card = cards[idx]
    const {bg, ink} = paint.tones[card.tone]
    const hint = idx === 0 ? 'wrapped.tapNext' : idx === cards.length - 1 ? 'wrapped.tapDone' : null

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
            className="fixed inset-0 z-[60] isolate flex flex-col overflow-hidden bg-canvas"
            style={{
                ...(sharing ? {} : {background: bg, color: ink}),
                paddingTop: 'env(safe-area-inset-top)',
                paddingBottom: 'env(safe-area-inset-bottom)',
            }}
            role="dialog"
            aria-modal="true"
            aria-label={title}
        >
            {sharing ? (
                <WrappedShare title={title} name={name} fileName={fileName} cards={cards} discreetCards={discreetCards}
                              initialId={card.id} onBack={() => setSharing(false)}/>
            ) : <>
            {/* Progress segments — tappable to jump to any card (incl. back). The picture reaches behind them. */}
            <div className="relative z-10 flex gap-1 px-3 pt-3 pb-1">
                {cards.map((c, i) => (
                    <button
                        key={c.id}
                        type="button"
                        onClick={() => setIdx(i)}
                        aria-label={t(c.headlineKey as never)}
                        className="flex-1 py-2 -my-1 cursor-pointer"
                    >
                        <div className="h-1 rounded-full bg-current transition-opacity duration-(--motion-slow)" style={{opacity: i <= idx ? 1 : 0.3}}/>
                    </button>
                ))}
            </div>

            <div className="relative z-10 flex items-center justify-between pl-4 pr-2">
                <h2 className="text-lg font-bold">{t(card.headlineKey as never)}</h2>
                <button type="button" onClick={onClose} aria-label={t('action.close')}
                        className="w-11 h-11 flex items-center justify-center active:opacity-60">
                    <X size={22} aria-hidden="true"/>
                </button>
            </div>

            {/* Card body — tap to advance */}
            <div
                className="min-h-0 flex-1 select-none cursor-pointer"
                data-testid="wrapped-stage"
                onClick={onTap}
                onTouchStart={onTouchStart}
                onTouchEnd={onTouchEnd}
            >
                <CardStage key={card.id} card={card} paint={paint} name={name}/>
            </div>

            <div className="relative z-10 px-4 pb-4 pt-2">
                {hint && <p className="pb-2 text-center text-sm font-bold">{t(hint)}</p>}
                <button type="button" onClick={() => setSharing(true)} style={{background: ink, color: bg}}
                        className="flex w-full min-h-12 items-center justify-center gap-2 rounded-xl text-base font-bold active:opacity-80">
                    <Share2 size={16} aria-hidden="true"/>
                    {t('wrapped.share')}
                </button>
            </div>
            </>}
        </div>,
        document.body,
    )
}
