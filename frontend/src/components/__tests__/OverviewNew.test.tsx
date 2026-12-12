import {describe, it, expect, vi} from 'vitest'
import {render, screen} from '@testing-library/react'
import {OverviewNew, type OverviewBalance} from '../treasury/OverviewNew.tsx'
import type {TreasurySummary} from '@/lib/treasurySummary.ts'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))

const summary: TreasurySummary = {
    paidIn: 100, expensesGross: 20, otherIncome: 0, expensesNet: 20, settledCash: 80, cashOnHand: 90,
    outstanding: 10, outstandingCount: 1, credit: 0, creditCount: 0, projectedCash: 90,
}

const mine: OverviewBalance = {
    regular_member_id: 7, name: 'Me', nickname: null, penalty_total: 10, payments_total: 0, balance: -10,
}

function renderOverview(admin: boolean) {
    return render(
        <OverviewNew
            requests={null} admin={admin} myMemberId={7} summary={summary} mine={mine}
            myDetails={null} myDetailsOpen={false} onToggleMyDetails={vi.fn()} myPayment={null}
            debtors={[mine]} credits={[]} settled={[]} guests={[]} loading={false}
            avatarOf={() => null} onExport={vi.fn()} onAnalysis={vi.fn()} onSettle={vi.fn()}
            onTransfer={vi.fn()} onRemind={vi.fn()} reminding={false}/>,
    )
}

/** True when `a` comes before `b` in document order. */
const before = (a: HTMLElement, b: HTMLElement) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

describe('OverviewNew — order of "my account" and the till', () => {
    it('shows a member their own account before the club till', () => {
        renderOverview(false)
        expect(before(screen.getByText('treasury.position'), screen.getByText('treasury.cashOnHand'))).toBe(true)
    })

    it('keeps the till first for treasurers and admins', () => {
        renderOverview(true)
        expect(before(screen.getByText('treasury.cashOnHand'), screen.getByText('treasury.position'))).toBe(true)
    })

    it('renders the account section exactly once', () => {
        renderOverview(false)
        expect(screen.getAllByText('treasury.position')).toHaveLength(1)
    })

    it('shows the member credit deduction row when credit > 0', () => {
        const withCredit: TreasurySummary = { ...summary, credit: 25, creditCount: 1, settledCash: 55, cashOnHand: 65, projectedCash: 65 }
        render(
            <OverviewNew
                requests={null} admin={true} myMemberId={7} summary={withCredit} mine={mine}
                myDetails={null} myDetailsOpen={false} onToggleMyDetails={vi.fn()} myPayment={null}
                debtors={[mine]} credits={[]} settled={[]} guests={[]} loading={false}
                avatarOf={() => null} onExport={vi.fn()} onAnalysis={vi.fn()} onSettle={vi.fn()}
                onTransfer={vi.fn()} onRemind={vi.fn()} reminding={false}/>,
        )
        expect(screen.getByTestId('glance-amount-credit')).toHaveTextContent('−25,00 €')
    })
})
