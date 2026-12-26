/**
 * VereinPage — the overview behind "Verein": one line per area with what is new there.
 *
 * The lines come from the queries of the areas themselves. The list never waits for them: it is
 * complete and usable right away, and a line without data (offline, failed, nothing to say) is left out.
 */
import type {ReactNode} from 'react'
import {useQuery} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {useEveningList} from '@/hooks/useEvening.ts'
import {LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {Skeleton} from '@/components/ui/Skeleton.tsx'
import {
    eveningsInYear, memberCounts, missingStock, newestPost, newestStickerPlace, pendingConfirmations, vereinAreas,
    type VereinAreaId,
} from '@/lib/verein.ts'
import {useAppStore} from '@/store/app.ts'
import {useT} from '@/i18n'
import {router} from '@/router'

const STALE = 1000 * 60

export function VereinPage() {
    const t = useT()
    const user = useAppStore(s => s.user)
    const regularMembers = useAppStore(s => s.regularMembers)

    const announcements = useQuery({queryKey: ['committee-announcements'], queryFn: api.listAnnouncements, staleTime: STALE})
    const trips = useQuery({queryKey: ['committee-trips'], queryFn: api.listTrips, staleTime: STALE})
    const polls = useQuery({queryKey: ['committee-polls'], queryFn: api.listPolls, staleTime: STALE})
    const evenings = useEveningList()
    const stickers = useQuery({queryKey: ['stickers'], queryFn: api.listStickers, staleTime: STALE})
    const reviews = useQuery({
        queryKey: ['document-review-requests-mine'], queryFn: api.listMyDocumentReviewRequests, staleTime: STALE,
    })
    const inventory = useQuery({queryKey: ['inventory'], queryFn: api.listInventory, staleTime: STALE})

    const year = new Date().getFullYear()
    const {active, guests} = memberCounts(regularMembers)
    const eveningCount = eveningsInYear(evenings.data ?? [], year)
    const place = newestStickerPlace(stickers.data ?? [])
    const pending = pendingConfirmations(reviews.data?.requests ?? [])
    const items = inventory.data?.items ?? []
    const missing = missingStock(items)

    // One line only once all kinds of posts are in, so that it does not change under the reader
    const newsLoading = announcements.isLoading || trips.isLoading || polls.isLoading
    const lines: Partial<Record<VereinAreaId, ReactNode>> = {
        committee: newsLoading ? <LineSkeleton/>
            : newestPost(announcements.data ?? [], trips.data ?? [], polls.data ?? []),
        members: active > 0 && [
            t('verein.active').replace('{n}', String(active)),
            ...(guests > 0 ? [t(guests === 1 ? 'verein.guests.one' : 'verein.guests').replace('{n}', String(guests))] : []),
        ].join(', '),
        stats: evenings.isLoading ? <LineSkeleton/> : eveningCount > 0
            && t(eveningCount === 1 ? 'verein.season.one' : 'verein.season')
                .replace('{year}', String(year)).replace('{n}', String(eveningCount)),
        stickers: stickers.isLoading ? <LineSkeleton/> : place && t('verein.latest').replace('{title}', () => place),
        documents: pending > 0 && (
            <span className="font-bold text-accent-fg">
                {t(pending === 1 ? 'verein.pending.one' : 'verein.pending').replace('{n}', String(pending))}
            </span>
        ),
        zeugwart: inventory.isLoading ? <LineSkeleton/> : items.length > 0 && (missing.length > 0
            ? t('verein.missing').replace('{items}', () => missing.join(', '))
            : t('verein.stocked')),
    }

    return (
        <div className="page-scroll px-4 pb-24">
            <h1 className="sr-only">{t('nav.verein')}</h1>
            <ul>
                {vereinAreas(user).map(({id, Icon, labelKey}) => (
                    <li key={id} className={id === 'club' ? 'mt-5 border-t border-line/70' : undefined}>
                        <LedgerRow lead={<Icon size={20} strokeWidth={2} className="text-accent-fg"/>}
                                   title={t(labelKey)} subtitle={lines[id]}
                                   onClick={() => { router.navigate({to: `/${id}`}).catch(() => {}) }}/>
                    </li>
                ))}
            </ul>
        </div>
    )
}

/** Keeps the height of the line that is coming, so the name above it does not jump. */
function LineSkeleton() {
    return <span className="flex h-5 items-center"><Skeleton width="9rem" height="0.75rem"/></span>
}
