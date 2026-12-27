import {beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {YearLocks} from '../YearLocks'
import {api} from '@/api/client.ts'
import {toastError} from '@/utils/error.ts'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
vi.mock('@/api/client.ts', () => ({
    api: {listSeasonAvailableYears: vi.fn(), listSeasonSnapshots: vi.fn(), closeSeason: vi.fn(), deleteSeasonSnapshot: vi.fn()},
}))
vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))
vi.mock('@/components/ui/Toast.tsx', () => ({showToast: vi.fn()}))

const LOCK = {id: 1, year: 2024, closed_at: '2025-01-05T10:00:00', carry_over_count: 0}

function open(locks: object[], canLock = true) {
    vi.mocked(api.listSeasonAvailableYears).mockResolvedValue([2025, 2024])
    vi.mocked(api.listSeasonSnapshots).mockResolvedValue(locks as never)
    render(
        <QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
            <YearLocks canLock={canLock}/>
        </QueryClientProvider>,
    )
}

describe('YearLocks', () => {
    beforeEach(() => vi.clearAllMocks())

    it('unlocks a locked year after asking', async () => {
        open([LOCK])
        fireEvent.click(await screen.findByRole('button', {name: /2024.*yearLock\.since/}))
        expect(screen.getByText('yearLock.unlockHint')).toBeInTheDocument()
        fireEvent.click(screen.getByText('yearLock.unlock'))
        await waitFor(() => expect(api.deleteSeasonSnapshot).toHaveBeenCalledWith(2024))
    })

    it('says that the bookings of a former season close go with it', async () => {
        open([{...LOCK, carry_over_count: 3}])
        fireEvent.click(await screen.findByRole('button', {name: /2024/}))
        expect(screen.getByText('yearLock.unlockLegacyHint')).toBeInTheDocument()
    })

    it('reports a failed lock', async () => {
        vi.mocked(api.closeSeason).mockRejectedValueOnce(new Error('nope'))
        open([])
        fireEvent.click(await screen.findByRole('button', {name: /2025/}))
        fireEvent.click(screen.getByText('yearLock.lock'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })

    it('only shows the state to those who may not lock', async () => {
        open([LOCK], false)
        expect(await screen.findByText('2024')).toBeInTheDocument()
        expect(screen.queryByRole('button', {name: /202/})).not.toBeInTheDocument()
    })
})
