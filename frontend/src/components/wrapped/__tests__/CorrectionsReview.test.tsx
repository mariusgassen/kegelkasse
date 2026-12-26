import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
vi.mock('@/api/client.ts', () => ({
    api: {getCorrections: vi.fn(), sortCorrection: vi.fn(), applyAbsenceFees: vi.fn(), setAppStart: vi.fn()},
}))
vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))
vi.mock('@/components/ui/Toast.tsx', () => ({showToast: vi.fn()}))

import {api} from '@/api/client.ts'
import type {CorrectionReview, WrappedPrep} from '@/types.ts'
import {CorrectionsReview} from '../CorrectionsReview'

const SUMS = {
    opening: {count: 0, amount: 0}, paper: {count: 0, amount: 0}, correction: {count: 0, amount: 0}, unsorted: {count: 2, amount: 120},
}
const REVIEW: CorrectionReview = {
    year: 2026, season_closed: false, app_start: '2026-04', incomplete_months: ['2026-01'], sums: SUMS,
    entries: [
        {id: 1, evening_id: 10, name: 'Tina', type_name: 'Nachtrag', amount: 90, kind: null, booked_at: '2026-01-01T12:00:00', evening_ids: [10, 11]},
        {id: 2, evening_id: 10, name: 'Karl', type_name: 'Nachtrag', amount: 30, kind: 'paper', booked_at: '2026-01-01T12:00:00', evening_ids: [10]},
    ],
    evenings: [{id: 10, date: '2026-01-13T20:00:00', venue: null}, {id: 11, date: '2026-02-10T20:00:00', venue: 'Eichhorn'}],
    fees: [{evening_id: 10, date: '2026-01-13T20:00:00', average_before: 44, average_after: 14, people: [{name: 'Eileen', before: 44, after: 14}]}],
    cash: [{kind: 'expense', date: '2026-04-20', label: 'Altbestand', note: null, amount: 500}],
}
const facts = (total = 100) => ({
    club: {corrections: SUMS}, sums: {club: 100, members_and_guests: 100, evenings: total, types: 100},
}) as unknown as WrappedPrep['facts']

async function open(over: Partial<CorrectionReview> = {}) {
    vi.mocked(api.getCorrections).mockResolvedValue({...REVIEW, ...over})
    render(<QueryClientProvider client={new QueryClient()}><CorrectionsReview year={2026} facts={facts()}/></QueryClientProvider>)
    fireEvent.click(screen.getByRole('button', {name: /corrections\.title/}))
    return await screen.findByRole('listitem', {name: /Tina/})
}

beforeEach(() => {
    vi.mocked(api.sortCorrection).mockResolvedValue({ok: true})
    vi.mocked(api.applyAbsenceFees).mockResolvedValue({ok: true})
    vi.mocked(api.setAppStart).mockResolvedValue({app_start: '2026-03'})
})
afterEach(() => {
    cleanup()
    vi.clearAllMocks()
})

describe('CorrectionsReview', () => {
    it('sorts an entry and takes it back', async () => {
        const tina = await open()
        fireEvent.click(within(tina).getByRole('button', {name: 'corrections.kind.opening'}))
        await waitFor(() => expect(api.sortCorrection).toHaveBeenCalledWith(1, {kind: 'opening', evening_id: undefined}))
        const karl = screen.getByRole('listitem', {name: /Karl/})
        const paper = within(karl).getByRole('button', {name: 'corrections.kind.paper'})
        expect(paper).toHaveAttribute('aria-pressed', 'true')
        await waitFor(() => expect(paper).toBeEnabled())
        fireEvent.click(paper)
        await waitFor(() => expect(api.sortCorrection).toHaveBeenLastCalledWith(2, {kind: null, evening_id: undefined}))
    })

    it('moves an entry to another evening the person was at', async () => {
        const tina = await open()
        fireEvent.change(within(tina).getByRole('combobox'), {target: {value: '11'}})
        await waitFor(() => expect(api.sortCorrection).toHaveBeenCalledWith(1, {kind: null, evening_id: 11}))
        expect(within(screen.getByRole('listitem', {name: /Karl/})).getByRole('combobox')).toBeDisabled()
    })

    it('changes absence fees only after asking', async () => {
        await open()
        fireEvent.click(screen.getByRole('button', {name: 'corrections.apply'}))
        expect(api.applyAbsenceFees).not.toHaveBeenCalled()
        const dialog = screen.getByRole('dialog', {name: 'corrections.applyTitle'})
        fireEvent.click(within(dialog).getByRole('button', {name: 'corrections.apply'}))
        await waitFor(() => expect(api.applyAbsenceFees).toHaveBeenCalledWith(10))
    })

    it('saves the app start once it changed', async () => {
        await open()
        const month = screen.getByLabelText('corrections.appStart')
        fireEvent.blur(month)
        expect(api.setAppStart).not.toHaveBeenCalled()
        fireEvent.change(month, {target: {value: '2026-03'}})
        fireEvent.blur(month)
        await waitFor(() => expect(api.setAppStart).toHaveBeenCalledWith('2026-03'))
    })

    it('leaves a closed season alone', async () => {
        const tina = await open({season_closed: true})
        expect(within(tina).getByRole('button', {name: 'corrections.kind.opening'})).toBeDisabled()
        expect(screen.getByRole('button', {name: 'corrections.apply'})).toBeDisabled()
    })

    it('warns when the totals do not match', () => {
        vi.mocked(api.getCorrections).mockResolvedValue(REVIEW)
        render(<QueryClientProvider client={new QueryClient()}><CorrectionsReview year={2026} facts={facts(90)}/></QueryClientProvider>)
        expect(screen.getByRole('alert')).toHaveTextContent('corrections.mismatch')
    })
})
