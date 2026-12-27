import {describe, expect, it} from 'vitest'
import {claimsAtYearEnd, flowSteps, wholePeriod, yearPeriod} from '../treasuryPeriod'
import {treasurySummary} from '../treasurySummary'

const pay = (id: number, amount: number, date: string, is_writeoff = false) =>
    ({id, regular_member_id: 1, member_name: 'Anna', amount, note: null, created_at: null, date, is_writeoff})
const club = (id: number, amount: number, date: string) => ({id, amount, description: 'x', created_at: null, date})

const PAYMENTS = [pay(1, 100, '2024-06-01'), pay(2, 50, '2025-02-01'), pay(3, -10, '2025-03-01'), pay(4, 99, '2025-04-01', true), pay(5, 7, '2026-06-01')]
const EXPENSES = [club(1, 30, '2024-07-01'), club(2, 25, '2025-05-01'), club(3, -40, '2025-06-01')]
const TIMELINE = [
    {ts: '2024-08-01T12:00:00Z', total_debt: 15, total_credit: 0},
    {ts: '2025-08-01T12:00:00Z', total_debt: 20, total_credit: 5},
    {ts: '2026-06-01T12:00:00Z', total_debt: 1, total_credit: 90},
]

describe('yearPeriod', () => {
    it('leads from the opening balance to the closing balance of the year', () => {
        // Write-offs move no money; the payout is taken off the deposits
        expect(yearPeriod(2025, PAYMENTS, EXPENSES, claimsAtYearEnd(2025, TIMELINE))).toEqual({
            opening: 70, paidIn: 40, otherIncome: 40, expenses: 25,
            cashBalance: 125, outstanding: 20, credit: 5, netAssets: 140,
        })
    })

    it('opens a year with the closing balance of the one before', () => {
        const none = {outstanding: 0, credit: 0}
        expect(yearPeriod(2026, PAYMENTS, EXPENSES, none).opening).toBe(yearPeriod(2025, PAYMENTS, EXPENSES, none).cashBalance)
    })

    it('has no claims before the first checkpoint', () => {
        expect(claimsAtYearEnd(2023, TIMELINE)).toEqual({outstanding: 0, credit: 0})
    })
})

describe('flowSteps', () => {
    it('starts every bar where the one above ended', () => {
        const steps = flowSteps({opening: 100, paidIn: 100, otherIncome: 0, expenses: 50, cashBalance: 150, outstanding: 20, credit: 10, netAssets: 160})
        expect(steps.map(s => [s.key, s.amount, s.from, s.to])).toEqual([
            ['opening', 100, 0, 50], ['paidIn', 100, 50, 100], ['expenses', -50, 75, 100],
            ['cashBalance', 150, 0, 75], ['outstanding', 20, 75, 85], ['credit', -10, 80, 85], ['netAssets', 160, 0, 80],
        ])
    })

    it('keeps the bars inside the scale when the till is in the red', () => {
        const steps = flowSteps({opening: null, paidIn: 10, otherIncome: 0, expenses: 30, cashBalance: -20, outstanding: 0, credit: 0, netAssets: -20})
        expect(steps.map(s => s.key)).toEqual(['paidIn', 'expenses', 'cashBalance', 'netAssets'])
        for (const s of steps) {
            expect(s.from).toBeGreaterThanOrEqual(0)
            expect(s.to).toBeLessThanOrEqual(100)
        }
    })

    it('draws nothing broken for an empty till', () => {
        expect(flowSteps(wholePeriod(treasurySummary([], [], []))).every(s => s.from === 0 && s.to === 0)).toBe(true)
    })
})
