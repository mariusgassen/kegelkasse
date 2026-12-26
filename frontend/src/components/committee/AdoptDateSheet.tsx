import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {ModeToggle} from '@/components/ui/ModeToggle.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {showToast} from '@/components/ui/Toast.tsx'
import {formatTripRange} from '@/lib/tripDates.ts'
import {toastError} from '@/utils/error.ts'
import type {ClubPoll, PollOption} from '@/types.ts'

/** Dates that can still be turned into something, most votes first (ties: the earlier date). */
export function adoptableOptions(poll: ClubPoll): PollOption[] {
    return poll.options
        .filter(o => o.date && !o.scheduled_evening_id && !o.trip_id)
        .sort((a, b) => b.vote_count - a.vote_count || a.sort_order - b.sort_order)
}

/** Turns a date of a date poll into an evening or a Kegelfahrt. The leading date is preselected. */
export function AdoptDateSheet({poll, canCreateTrip, onClose}: {
    poll: ClubPoll
    canCreateTrip: boolean
    onClose: () => void
}) {
    const t = useT()
    const qc = useQueryClient()
    const options = adoptableOptions(poll)
    const [optionId, setOptionId] = useState(options[0]?.id)
    const [target, setTarget] = useState<'evening' | 'trip'>(
        canCreateTrip && options[0]?.end_date ? 'trip' : 'evening')
    // undefined = untouched, so the club defaults show up as soon as they are loaded
    const [time, setTime] = useState<string>()
    const [venue, setVenue] = useState<string>()
    const [destination, setDestination] = useState('')
    const [saving, setSaving] = useState(false)
    const {data: club} = useQuery({queryKey: ['club'], queryFn: api.getClub, staleTime: 60000})

    const option = options.find(o => o.id === optionId)
    const timeValue = time ?? club?.settings?.default_evening_time ?? '20:00'
    const venueValue = venue ?? club?.settings?.home_venue ?? ''
    const ready = !!option && !saving && (target === 'evening' ? !!timeValue : !!destination.trim())

    async function submit() {
        if (!ready) return
        setSaving(true)
        try {
            await api.adoptPollOption(poll.id, option.id, target === 'evening'
                ? {target, time: timeValue, venue: venueValue.trim() || undefined}
                : {target, destination: destination.trim()})
            await Promise.all((target === 'evening'
                ? [['committee-polls'], ['schedule']]
                : [['committee-polls'], ['committee-trips'], ['trips']]
            ).map(queryKey => qc.invalidateQueries({queryKey})))
            showToast(t(target === 'evening' ? 'committee.poll.adoptedEvening' : 'committee.poll.adoptedTrip'))
            onClose()
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    return (
        <Sheet open onClose={onClose} title={t('committee.poll.adopt')} onSubmit={submit}>
            <div className="flex flex-col gap-3">
                <Field label={t('committee.poll.date')} htmlFor="adopt-date">
                    <select id="adopt-date" className="kce-input" value={optionId}
                            onChange={e => setOptionId(Number(e.target.value))}>
                        {options.map(o => (
                            <option key={o.id} value={o.id}>
                                {formatTripRange(o.date!, o.end_date ?? null)} · {o.vote_count} {t('committee.poll.votes')}
                            </option>
                        ))}
                    </select>
                </Field>
                {canCreateTrip && (
                    <ModeToggle value={target} onChange={v => setTarget(v as 'evening' | 'trip')} options={[
                        {value: 'evening', label: t('committee.poll.asEvening')},
                        {value: 'trip', label: t('committee.trip.add')},
                    ]}/>
                )}
                {target === 'evening' ? (
                    <>
                        <Field label={t('schedule.time')} htmlFor="adopt-time"
                               hint={option?.end_date ? t('committee.poll.firstDayHint') : undefined}>
                            <input id="adopt-time" type="time" className="kce-input" value={timeValue}
                                   onChange={e => setTime(e.target.value)}/>
                        </Field>
                        <Field label={t('schedule.venue')} htmlFor="adopt-venue">
                            <input id="adopt-venue" className="kce-input" value={venueValue}
                                   placeholder={t('evening.venuePlaceholder')}
                                   onChange={e => setVenue(e.target.value)}/>
                        </Field>
                    </>
                ) : (
                    <Field label={t('committee.trip.destination')} htmlFor="adopt-destination">
                        <input id="adopt-destination" className="kce-input" value={destination}
                               placeholder={t('committee.trip.destinationPlaceholder')}
                               onChange={e => setDestination(e.target.value)}/>
                    </Field>
                )}
                {!poll.is_closed && <p className="text-xs text-muted">{t('committee.poll.adoptCloses')}</p>}
                <Button type="submit" variant="primary" block disabled={!ready}>
                    {saving ? t('action.saving') : t('committee.poll.adoptConfirm')}
                </Button>
            </div>
        </Sheet>
    )
}
