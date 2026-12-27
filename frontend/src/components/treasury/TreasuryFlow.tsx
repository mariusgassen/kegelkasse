import {useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {ChevronRight} from 'lucide-react'
import {api} from '@/api/client.ts'
import {useT} from '@/i18n'
import {CountUp} from '@/components/ui/CountUp'
import {InfoTip} from '@/components/ui/InfoTip.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {euro as money} from '@/lib/format.ts'
import {fill} from '@/lib/treasuryBars.ts'
import {claimsAtYearEnd, flowSteps, wholePeriod, yearPeriod, type FlowStep, type TreasuryPeriod} from '@/lib/treasuryPeriod.ts'
import type {TreasurySummary} from '@/lib/treasurySummary.ts'

// A year without expenses still lists them as something that goes out.
const goesOut = (s: FlowStep) => s.amount < 0 || s.key === 'expenses'
const sign = (s: FlowStep) => s.level ? (s.key === 'opening' ? '' : '= ') : goesOut(s) ? '−' : '+'
const barColor = (s: FlowStep) => s.level ? 'var(--ink)' : goesOut(s) ? 'var(--danger)' : 'var(--positive)'

/** The statement line by line; each bar starts where the one above ended. */
export function FlowStatement({period}: { period: TreasuryPeriod }) {
    const t = useT()
    return (
        <dl data-testid="cash-flow">
            {flowSteps(period).map(s => {
                const label = t(`treasury.flow.${s.key}`)
                return (
                    <div key={s.key} className="border-t border-line/70 py-2">
                        <div className="flex items-center justify-between gap-3">
                            <dt className={`flex min-w-0 items-center gap-1.5 ${s.level ? 'font-bold' : 'text-muted'}`}>
                                {label} <InfoTip term={label} text={t(`treasury.flow.${s.key}Info`)}/>
                            </dt>
                            <dd className={`flex-shrink-0 font-bold ${s.level && s.amount < 0 ? 'text-danger-fg' : ''}`}
                                data-testid={`glance-amount-${s.key}`}>
                                {sign(s)}<CountUp value={s.level ? s.amount : Math.abs(s.amount)} format={money}/>
                            </dd>
                        </div>
                        <div aria-hidden="true" className="relative mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2">
                            <div className="kce-bar-seg absolute inset-y-0 rounded-full" data-bar={s.key}
                                 style={{
                                     left: `${s.from}%`, width: `${s.to - s.from}%`, background: barColor(s),
                                     transition: 'left var(--motion-slow) var(--ease-standard), width var(--motion-slow) var(--ease-standard)',
                                 }}/>
                        </div>
                    </div>
                )
            })}
        </dl>
    )
}

/** How the club's net assets come about: over the whole history or as the statement of one year. */
export function TreasuryFlow({summary, expenses, years, onAnalysis}: {
    summary: TreasurySummary
    expenses: Parameters<typeof yearPeriod>[2]
    /** Years with bookings, newest first. */
    years: number[]
    onAnalysis: () => void
}) {
    const t = useT()
    const [year, setYear] = useState<number | null>(null)
    const running = year === new Date().getFullYear()
    const {data: payments} = useQuery({queryKey: ['all-payments'], queryFn: api.getAllPayments, staleTime: 30_000})
    const {data: timeline} = useQuery({
        queryKey: ['treasury-debt-timeline'], queryFn: api.getTreasuryDebtTimeline, staleTime: 30_000, enabled: year !== null && !running,
    })
    const claims = running ? summary : year !== null && timeline ? claimsAtYearEnd(year, timeline) : null
    const period = year === null ? wholePeriod(summary)
        : payments && claims ? yearPeriod(year, payments, expenses, claims) : null

    return (
        <>
            {years.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pb-2 pt-3" role="group" aria-label={t('treasury.charts.period')}>
                    {[null, ...years].map(y => (
                        <button key={y ?? 'all'} type="button" className={`chip ${year === y ? 'active' : ''}`}
                                aria-pressed={year === y} onClick={() => setYear(y)}>
                            {y ?? t('treasury.flow.allYears')}
                        </button>
                    ))}
                </div>
            )}
            {year !== null && <p className="pb-2 text-xs text-muted">{fill(t(running ? 'treasury.flow.yearSoFar' : 'treasury.flow.yearRange'), {year})}</p>}
            {period ? <FlowStatement period={period}/> : <SkeletonRows rows={5}/>}
            <button type="button" onClick={onAnalysis}
                    className="flex min-h-11 w-full items-center justify-end gap-0.5 border-t border-line/70 text-sm font-bold text-accent-fg">
                {t('treasury.flow.details')} <ChevronRight size={14} strokeWidth={2.5} aria-hidden="true"/>
            </button>
        </>
    )
}
