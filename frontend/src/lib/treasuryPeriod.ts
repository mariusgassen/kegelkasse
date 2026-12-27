// The Kasse as an annual statement: opening balance, what came in and went out, closing balance.
import {
    balanceAt, clubEventsFromBookings, creditEventsFromTimeline, cumulativeBaseline, debtEventsFromTimeline, type BalanceEvent,
} from '@/lib/balanceHistory.ts'
import type {TreasurySummary} from '@/lib/treasurySummary.ts'

export interface TreasuryPeriod {
    /** Real money at the start of the period; null for the whole history, which starts at nothing. */
    opening: number | null
    paidIn: number
    otherIncome: number
    expenses: number
    /** Real money at the end of the period. */
    cashBalance: number
    outstanding: number
    credit: number
    netAssets: number
}

type Payments = Parameters<typeof clubEventsFromBookings>[0]
type Expenses = Parameters<typeof clubEventsFromBookings>[1]
type Timeline = Parameters<typeof debtEventsFromTimeline>[0]

// `+ 0` turns −0 into 0
const round2 = (v: number) => Math.round(v * 100) / 100 + 0

export function wholePeriod(s: TreasurySummary): TreasuryPeriod {
    return {
        opening: null, paidIn: s.paidIn, otherIncome: s.otherIncome, expenses: s.expensesGross,
        cashBalance: s.cashBalance, outstanding: s.outstanding, credit: s.credit, netAssets: s.cashOnHand,
    }
}

type Claims = Pick<TreasuryPeriod, 'outstanding' | 'credit'>

const yearStart = (year: number) => new Date(year, 0, 1).getTime()

/** What members owed the club, and the club its members, right before `end`. */
function claimsBefore(end: number, timeline: Timeline): Claims {
    return {
        outstanding: round2(balanceAt(debtEventsFromTimeline(timeline), end - 1)),
        credit: round2(-balanceAt(creditEventsFromTimeline(timeline), end - 1)),
    }
}

/** What members owed the club, and the club its members, when the year ended. */
export function claimsAtYearEnd(year: number, timeline: Timeline): Claims {
    return claimsBefore(yearStart(year + 1), timeline)
}

/** The statement of any stretch of time [start, end), with the claims as they stand at its end. */
function rangePeriod(start: number, end: number, events: BalanceEvent[], {outstanding, credit}: Claims): TreasuryPeriod {
    const sum = (pick: (e: BalanceEvent) => boolean) =>
        events.filter(e => e.ts >= start && e.ts < end && pick(e)).reduce((s, e) => s + e.delta, 0)

    const opening = cumulativeBaseline(events, start)
    const paidIn = sum(e => e.kind === 'payment')
    const otherIncome = sum(e => e.kind === 'expense' && e.delta > 0)
    const expensesGross = -sum(e => e.kind === 'expense' && e.delta < 0)
    const cashBalance = opening + paidIn + otherIncome - expensesGross
    return {
        opening: round2(opening), paidIn: round2(paidIn), otherIncome: round2(otherIncome), expenses: round2(expensesGross),
        cashBalance: round2(cashBalance), outstanding, credit,
        netAssets: round2(cashBalance + outstanding - credit),
    }
}

/** One calendar year, with the claims as they stand at its end (today's for the running year). */
export function yearPeriod(year: number, payments: Payments, expenses: Expenses, claims: Claims): TreasuryPeriod {
    return rangePeriod(yearStart(year), yearStart(year + 1), clubEventsFromBookings(payments, expenses), claims)
}

export interface DevelopmentStep {
    /** First moment of the month or year, ms. */
    start: number
    period: TreasuryPeriod
    /** Every euro that came in, and (negative) that went out. */
    inflow: number
    outflow: number
}

export interface TreasuryDevelopment {
    unit: 'month' | 'year'
    /** Oldest first; months before the first booking are left out. */
    steps: DevelopmentStep[]
    total: TreasuryPeriod
    /** How much the net assets grew or shrank; null for the whole history, which starts at nothing. */
    change: number | null
}

/** A longer history than this is told year by year. */
const MAX_MONTHS = 24

