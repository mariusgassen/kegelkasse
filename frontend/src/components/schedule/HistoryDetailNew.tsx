import type {ReactNode} from 'react'
import {Share2} from 'lucide-react'
import {useT} from '@/i18n'
import {AiRecapButton} from '@/components/ai/AiRecapButton.tsx'
import {EventTicker} from '@/components/evening/EventTicker.tsx'
import {CardActionMenu, type SheetAction} from '@/components/ui/ActionSheet.tsx'
import {AddButton} from '@/components/ui/AddButton.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {ExpandableCard} from '@/components/ui/ExpandableCard.tsx'
import {LedgerHeading} from '@/components/ui/LedgerRow.tsx'
import {Markdown} from '@/components/ui/Markdown.tsx'
import {ZoomableImage} from '@/components/ui/ZoomableImage.tsx'
import {MeBadge} from '@/components/ui/MemberBadges.tsx'
import {finishedGames, type GuestRules, myEvening, penaltyTotals} from '@/lib/historyTotals.ts'
import {buildEventFeed} from '@/lib/liveEvening.ts'
import type {Evening} from '@/types.ts'
import {euro as money} from '@/lib/format.ts'

function Line({name, value}: {name: ReactNode; value: ReactNode}) {
    return (
        <div className="flex items-center justify-between gap-3 border-b border-line/70 py-2 text-sm">
            <span className="min-w-0 truncate text-ink">{name}</span>
            <span className="flex-shrink-0 text-right">{value}</span>
        </div>
    )
}

/** What happened on a past evening, unfolded below its row. */
export function HistoryDetailNew({detail, title, actions, sharing, onShare, timeline, onAddPenalty, memberId, guests}: {
    detail: Evening
    title: string
    /** Reopen and delete, as far as they apply. */
    actions: SheetAction[]
    sharing: boolean
    onShare: () => void
    /** The full penalty timeline with its filters. */
    timeline: ReactNode
    /** Books a forgotten penalty; absent without the right to correct this evening. */
    onAddPenalty?: () => void
    /** The viewer's own member, if their account has one. */
    memberId: number | null | undefined
    guests: GuestRules
}) {
    const t = useT()
    const games = finishedGames(detail)
    const totals = penaltyTotals(detail, guests)
    const mine = myEvening(detail, memberId, guests)
    const beers = detail.drink_rounds.filter(r => r.drink_type === 'beer').length
    const shots = detail.drink_rounds.filter(r => r.drink_type === 'shots').length

    return (
        <div className="border-b border-line/70 pb-4 pt-3">
            {mine && (
                <section className="mb-4 [&>div:first-child]:mt-0">
                    <LedgerHeading as="h3" title={t('history.myEvening')}
                                   aside={<span className="font-bold text-ink">{money(mine.sum)}</span>}/>
                    {mine.lines.length === 0 && <p className="py-2 text-sm text-muted">{t('history.myNoPenalties')}</p>}
                    {mine.lines.map(p => (
                        <Line key={p.name} name={`${p.icon} ${p.name}${p.count > 1 ? ` ×${p.count}` : ''}`}
                              value={money(p.value)}/>
                    ))}
                    {mine.capped > 0 && <Line name={t('history.guestCap')} value={money(-mine.capped)}/>}
                </section>
            )}

            <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" className="flex flex-1 items-center justify-center gap-1.5"
                        disabled={sharing} onClick={onShare}>
                    <Share2 size={16} strokeWidth={2} aria-hidden="true"/>
                    <span>{sharing ? t('action.loading') : t('recap.share')}</span>
                </Button>
                <AiRecapButton target={{kind: 'evening', eveningId: detail.id}} className="btn-secondary btn-sm flex-1"/>
                <CardActionMenu title={title} actions={actions}/>
            </div>

            {games.length > 0 && (
                <>
                    <LedgerHeading as="h3" title={t('nav.games')} aside={games.length}/>
                    {games.map(g => (
                        <Line key={g.id} name={`${g.is_opener ? '👑 ' : ''}${g.name}`}
                              value={<span className="text-muted">{g.winner_name ?? '–'}</span>}/>
                    ))}
                </>
            )}

            {(detail.penalty_log.length > 0 || detail.games.some(g => g.started_at || g.finished_at) || onAddPenalty) && (
                <>
                    <LedgerHeading as="h3" title={t('nav.penalties')} aside={money(totals.sum)}/>
                    {totals.byPlayer.map(p => (
                        <Line key={`${p.memberId}-${p.name}`}
                              name={memberId != null && p.memberId === memberId
                                  ? <span className="flex items-center gap-1.5">
                                      <span className="truncate">{p.name}</span><MeBadge/>
                                  </span>
                                  : p.name}
                              value={<span className="font-bold text-danger-fg">{money(p.amount)}</span>}/>
                    ))}
                    <ExpandableCard bare headerClassName="!min-h-11"
                                    title={<span className="text-sm font-bold text-accent-fg">{t('history.fullTimeline')}</span>}>
                        {timeline}
                    </ExpandableCard>
                    {onAddPenalty && detail.players.length > 0 && (
                        <AddButton label={t('history.addPenalty')} onClick={onAddPenalty}/>
                    )}
                </>
            )}

            {detail.drink_rounds.length > 0 && (
                <>
                    <LedgerHeading as="h3" title={t('drinks.title')}
                                   aside={[beers > 0 && `${beers}× ${t('drinks.beer')}`,
                                       shots > 0 && `${shots}× ${t('drinks.shots')}`].filter(Boolean).join(' · ')}/>
                    <ExpandableCard bare headerClassName="!min-h-11"
                                    title={<span className="text-sm font-bold text-accent-fg">{t('history.allRounds')}</span>}>
                        <EventTicker events={buildEventFeed(detail, {limit: Infinity, t}).filter(e => e.kind === 'drink')}/>
                    </ExpandableCard>
                </>
            )}

            {detail.players.length > 0 && (
                <>
                    <LedgerHeading as="h3" title={t('history.players')} aside={detail.players.length}/>
                    <p className="text-sm text-ink">
                        {detail.players.map(p => `${p.is_king ? '👑 ' : ''}${p.name}`).join(', ')}
                    </p>
                </>
            )}

            {detail.highlights.length > 0 && (
                <>
                    <LedgerHeading as="h3" title={t('highlight.title')}/>
                    <div className="flex flex-col gap-3">
                        {detail.highlights.map(h => (
                            <div key={h.id}>
                                {h.media_url && (
                                    <ZoomableImage src={h.media_url}
                                                   className="mb-1 max-h-40 max-w-full rounded border border-line/40 object-contain"/>
                                )}
                                {h.text && <Markdown text={h.text} className="text-sm text-ink"/>}
                            </div>
                        ))}
                    </div>
                </>
            )}
        </div>
    )
}
