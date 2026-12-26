import {beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import type {EveningSeries} from '@/types.ts'

vi.mock('@/api/client.ts', () => ({
    api: {listEveningSeries: vi.fn(), adoptIntoSeries: vi.fn(), updateEveningSeries: vi.fn()},
}))

import {api} from '@/api/client.ts'
import {SeriesList} from '../SeriesList'

const SERIES: EveningSeries = {
    id: 7, repeat: 'month_nth', start_date: '2027-01-08', until: null, time: '19:30', venue: null, note: null,
    guest_requests_enabled: true, adoptable: [
        {id: 1, scheduled_at: '2026-11-13T19:30', on_rule: true},
        {id: 2, scheduled_at: '2026-12-11T19:30', on_rule: true},
        {id: 3, scheduled_at: '2026-12-19T18:00', on_rule: false},
    ],
}
const onEnd = vi.fn()

function show(list: EveningSeries[]) {
    vi.mocked(api.listEveningSeries).mockResolvedValue(list)
    render(<QueryClientProvider client={new QueryClient()}><SeriesList onEnd={onEnd}/></QueryClientProvider>)
}

beforeEach(() => {
    vi.clearAllMocks()
    onEnd.mockResolvedValue(undefined)
    vi.mocked(api.adoptIntoSeries).mockResolvedValue({adopted_count: 6})
})

describe('SeriesList', () => {
    it('says how long each series goes on', async () => {
        show([SERIES, {...SERIES, id: 8, repeat: 'week2', until: '2027-12-31'}])
        expect(await screen.findByText('Läuft ohne Ende weiter')).toBeInTheDocument()
        expect(screen.getByText('Bis 31.12.2027')).toBeInTheDocument()
    })

    it('takes the chosen dates into the series, fitting ones are preselected', async () => {
        show([SERIES])
        fireEvent.click(await screen.findByText('Jeden 2. Freitag im Monat'))
        fireEvent.click(await screen.findByText('Vorhandene Termine übernehmen? (3)'))
        const boxes = await screen.findAllByRole('checkbox')
        expect(boxes.map(b => (b as HTMLInputElement).checked)).toEqual([true, true, false])
        expect(screen.getAllByText('Liegt nicht im Rhythmus der Serie')).toHaveLength(1)
        fireEvent.click(boxes[0])
        fireEvent.click(boxes[2])
        fireEvent.click(screen.getByText('In die Serie übernehmen'))
        await waitFor(() => expect(api.adoptIntoSeries).toHaveBeenCalledWith(7, [2, 3]))
    })

    it('ends a series only after a confirmation', async () => {
        show([{...SERIES, adoptable: []}])
        fireEvent.click(await screen.findByText('Jeden 2. Freitag im Monat'))
        expect(screen.queryByText(/Vorhandene Termine/)).not.toBeInTheDocument()
        fireEvent.click(await screen.findByText('Serie beenden'))
        expect(onEnd).not.toHaveBeenCalled()
        fireEvent.click(await screen.findByRole('button', {name: 'Serie beenden'}))
        await waitFor(() => expect(onEnd).toHaveBeenCalledWith(7))
    })
})
