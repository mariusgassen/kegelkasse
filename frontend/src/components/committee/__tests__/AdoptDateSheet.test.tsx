import {beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import type {ClubPoll} from '@/types.ts'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
vi.mock('@/api/client.ts', () => ({api: {adoptPollOption: vi.fn(), getClub: vi.fn()}}))

import {api} from '@/api/client.ts'
import {AdoptDateSheet, adoptableOptions} from '../AdoptDateSheet'

const option = (id: number, votes: number, date: string, end_date: string | null = null) =>
    ({id, text: date, sort_order: id, vote_count: votes, voted_by_me: false, date, end_date})
const poll: ClubPoll = {
    id: 1, title: 'Fahrt', text: null, mode: 'multi', is_closed: false, created_by_name: null, created_at: null,
    options: [option(1, 2, '2027-02-12'), option(2, 5, '2027-05-21', '2027-05-23'), option(3, 2, '2027-03-12')],
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.getClub).mockResolvedValue({settings: {}} as never)
    vi.mocked(api.adoptPollOption).mockResolvedValue(poll)
})

describe('adoptableOptions', () => {
    it('sorts by votes, then date, and leaves out used dates', () => {
        expect(adoptableOptions(poll).map(o => o.id)).toEqual([2, 1, 3])
        const used = {...poll, options: poll.options.map(o => o.id === 2 ? {...o, trip_id: 7} : o)}
        expect(adoptableOptions(used).map(o => o.id)).toEqual([1, 3])
    })
})

describe('AdoptDateSheet', () => {
    it('suggests a Kegelfahrt for a multi-day winner and needs a destination', async () => {
        const onClose = vi.fn()
        render(<QueryClientProvider client={new QueryClient()}>
            <AdoptDateSheet poll={poll} canCreateTrip onClose={onClose}/>
        </QueryClientProvider>)
        const save = screen.getByRole('button', {name: 'committee.poll.adoptConfirm'})
        expect(save).toBeDisabled()
        fireEvent.change(screen.getByLabelText('committee.trip.destination'), {target: {value: ' Willingen '}})
        fireEvent.click(save)
        await waitFor(() => expect(api.adoptPollOption).toHaveBeenCalledWith(1, 2, {target: 'trip', destination: 'Willingen'}))
        await waitFor(() => expect(onClose).toHaveBeenCalled())
    })
})
