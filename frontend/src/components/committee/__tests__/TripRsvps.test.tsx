import {beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import type {ClubTrip} from '@/types.ts'
import {TripRsvps} from '../TripRsvps'

const mocks = vi.hoisted(() => ({
    user: {regular_member_id: 2 as number | null},
    showToast: vi.fn(),
    toastError: vi.fn(),
    api: {listTripRsvps: vi.fn(), setTripRsvp: vi.fn(), setTripRsvpForMember: vi.fn()},
}))

const COUNT_KEYS = ['attending', 'absent', 'open'].map(k => `committee.trip.rsvp.${k}`)
vi.mock('@/i18n', () => ({useT: () => (key: string) => COUNT_KEYS.includes(key) ? `{n} ${key}` : key}))
vi.mock('@/store/app.ts', () => ({useAppStore: (sel: (s: unknown) => unknown) => sel({user: mocks.user})}))
vi.mock('@/api/client.ts', () => ({api: mocks.api}))
vi.mock('@/utils/error.ts', () => ({toastError: mocks.toastError}))
vi.mock('@/components/ui/Toast.tsx', () => ({showToast: mocks.showToast}))

const trip = (over: Partial<ClubTrip> = {}): ClubTrip => ({
    id: 7, date: '2030-08-10T00:00', end_date: null, destination: 'Prag', note: null,
    created_by_name: null, created_at: null,
    attending_count: 1, absent_count: 1, open_count: 2, my_rsvp: null, rsvp_open: true, ...over,
})

function renderTrip(over: Partial<ClubTrip> = {}, canManage = false) {
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
    const invalidate = vi.spyOn(qc, 'invalidateQueries')
    render(<QueryClientProvider client={qc}><TripRsvps trip={trip(over)} canManage={canManage}/></QueryClientProvider>)
    return invalidate
}

const expand = () => fireEvent.click(within(screen.getByTestId('trip-rsvps')).getAllByRole('button')[0])

describe('TripRsvps', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.user.regular_member_id = 2
        mocks.api.listTripRsvps.mockResolvedValue([
            {regular_member_id: 1, name: 'Anna', nickname: 'Ännchen', status: 'attending'},
            {regular_member_id: 4, name: 'Clara', nickname: null, status: null},
            {regular_member_id: 2, name: 'Zoe', nickname: null, status: null},
            {regular_member_id: 3, name: 'Bernd', nickname: null, status: 'absent'},
        ])
        mocks.api.setTripRsvp.mockResolvedValue({status: 'attending'})
        mocks.api.setTripRsvpForMember.mockResolvedValue({status: 'absent'})
    })

    it('counts open answers apart from the people coming along', () => {
        renderTrip()
        expect(screen.getByText('1 committee.trip.rsvp.attending')).toBeInTheDocument()
        expect(screen.getByText('1 committee.trip.rsvp.absent')).toBeInTheDocument()
        expect(screen.getByText('2 committee.trip.rsvp.open')).toBeInTheDocument()
    })

    it('lists the names per state, own entry first', async () => {
        renderTrip()
        expand()
        const open = await screen.findByRole('region', {name: 'committee.trip.rsvp.group.open'})
        expect(within(open).getAllByRole('listitem').map(li => li.textContent)).toEqual(['Zoecommon.me', 'Clara'])
        expect(within(screen.getByRole('region', {name: 'committee.trip.rsvp.group.attending'})).getByText('Ännchen')).toBeInTheDocument()
        expect(within(screen.getByRole('region', {name: 'committee.trip.rsvp.group.absent'})).getByText('Bernd')).toBeInTheDocument()
        expect(screen.queryByLabelText('action.more')).not.toBeInTheDocument()
    })

    it('sends my answer and refreshes everything that shows it', async () => {
        const invalidate = renderTrip()
        expect(screen.getByText('home.rsvp.prompt')).toBeInTheDocument()
        fireEvent.click(screen.getByText('home.rsvp.yes'))
        await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(3))
        expect(mocks.api.setTripRsvp).toHaveBeenCalledWith(7, 'attending')
        expect(invalidate.mock.calls.map(c => c[0]?.queryKey)).toEqual([['committee-trips'], ['trips'], ['trip-rsvps']])
        expect(mocks.showToast).not.toHaveBeenCalled()
    })

    it('does not take an answer back when it is tapped again, but lets it change', async () => {
        renderTrip({my_rsvp: 'attending'})
        fireEvent.click(screen.getByText('home.rsvp.yes'))
        expect(mocks.api.setTripRsvp).not.toHaveBeenCalled()
        fireEvent.click(screen.getByText('home.rsvp.no'))
        await waitFor(() => expect(mocks.api.setTripRsvp).toHaveBeenCalledWith(7, 'absent'))
    })

    it('says so when the answer was only queued offline', async () => {
        mocks.api.setTripRsvp.mockResolvedValue(null)
        renderTrip()
        fireEvent.click(screen.getByText('home.rsvp.no'))
        await waitFor(() => expect(mocks.showToast).toHaveBeenCalledWith('sync.queued'))
    })

    it('reports a rejected answer', async () => {
        mocks.api.setTripRsvp.mockRejectedValue(new Error('over'))
        renderTrip()
        fireEvent.click(screen.getByText('home.rsvp.no'))
        await waitFor(() => expect(mocks.toastError).toHaveBeenCalled())
    })

    it('lets the committee answer for others', async () => {
        renderTrip({}, true)
        expand()
        const coming = await screen.findByRole('region', {name: 'committee.trip.rsvp.group.attending'})
        fireEvent.click(within(coming).getByLabelText('action.more'))
        fireEvent.click(await screen.findByText('committee.trip.rsvp.setAbsent'))
        await waitFor(() => expect(mocks.api.setTripRsvpForMember).toHaveBeenCalledWith(7, 1, 'absent'))
    })

    it('is read-only once the trip is over', async () => {
        renderTrip({rsvp_open: false}, true)
        expect(screen.queryByText('home.rsvp.yes')).not.toBeInTheDocument()
        expand()
        expect(await screen.findByText('Ännchen')).toBeInTheDocument()
        expect(screen.queryByLabelText('action.more')).not.toBeInTheDocument()
    })

    it('stays away from past trips nobody answered', () => {
        renderTrip({rsvp_open: false, attending_count: 0, absent_count: 0, open_count: 4})
        expect(screen.queryByTestId('trip-rsvps')).not.toBeInTheDocument()
    })

    it('offers no switch without a roster entry', () => {
        mocks.user.regular_member_id = null
        renderTrip()
        expect(screen.queryByText('home.rsvp.yes')).not.toBeInTheDocument()
        expect(screen.getByTestId('trip-rsvps')).toBeInTheDocument()
    })
})
