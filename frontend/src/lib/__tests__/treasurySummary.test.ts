import {describe, expect, it} from 'vitest'
import {cashPaidIn, paidShare, refundPaidIn, shareSettlement, treasurySummary, writeOffOutstandingDebt} from '../treasurySummary'

const bal = (balance: number, payments_total: number, penalty_total: number) =>
    ({balance, payments_total, penalty_total})

const mbal = (id: number, balance: number, payments_total: number, penalty_total: number) =>
    ({regular_member_id: id, balance, payments_total, penalty_total})

describe('write-offs are not cash', () => {
    it('cashPaidIn subtracts the write-off part of payments_total', () => {
        expect(cashPaidIn({payments_total: 183.46, writeoff_total: 180})).toBeCloseTo(3.46)
        expect(cashPaidIn({payments_total: 10})).toBe(10)
    })

    it('treasurySummary leaves write-offs out of paidIn and cashOnHand', () => {
        const s = treasurySummary([{balance: 0, payments_total: 183.46, penalty_total: 183.46, writeoff_total: 179.96}], [], [])
        expect(s.paidIn).toBeCloseTo(3.5)
        expect(s.cashOnHand).toBeCloseTo(3.5)
    })

    it('refundPaidIn keeps only the write-off part, which was never cash', () => {
        const [r] = refundPaidIn([{regular_member_id: 1, balance: 0, payments_total: 50, penalty_total: 40, writeoff_total: 10}], [1])
        expect(r.payments_total).toBe(10)
    })
})

describe('treasurySummary', () => {
    it('returns all zeros for empty inputs', () => {
        const s = treasurySummary([], [], [])
        expect(s).toEqual({
            paidIn: 0, expensesGross: 0, otherIncome: 0, expensesNet: 0, cashBalance: 0, cashOnHand: 0,
            outstanding: 0, outstandingCount: 0,
            credit: 0, creditCount: 0, projectedCash: 0,
        })
    })

    it('sums paid-in across members and guests', () => {
        const s = treasurySummary(
            [bal(0, 10, 10), bal(5, 20, 15)],
            [bal(0, 3, 3)],
            [],
        )
        expect(s.paidIn).toBe(33)
    })

    it('computes cash on hand as paid-in minus net expenses', () => {
        const s = treasurySummary([bal(0, 100, 100)], [], [{amount: 30}, {amount: 12.5}])
        expect(s.expensesGross).toBe(42.5)
        expect(s.otherIncome).toBe(0)
        expect(s.expensesNet).toBe(42.5)
        expect(s.cashOnHand).toBe(57.5)
    })

    it('treats negative expenses as income (raises cash)', () => {
        const s = treasurySummary([bal(0, 50, 50)], [], [{amount: -20}])
        expect(s.expensesGross).toBe(0)
        expect(s.otherIncome).toBe(20)
        expect(s.expensesNet).toBe(-20)
        expect(s.cashOnHand).toBe(70)
    })

    it('keeps gross expenses and other income as separate positive figures', () => {
        const s = treasurySummary([bal(0, 100, 100)], [], [{amount: 40}, {amount: -15}, {amount: 5}])
        expect(s.expensesGross).toBe(45)
        expect(s.otherIncome).toBe(15)
        expect(s.expensesNet).toBe(30)
        expect(s.cashOnHand).toBe(70)
    })

    it('collects outstanding debt from members and guests', () => {
        const s = treasurySummary(
            [bal(-5.5, 0, 5.5), bal(2, 7, 5)],
            [bal(-3, 0, 3)],
            [],
        )
        expect(s.outstanding).toBe(8.5)
        expect(s.outstandingCount).toBe(2)
    })

    it('counts credit only from member balances', () => {
        const s = treasurySummary(
            [bal(4, 9, 5), bal(-2, 0, 2)],
            [bal(1, 1, 0)],
            [],
        )
        expect(s.credit).toBe(4)
        expect(s.creditCount).toBe(1)
    })

    it('counts a single cent, so it can be settled', () => {
        const s = treasurySummary([bal(-0.01, 68.62, 68.63), bal(0.01, 5.01, 5)], [], [])
        expect(s.outstanding).toBe(0.01)
        expect(s.outstandingCount).toBe(1)
        expect(s.credit).toBe(0.01)
        expect(s.creditCount).toBe(1)
    })

    it('ignores float noise below half a cent', () => {
        const s = treasurySummary([bal(-0.004, 5, 5.004), bal(0.004, 5.004, 5)], [], [])
        expect(s.outstanding).toBe(0)
        expect(s.outstandingCount).toBe(0)
        expect(s.credit).toBe(0)
        expect(s.creditCount).toBe(0)
    })

    it('excludes member credit from cashOnHand and keeps it in the cash balance', () => {
        // Member 1 paid 100 for 40 penalties (+60 credit); Member 2 paid 20 for 60 penalties (-40 debt); 10 expense.
        // cashBalance = 120 - 10 = 110 (credit included); cashOnHand = 110 + 40 outstanding - 60 credit = 90.
        const s = treasurySummary(
            [bal(60, 100, 40), bal(-40, 20, 60)],
            [],
            [{amount: 10}],
        )
        expect(s.paidIn).toBe(120)
        expect(s.credit).toBe(60)
        expect(s.cashBalance).toBe(110)
        expect(s.outstanding).toBe(40)
        expect(s.cashOnHand).toBe(90)
        expect(s.projectedCash).toBe(90)
    })

    it('computes cashOnHand as cash balance plus outstanding', () => {
        const s = treasurySummary(
            [bal(-10, 5, 15), bal(0, 20, 20)],
            [],
            [{amount: 8}],
        )
        expect(s.cashBalance).toBe(17)
        expect(s.outstanding).toBe(10)
        expect(s.cashOnHand).toBe(27)
        expect(s.projectedCash).toBe(27)
    })

    it('rounds all monetary outputs to 2 decimals', () => {
        const s = treasurySummary([bal(-0.105, 0.1, 0.205)], [], [{amount: 0.033}])
        expect(s.paidIn).toBe(0.1)
        expect(s.expensesGross).toBe(0.03)
        expect(s.expensesNet).toBe(0.03)
        expect(s.cashBalance).toBe(0.07)
        expect(s.cashOnHand).toBe(0.17)
    })
})

