import {beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import type {ClubTrip} from '@/types.ts'
import {LinkEveningSheet, TripEvening} from '../TripEvening'

const mocks = vi.hoisted(() => ({
    state: {
        user: {regular_member_id: 2}, activeEveningId: null as number | null, setActiveEveningId: vi.fn(),
        regularMembers: [
            {id: 1, name: 'Anna', nickname: null, is_active: true, is_guest: false},
            {id: 2, name: 'Zoe', nickname: null, is_active: true, is_guest: false},
            {id: 3, name: 'Gast', nickname: null, is_active: true, is_guest: true},
        ],
    },
    navigate: vi.fn(async () => {}),
    toastError: vi.fn(),
    api: {listTripRsvps: vi.fn(), startTripEvening: vi.fn(), applyClubTeamsToEvening: vi.fn(), listEvenings: vi.fn(), linkTripEvening: vi.fn()},
}))
vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
vi.mock('@/router', () => ({router: {navigate: mocks.navigate}}))
vi.mock('@/store/app.ts', () => ({useAppStore: (sel: (s: unknown) => unknown) => sel(mocks.state)}))
vi.mock('@/api/client.ts', () => ({api: mocks.api}))
vi.mock('@/utils/error.ts', () => ({toastError: mocks.toastError, handleAlreadyActive: async () => false}))
vi.mock('@/components/ui/Toast.tsx', () => ({showToast: vi.fn()}))
vi.mock('@/lib/datetime.ts', () => ({todayDateInput: () => '2030-08-11'}))
vi.mock('@/components/ui/Sheet.tsx', () => ({
    Sheet: ({children, onSubmit}: {children: React.ReactNode; onSubmit: () => void}) =>
        <form data-testid="sheet" onSubmit={e => { e.preventDefault(); onSubmit() }}>{children}</form>,
}))

const trip = (over: Partial<ClubTrip> = {}): ClubTrip => ({
    id: 7, date: '2030-08-10T00:00', end_date: '2030-08-12T00:00', destination: 'Prag', note: null,
    created_by_name: null, created_at: null, evening: null, ...over,
})
const show = (over: Partial<ClubTrip> = {}) => render(
    <QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
        <TripEvening trip={trip(over)}/>
    </QueryClientProvider>)

describe('TripEvening', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.state.activeEveningId = null
        mocks.api.listTripRsvps.mockResolvedValue([
            {regular_member_id: 1, name: 'Anna', nickname: null, status: 'attending'},
            {regular_member_id: 2, name: 'Zoe', nickname: null, status: null},
        ])
        mocks.api.startTripEvening.mockResolvedValue({id: 42})
        mocks.api.applyClubTeamsToEvening.mockResolvedValue({})
    })

    it('starts with whoever said yes, plus who is picked by hand', async () => {
        show()
        fireEvent.click(screen.getByText('schedule.start'))
        expect(await screen.findByRole('button', {name: 'Anna'})).toHaveAttribute('aria-pressed', 'true')
        expect(screen.queryByText('Gast')).not.toBeInTheDocument()
        const zoe = screen.getByRole('button', {name: 'Zoe'})
        expect(zoe).toHaveAttribute('aria-pressed', 'false')
        fireEvent.click(zoe)
        fireEvent.submit(screen.getByTestId('sheet'))
        await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith({to: '/evening'}))
        expect(mocks.api.startTripEvening).toHaveBeenCalledWith(7, {member_ids: [1, 2]})
        expect(mocks.state.setActiveEveningId).toHaveBeenCalledWith(42)
    })

    it('can be started offline, picking everyone by hand', async () => {
        mocks.api.listTripRsvps.mockRejectedValue(new Error('offline'))
        mocks.api.startTripEvening.mockResolvedValue({id: -5})
        show()
        fireEvent.click(screen.getByText('schedule.start'))
        fireEvent.click(await screen.findByRole('button', {name: 'Zoe'}))
        fireEvent.submit(screen.getByTestId('sheet'))
        await waitFor(() => expect(mocks.state.setActiveEveningId).toHaveBeenCalledWith(-5))
        expect(mocks.api.applyClubTeamsToEvening).not.toHaveBeenCalled()
    })

    it('reports a failed start and stays', async () => {
        mocks.api.startTripEvening.mockRejectedValue(new Error('no'))
        show()
        fireEvent.click(screen.getByText('schedule.start'))
        await screen.findByRole('button', {name: 'Anna'})
        fireEvent.submit(screen.getByTestId('sheet'))
        await waitFor(() => expect(mocks.toastError).toHaveBeenCalled())
        expect(mocks.navigate).not.toHaveBeenCalled()
    })

    it.each([['before departure', '2030-08-12T00:00', null], ['after the last day', '2030-08-08T00:00', '2030-08-10T00:00']])(
        'offers nothing %s', (_, date, end_date) => {
            const {container} = show({date, end_date})
            expect(container).toBeEmptyDOMElement()
        })

    it('says why it cannot start while another evening is open', () => {
        mocks.state.activeEveningId = 9
        show()
        expect(screen.getByText('evening.alreadyActive')).toBeInTheDocument()
        expect(screen.queryByText('schedule.start')).not.toBeInTheDocument()
    })

    it('leads to the running evening', () => {
        show({evening: {id: 42, is_closed: false}})
        fireEvent.click(screen.getByText('home.openEvening'))
        expect(mocks.state.setActiveEveningId).toHaveBeenCalledWith(42)
        expect(mocks.navigate).toHaveBeenCalledWith({to: '/evening'})
    })

    it('leads to the finished evening in the history', () => {
        show({evening: {id: 42, is_closed: true}})
        fireEvent.click(screen.getByText('committee.trip.evening.view'))
        expect(mocks.navigate).toHaveBeenCalledWith({to: '/schedule', search: {evening: 42}})
    })
})

describe('LinkEveningSheet', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.api.listEvenings.mockResolvedValue([
            {id: 1, date: '2030-01-01T20:00', venue: 'Bahn', trip_id: null},
            {id: 2, date: '2030-08-11T20:00', venue: null, trip_id: null},
            {id: 3, date: '2030-08-10T20:00', venue: 'Wien', trip_id: 99},
        ])
        mocks.api.linkTripEvening.mockResolvedValue({evening_id: 2, absence_penalties_removed: 0})
    })
    const open = (over: Partial<ClubTrip> = {}) => {
        const onClose = vi.fn()
        render(<QueryClientProvider client={new QueryClient()}><LinkEveningSheet trip={trip(over)} onClose={onClose}/></QueryClientProvider>)
        return onClose
    }

    it('suggests the evening held during the trip and leaves out those of other trips', async () => {
        const onClose = open()
        const select = await screen.findByLabelText('committee.trip.evening.which')
        expect(select).toHaveValue('2')
        expect(screen.queryByText(/Wien/)).not.toBeInTheDocument()
        fireEvent.submit(screen.getByTestId('sheet'))
        await waitFor(() => expect(onClose).toHaveBeenCalled())
        expect(mocks.api.linkTripEvening).toHaveBeenCalledWith(7, 2)
    })

    it('takes the link away again', async () => {
        open({evening: {id: 2, is_closed: true}})
        fireEvent.change(await screen.findByLabelText('committee.trip.evening.which'), {target: {value: ''}})
        fireEvent.submit(screen.getByTestId('sheet'))
        await waitFor(() => expect(mocks.api.linkTripEvening).toHaveBeenCalledWith(7, null))
    })
})
