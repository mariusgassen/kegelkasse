import {Repeat} from 'lucide-react'
import {useI18n, useT} from '@/i18n'
import {Field} from '@/components/ui/Field.tsx'
import {effectiveRepeat, nthWeekday, repeatOptions, type SeriesRepeat} from '@/lib/series.ts'
import type {EveningSeriesInfo} from '@/types.ts'

/** "Jeden 2. Freitag im Monat" for a rule and its first date. */
export function useRepeatLabel() {
    const t = useT()
    const locale = useI18n(s => s.locale)
    return (start: string, repeat: SeriesRepeat) => {
        const nth = nthWeekday(start)
        const ordinal = locale === 'en' ? ['1st', '2nd', '3rd', '4th', '5th'][nth - 1] : `${nth}.`
        const weekday = new Date(`${start}T00:00:00`)
            .toLocaleDateString(locale === 'en' ? 'en-GB' : 'de-DE', {weekday: 'long'})
        return t(`schedule.series.${repeat}`).replace('{n}', ordinal).replace('{weekday}', weekday)
    }
}

/** The rule line on a date that belongs to a series. */
export function SeriesRule({series}: { series: EveningSeriesInfo }) {
    const label = useRepeatLabel()
    return (
        <p className="flex items-center gap-1.5 text-sm text-muted">
            <Repeat size={14} strokeWidth={2} aria-hidden="true" className="flex-shrink-0"/>
            <span className="min-w-0 truncate">{label(series.start_date, series.repeat)}</span>
        </p>
    )
}

export interface SeriesValue {
    repeat: SeriesRepeat
    /** Last possible day; empty = no end. */
    until: string
}

/** Rule and optional end of a new series starting on `start`. */
export function SeriesFields({start, value, onChange}: {
    start: string
    value: SeriesValue
    onChange: (next: SeriesValue) => void
}) {
    const t = useT()
    const label = useRepeatLabel()
    return (
        <>
            <Field label={t('schedule.series.repeat')} htmlFor="series-repeat">
                <select id="series-repeat" className="kce-input" value={effectiveRepeat(start, value.repeat)}
                        onChange={e => onChange({...value, repeat: e.target.value as SeriesRepeat})}>
                    {repeatOptions(start).map(r => <option key={r} value={r}>{label(start, r)}</option>)}
                </select>
            </Field>
            <Field label={t('schedule.series.until')} htmlFor="series-until" hint={t('schedule.series.untilHint')}>
                <input id="series-until" type="date" className="kce-input" value={value.until} min={start}
                       onChange={e => onChange({...value, until: e.target.value})}/>
            </Field>
        </>
    )
}
