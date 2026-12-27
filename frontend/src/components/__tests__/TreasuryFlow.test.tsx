import {beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {TreasuryFlow} from '../treasury/TreasuryFlow.tsx'
import {treasurySummary} from '@/lib/treasurySummary.ts'
import {api} from '@/api/client.ts'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
vi.mock('@/api/client.ts', () => ({api: {getAllPayments: vi.fn(), getTreasuryDebtTimeline: vi.fn()}}))

const THIS_YEAR = new Date().getFullYear()
const LAST_YEAR = THIS_YEAR - 1
const pay = (id: number, amount: number, date: string) =>
    ({id, regular_member_id: 1, member_name: 'Anna', amount, note: null, created_at: null, updated_at: null, date})
const EXPENSES = [{id: 1, amount: 20, description: 'Bahn', created_at: null, date: `${THIS_YEAR}-01-02`}]

function renderFlow(onAnalysis = vi.fn()) {
    const summary = treasurySummary([{balance: 25, payments_total: 130, penalty_total: 105}], [{balance: -10, payments_total: 0, penalty_total: 10}], EXPENSES)
    render(
        <QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
            <TreasuryFlow summary={summary} expenses={EXPENSES} years={[THIS_YEAR, LAST_YEAR]} onAnalysis={onAnalysis}/>
        </QueryClientProvider>,
    )
    return onAnalysis
}

const amount = (key: string) => screen.getByTestId(`glance-amount-${key}`)

describe('TreasuryFlow', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(api.getAllPayments).mockResolvedValue([pay(1, 100, `${LAST_YEAR}-06-01`), pay(2, 30, `${THIS_YEAR}-01-01`)])
        vi.mocked(api.getTreasuryDebtTimeline).mockResolvedValue([{ts: `${LAST_YEAR}-07-01T12:00:00Z`, total_debt: 5, total_credit: 40}])
    })

    it('leads over the real money to the net assets', () => {
        renderFlow()
        expect(screen.queryByTestId('glance-amount-opening')).not.toBeInTheDocument()
        expect(amount('cashBalance')).toHaveTextContent('= 110,00 €')
        expect(amount('outstanding')).toHaveTextContent('+10,00 €')
        expect(amount('credit')).toHaveTextContent('−25,00 €')
        expect(amount('netAssets')).toHaveTextContent('= 95,00 €')
    })

    it('shows the running year with its opening balance and ends on the same figures as today', async () => {
        renderFlow()
        fireEvent.click(screen.getByRole('button', {name: String(THIS_YEAR)}))
        expect(await screen.findByTestId('glance-amount-opening')).toHaveTextContent('100,00 €')
        expect(amount('paidIn')).toHaveTextContent('+30,00 €')
        expect(amount('cashBalance')).toHaveTextContent('= 110,00 €')
        expect(amount('netAssets')).toHaveTextContent('= 95,00 €')
        expect(api.getTreasuryDebtTimeline).not.toHaveBeenCalled()
    })

    it('shows a past year as it stood when it ended', async () => {
        renderFlow()
        fireEvent.click(screen.getByRole('button', {name: String(LAST_YEAR)}))
        expect(await screen.findByTestId('glance-amount-opening')).toHaveTextContent('0,00 €')
        expect(amount('expenses')).toHaveTextContent('−0,00 €')
        expect(amount('cashBalance')).toHaveTextContent('= 100,00 €')
        expect(amount('outstanding')).toHaveTextContent('+5,00 €')
        expect(amount('netAssets')).toHaveTextContent('= 65,00 €')
    })

    it('explains a term on tap and closes again', () => {
        renderFlow()
        fireEvent.click(screen.getByRole('button', {name: 'common.explain: treasury.flow.cashBalance'}))
        expect(screen.getByRole('tooltip')).toHaveTextContent('treasury.flow.cashBalanceInfo')
        fireEvent.keyDown(document, {key: 'Escape'})
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    })

    it('leads on to the individual items', () => {
        const onAnalysis = renderFlow()
        fireEvent.click(screen.getByRole('button', {name: 'treasury.flow.details'}))
        expect(onAnalysis).toHaveBeenCalled()
    })
})
