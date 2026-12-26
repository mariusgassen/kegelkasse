/**
 * Start dashboard — "Für dich" (#66).
 *
 * The personalized landing page shown by default when there is no active evening (the router's
 * index redirect picks this over /evening). It is pure composition over existing endpoints
 * (schedule, my-balance, committee, stats/me) — no new backend. All derivation lives in the
 * pure helpers in `lib/dashboard.ts`; this component is the view.
 */
import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {useAppStore} from '@/store/app.ts'
import {useThrowTracking} from '@/hooks/useClub.ts'
import {useWrappedNewsYear} from '@/hooks/useWrapped.tsx'
import {HomeNew} from '@/components/home/HomeNew.tsx'
import {
    nextAppointment,
    recentCommunity,
    recentPenaltyEvenings,
    type CommunityKind,
} from '@/lib/dashboard.ts'

function todayKey(): string {
    // Local YYYY-MM-DD (matches how scheduled_at dates are displayed).
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function fDateTime(scheduledAt: string, locale: string): string {
    const date = new Date(scheduledAt.slice(0, 10) + 'T00:00:00')
    const day = date.toLocaleDateString(locale === 'en' ? 'en-GB' : 'de-DE', {
        weekday: 'long', day: 'numeric', month: 'long',
    })
    const time = scheduledAt.slice(11, 16)
    return time ? `${day} · ${time}` : day
}

export function HomePage() {
    const qc = useQueryClient()
    const [newsFilter, setNewsFilter] = useState<CommunityKind | undefined>(undefined)
    const user = useAppStore(s => s.user)
    const activeEveningId = useAppStore(s => s.activeEveningId)
    const rmid = user?.regular_member_id ?? null

    const throwTracking = useThrowTracking()
    const wrappedYear = useWrappedNewsYear(!!rmid)

    const {data: schedules, isLoading: schedLoading} = useQuery({
        queryKey: ['schedule'],
        queryFn: api.listScheduledEvenings,
        staleTime: 30000,
    })
    const {data: myBalance} = useQuery({
        queryKey: ['my-balance'],
        queryFn: api.getMyBalance,
        enabled: !!rmid,
        staleTime: 30000,
    })
    const {data: announcements = []} = useQuery({
        queryKey: ['announcements'],
        queryFn: api.listAnnouncements,
        staleTime: 60000,
    })
    const {data: trips = []} = useQuery({
        queryKey: ['trips'],
        queryFn: api.listTrips,
        staleTime: 60000,
    })
    const {data: stickers = []} = useQuery({
        queryKey: ['stickers'],
        queryFn: api.listStickers,
        staleTime: 60000,
    })
    const {data: documentList} = useQuery({
        queryKey: ['club-documents'],
        queryFn: api.listClubDocuments,
        staleTime: 60000,
    })
    const {data: throwStats} = useQuery({
        queryKey: ['my-throws'],
        queryFn: () => api.getMyThrowStats(),
        enabled: !!rmid,
        staleTime: 60000,
    })
    const {data: myPenalties = []} = useQuery({
        queryKey: ['member-penalties', rmid],
        queryFn: () => api.getMemberPenalties(rmid as number),
        enabled: !!rmid,
        staleTime: 30000,
    })
    const {data: celebrations} = useQuery({
        queryKey: ['club-celebrations'],
        queryFn: () => api.getCelebrations?.() ?? Promise.resolve({today: [], upcoming: []}),
        enabled: !!user?.club_id,
        staleTime: 60000,
    })

    const locale = user?.preferred_locale ?? 'de'
    const upcoming = nextAppointment(schedules ?? [], todayKey())
    // A replaced version is no news any more
    const documents = (documentList?.documents ?? []).filter(d => d.is_current)
    const hasNews = announcements.length + trips.length + stickers.length + documents.length > 0
    const news = recentCommunity(announcements, trips, stickers, 3, newsFilter, documents)
    const penaltyEvenings = recentPenaltyEvenings(myPenalties, 3, 3)

    function refreshSchedule() {
        qc.invalidateQueries({queryKey: ['schedule']})
    }

    return (
        <HomeNew locale={locale} activeEveningId={activeEveningId} memberId={rmid}
                 balance={myBalance?.balance} lastPenalties={penaltyEvenings[0]}
                 seasonAverage={throwTracking && throwStats && throwStats.throw_count > 0 ? throwStats.avg_pins : null}
                 appointment={upcoming} appointmentLoading={schedLoading} onRsvpChanged={refreshSchedule}
                 celebrationsToday={celebrations?.today ?? []}
                 hasNews={hasNews} wrappedYear={wrappedYear} news={news} newsFilter={newsFilter} onNewsFilter={setNewsFilter}
                 formatDate={fDateTime}/>
    )
}
