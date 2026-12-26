import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {showToast} from '@/components/ui/Toast.tsx'
import {toastError} from '@/utils/error.ts'
import type {Evening} from '@/types.ts'
import {AbsencePenalties} from '../AbsencePenalties'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
vi.mock('@/api/client.ts', () => ({api: {calculateAbsencePenalties: vi.fn()}}))
vi.mock('@/components/ui/Toast.tsx', () => ({showToast: vi.fn()}))
vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))

const calculate = vi.mocked(api.calculateAbsencePenalties)

function open(log: object[] = []) {
    const qc = new QueryClient()
    const refresh = vi.spyOn(qc, 'invalidateQueries')
    const onDone = vi.fn()
    render(
        <QueryClientProvider client={qc}>
            <AbsencePenalties evening={{id: 42, penalty_log: log} as unknown as Evening} onDone={onDone}/>
        </QueryClientProvider>,
    )
    return {refresh, onDone}
}

const start = () => fireEvent.click(screen.getByRole('button', {name: 'penalty.absence.calculate'}))

describe('AbsencePenalties', () => {
    beforeEach(() => { calculate.mockResolvedValue({avg: 2.5, absent_count: 3} as never) })
    afterEach(() => { vi.resetAllMocks() })

    it('books the penalties and says what came of it', async () => {
        const {onDone} = open()
        start()
        expect(await screen.findByText(/3 penalty\.absence\.result/)).toBeInTheDocument()
        expect(calculate).toHaveBeenCalledWith(42)
        expect(onDone).toHaveBeenCalled()
        expect(vi.mocked(showToast).mock.calls[0][0]).toContain('3 penalty.absence.result')
    })

    it('says so explicitly when nobody was absent', async () => {
        calculate.mockResolvedValue({avg: 0, absent_count: 0} as never)
        open()
        start()
        expect(await screen.findByText('penalty.absence.none')).toBeInTheDocument()
        expect(showToast).toHaveBeenCalledWith('penalty.absence.none', 'info')
    })

    it('shows a loading state on the button while the calculation runs', async () => {
        let resolve!: (value: never) => void
        calculate.mockReturnValue(new Promise<never>(r => { resolve = r }))
        open()
        start()
        expect(screen.getByRole('button', {name: 'action.loading'})).toBeDisabled()
        resolve({avg: 0, absent_count: 0} as never)
        await waitFor(() => expect(screen.queryByText('action.loading')).not.toBeInTheDocument())
    })

    it('refreshes the balances the calculation just moved', async () => {
        const {refresh} = open()
        start()
        await waitFor(() => expect(refresh).toHaveBeenCalledWith({queryKey: ['member-balances']}))
        expect(refresh).toHaveBeenCalledWith({queryKey: ['guest-balances']})
    })

    it('offers to calculate again once penalties are booked', () => {
        open([{player_id: null, penalty_type_name: 'Abwesenheit'}])
        expect(screen.getByRole('button', {name: 'penalty.absence.recalculate'})).toBeInTheDocument()
    })

    it('reports a failure', async () => {
        calculate.mockRejectedValue(new Error('offline'))
        open()
        start()
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })
})
