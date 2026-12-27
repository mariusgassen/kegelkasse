import {useCallback, useMemo, useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {ChevronRight} from 'lucide-react'
import {api} from '@/api/client.ts'
import {router} from '@/router'
import {useT} from '@/i18n'
import {SkeletonChart} from '@/components/ui/Skeleton'
import {FlowStatement} from '@/components/treasury/TreasuryFlow.tsx'
import {MonthlyStatementsChart} from '@/components/treasury/MonthlyStatementsChart.tsx'
import {euro as money, MINUS} from '@/lib/format.ts'
import {fill} from '@/lib/treasuryBars.ts'
import {treasuryDevelopment} from '@/lib/treasuryPeriod.ts'
import {treasurySummary} from '@/lib/treasurySummary.ts'

const STALE = 30_000

/**
 * Where the Kasse is heading: the balances over a year (or the whole history with `year` null) and the
 * statement behind them, for the whole stretch or a single month. Give it a `key` per year.
 */
export function TreasuryDevelopment({year}: { year: number | null }) {
    const t = useT()
    const [selected, setSelected] = useState<number | null>(null)
    const {data: balances} = useQuery({queryKey: ['member-balances'], queryFn: api.getMemberBalances, staleTime: STALE})
    const {data: guests} = useQuery({queryKey: ['guest-balances'], queryFn: api.getGuestBalances, staleTime: STALE})
    const {data: expenses} = useQuery({queryKey: ['club-expenses'], queryFn: api.getExpenses, staleTime: STALE})
    const {data: payments} = useQuery({queryKey: ['all-payments'], queryFn: api.getAllPayments, staleTime: STALE})
    const {data: timeline} = useQuery({queryKey: ['treasury-debt-timeline'], queryFn: api.getTreasuryDebtTimeline, staleTime: STALE})

    const development = useMemo(
        () => balances && guests && expenses && payments && timeline
            ? treasuryDevelopment(year, {payments, expenses, timeline, summary: treasurySummary(balances, guests, expenses)})
            : undefined,
        [year, balances, guests, expenses, payments, timeline],
    )
    const points = useMemo(() => development?.steps.map(s => ({
        start: s.start, inflow: s.inflow, outflow: s.outflow, closing: s.period.cashBalance, virtual: s.period.netAssets,
    })) ?? [], [development])
    // A second tap on the same month leads back to the whole stretch
    const toggle = useCallback((start: number) => setSelected(prev => prev === start ? null : start), [])

    const heading = <h3 className="sec-heading">{t('treasury.development.title')}</h3>
    if (development === undefined) return <>{heading}<SkeletonChart height="260px"/></>
    if (development === null) return <>{heading}<p className="pt-1 text-sm text-muted">{t('treasury.development.empty')}</p></>

    const {unit, steps, total, change} = development
    const past = year !== null && year < new Date().getFullYear()
    const stepLabel = (start: number) => new Date(start).toLocaleDateString('de-DE',
        unit === 'year' ? {year: 'numeric'} : year === null ? {month: 'short', year: '2-digit'} : {month: 'short'})

    // The chosen chip may have scrolled out of sight, so the statement names its period itself
    const statementTitle = selected !== null
        ? new Date(selected).toLocaleDateString('de-DE', unit === 'year' ? {year: 'numeric'} : {month: 'long', year: 'numeric'})
        : year === null ? t('treasury.flow.allYears')
            : fill(t(past ? 'treasury.flow.yearRange' : 'treasury.flow.yearSoFar'), {year})

    return (
        <div data-testid="treasury-development">
            {heading}
            <p className="mt-2 text-xs text-muted">
                {past ? fill(t('treasury.development.atEnd'), {year}) : t('treasury.development.now')}
            </p>
            <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
                <span className={`font-display text-2xl font-bold ${total.netAssets < 0 ? 'text-danger-fg' : 'text-ink'}`}
                      data-testid="development-net">{money(total.netAssets)}</span>
                {year !== null && change !== null && (
                    <span className={`text-sm font-bold ${change < 0 ? 'text-danger-fg' : change > 0 ? 'text-positive-fg' : 'text-muted'}`}
                          data-testid="development-change">
                        {fill(t('treasury.development.change'), {amount: `${change < 0 ? MINUS : '+'}${money(Math.abs(change))}`, year})}
                    </span>
                )}
            </div>
            <MonthlyStatementsChart points={points} unit={unit} selected={selected} onSelect={toggle}
                                    actualLabel={t('treasury.flow.cashBalance')} virtualLabel={t('treasury.flow.netAssets')}/>
            {steps.length > 1 && (
                <>
                    <p className="text-xs text-muted">{t(unit === 'year' ? 'treasury.development.hintYear' : 'treasury.development.hint')}</p>
                    <div className="kce-filters flex gap-1.5 py-2" role="group" aria-label={t('treasury.development.statement')}>
                        {[null, ...steps.map(s => s.start)].map(start => (
                            <button key={start ?? 'all'} type="button" className={`chip ${selected === start ? 'active' : ''}`}
                                    aria-pressed={selected === start} onClick={() => setSelected(start)}>
                                {start !== null ? stepLabel(start) : t(year === null ? 'treasury.flow.allYears' : 'treasury.development.wholeYear')}
                            </button>
                        ))}
                    </div>
                </>
            )}
            <p className="pb-2 text-sm font-bold" data-testid="development-period">{statementTitle}</p>
            <FlowStatement period={steps.find(s => s.start === selected)?.period ?? total}/>
            <button type="button" onClick={() => { router.navigate({to: '/treasury', search: {tab: 'bookings'}} as never).catch(() => {}) }}
                    className="flex min-h-11 w-full items-center justify-end gap-0.5 border-t border-line/70 text-sm font-bold text-accent-fg">
                {t('treasury.development.openBookings')} <ChevronRight size={14} strokeWidth={2.5} aria-hidden="true"/>
            </button>
        </div>
    )
}
