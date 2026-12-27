import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
vi.mock('@/router', () => ({router: {navigate: vi.fn(() => Promise.resolve())}}))
vi.mock('@/api/client.ts', () => ({
    api: {
        getMemberBalances: vi.fn(), getGuestBalances: vi.fn(), getExpenses: vi.fn(),
        getAllPayments: vi.fn(), getTreasuryDebtTimeline: vi.fn(),
    },
}))

import {api} from '@/api/client.ts'
import {useEffectsStore} from '@/store/effects'
import {router} from '@/router'
import {TreasuryDevelopment} from '../treasury/TreasuryDevelopment.tsx'
import {tappedIndex} from '../treasury/MonthlyStatementsChart.tsx'

const YEAR = new Date().getFullYear() - 1
const month = (m: number) => new Date(YEAR, m, 1).toLocaleDateString('de-DE', {month: 'short'})
const amount = (key: string) => screen.getByTestId(`glance-amount-${key}`)

function renderIt(year: number | null) {
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><TreasuryDevelopment year={year}/></QueryClientProvider>)
}

describe('TreasuryDevelopment', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        // Without the count-up the figures are there at once
        useEffectsStore.setState({effectsEnabled: false})
        vi.mocked(api.getMemberBalances).mockResolvedValue([] as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([
            {id: 1, amount: -200, description: 'Start', created_at: null, date: `${YEAR - 1}-12-31`},
            {id: 2, amount: 30, description: 'Bahn', created_at: null, date: `${YEAR}-03-10`},
        ] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([
            {id: 1, regular_member_id: 1, member_name: 'Anna', amount: 50, note: null, created_at: null, date: `${YEAR}-02-10`},
        ] as any)
        vi.mocked(api.getTreasuryDebtTimeline).mockResolvedValue([{ts: `${YEAR}-04-01T12:00:00`, total_debt: 5}] as any)
    })

    afterEach(() => useEffectsStore.setState({effectsEnabled: true}))

    it('shows where the year ended, what changed and its statement', async () => {
        renderIt(YEAR)
        expect(await screen.findByTestId('development-net')).toHaveTextContent('225,00 €')
        expect(screen.getByTestId('statements-chart')).toBeInTheDocument()
        expect(screen.getByTestId('development-change')).toHaveClass('text-positive-fg')
        expect(amount('opening')).toHaveTextContent('200,00 €')
        expect(amount('paidIn')).toHaveTextContent('+50,00 €')
        expect(amount('cashBalance')).toHaveTextContent('= 220,00 €')
    })

    it('switches the statement to a month and back', async () => {
        renderIt(YEAR)
        fireEvent.click(await screen.findByRole('button', {name: month(2)}))
        expect(screen.getByTestId('development-period')).toHaveTextContent(`März ${YEAR}`)
        await waitFor(() => expect(amount('opening')).toHaveTextContent('250,00 €'))
        await waitFor(() => expect(amount('paidIn')).toHaveTextContent('+0,00 €'))
        await waitFor(() => expect(amount('netAssets')).toHaveTextContent('= 220,00 €'))
        fireEvent.click(screen.getByRole('button', {name: 'treasury.development.wholeYear'}))
        await waitFor(() => expect(amount('netAssets')).toHaveTextContent('= 225,00 €'))
    })

    it('says so when the period has no bookings', async () => {
        renderIt(YEAR - 5)
        expect(await screen.findByText('treasury.development.empty')).toBeInTheDocument()
    })

    it('leads to the cash book', async () => {
        renderIt(YEAR)
        fireEvent.click(await screen.findByRole('button', {name: 'treasury.development.openBookings'}))
        expect(router.navigate).toHaveBeenCalledWith({to: '/treasury', search: {tab: 'bookings'}})
    })
})

describe('tappedIndex', () => {
    const event = (clientX: number) => ({clientX, currentTarget: {getBoundingClientRect: () => ({left: 0, width: 164})}})

    it('trusts the chart and otherwise measures the column under the finger', () => {
        expect(tappedIndex(4, 40, {activeTooltipIndex: '2'}, event(50))).toBe(2)
        expect(tappedIndex(4, 40, {}, event(50))).toBe(0)
        expect(tappedIndex(4, 40, {}, event(155))).toBe(3)
        expect(tappedIndex(4, 40, {}, event(10))).toBe(-1)
    })
})
