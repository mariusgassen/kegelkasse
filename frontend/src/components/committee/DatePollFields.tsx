import {Plus, X} from 'lucide-react'
import {useT} from '@/i18n'
import {Button} from '@/components/ui/Button.tsx'
import {Switch} from '@/components/ui/Switch'

export interface DateRow {
    date: string
    end: string
}

export const EMPTY_DATE_ROW: DateRow = {date: '', end: ''}

/** Payload of the filled rows. The end only counts for multi-day proposals. */
export function toDateOptions(rows: DateRow[], multiDay: boolean): { date: string; end_date?: string }[] {
    return rows.filter(r => r.date).map(r => ({date: r.date, end_date: (multiDay && r.end) || undefined}))
}

/** Whether the rows make a valid date poll: two or more different dates, no end before its start. */
export function dateRowsValid(rows: DateRow[], multiDay: boolean): boolean {
    const options = toDateOptions(rows, multiDay)
    const unique = new Set(options.map(o => `${o.date}/${o.end_date ?? o.date}`))
    return options.length >= 2 && unique.size === options.length &&
        options.every(o => !o.end_date || o.end_date >= o.date)
}

/** The proposed dates of a date poll, optionally as ranges (Kegelfahrt). */
export function DatePollFields({rows, multiDay, onRows, onMultiDay}: {
    rows: DateRow[]
    multiDay: boolean
    onRows: (rows: DateRow[]) => void
    onMultiDay: (v: boolean) => void
}) {
    const t = useT()
    const patch = (i: number, p: Partial<DateRow>) => onRows(rows.map((r, j) => j === i ? {...r, ...p} : r))
    return (
        <div className="flex flex-col gap-2">
            <Switch checked={multiDay} onChange={onMultiDay} label={t('committee.poll.multiDay')}
                    hint={t('committee.poll.multiDayHint')}/>
            {rows.map((row, i) => (
                <div key={i} className="flex gap-2 items-center">
                    <input type="date" className="kce-input flex-1 min-w-0" value={row.date}
                           aria-label={`${t('committee.poll.date')} ${i + 1}`}
                           onChange={e => patch(i, {date: e.target.value})}/>
                    {multiDay && (
                        <>
                            <span className="text-xs text-muted">{t('committee.poll.dateTo')}</span>
                            <input type="date" className="kce-input flex-1 min-w-0" value={row.end} min={row.date}
                                   aria-label={`${t('committee.poll.dateEnd')} ${i + 1}`}
                                   onChange={e => patch(i, {end: e.target.value})}/>
                        </>
                    )}
                    {rows.length > 2 && (
                        <button type="button" className="text-muted p-2"
                                aria-label={`${t('action.delete')}: ${t('committee.poll.date')} ${i + 1}`}
                                onClick={() => onRows(rows.filter((_, j) => j !== i))}>
                            <X size={16} strokeWidth={2} aria-hidden="true"/>
                        </button>
                    )}
                </div>
            ))}
            <Button type="button" variant="secondary" size="sm" className="self-start"
                    onClick={() => onRows([...rows, EMPTY_DATE_ROW])}>
                <Plus size={16} strokeWidth={2} aria-hidden="true"/> {t('committee.poll.addDate')}
            </Button>
        </div>
    )
}
