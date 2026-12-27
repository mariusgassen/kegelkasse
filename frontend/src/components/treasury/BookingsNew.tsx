import type {ReactNode} from 'react'
import {useT} from '@/i18n'
import {InfoTip} from '@/components/ui/InfoTip.tsx'
import {CardActionMenu} from '@/components/ui/ActionSheet.tsx'
import {AddButton} from '@/components/ui/AddButton.tsx'
import {ReceiptButton} from './ReceiptSheet.tsx'
import {LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {MeBadge} from '@/components/ui/MemberBadges.tsx'
import {SearchInput} from '@/components/ui/SearchInput.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import type {MonthStatement} from '@/lib/balanceHistory.ts'
import {groupByMonth} from '@/lib/monthGroups.ts'
import {fill} from '@/lib/treasuryBars.ts'
import {MonthHeader} from './MonthHeader.tsx'
import {euro as money} from '@/lib/format.ts'

const day = (iso: string | null) => iso
    ? new Date(iso).toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: '2-digit'}) : ''

/** A line of the cash book, ready to show. */
export interface BookingLine {
    key: string
    date: string | null
    title: string
    /** The signed-in member's own payment. */
    mine?: boolean
    /** Booked on the club rather than on a member. */
    club?: boolean
    note: string | null
    /** Signed as the till sees it: positive came in. */
    amount: number
    /** A written-off debt: no money moved. */
    writeoff?: boolean
    edited: boolean
    trip?: string
    category?: string
    receipt?: boolean
    /** Set for those who may open the receipt. */
    onReceipt?: () => void
    onEdit: () => void
    onDelete: () => void
}

/** The cash book: the till, then every booking month by month. */
export function BookingsNew({cashBalance, netAssets, admin, onAdd, search, onSearch, loading, lines, months, isOpen, onToggle, monthBars}: {
    /** The money that must really be there: what the month rows add up to. */
    cashBalance: number
    netAssets: number
    admin: boolean
    onAdd: () => void
    search: string
    onSearch: (value: string) => void
    loading: boolean
    /** Already filtered by the search, newest first. */
    lines: BookingLine[]
    /** The month figures over all bookings, by `monthKey`. */
    months: Map<string, MonthStatement>
    isOpen: (monthKey: string, newest: boolean) => boolean
    onToggle: (monthKey: string, open: boolean) => void
    monthBars: (month: MonthStatement) => ReactNode
}) {
    const t = useT()

    const row = (line: BookingLine) => (
        <LedgerRow key={line.key}
                   title={<>
                       <span className="truncate">{line.title}</span>
                       {line.mine && <MeBadge/>}
                       {line.club && (
                           <span className="flex-shrink-0 rounded border border-line px-1 text-xs text-muted">
                               {t('treasury.booking.club')}
                           </span>
                       )}
                   </>}
                   subtitle={[
                       day(line.date),
                       line.writeoff && t('treasury.payment.writeoff'),
                       line.note,
                       line.category,
                       line.trip && `🚌 ${line.trip}`,
                       line.receipt && `📎 ${t('receipt.title')}`,
                       line.edited && t('treasury.booking.edited'),
                   ].filter(Boolean).join(' · ')}
                   value={<span className={line.writeoff ? 'text-muted' : line.amount >= 0 ? 'text-positive-fg' : 'text-danger-fg'}>
                       {line.amount >= 0 ? '+' : ''}{money(line.amount)}
                   </span>}
                   trailing={admin ? (
                       <CardActionMenu title={t('treasury.booking.edit')}
                                       label={`${t('action.more')}: ${line.title}, ${money(line.amount)}, ${day(line.date)}`} actions={[
                           ...(line.onReceipt ? [{icon: '📎', label: t('receipt.view'), onClick: line.onReceipt}] : []),
                           {icon: '✏️', label: t('action.edit'), onClick: line.onEdit},
                           {icon: '🗑️', label: t('action.delete'), danger: true, onClick: line.onDelete},
                       ]}/>
                   ) : line.onReceipt && <ReceiptButton title={line.title} onClick={line.onReceipt}/>}/>
    )

    return (
        <div>
            <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm text-muted">
                        {t('treasury.flow.cashBalance')}
                        <InfoTip term={t('treasury.flow.cashBalance')} text={t('treasury.flow.cashBalanceInfo')}/>
                    </p>
                    <p className={`font-display text-3xl font-bold ${cashBalance < 0 ? 'text-danger-fg' : ''}`}>{money(cashBalance)}</p>
                    {Math.abs(cashBalance - netAssets) > 0.005 && (
                        <p className="flex items-center gap-1.5 text-xs text-muted">
                            {fill(t('treasury.bookings.netAssets'), {total: money(netAssets)})}
                            <InfoTip term={t('treasury.cashOnHand')} text={t('treasury.flow.netAssetsInfo')}/>
                        </p>
                    )}
                </div>
                {admin && <AddButton label={t('treasury.booking.add')} onClick={onAdd}/>}
            </div>
            <SearchInput className="mt-3" value={search} onChange={onSearch} placeholder={t('treasury.bookings.search')}/>

            {loading ? <SkeletonRows rows={6}/>
                : lines.length === 0 ? (
                    <p className="py-3 text-sm text-muted">
                        {t(search.trim() ? 'search.noResults' : 'treasury.payment.noHistory')}
                    </p>
                )
                    : groupByMonth(lines, l => l.date).map((group, index) => {
                        const month = months.get(group.key)
                        // A search must not hide its hits in a folded month
                        const open = search.trim() !== '' || isOpen(group.key, index === 0)
                        return (
                            <div key={group.key}>
                                <MonthHeader testId="booking-month-sep" date={group.date} open={open}
                                             onToggle={() => onToggle(group.key, open)}
                                             inflow={month?.inflow} outflow={month?.outflow} closing={month?.closing}
                                             closingLabel={t('treasury.bookings.monthClosing')}
                                             bars={month && monthBars(month)}/>
                                {open && group.items.map(row)}
                            </div>
                        )
                    })}
        </div>
    )
}
