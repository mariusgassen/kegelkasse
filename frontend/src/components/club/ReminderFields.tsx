import type {ReactNode} from 'react'
import {Field} from '@/components/ui/Field.tsx'
import {Switch} from '@/components/ui/Switch'
import {useT} from '@/i18n'
import type {ReminderSettings, ReminderTypeSettings} from '@/types.ts'

/** The reminders the Kassenwart sets; the backend allows them the same ones. */
export type MoneyReminders = Pick<ReminderSettings, 'debt_weekly' | 'debt_day_of' | 'payment_request_nudge'>

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

/** One reminder: its switch and, while it is on, what can be set for it. */
export function ReminderField({label, hint, value, onChange, children}: {
    label: string
    hint: string
    value: ReminderTypeSettings
    onChange: (next: ReminderTypeSettings) => void
    children?: ReactNode
}) {
    return (
        <div className="border-t border-surface-2 py-2 first:border-t-0">
            <Switch end label={label} hint={hint} checked={!!value.enabled} onChange={enabled => onChange({...value, enabled})}/>
            {value.enabled && children && <div className="mb-2 flex gap-3">{children}</div>}
        </div>
    )
}

/** Debts and reported payments, for the club settings and the Kassenwart alike. */
export function MoneyReminderFields({value, onChange}: {
    value: MoneyReminders
    onChange: (changed: Partial<MoneyReminders>) => void
}) {
    const t = useT()
    const {debt_weekly: weekly, debt_day_of: dayOf, payment_request_nudge: nudge} = value
    return (
        <>
            <ReminderField label={t('reminders.debt_weekly')} hint={t('reminders.debt_weekly.hint')}
                           value={weekly} onChange={v => onChange({debt_weekly: v})}>
                <Field label={t('reminders.weekday')} htmlFor="reminder-weekday" className="flex-1">
                    <select id="reminder-weekday" className="kce-input" value={weekly.weekday ?? 1}
                            onChange={e => onChange({debt_weekly: {...weekly, weekday: Number(e.target.value)}})}>
                        {WEEKDAYS.map((day, i) => <option key={day} value={i}>{t(`reminders.weekday.${day}`)}</option>)}
                    </select>
                </Field>
                <Field label={t('reminders.min_debt')} htmlFor="reminder-min-debt" className="w-28">
                    <input id="reminder-min-debt" type="number" min={0} step={0.5} className="kce-input" value={weekly.min_debt ?? 5}
                           onChange={e => onChange({debt_weekly: {...weekly, min_debt: Number(e.target.value)}})}/>
                </Field>
            </ReminderField>
            <ReminderField label={t('reminders.debt_day_of')} hint={t('reminders.debt_day_of.hint')}
                           value={dayOf} onChange={v => onChange({debt_day_of: v})}/>
            <ReminderField label={t('reminders.payment_nudge')} hint={t('reminders.payment_nudge.hint')}
                           value={nudge} onChange={v => onChange({payment_request_nudge: v})}>
                <Field label={t('reminders.days_pending')} htmlFor="reminder-days-pending">
                    <input id="reminder-days-pending" type="number" min={1} max={30} className="kce-input w-28" value={nudge.days_pending ?? 3}
                           onChange={e => onChange({payment_request_nudge: {...nudge, days_pending: Number(e.target.value)}})}/>
                </Field>
            </ReminderField>
        </>
    )
}
