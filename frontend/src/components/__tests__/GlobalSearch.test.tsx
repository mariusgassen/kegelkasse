import {useSearchStore} from '@/store/search.ts'
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {render, screen, fireEvent, waitFor, act} from '@testing-library/react'
import React from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

let mockLocale: 'de' | 'en' = 'de'

vi.mock('@/i18n', () => ({
    useT: () => (key: string) => key,
    useI18n: () => ({locale: mockLocale, setLocale: vi.fn()}),
}))

vi.mock('@/components/ui/Sheet.tsx', () => ({
    Sheet: ({open, children, title}: any) =>
        open ? (
            <div data-testid="sheet">
                <div data-testid="sheet-title">{title}</div>
                {children}
            </div>
        ) : null,
}))

const regularMembers = [
    {id: 1, name: 'Hans Müller', nickname: 'Hasi'},
    {id: 2, name: 'Peter Schmidt', nickname: null},
]

const mockUser: { current: any } = {current: {id: 1, role: 'member'}}
const mockActiveEveningId: { current: number | null } = {current: null}

vi.mock('@/store/app.ts', () => ({
    useAppStore: (sel?: any) => {
        const state = {regularMembers, user: mockUser.current, activeEveningId: mockActiveEveningId.current}
        return sel ? sel(state) : state
    },
}))

const mockApi = {
    listScheduledEvenings: vi.fn().mockResolvedValue([{id: 40, scheduled_at: '2099-06-20T20:00:00', venue: 'Krone Saal', note: null, evening_id: null}]),
    listEvenings: vi.fn().mockResolvedValue([{id: 10, date: '2026-03-15', venue: 'Kegelbahn Nord'}]),
    listAnnouncements: vi.fn().mockResolvedValue([{id: 20, title: 'Sommerfest', text: null}]),
    listPolls: vi.fn().mockResolvedValue([{id: 50, title: 'Trikot-Wahl', text: null, created_by_name: 'Hasi', options: [{text: 'Blau'}]}]),
    listClubDocuments: vi.fn().mockResolvedValue({documents: [{id: 5, title: 'Satzung', version: '2.0', document_type: 'satzung', is_current: true}], member_count: 3, can_upload: false}),
    listStickers: vi.fn().mockResolvedValue([{id: 77, place_name: 'Lissabon', caption: 'Am Tejo', created_by_name: 'Pudel'}]),
    listTrips: vi.fn().mockResolvedValue([{id: 30, destination: 'Rhein-Fahrt', date: '2026-06-01', note: null}]),
    getAllPayments: vi.fn().mockResolvedValue([
        {id: 100, member_name: 'Hans Müller', amount: 20, note: 'Eintrittsbeitrag', date: '2026-03-01', created_at: null},
    ]),
    getExpenses: vi.fn().mockResolvedValue([
        {id: 200, description: 'Kegelbahn Miete', amount: 80, date: '2026-03-05', created_at: null},
    ]),
    listInventory: vi.fn().mockResolvedValue({can_edit: false, items: [{id: 60, name: 'Vereinsnadeln', icon: '📌', stock: 12, target: 30, missing: 18, note: null}]}),
    listRoadmap: vi.fn().mockResolvedValue([{id: 70, number: 12, title: 'Königs-Tippspiel', description: null, status: 'idea', category: 'feature', tags: [], author_name: 'Hasi', target_version: null}]),
}

vi.mock('@/api/client.ts', () => ({
    api: mockApi,
}))

const mockNavigate = vi.fn((..._args: unknown[]) => Promise.resolve())
vi.mock('@/router', () => ({
    router: {navigate: (...args: unknown[]) => mockNavigate(...args)},
}))

async function renderSearch(open = true) {
    const {GlobalSearch} = await import('../GlobalSearch')
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
    const onClose = vi.fn()
    let result!: ReturnType<typeof render>
    await act(async () => {
        result = render(
            <QueryClientProvider client={qc}>
                <GlobalSearch open={open} onClose={onClose}/>
            </QueryClientProvider>
        )
    })
    return {...result, onClose}
}

