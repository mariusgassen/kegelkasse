import {describe, it, expect} from 'vitest'
import {cashFlowSegments, fill, maxAbs, runningBalance} from '@/lib/treasuryBars.ts'

describe('cashFlowSegments', () => {
    it('splits the inflow into spent and remaining, then appends what is owed', () => {
        expect(cashFlowSegments({paidIn: 300, otherIncome: 50, expensesGross: 100, outstanding: 40})).toEqual([
            {key: 'expenses', value: 100},
            {key: 'cash', value: 250},
            {key: 'outstanding', value: 40},
        ])
    })

    it('shows everything as spent when the till is in the red', () => {
        expect(cashFlowSegments({paidIn: 100, otherIncome: 0, expensesGross: 150, outstanding: 0})).toEqual([
            {key: 'expenses', value: 100},
            {key: 'cash', value: 0},
            {key: 'outstanding', value: 0},
        ])
    })

    it('subtracts member credit from club inflow so cash matches cashOnHand', () => {
        expect(cashFlowSegments({paidIn: 300, credit: 50, otherIncome: 0, expensesGross: 100, outstanding: 20})).toEqual([
            {key: 'expenses', value: 100},
            {key: 'cash', value: 150},
            {key: 'outstanding', value: 20},
        ])
    })
})

describe('scales', () => {
    it('maxAbs ignores sign', () => {
        expect(maxAbs([3, -7, 5])).toBe(7)
        expect(maxAbs([])).toBe(0)
    })
})

describe('fill', () => {
    it('replaces every placeholder occurrence', () => {
        expect(fill('{a} und {b}, {a}', {a: 1, b: 'x'})).toBe('1 und x, 1')
    })
})

describe('runningBalance', () => {
    it('accumulates deltas oldest first, starting from zero', () => {
        expect(runningBalance([{ts: 3, delta: -5}, {ts: 1, delta: 10}])).toEqual([
            {ts: 1, balance: 0}, {ts: 1, balance: 10}, {ts: 3, balance: 5},
        ])
    })
    it('is empty without events', () => {
        expect(runningBalance([])).toEqual([])
    })
})