/** How the Kasse moved month by month through a year, or through the whole history (`year` null). */
export function treasuryDevelopment(year: number | null, {payments, expenses, timeline, summary}: {
    payments: Payments
    expenses: Expenses
    timeline: Timeline
    summary: TreasurySummary
}, now = Date.now()): TreasuryDevelopment | null {
    const events = clubEventsFromBookings(payments, expenses)
    const all = [...events, ...debtEventsFromTimeline(timeline), ...creditEventsFromTimeline(timeline)].map(e => e.ts)
    if (all.length === 0) return null
    const from = Math.max(all.reduce((a, b) => Math.min(a, b)), year === null ? -Infinity : yearStart(year))
    const until = Math.min(all.reduce((a, b) => Math.max(a, b), now), year === null ? Infinity : yearStart(year + 1) - 1)
    if (from > until) return null

    const first = new Date(from)
    const last = new Date(until)
    const months = (last.getFullYear() - first.getFullYear()) * 12 + last.getMonth() - first.getMonth() + 1
    const unit = months > MAX_MONTHS ? 'year' : 'month'
    const startOf = (i: number) => unit === 'year'
        ? yearStart(first.getFullYear() + i)
        : new Date(first.getFullYear(), first.getMonth() + i, 1).getTime()
    // Today's balances are the reference for everything that has not ended yet.
    const claims = (end: number) => end > now ? summary : claimsBefore(end, timeline)

    const steps: DevelopmentStep[] = []
    for (let i = 0; startOf(i) <= until; i++) {
        const [start, end] = [startOf(i), startOf(i + 1)]
        const flow = (dir: 1 | -1) => round2(events
            .filter(e => e.ts >= start && e.ts < end && e.delta * dir > 0).reduce((s, e) => s + e.delta, 0))
        steps.push({start, period: rangePeriod(start, end, events, claims(end)), inflow: flow(1), outflow: flow(-1)})
    }
    if (year === null) return {unit, steps, total: wholePeriod(summary), change: null}

    const total = rangePeriod(yearStart(year), yearStart(year + 1), events, claims(yearStart(year + 1)))
    const before = claimsBefore(yearStart(year), timeline)
    return {unit, steps, total, change: round2(total.netAssets - (total.opening! + before.outstanding - before.credit))}
}

export type FlowKey = 'opening' | 'paidIn' | 'otherIncome' | 'expenses' | 'cashBalance' | 'outstanding' | 'credit' | 'netAssets'

export interface FlowStep {
    key: FlowKey
    /** Signed change, or the level itself for a balance. */
    amount: number
    /** A balance is a level measured from zero; everything else moves the running total. */
    level: boolean
    /** Where the bar starts and ends, 0–100 % of the shared scale. */
    from: number
    to: number
}

/** The statement as steps that visibly lead from one balance to the next. Lines without an amount are left out. */
export function flowSteps(p: TreasuryPeriod): FlowStep[] {
    const lines: { key: FlowKey; amount: number; level?: boolean; always?: boolean }[] = [
        ...(p.opening === null ? [] : [{key: 'opening' as const, amount: p.opening, level: true, always: true}]),
        {key: 'paidIn', amount: p.paidIn, always: true},
        {key: 'otherIncome', amount: p.otherIncome},
        {key: 'expenses', amount: -p.expenses, always: true},
        {key: 'cashBalance', amount: p.cashBalance, level: true, always: true},
        {key: 'outstanding', amount: p.outstanding},
        {key: 'credit', amount: -p.credit},
        {key: 'netAssets', amount: p.netAssets, level: true, always: true},
    ]
    let running = 0
    const raw = lines.filter(l => l.always || Math.abs(l.amount) > 0.005).map(({key, amount, level = false}) => {
        const from = level ? 0 : running
        running = level ? amount : running + amount
        return {key, amount, level, from, to: running}
    })
    const edges = raw.flatMap(s => [s.from, s.to])
    const min = Math.min(0, ...edges)
    const span = Math.max(0, ...edges) - min || 1
    const pct = (v: number) => ((v - min) / span) * 100
    return raw.map(s => ({...s, from: pct(Math.min(s.from, s.to)), to: pct(Math.max(s.from, s.to))}))
}
