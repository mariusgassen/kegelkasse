import {useT} from '@/i18n'
import {Button} from '@/components/ui/Button.tsx'
import {Deco} from '@/components/ui/Deco.tsx'
import {defaultCelebrationRoundVariety} from '@/components/evening/CelebrationBanner.tsx'
import type {DrinkKind} from '@/hooks/useCaptureController.ts'
import type {CelebrationItem, DrinkRound} from '@/types.ts'

interface DrinkPanelProps {
    kind: DrinkKind
    onKind: (kind: DrinkKind) => void
    joining: number
    total: number
    onCancel: () => void
    onBook: (variety?: string) => void
    rounds: DrinkRound[]
    time: (ts: number) => string
    celebrations?: CelebrationItem[]
}

/** One drink, many people: who joins is chosen on the player tiles, everyone by default. */
export function DrinkPanel({kind, onKind, joining, total, onCancel, onBook, rounds, time, celebrations}: DrinkPanelProps) {
    const t = useT()
    const [latest] = [...rounds].sort((a, b) => b.client_timestamp - a.client_timestamp)
    const label = (k: DrinkKind) => (
        <><span aria-hidden="true">{k === 'beer' ? '🍺' : '🥃'}</span> {t(k === 'beer' ? 'drinks.beer' : 'drinks.shots')}</>
    )
    return (
        <section aria-label={t('drinks.title')}
                 className="my-auto flex min-w-0 flex-col items-center gap-2 p-3 lg:gap-3 lg:p-4">
            <div className="kce-segment flex" role="group" aria-label={t('drinks.title')}>
                {(['beer', 'shots'] as const).map(k => (
                    <button key={k} type="button" aria-pressed={kind === k} onClick={() => onKind(k)}
                            className="!min-h-11 !min-w-28 font-extrabold lg:!min-h-14 lg:!min-w-36 lg:!text-base">
                        {label(k)}
                    </button>
                ))}
            </div>
            <p className="font-display text-4xl font-bold lg:text-5xl" aria-live="polite">
                {joining} {t('capture.drinkOf')} {total}
            </p>
            <div className="flex w-full max-w-lg gap-3">
                <Button type="button" variant="secondary" className="!min-h-14" onClick={onCancel}>
                    {t('action.cancel')}
                </Button>
                <Button type="button" variant="primary" className="!min-h-14 flex-1 !text-base" disabled={!joining} onClick={() => onBook()}>
                    {t('capture.bookRound')}
                </Button>
            </div>
            {celebrations && celebrations.length > 0 && (
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                    {celebrations.map(c => {
                        const v = defaultCelebrationRoundVariety(c, t)
                        return (
                            <Button
                                key={`${c.kind}-${c.member_id}-${c.date}`}
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={!joining}
                                data-testid="drink-panel-celebration-btn"
                                onClick={() => onBook(v)}
                            >
                                <Deco>{c.kind === 'anniversary' ? '🎉 ' : '🎂 '}</Deco>
                                <span>{v}</span>
                            </Button>
                        )
                    })}
                </div>
            )}
            {/* Enough to notice that this round is already in */}
            {latest && (
                <p className="text-sm text-muted">
                    {t('capture.lastRound')}: {label(latest.drink_type)} · {latest.participant_ids.length} · {time(latest.client_timestamp)}
                </p>
            )}
        </section>
    )
}