describe('paidShare', () => {
    it('is null without penalties', () => {
        expect(paidShare({payments_total: 5, penalty_total: 0})).toBeNull()
        expect(paidShare({payments_total: 0, penalty_total: -1})).toBeNull()
    })

    it('returns the paid fraction of penalties', () => {
        expect(paidShare({payments_total: 5, penalty_total: 10})).toBe(0.5)
    })

    it('clamps to 0..1', () => {
        expect(paidShare({payments_total: 20, penalty_total: 10})).toBe(1)
        expect(paidShare({payments_total: -5, penalty_total: 10})).toBe(0)
    })
})

describe('writeOffOutstandingDebt', () => {
    it('returns the same array when no members are selected', () => {
        const balances = [mbal(1, -5, 0, 5)]
        expect(writeOffOutstandingDebt(balances, [])).toBe(balances)
        expect(writeOffOutstandingDebt(balances, new Set())).toBe(balances)
    })

    it('drops outstanding debt of selected members to zero', () => {
        const result = writeOffOutstandingDebt([mbal(1, -12, 3, 15), mbal(2, 4, 9, 5)], [1])
        expect(result.find(b => b.regular_member_id === 1)?.balance).toBe(0)
        expect(result.find(b => b.regular_member_id === 2)?.balance).toBe(4)
    })

    it('leaves payments_total and penalty_total untouched', () => {
        const result = writeOffOutstandingDebt([mbal(1, -12, 3, 15)], [1])
        expect(result[0].payments_total).toBe(3)
        expect(result[0].penalty_total).toBe(15)
    })

    it('does not touch a selected member who is in credit', () => {
        const result = writeOffOutstandingDebt([mbal(1, 6, 10, 4)], [1])
        expect(result[0].balance).toBe(6)
    })

    it('leaves unselected members untouched', () => {
        const balances = [mbal(1, -5, 0, 5), mbal(2, -3, 0, 3)]
        const result = writeOffOutstandingDebt(balances, [1])
        expect(result[1]).toBe(balances[1])
    })

    it('accepts a Set or an array of ids', () => {
        const balances = [mbal(1, -5, 0, 5)]
        expect(writeOffOutstandingDebt(balances, new Set([1]))[0].balance).toBe(0)
        expect(writeOffOutstandingDebt(balances, [1])[0].balance).toBe(0)
    })

    it('feeds into treasurySummary to compute cashOnHand without the selected members debt', () => {
        const balances = [mbal(1, -20, 0, 20), mbal(2, -5, 0, 5)]
        const before = treasurySummary(balances, [], [])
        const after = treasurySummary(writeOffOutstandingDebt(balances, [1]), [], [])
        expect(before.outstanding).toBe(25)
        expect(after.outstanding).toBe(5)
        expect(before.cashOnHand - after.cashOnHand).toBe(20)
        expect(before.cashBalance).toBe(after.cashBalance)
    })
})

