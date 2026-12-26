import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {ChevronRight, Play} from 'lucide-react'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {router} from '@/router'
import {useAppStore} from '@/store/app.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {showToast} from '@/components/ui/Toast.tsx'
import {todayDateInput} from '@/lib/datetime.ts'
import {formatTripRange, tripLastDay} from '@/lib/tripDates.ts'
import {invalidateTripRsvps} from '@/lib/tripRsvps.ts'
import {handleAlreadyActive, toastError} from '@/utils/error.ts'
import type {ClubTrip} from '@/types.ts'

function openEvening() {
    router.navigate({to: '/evening'}).catch(() => {})
}

/** Attach an evening that already exists, e.g. one started by hand for an earlier trip. */
export function LinkEveningSheet({trip, onClose}: { trip: ClubTrip; onClose: () => void }) {
    const t = useT()
    const qc = useQueryClient()
    const {data: evenings, isLoading} = useQuery({queryKey: ['evenings'], queryFn: api.listEvenings})
    const [picked, setPicked] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)
    const distance = (date: string) => Math.abs(Date.parse(date.slice(0, 10)) - Date.parse(trip.date.slice(0, 10)))
    const options = (evenings ?? []).filter(e => e.id > 0 && (e.trip_id == null || e.trip_id === trip.id))
        .sort((a, b) => distance(a.date) - distance(b.date))
    const during = options.find(e => e.date.slice(0, 10) >= trip.date.slice(0, 10)
        && e.date.slice(0, 10) <= tripLastDay(trip.date, trip.end_date))
    const value = picked ?? String(trip.evening?.id ?? during?.id ?? '')
    const unchanged = value === String(trip.evening?.id ?? '')

    async function save() {
        if (unchanged) return
        setSaving(true)
        try {
            await api.linkTripEvening(trip.id, value ? Number(value) : null)
            // Taking back absence penalties moves the accounts too
            for (const key of ['evenings', 'evening', 'member-balances', 'guest-balances', 'my-balance']) {
                qc.invalidateQueries({queryKey: [key]})
            }
            invalidateTripRsvps(qc)
            showToast(t('committee.trip.evening.linkSaved'))
            onClose()
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    return (
        <Sheet open onClose={onClose} title={`${t('committee.trip.evening.link')} · ${trip.destination}`} onSubmit={save}>
            <div className="flex flex-col gap-3">
                {isLoading ? <SkeletonRows rows={2}/> : (
                    <Field label={t('committee.trip.evening.which')} htmlFor="trip-evening"
                           hint={t('committee.trip.evening.linkHint')}>
                        <select id="trip-evening" className="kce-input w-full" value={value}
                                onChange={e => setPicked(e.target.value)}>
                            <option value="">{t('committee.trip.evening.none')}</option>
                            {options.map(e => (
                                <option key={e.id} value={e.id}>
                                    {[formatTripRange(e.date, null), e.venue].filter(Boolean).join(' · ')}
                                </option>
                            ))}
                        </select>
                    </Field>
                )}
                <Button type="submit" variant="primary" block disabled={saving || isLoading || unchanged}>
                    {t('action.save')}
                </Button>
            </div>
        </Sheet>
    )
}

function StartTripSheet({trip, onClose}: { trip: ClubTrip; onClose: () => void }) {
    const t = useT()
    const qc = useQueryClient()
    const setActiveEveningId = useAppStore(s => s.setActiveEveningId)
    const myId = useAppStore(s => s.user?.regular_member_id)
    const members = useAppStore(s => s.regularMembers)
        .filter(m => m.is_active && !m.is_guest && !m.deactivated_at)
        .sort((a, b) => Number(b.id === myId) - Number(a.id === myId))
    // On the road there may be no connection: then everyone is picked by hand
    const {data: answers, isLoading} = useQuery({
        queryKey: ['trip-rsvps', trip.id],
        queryFn: () => api.listTripRsvps(trip.id),
    })
    const [picked, setPicked] = useState<number[] | null>(null)
    const [starting, setStarting] = useState(false)
    const chosen = picked ?? (answers ?? []).filter(a => a.status === 'attending').map(a => a.regular_member_id)

    async function start() {
        if (chosen.length === 0) return
        setStarting(true)
        try {
            const evening = await api.startTripEvening(trip.id, {member_ids: chosen})
            if (evening.id > 0) {
                // Without team templates there is nothing to apply
                try { await api.applyClubTeamsToEvening(evening.id) } catch { /* same as for other evenings */ }
            }
            setActiveEveningId(evening.id)
            qc.invalidateQueries({queryKey: ['evenings']})
            invalidateTripRsvps(qc)
            showToast(t('schedule.started'))
            onClose()
            openEvening()
        } catch (e) {
            if (!await handleAlreadyActive(e)) toastError(e)
        } finally {
            setStarting(false)
        }
    }

    return (
        <Sheet open onClose={onClose} title={`${t('schedule.start')} · ${trip.destination}`} onSubmit={start}>
            <div className="flex flex-col gap-3">
                {isLoading ? <SkeletonRows rows={3}/> : (
                    <Field label={`${t('committee.trip.evening.who')} (${chosen.length})`}>
                        <div className="flex flex-wrap gap-2">
                            {members.map(m => {
                                const active = chosen.includes(m.id)
                                return (
                                    <button key={m.id} type="button" aria-pressed={active}
                                            className={`chip ${active ? 'active' : ''}`}
                                            onClick={() => setPicked(active ? chosen.filter(id => id !== m.id) : [...chosen, m.id])}>
                                        {m.nickname || m.name}
                                    </button>
                                )
                            })}
                        </div>
                    </Field>
                )}
                <p className="text-xs text-muted">{t('committee.trip.evening.hint')}</p>
                <Button type="submit" variant="primary" block disabled={starting || isLoading || chosen.length === 0}>
                    {t('schedule.start')}
                </Button>
            </div>
        </Sheet>
    )
}

/** The evening that collects what happens on the trip: start it on the way out, find it again later. */
export function TripEvening({trip}: { trip: ClubTrip }) {
    const t = useT()
    const activeEveningId = useAppStore(s => s.activeEveningId)
    const setActiveEveningId = useAppStore(s => s.setActiveEveningId)
    const [starting, setStarting] = useState(false)
    const {evening} = trip

    if (evening?.is_closed) return (
        <Button variant="secondary" block className="mt-3 flex items-center justify-center gap-1.5"
                onClick={() => router.navigate({to: '/schedule', search: {evening: evening.id}}).catch(() => {})}>
            <span>{t('committee.trip.evening.view')}</span>
            <ChevronRight size={16} strokeWidth={2} aria-hidden="true"/>
        </Button>
    )
    if (evening) return (
        <Button variant="primary" block className="mt-3" onClick={() => {
            setActiveEveningId(evening.id)
            openEvening()
        }}>
            {t('home.openEvening')}
        </Button>
    )

    const today = todayDateInput()
    if (today < trip.date.slice(0, 10) || today > tripLastDay(trip.date, trip.end_date)) return null
    if (activeEveningId != null) return <p className="mt-3 text-sm text-muted">{t('evening.alreadyActive')}</p>
    return (
        <>
            <Button variant="primary" block className="mt-3 flex items-center justify-center gap-1.5"
                    onClick={() => setStarting(true)}>
                <Play size={16} strokeWidth={2.5} aria-hidden="true"/>
                <span>{t('schedule.start')}</span>
            </Button>
            {starting && <StartTripSheet trip={trip} onClose={() => setStarting(false)}/>}
        </>
    )
}
