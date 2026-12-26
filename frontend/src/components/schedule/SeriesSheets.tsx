import {useState} from 'react'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {MarkdownField} from '@/components/ui/MarkdownField.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {Switch} from '@/components/ui/Switch'
import {todayDateInput} from '@/lib/datetime.ts'
import {toastError} from '@/utils/error.ts'
import type {EveningSeriesInfo} from '@/types.ts'
import {SeriesRule} from './SeriesFields.tsx'

/** Asks whether an edit or a deletion is meant for one date or for its whole series. */
export function SeriesScopeSheet({action, series, busy, onOne, onAll, onClose}: {
    action: 'edit' | 'delete'
    series: EveningSeriesInfo
    busy?: boolean
    onOne: () => void
    onAll: () => void
    onClose: () => void
}) {
    const t = useT()
    const isDelete = action === 'delete'
    const variant = isDelete ? 'danger' : 'secondary'
    return (
        <Sheet open onClose={onClose} title={t(isDelete ? 'schedule.series.askDelete' : 'schedule.series.askEdit')}>
            <div className="flex flex-col gap-3">
                <SeriesRule series={series}/>
                <div>
                    <Button type="button" variant={variant} block disabled={busy} onClick={onOne}>
                        {t('schedule.series.scopeOne')}
                    </Button>
                    <p className="mt-1 text-xs text-muted">
                        {t(isDelete ? 'schedule.series.deleteOneHint' : 'schedule.series.editOneHint')}
                    </p>
                </div>
                <div>
                    <Button type="button" variant={variant} block disabled={busy} onClick={onAll}>
                        {t('schedule.series.scopeAll')}
                    </Button>
                    <p className="mt-1 text-xs text-muted">
                        {t(isDelete ? 'schedule.series.deleteAllHint' : 'schedule.series.editAllHint')}
                        {' '}{t('schedule.series.pastSafe')}
                    </p>
                </div>
            </div>
        </Sheet>
    )
}

/** Time, end, venue and note of a running series. The rhythm is fixed: another one is a new series. */
export function SeriesEditSheet({series, onClose, onSaved}: {
    series: EveningSeriesInfo
    onClose: () => void
    onSaved: () => void
}) {
    const t = useT()
    const [time, setTime] = useState(series.time)
    const [until, setUntil] = useState(series.until ?? '')
    const [venue, setVenue] = useState(series.venue ?? '')
    const [note, setNote] = useState(series.note ?? '')
    const [guestRequests, setGuestRequests] = useState(series.guest_requests_enabled)
    const [saving, setSaving] = useState(false)
    const today = todayDateInput()

    async function submit() {
        if (!time || saving) return
        setSaving(true)
        try {
            await api.updateEveningSeries(series.id, {
                time, until: until || null, venue: venue.trim() || null, note: note.trim() || null,
                guest_requests_enabled: guestRequests,
            })
            onSaved()
            onClose()
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    return (
        <Sheet open onClose={onClose} title={t('schedule.series.edit')} onSubmit={submit}>
            <div className="flex flex-col gap-3">
                <SeriesRule series={series}/>
                <p className="text-xs text-muted">
                    {t('schedule.series.editAllHint')} {t('schedule.series.keepsChanges')} {t('schedule.series.pastSafe')}
                </p>
                <Field label={t('schedule.time')} htmlFor="series-time">
                    <input id="series-time" type="time" className="kce-input" value={time} required
                           onChange={e => setTime(e.target.value)}/>
                </Field>
                <Field label={t('schedule.series.until')} htmlFor="series-end" hint={t('schedule.series.untilHint')}>
                    <input id="series-end" type="date" className="kce-input" value={until}
                           min={series.start_date > today ? series.start_date : today}
                           onChange={e => setUntil(e.target.value)}/>
                </Field>
                <Field label={t('schedule.venue')} htmlFor="series-venue">
                    <input id="series-venue" className="kce-input" placeholder={t('evening.venuePlaceholder')}
                           value={venue} onChange={e => setVenue(e.target.value)}/>
                </Field>
                <MarkdownField id="series-note" label={t('schedule.note')} value={note} onChange={setNote}
                               rows={3} placeholder={t('common.optional')}/>
                <Switch checked={guestRequests} onChange={setGuestRequests}
                        label={t('schedule.guestRequestsEnabled')} hint={t('schedule.guestRequestsHint')}/>
                <Button type="submit" variant="primary" block disabled={saving || !time}>{t('action.save')}</Button>
            </div>
        </Sheet>
    )
}
