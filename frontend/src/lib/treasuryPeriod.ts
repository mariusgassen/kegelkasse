// The Kasse as an annual statement: opening balance, what came in and went out, closing balance.
import {balanceAt, clubEventsFromBookings, cumulativeBaseline, debtEventsFromTimeline, creditEventsFromTimeline} from '@/lib/balanceHistory.ts'
import type {TreasurySummary} from '@/lib/treasurySummary.ts'

export interface TreasuryPeriod {
    /** Real money at the start of the year; null for the whole history, which starts at nothing. */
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

/** What members owed the club, and the club its members, when the year ended. */
export function claimsAtYearEnd(year: number, timeline: Timeline): Pick<TreasuryPeriod, 'outstanding' | 'credit'> {
    const last = new Date(year + 1, 0, 1).getTime() - 1
    return {
        outstanding: round2(balanceAt(debtEventsFromTimeline(timeline), last)),
        credit: round2(-balanceAt(creditEventsFromTimeline(timeline), last)),
    }
}

/** One calendar year, with the claims as they stand at its end (today's for the running year). */
export function yearPeriod(
    year: number, payments: Payments, expenses: Expenses, {outstanding, credit}: Pick<TreasuryPeriod, 'outstanding' | 'credit'>,
): TreasuryPeriod {
    const start = new Date(year, 0, 1).getTime()
    const end = new Date(year + 1, 0, 1).getTime()
    const events = clubEventsFromBookings(payments, expenses)
    const sum = (pick: (e: (typeof events)[number]) => boolean) =>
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
