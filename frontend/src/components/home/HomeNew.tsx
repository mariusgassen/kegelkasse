import {useT} from '@/i18n'
import {router} from '@/router'
import {AttendanceCounts} from '@/components/schedule/AttendanceCounts.tsx'
import {RsvpSegment} from '@/components/schedule/RsvpSegment.tsx'
import {useEveningSnapshot} from '@/hooks/useEvening.ts'
import {useAppStore} from '@/store/app.ts'
import {entryValue} from '@/components/capture/captureView.ts'
import {LedgerHeading, LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {InlineMarkdown} from '@/components/ui/Markdown'
import {SkeletonCard} from '@/components/ui/Skeleton'
import {
    balanceState, formatNewsDate, type CommunityItem, type CommunityKind, type PenaltyEveningSummary,
} from '@/lib/dashboard.ts'
import type {CelebrationItem, ScheduledEvening} from '@/types.ts'
import {CelebrationBanner, ScheduleCelebrationNote} from '@/components/evening/CelebrationBanner.tsx'
import {WrappedLauncher} from '@/components/WrappedLauncher.tsx'
import {LiveEveningHero} from './LiveEveningHero.tsx'
import {GettingStartedCard} from './GettingStartedCard.tsx'
import {COMMUNITY_ICON, NEWS_FILTERS, openAllNews, openCommunityItem} from './community.ts'
import {euro as money} from '@/lib/format.ts'

/** The page is named after the day it looks at. */
const dateTitle = (locale: string) => new Date().toLocaleDateString(locale === 'en' ? 'en-GB' : 'de-DE',
    {weekday: 'long', day: 'numeric', month: 'long'})

interface HomeNewProps {
    locale: string
    activeEveningId: number | null
    /** The signed-in user's club member; without one there is nothing personal to show. */
    memberId: number | null
    balance: number | null | undefined
    lastPenalties: PenaltyEveningSummary | undefined
    seasonAverage: number | null
    appointment: ScheduledEvening | null
    appointmentLoading: boolean
    onRsvpChanged: () => void
    celebrationsToday?: CelebrationItem[]
    hasNews: boolean
    /** The year review on offer in the news. */
    wrappedYear: number | null
    news: CommunityItem[]
    newsFilter: CommunityKind | undefined
    onNewsFilter: (filter: CommunityKind | undefined) => void
    formatDate: (scheduledAt: string, locale: string) => string
}

function Appointment({se, date, onChanged}: {se: ScheduledEvening; date: string; onChanged: () => void}) {
    return (
        <div className="border-b border-line/70 pb-3">
            <p className="text-base font-bold">{date}</p>
            {se.venue && <p className="text-sm text-muted">{se.venue}</p>}
            {se.note && <InlineMarkdown text={se.note} className="block truncate text-sm text-muted"/>}
            <AttendanceCounts se={se} className="mt-1"/>
            <ScheduleCelebrationNote celebrations={se.celebrations}/>
            <RsvpSegment se={se} onChanged={onChanged} withPrompt/>
        </div>
    )
}

/** The start page: the running evening, then flat lists of what concerns you. */
export function HomeNew({
    locale, activeEveningId, memberId, balance, lastPenalties, seasonAverage,
    appointment, appointmentLoading, onRsvpChanged, celebrationsToday, hasNews, wrappedYear, news, newsFilter, onNewsFilter, formatDate,
}: HomeNewProps) {
    const t = useT()
    const evening = useEveningSnapshot(activeEveningId)
    const guestPenaltyCap = useAppStore(s => s.guestPenaltyCap)
    const isGuest = useAppStore(s => !!s.regularMembers.find(m => m.id === memberId)?.is_guest)
    const myPlayers = new Set((evening?.players ?? []).filter(p => p.regular_member_id === memberId).map(p => p.id))
    const today = (evening?.penalty_log ?? []).filter(l => l.player_id != null && myPlayers.has(l.player_id))
    const todaySum = today.reduce((sum, l) => sum + entryValue(l), 0)
    const todayDue = isGuest && guestPenaltyCap != null ? Math.min(todaySum, guestPenaltyCap) : todaySum
    const countText = (n: number) => n === 1
        ? t('treasury.statement.penaltyCountOne') : t('treasury.statement.penaltyCount').replace('{n}', String(n))
    const toAccount = () => {
        router.navigate({to: '/treasury', search: {tab: 'accounts', member: memberId as number}}).catch(() => {})
    }
    const state = balanceState(balance ?? undefined)

    return (
        <div className="kce-home page-scroll px-4 py-3 pb-24">
            {activeEveningId
                ? <LiveEveningHero eveningId={activeEveningId}/>
                : <h1 className="pt-1 font-display text-2xl font-bold">{dateTitle(locale)}</h1>}

            <GettingStartedCard/>
            {celebrationsToday && celebrationsToday.length > 0 && (
                <div className="my-2">
                    <CelebrationBanner celebrations={celebrationsToday} mode="today"/>
                </div>
            )}

            {(memberId != null || seasonAverage != null) && <LedgerHeading title={t('home.forYou')}/>}
            {memberId != null && (
                <LedgerRow title={t('home.account')} onClick={toAccount}
                           subtitle={t(state === 'owed' ? 'treasury.my.owe'
                               : state === 'credit' ? 'home.balance.credit' : 'home.balance.settled')}
                           value={balance == null ? undefined : (
                               <span className={state === 'owed' ? 'text-danger-fg' : state === 'credit' ? 'text-positive-fg' : ''}>
                                   {state === 'credit' ? '+' : ''}{money(balance)}
                               </span>
                           )}/>
            )}
            {myPlayers.size > 0 ? (
                <LedgerRow title={t('home.myPenaltiesToday')} subtitle={countText(today.length)}
                           value={money(todayDue)}
                           onClick={() => { router.navigate({to: '/evening', search: {tab: 'penalties'}}).catch(() => {}) }}/>
            ) : memberId != null && lastPenalties && (
                <LedgerRow title={t('home.lastPenalties')} onClick={toAccount}
                           subtitle={[lastPenalties.date ? formatNewsDate(lastPenalties.date, locale) : t('home.penaltyUndated'),
                               countText(lastPenalties.count)].join(' · ')}
                           value={money(lastPenalties.total)}/>
            )}
            {seasonAverage != null && (
                <LedgerRow title={t('home.season')} subtitle={t('home.avgPins')}
                           value={seasonAverage.toLocaleString('de-DE', {minimumFractionDigits: 1, maximumFractionDigits: 1})}
                           onClick={() => { router.navigate({to: '/stats', search: {tab: 'year'}}).catch(() => {}) }}/>
            )}

            <LedgerHeading title={t('home.nextAppointment')} action={t('home.allDates')}
                           onAction={() => { router.navigate({to: '/schedule'}).catch(() => {}) }}/>
            {appointmentLoading ? <SkeletonCard lines={2}/>
                : appointment ? (
                    <Appointment se={appointment} date={formatDate(appointment.scheduled_at, locale)}
                                 onChanged={onRsvpChanged}/>
                ) : <p className="py-1 text-sm text-muted">{t('home.noAppointment')}</p>}

            {(hasNews || wrappedYear != null) && (
                <>
                    <LedgerHeading title={t('home.community')} action={t('home.all')}
                                   onAction={() => openAllNews(newsFilter)}/>
                    <div className="kce-filters mb-1 flex flex-wrap gap-1.5" role="group" aria-label={t('home.community')}>
                        {NEWS_FILTERS.map(f => (
                            <button key={f.id ?? 'all'} type="button" aria-pressed={newsFilter === f.id}
                                    className={`chip ${newsFilter === f.id ? 'active' : ''}`}
                                    onClick={() => onNewsFilter(f.id)}>
                                {t(f.label)}
                            </button>
                        ))}
                    </div>
                    {wrappedYear != null && !newsFilter && <WrappedLauncher year={wrappedYear} news/>}
                    {news.map(item => (
                        <LedgerRow key={`${item.kind}-${item.id}`} lead={COMMUNITY_ICON[item.kind]}
                                   title={<span className="truncate">{item.title}</span>}
                                   subtitle={item.subtitle && <InlineMarkdown text={item.subtitle}/>}
                                   value={<span className="flex flex-col items-end gap-0.5 text-xs font-normal text-muted">
                                       <span>{formatNewsDate(item.date, locale)}</span>
                                       {(item.reactionCount > 0 || item.commentCount > 0) && (
                                           <span className="flex gap-2">
                                               {item.reactionCount > 0 && <span>❤️ {item.reactionCount}</span>}
                                               {item.commentCount > 0 && <span>💬 {item.commentCount}</span>}
                                           </span>
                                       )}
                                   </span>}
                                   onClick={() => openCommunityItem(item)}/>
                    ))}
                    {news.length === 0 && (wrappedYear == null || newsFilter) && <p className="py-1.5 text-sm text-muted">{t('home.newsEmpty')}</p>}
                </>
            )}
        </div>
    )
}