describe('GlobalSearch', () => {
    beforeEach(() => {
        useSearchStore.getState().reset()
        vi.clearAllMocks()
        mockLocale = 'de'
        mockUser.current = {id: 1, role: 'member'}
        mockActiveEveningId.current = null
    })

    it('renders nothing when closed', async () => {
        await renderSearch(false)
        expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
    })

    it('links to the documentation', async () => {
        await renderSearch()
        expect(screen.getByTestId('search-docs-link').getAttribute('href')).toMatch(/\/docs\/index\.html$/)
    })

    it('shows no results/groups before typing a query', async () => {
        await renderSearch(true)
        expect(screen.queryByText('search.noResults')).not.toBeInTheDocument()
        expect(screen.queryByText('search.members')).not.toBeInTheDocument()
    })

    it('autofocuses the input synchronously on open (no timer needed) so mobile keyboards actually pop up', async () => {
        await renderSearch(true)
        expect(document.activeElement).toBe(screen.getByPlaceholderText('search.placeholder'))
    })

    it('filters members as the user types and groups them under search.members', async () => {
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'hasi'}})
        expect(screen.getByText(/search\.members/)).toBeInTheDocument()
        expect(screen.getAllByText('Hasi').length).toBeGreaterThan(0)
    })

    it('shows a Konten (accounts) group for the same matching member', async () => {
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'hasi'}})
        expect(screen.getByText(/search\.accounts/)).toBeInTheDocument()
    })

    it('finds evenings once the query resolves', async () => {
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'nord'}})
        await waitFor(() => expect(screen.getByText(/search\.evenings/)).toBeInTheDocument())
        expect(screen.getByText('Kegelbahn Nord')).toBeInTheDocument()
    })

    it('finds announcements and trips once resolved', async () => {
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'fahrt'}})
        await waitFor(() => expect(screen.getByText(/search\.trips/)).toBeInTheDocument())
        expect(screen.getByText('Rhein-Fahrt')).toBeInTheDocument()
    })

    it('finds bookings (payments and expenses) once resolved, grouped under search.bookings', async () => {
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'miete'}})
        await waitFor(() => expect(screen.getByText(/search\.bookings/)).toBeInTheDocument())
        expect(screen.getByText('Kegelbahn Miete')).toBeInTheDocument()
    })

    it('prefixes each result group with an icon', async () => {
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'hasi'}})
        expect(screen.getByText((_, el) => el?.textContent === '🧑 search.members')).toBeInTheDocument()
        expect(screen.getByText((_, el) => el?.textContent === '👤 search.accounts')).toBeInTheDocument()
    })

    it('matches the written-out month name in the currently active locale', async () => {
        mockLocale = 'en'
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'march'}})
        await waitFor(() => expect(screen.getByText(/search\.evenings/)).toBeInTheDocument())
        expect(screen.getByText('Kegelbahn Nord')).toBeInTheDocument()
    })

    it('selecting a booking result navigates to the treasury bookings deep link', async () => {
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'miete'}})
        await waitFor(() => screen.getByText('Kegelbahn Miete'))
        fireEvent.click(screen.getByText('Kegelbahn Miete'))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/treasury', search: {tab: 'bookings', q: 'Kegelbahn Miete'}})
    })

    it('shows search.noResults for a query with no matches anywhere', async () => {
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'zzzznomatch'}})
        await waitFor(() => expect(screen.getByText('search.noResults')).toBeInTheDocument())
    })

    it('selecting a member result navigates to the members deep link and closes', async () => {
        const {onClose} = await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'hasi'}})
        // Same name appears once under "Mitglieder" and once under "Konten" — pick the first (member).
        fireEvent.click(screen.getAllByText('Hasi')[0])
        expect(mockNavigate).toHaveBeenCalledWith({to: '/members', search: {memberName: 'Hasi'}})
        expect(onClose).toHaveBeenCalled()
    })

    it('selecting an account result navigates to the treasury accounts deep link', async () => {
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'hasi'}})
        fireEvent.click(screen.getAllByText('Hasi')[1])
        expect(mockNavigate).toHaveBeenCalledWith({to: '/treasury', search: {tab: 'accounts', member: 1}})
    })

    it('selecting an evening result navigates to the schedule deep link', async () => {
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'nord'}})
        await waitFor(() => screen.getByText('Kegelbahn Nord'))
        fireEvent.click(screen.getByText('Kegelbahn Nord'))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/schedule', search: {evening: 10}})
    })

    it('finds stickers once resolved and selecting navigates to the stickers feed deep link', async () => {
        const {onClose} = await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'lissa'}})
        await waitFor(() => expect(screen.getByText(/search\.stickers/)).toBeInTheDocument())
        expect(screen.getByText('Lissabon')).toBeInTheDocument()
        fireEvent.click(screen.getByText('Lissabon'))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/stickers', search: {tab: 'feed', item: 77}})
        expect(onClose).toHaveBeenCalled()
    })

    it('renders Markdown cleanly in search result subtitles', async () => {
        mockApi.listStickers.mockResolvedValueOnce([{
            id: 78, place_name: 'Porto', caption: 'Am **Hafen**\n- Super', created_by_name: 'Pudel',
        }])
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'porto'}})
        await waitFor(() => expect(screen.getByText('Porto')).toBeInTheDocument())
        expect(screen.getByText('Hafen').tagName).toBe('STRONG')
        expect(screen.getByTestId('inline-markdown').textContent).toBe('Am Hafen • Super · Pudel')
    })

    it('finds club documents and selecting opens the document deep link', async () => {
        const {onClose} = await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'satzung'}})
        await waitFor(() => expect(screen.getByText(/search\.documents/)).toBeInTheDocument())
        fireEvent.click(screen.getByText('Satzung'))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/documents', search: {item: 5}})
        expect(onClose).toHaveBeenCalled()
    })

    it('keeps the query when reopened so a result can be revisited', async () => {
        const {rerender} = await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'hasi'}})
        expect(screen.getAllByText('Hasi').length).toBeGreaterThan(0)

        const {GlobalSearch} = await import('../GlobalSearch')
        const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
        await act(async () => {
            rerender(
                <QueryClientProvider client={qc}>
                    <GlobalSearch open={false} onClose={vi.fn()}/>
                </QueryClientProvider>
            )
        })
        await act(async () => {
            rerender(
                <QueryClientProvider client={qc}>
                    <GlobalSearch open={true} onClose={vi.fn()}/>
                </QueryClientProvider>
            )
        })
        expect((screen.getByPlaceholderText('search.placeholder') as HTMLInputElement).value).toBe('hasi')
    })

    it('finds roadmap items and navigates to the roadmap deep link', async () => {
        const {onClose} = await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'tippspiel'}})
        await waitFor(() => expect(screen.getByText(/search\.roadmap/)).toBeInTheDocument())
        fireEvent.click(screen.getByText('#12 Königs-Tippspiel'))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/roadmap', search: {item: 70}})
        expect(onClose).toHaveBeenCalled()
    })

    it('finds upcoming scheduled evenings, polls, and inventory items', async () => {
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'krone'}})
        await waitFor(() => expect(screen.getByText(/search\.schedules/)).toBeInTheDocument())
        fireEvent.click(screen.getByText('Krone Saal'))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/schedule', search: {event: 40}})

        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'trikot'}})
        await waitFor(() => expect(screen.getByText(/search\.polls/)).toBeInTheDocument())
        fireEvent.click(screen.getByText('Trikot-Wahl'))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/committee', search: {tab: 'polls', item: 50}})

        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'vereinsnadeln'}})
        await waitFor(() => expect(screen.getByText(/search\.inventory/)).toBeInTheDocument())
        fireEvent.click(screen.getByText('📌 Vereinsnadeln'))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/zeugwart', search: {item: 60}})
    })

    it('finds navigation points and settings and navigates directly', async () => {
        const {onClose} = await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'roadmap'}})
        expect(screen.getByText(/search\.navigation/)).toBeInTheDocument()
        fireEvent.click(screen.getByText('Roadmap'))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/roadmap', search: {}})
        expect(onClose).toHaveBeenCalled()

        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'passkey'}})
        expect(screen.getByText(/search\.settings/)).toBeInTheDocument()
        fireEvent.click(screen.getByText('Passkeys (FaceID / TouchID)'))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/profile', search: {tab: 'account', anchor: 'profile-passkeys'}})
    })

    it('gates admin settings by user role', async () => {
        mockUser.current = {id: 1, role: 'member'}
        const {rerender} = await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'strafenarten'}})
        expect(screen.queryByText('Verwaltung → Strafenarten')).not.toBeInTheDocument()

        mockUser.current = {id: 1, role: 'admin'}
        const {GlobalSearch} = await import('../GlobalSearch')
        const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
        await act(async () => {
            rerender(<QueryClientProvider client={qc}><GlobalSearch open={true} onClose={vi.fn()}/></QueryClientProvider>)
        })
        expect(screen.getByText('Verwaltung → Strafenarten')).toBeInTheDocument()
    })

    it('finds getting started and active-evening capture shortcuts', async () => {
        await renderSearch(true)
        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'erste schritte'}})
        fireEvent.click(screen.getByText('Erste Schritte'))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/profile', search: {tab: 'app', sheet: 'getting-started'}})

        fireEvent.change(screen.getByPlaceholderText('search.placeholder'), {target: {value: 'einsprechen'}})
        expect(screen.queryByText('Strafen einsprechen')).not.toBeInTheDocument()

        mockActiveEveningId.current = 9
        const {rerender} = await renderSearch(true)
        const {GlobalSearch} = await import('../GlobalSearch')
        const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
        await act(async () => {
            rerender(<QueryClientProvider client={qc}><GlobalSearch open={true} onClose={vi.fn()}/></QueryClientProvider>)
        })
        fireEvent.click(screen.getByText('Strafen einsprechen'))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/evening', search: {tab: 'penalties', capture: 'voice'}})
    })
})