describe('refundPaidIn', () => {
    it('returns the same array when no members are selected', () => {
        const balances = [mbal(1, 5, 10, 5)]
        expect(refundPaidIn(balances, [])).toBe(balances)
        expect(refundPaidIn(balances, new Set())).toBe(balances)
    })

    it('zeroes the selected members payments_total and clears positive balance (credit), keeping debt untouched', () => {
        const result = refundPaidIn([mbal(1, 5, 10, 5), mbal(2, -3, 2, 5)], [1])
        expect(result.find(b => b.regular_member_id === 1)?.payments_total).toBe(0)
        expect(result.find(b => b.regular_member_id === 1)?.balance).toBe(0)
        expect(result.find(b => b.regular_member_id === 2)?.payments_total).toBe(2)

        const debtPreserved = refundPaidIn([mbal(1, -6, 4, 10)], [1])
        expect(debtPreserved[0].payments_total).toBe(0)
        expect(debtPreserved[0].balance).toBe(-6)
    })

    it('lowers paidIn/cashOnHand without double-counting member credit when fed into treasurySummary', () => {
        // Member 1 had 10 paid (5 penalties, 5 credit) → club cash contribution was 5; Member 2 had 4 paid (0 balance).
        // Before refund: paidIn 14, credit 5, cashOnHand 9. After refunding member 1: paidIn 4, credit 0, cashOnHand 4.
        const balances = [mbal(1, 5, 10, 5), mbal(2, 0, 4, 4)]
        const before = treasurySummary(balances, [], [])
        const after = treasurySummary(refundPaidIn(balances, [1]), [], [])
        expect(before.paidIn).toBe(14)
        expect(before.cashOnHand).toBe(9)
        expect(after.paidIn).toBe(4)
        expect(after.credit).toBe(0)
        expect(after.cashOnHand).toBe(4)
        expect(before.cashOnHand - after.cashOnHand).toBe(5)
    })

    it('composes with writeOffOutstandingDebt without double counting', () => {
        // Debt written off (balance→0) AND payments refunded (paidIn→0) are independent axes.
        const balances = [mbal(1, -6, 4, 10)]
        const adjusted = refundPaidIn(writeOffOutstandingDebt(balances, [1]), [1])
        expect(adjusted[0].balance).toBe(0)
        expect(adjusted[0].payments_total).toBe(0)
    })
})

describe('shareSettlement', () => {
    it('is zero without members or without a selection', () => {
        expect(shareSettlement(30, 12, 0, 1)).toBe(0)
        expect(shareSettlement(30, 12, 3, 0)).toBe(0)
    })

    it('splits (otherIncome − expensesGross) equally across all members', () => {
        // (30 − 12) / 3 = 6 per member
        expect(shareSettlement(30, 12, 3, 1)).toBe(6)
        expect(shareSettlement(30, 12, 3, 2)).toBe(12)
    })

    it('is negative when a members share of spending exceeds their share of income', () => {
        // (0 − 20) / 4 = -5 → the member owes their share of spending
        expect(shareSettlement(0, 20, 4, 1)).toBe(-5)
    })

    it('rounds to two decimals', () => {
        // (10 − 0) / 3 = 3.333… → 3.33
        expect(shareSettlement(10, 0, 3, 1)).toBe(3.33)
    })
})
