import type {ReactNode} from 'react'
import {useT} from '@/i18n'
import {CardActionMenu} from '@/components/ui/ActionSheet.tsx'
import {LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {ProportionBar} from '@/components/ui/ProportionBar.tsx'
import type {StatementEntry, StatementMonth, StatementPayment} from '@/lib/accountStatement.ts'
import {groupByMonth} from '@/lib/monthGroups.ts'
import {MonthHeader} from './MonthHeader.tsx'

const money = (v: number) => v.toLocaleString('de-DE', {style: 'currency', currency: 'EUR'})
const day = (iso: string | null) => iso
    ? new Date(iso).toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: '2-digit'}) : ''

/** One account's history in the new design: evenings and payments, month by month. */
export function StatementNew<P extends StatementPayment>({entries, months, eveningScale, isOpen, onToggle, monthBars, admin, onEdit, onDelete}: {
    entries: StatementEntry<P>[]
    months: Map<string, StatementMonth>
    /** The most expensive evening, which the others are measured against. */
    eveningScale: number
    isOpen: (monthKey: string, newest: boolean) => boolean
    onToggle: (monthKey: string, open: boolean) => void
    monthBars: (month: StatementMonth) => ReactNode
    /** The treasurer may change payments. */
    admin: boolean
    onEdit: (payment: P) => void
    onDelete: (payment: P) => void
}) {
    const t = useT()
    // Keeps the amounts of rows without a menu in line with those that have one
    const spacer = admin && <span className="w-11 flex-shrink-0" aria-hidden="true"/>

    const row = (entry: StatementEntry<P>) => {
        if (entry.kind === 'evening') {
            const count = entry.count === 1 ? t('treasury.statement.penaltyCountOne')
                : t('treasury.statement.penaltyCount').replace('{n}', String(entry.count))
            return (
                <div key={entry.key} data-testid="statement-evening">
                    <LedgerRow title={entry.absenceOnly ? t('treasury.statement.absence') : t('treasury.statement.evening')}
                               subtitle={[day(entry.date), count].join(' · ')}
                               value={<span className="flex flex-col items-end gap-1">
                                   <span className="text-danger-fg">{money(-entry.total)}</span>
                                   <ProportionBar className="w-12" height={4} total={eveningScale} data-testid="statement-evening-bar"
                                                  ariaLabel={money(entry.total)}
                                                  segments={[{key: 'total', value: entry.total, color: 'var(--danger)'}]}/>
                               </span>}
                               trailing={spacer}/>
                </div>
            )
        }
        const p = entry.payment
        const title = p.note || (p.amount >= 0 ? t('treasury.payment.deposit') : t('treasury.payment.withdrawal'))
        return (
            <LedgerRow key={entry.key} title={<span className="truncate">{title}</span>}
                       subtitle={[day(p.date ?? p.created_at), p.updated_at && t('treasury.booking.edited')].filter(Boolean).join(' · ')}
                       value={<span className={p.amount >= 0 ? 'text-positive-fg' : 'text-danger-fg'}>
                           {p.amount >= 0 ? '+' : ''}{money(p.amount)}
                       </span>}
                       trailing={admin && (
                           <CardActionMenu title={t('treasury.booking.edit')}
                                           label={`${t('action.more')}: ${title}, ${money(p.amount)}, ${day(p.date ?? p.created_at)}`} actions={[
                               {icon: '✏️', label: t('action.edit'), onClick: () => onEdit(p)},
                               {icon: '🗑️', label: t('action.delete'), danger: true, onClick: () => onDelete(p)},
                           ]}/>
                       )}/>
        )
    }

    return (
        <>
            {groupByMonth(entries, e => e.date).map((group, index) => {
                const month = months.get(group.key)
                const open = isOpen(group.key, index === 0)
                return (
                    <div key={group.key}>
                        <MonthHeader testId="statement-month-sep" date={group.date} open={open}
                                     onToggle={() => onToggle(group.key, open)}
                                     inflow={month?.paid} outflow={month && -month.penalties} closing={month?.closing}
                                     closingLabel={t('treasury.statement.monthClosing')} signed
                                     bars={month && monthBars(month)}/>
                        {open && group.items.map(row)}
                    </div>
                )
            })}
        </>
    )
}
