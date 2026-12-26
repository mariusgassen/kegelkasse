import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {useAppStore} from '@/store/app.ts'
import {RsvpSwitch} from '@/components/schedule/RsvpSegment.tsx'
import {CardActionMenu} from '@/components/ui/ActionSheet.tsx'
import {ExpandableCard} from '@/components/ui/ExpandableCard.tsx'
import {MeBadge} from '@/components/ui/MemberBadges.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {showToast} from '@/components/ui/Toast.tsx'
import {invalidateTripRsvps} from '@/lib/tripRsvps.ts'
import {toastError} from '@/utils/error.ts'
import type {ClubTrip, RsvpEntry, RsvpStatus} from '@/types.ts'

const GROUPS = [
    {status: 'attending', label: 'committee.trip.rsvp.group.attending'},
    {status: 'absent', label: 'committee.trip.rsvp.group.absent'},
    {status: null, label: 'committee.trip.rsvp.group.open'},
] as const

/**
 * Who comes along on a Kegelfahrt. Unlike an evening, no answer is a state of its own and never
 * counts as coming. The committee can answer for others; after the last day nothing changes any more.
 */
export function TripRsvps({trip, canManage = false}: { trip: ClubTrip; canManage?: boolean }) {
    const t = useT()
    const qc = useQueryClient()
    const myId = useAppStore(s => s.user?.regular_member_id)
    const [open, setOpen] = useState(false)
    const [busy, setBusy] = useState(false)
    const attending = trip.attending_count ?? 0
    const absent = trip.absent_count ?? 0
    const {data: entries, isError} = useQuery({
        queryKey: ['trip-rsvps', trip.id],
        queryFn: () => api.listTripRsvps(trip.id),
        enabled: open,
    })
    // A trip from before answers existed has nothing to show
    if (!trip.rsvp_open && attending + absent === 0) return null

    async function answer(send: () => Promise<{ status: RsvpStatus } | null>) {
        setBusy(true)
        try {
            // Offline the answer waits in the queue and the counts stay as they are
            if (await send() === null) showToast(t('sync.queued'))
            invalidateTripRsvps(qc)
        } catch (e) {
            toastError(e)
        } finally {
            setBusy(false)
        }
    }

    const count = (key: Parameters<typeof t>[0], n: number) => t(key).replace('{n}', String(n))
    const byName = (a: RsvpEntry, b: RsvpEntry) =>
        Number(b.regular_member_id === myId) - Number(a.regular_member_id === myId)
        || (a.nickname || a.name).localeCompare(b.nickname || b.name, 'de')

    return (
        <div className="mt-3 border-t border-line pt-3">
            {trip.rsvp_open && myId != null && (
                <div className="mb-3">
                    <RsvpSwitch value={trip.my_rsvp ?? null} busy={busy} withPrompt
                                onChange={status => answer(() => api.setTripRsvp(trip.id, status))}/>
                </div>
            )}
            <ExpandableCard bare open={open} onToggle={setOpen} headerClassName="text-sm" data-testid="trip-rsvps"
                            title={
                                <span className="flex flex-wrap gap-x-3">
                                    <span className="font-bold text-positive-fg">{count('committee.trip.rsvp.attending', attending)}</span>
                                    <span className={absent > 0 ? 'text-danger-fg' : 'text-muted'}>{count('committee.trip.rsvp.absent', absent)}</span>
                                    <span className="text-muted">{count('committee.trip.rsvp.open', trip.open_count ?? 0)}</span>
                                </span>
                            }>
                {!entries ? (isError ? <p className="mt-2 text-sm text-muted">{t('error.generic')}</p> : <SkeletonRows rows={3}/>) : (
                    <div className="mt-2 flex flex-col gap-3">
                        {GROUPS.map(({status, label}) => {
                            const rows = entries.filter(e => e.status === status).sort(byName)
                            if (rows.length === 0) return null
                            return (
                                <section key={label} aria-label={t(label)}>
                                    <p className="field-label">{t(label)} ({rows.length})</p>
                                    <ul className="flex flex-col gap-1">
                                        {rows.map(e => (
                                            <li key={e.regular_member_id} className="flex items-center gap-1.5 text-sm text-ink">
                                                <span className="min-w-0 truncate">{e.nickname || e.name}</span>
                                                {e.regular_member_id === myId && <MeBadge/>}
                                                {canManage && trip.rsvp_open && (
                                                    <span className="ml-auto flex-shrink-0">
                                                        <CardActionMenu title={e.nickname || e.name} actions={([
                                                            {icon: '✓', to: 'attending', label: t('committee.trip.rsvp.setAttending')},
                                                            {icon: '✕', to: 'absent', label: t('committee.trip.rsvp.setAbsent')},
                                                        ] as const).filter(a => a.to !== status).map(a => ({
                                                            icon: a.icon, label: a.label,
                                                            onClick: () => answer(() => api.setTripRsvpForMember(trip.id, e.regular_member_id, a.to)),
                                                        }))}/>
                                                    </span>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            )
                        })}
                    </div>
                )}
            </ExpandableCard>
        </div>
    )
}
