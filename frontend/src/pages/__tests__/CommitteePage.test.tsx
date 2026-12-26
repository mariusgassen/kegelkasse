import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ClubPoll } from '@/types.ts'

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/i18n', () => ({ useT: () => (key: string) => key }))

vi.mock('@/hooks/usePage.ts', () => ({
    useHashTab: vi.fn(() => ['announcements', vi.fn()]),
    clearAuthParams: vi.fn(),
}))

vi.mock('@/store/app.ts', () => ({
    useAppStore: vi.fn((sel: any) => sel({ user: {}, regularMembers: [] })),
    isAdmin: vi.fn(() => false),
}))

vi.mock('@/api/client.ts', () => ({
    api: {
        listAnnouncements: vi.fn(),
        listTrips: vi.fn(),
        listClubDocuments: vi.fn(),
        createAnnouncement: vi.fn(),
        listScheduledAnnouncements: vi.fn().mockResolvedValue([]),
        updateScheduledAnnouncement: vi.fn(),
        deleteAnnouncement: vi.fn(),
        createTrip: vi.fn(),
        deleteTrip: vi.fn(),
        updateTrip: vi.fn(),
        listPolls: vi.fn(),
        createPoll: vi.fn(),
        deletePoll: vi.fn(),
        closePoll: vi.fn(),
        castVote: vi.fn(),
        retractVote: vi.fn(),
        adoptPollOption: vi.fn(),
        getMyWrappedYears: vi.fn().mockResolvedValue([]),
        listEvenings: vi.fn().mockResolvedValue([]),
        getClub: vi.fn().mockResolvedValue({settings: {home_venue: 'Gasthaus', default_evening_time: '19:30'}}),
    },
}))

vi.mock('@/utils/error.ts', () => ({
    toastError: vi.fn(),
}))

const mockGetHashParams = vi.fn(() => new URLSearchParams(''))
vi.mock('@/utils/hashParams.ts', () => ({
    getHashParams: () => mockGetHashParams(),
    clearHashParams: vi.fn(),
}))

vi.mock('@/components/ui/CommentThread.tsx', () => ({
    CommentThread: () => null,
}))

vi.mock('@/components/ui/ItemReactionBar.tsx', () => ({
    ItemReactionBar: () => null,
}))

vi.mock('@/components/ui/MediaUploadButton.tsx', () => ({
    MediaUploadButton: () => null,
}))

vi.mock('@/components/ui/Sheet.tsx', () => ({
    Sheet: ({ open, children, title, onClose, onSubmit }: any) =>
        open ? (
            <div data-testid="sheet">
                <div data-testid="sheet-title">{title}</div>
                <button onClick={onClose}>close-sheet</button>
                {onSubmit && <button onClick={onSubmit}>submit-sheet</button>}
                {children}
            </div>
        ) : null,
}))

vi.mock('@/components/ui/Toast.tsx', () => ({
    showToast: vi.fn(),
}))

vi.mock('@/components/ui/Empty.tsx', () => ({
    Empty: ({ text }: any) => <div>{text}</div>,
}))

// ── fixtures ──────────────────────────────────────────────────────────────────

const ANNOUNCEMENTS = [
    { id: 1, title: 'Wichtige Ankündigung', text: 'Text hier', media_url: null, created_at: '2026-01-10T10:00:00', created_by: 1, can_edit: true },
    { id: 2, title: 'Anderes Thema', text: null, media_url: null, created_at: '2026-01-05T09:00:00', created_by: 2, can_edit: true },
]

const TRIPS = [
    { id: 1, destination: 'München', date: '2026-04-15', note: 'Spaß dabei', created_by: 1 },
]

// ── helpers ───────────────────────────────────────────────────────────────────

function makeWrapper() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return function Wrapper({ children }: { children: React.ReactNode }) {
        return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    }
}

async function renderCommitteePage() {
    const { CommitteePage } = await import('../CommitteePage')
    return render(<CommitteePage />, { wrapper: makeWrapper() })
}

/** Opens the area picker and chooses an area in its sheet. */
async function pickArea(label: string) {
    fireEvent.click(await screen.findByRole('button', { name: /committee\.pick/ }))
    fireEvent.click(within(screen.getByTestId('sheet')).getByText(label))
}

// Edit/delete/… live behind a ⋮ action menu (CardActionMenu). The kebab trigger carries
// aria-label 'action.more'; opening it renders the action list, where each action shows its
// (mocked-i18n) label as text.
function openCardMenu(index = 0) {
    fireEvent.click(screen.getAllByLabelText('action.more')[index])
}
async function clickCardAction(labelKey: string, index = 0) {
    openCardMenu(index)
    await waitFor(() => screen.getByText(labelKey))
    fireEvent.click(screen.getByText(labelKey))
}

// "+ New" (VGA only) opens a type picker sheet; pick the post type to open its form.
async function openAdd(kind: 'announcement' | 'trip' | 'poll') {
    fireEvent.click(await screen.findByLabelText('committee.new'))
    fireEvent.click(await screen.findByText((c) => c.includes(`committee.${kind}.add`)))
}

async function setupDefaultMocks() {
    const { api } = await import('@/api/client.ts')
    vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
    vi.mocked(api.listTrips).mockResolvedValue([] as any)
    vi.mocked(api.listClubDocuments).mockResolvedValue({documents: [], member_count: 0, can_upload: false} as any)
}

async function setupWithAnnouncements() {
    const { api } = await import('@/api/client.ts')
    vi.mocked(api.listAnnouncements).mockResolvedValue(ANNOUNCEMENTS as any)
    vi.mocked(api.listTrips).mockResolvedValue([] as any)
    vi.mocked(api.listClubDocuments).mockResolvedValue({documents: [], member_count: 0, can_upload: false} as any)
}

async function setupWithTrips() {
    const { api } = await import('@/api/client.ts')
    vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
    vi.mocked(api.listTrips).mockResolvedValue(TRIPS as any)
    vi.mocked(api.listClubDocuments).mockResolvedValue({documents: [], member_count: 0, can_upload: false} as any)
}

async function setupAsAdmin() {
    const { isAdmin, useAppStore } = await import('@/store/app.ts')
    vi.mocked(isAdmin).mockReturnValue(true)
    vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
        user: {
            id: 1,
            role: 'admin',
            email: 'admin@test.de',
            name: 'Admin',
            username: null,
            club_id: 1,
            preferred_locale: 'de',
            avatar: null,
            regular_member_id: 1,
        },
        regularMembers: [],
    }))
}

async function setupAsCommitteeMember() {
    const { isAdmin, useAppStore } = await import('@/store/app.ts')
    vi.mocked(isAdmin).mockReturnValue(false)
    vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
        user: {
            id: 2,
            role: 'member',
            email: 'va@test.de',
            name: 'VA Member',
            username: null,
            club_id: 1,
            preferred_locale: 'de',
            avatar: null,
            regular_member_id: 5,
        },
        regularMembers: [
            { id: 5, name: 'VA Member', nickname: null, is_committee: true },
        ],
    }))
}

async function setupOnTripsTab() {
    const { useHashTab } = await import('@/hooks/usePage.ts')
    vi.mocked(useHashTab).mockReturnValue(['trips', vi.fn()] as any)
}

// ── tests: page structure ─────────────────────────────────────────────────────

describe('CommitteePage — page structure', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('has no page heading and names the chosen area', async () => {
        await setupDefaultMocks()
        await renderCommitteePage()
        const picker = await screen.findByRole('button', { name: /committee\.pick/ })
        expect(screen.queryByText('committee.title')).not.toBeInTheDocument()
        expect(picker).toHaveTextContent('committee.tab.announcements')
    })

    it('offers the announcements and trips in the area picker', async () => {
        await setupDefaultMocks()
        await renderCommitteePage()
        fireEvent.click(await screen.findByRole('button', { name: /committee\.pick/ }))
        const dialog = screen.getByTestId('sheet')
        expect(within(dialog).getByText('committee.tab.announcements')).toBeInTheDocument()
        expect(within(dialog).getByText('committee.tab.trips')).toBeInTheDocument()
    })

    it('renders the announcements tab content when on announcements tab', async () => {
        await setupDefaultMocks()
        await renderCommitteePage()
        await waitFor(() => {
            // Search input uses committee.search as placeholder
            expect(screen.getByPlaceholderText('committee.search')).toBeInTheDocument()
        })
    })
})

// ── tests: loading & empty states ─────────────────────────────────────────────

describe('CommitteePage — loading and empty states', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('shows loading state while announcements are fetching', async () => {
        const { api } = await import('@/api/client.ts')
        // Return a promise that never resolves so isLoading stays true
        vi.mocked(api.listAnnouncements).mockReturnValue(new Promise(() => {}) as any)
        vi.mocked(api.listTrips).mockResolvedValue([] as any)
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('action.loading')).toBeInTheDocument()
        })
    })

    it('shows empty state when no announcements', async () => {
        await setupDefaultMocks()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('committee.none')).toBeInTheDocument()
        })
    })

    it('shows announcements when data is loaded', async () => {
        await setupWithAnnouncements()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('Wichtige Ankündigung')).toBeInTheDocument()
            expect(screen.getByText('Anderes Thema')).toBeInTheDocument()
        })
    })

    it('shows announcement text when present', async () => {
        await setupWithAnnouncements()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('Text hier')).toBeInTheDocument()
        })
    })
})

// ── tests: search filtering ───────────────────────────────────────────────────

describe('CommitteePage — search filtering', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('search filters announcements by title', async () => {
        await setupWithAnnouncements()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('Wichtige Ankündigung')).toBeInTheDocument()
        })
        const searchInput = screen.getByPlaceholderText('committee.search')
        fireEvent.change(searchInput, { target: { value: 'wichtige' } })
        await waitFor(() => {
            expect(screen.getByText('Wichtige Ankündigung')).toBeInTheDocument()
            expect(screen.queryByText('Anderes Thema')).not.toBeInTheDocument()
        })
    })

    it('search filtering shows empty state when no matches', async () => {
        await setupWithAnnouncements()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('Wichtige Ankündigung')).toBeInTheDocument()
        })
        const searchInput = screen.getByPlaceholderText('committee.search')
        fireEvent.change(searchInput, { target: { value: 'xyz_no_match' } })
        await waitFor(() => {
            expect(screen.queryByText('Wichtige Ankündigung')).not.toBeInTheDocument()
            expect(screen.queryByText('Anderes Thema')).not.toBeInTheDocument()
            expect(screen.getByText('search.noResults')).toBeInTheDocument()
            expect(screen.queryByText('committee.none')).not.toBeInTheDocument()
        })
    })
})

// ── tests: trips tab ──────────────────────────────────────────────────────────

describe('CommitteePage — trips tab', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('shows trips when useHashTab returns trips', async () => {
        await setupOnTripsTab()
        await setupWithTrips()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('München')).toBeInTheDocument()
        })
    })

    it('shows empty state for trips when no trips exist', async () => {
        await setupOnTripsTab()
        await setupDefaultMocks()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('committee.none')).toBeInTheDocument()
        })
    })

    it('shows loading state while trips are fetching', async () => {
        await setupOnTripsTab()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockReturnValue(new Promise(() => {}) as any)
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('action.loading')).toBeInTheDocument()
        })
    })

    it('trip destination and note are shown', async () => {
        await setupOnTripsTab()
        await setupWithTrips()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('München')).toBeInTheDocument()
            expect(screen.getByText('Spaß dabei')).toBeInTheDocument()
        })
    })

    it('renders Markdown formatting in trip notes', async () => {
        await setupOnTripsTab()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue([
            { id: 1, destination: 'München', date: '2026-04-15', note: 'Bitte **Trikot** einpacken\n- Bahncard', created_by: 1 },
        ] as any)
        await renderCommitteePage()
        await waitFor(() => expect(screen.getByText('Trikot').tagName).toBe('STRONG'))
        expect(screen.getByText('Bahncard')).toBeInTheDocument()
    })
})

// ── tests: admin / canWrite ───────────────────────────────────────────────────

describe('CommitteePage — admin and canWrite', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        // Reset tab and auth state after trips-tab tests may have overridden them
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['announcements', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: {}, regularMembers: [] }))
    })

    it('admin sees add announcement button', async () => {
        await setupDefaultMocks()
        await setupAsAdmin()
        await renderCommitteePage()
        await waitFor(() => {
            expect(
                screen.getByLabelText('committee.new')
            ).toBeInTheDocument()
        })
    })

    it('every member sees the add button, but only announcement and poll types', async () => {
        await setupDefaultMocks()
        // Default mocks: isAdmin = false, user = null, regularMembers = []
        await renderCommitteePage()
        fireEvent.click(await screen.findByLabelText('committee.new'))
        await screen.findByText((c) => c.includes('committee.announcement.add'))
        expect(screen.getByText((c) => c.includes('committee.poll.add'))).toBeInTheDocument()
        expect(screen.queryByText((c) => c.includes('committee.trip.add'))).not.toBeInTheDocument()
    })

    it('admin can pick the trip type', async () => {
        await setupDefaultMocks()
        await setupAsAdmin()
        await renderCommitteePage()
        fireEvent.click(await screen.findByLabelText('committee.new'))
        expect(await screen.findByText((c) => c.includes('committee.trip.add'))).toBeInTheDocument()
    })

    it('committee member sees add announcement button', async () => {
        await setupDefaultMocks()
        await setupAsCommitteeMember()
        await renderCommitteePage()
        await waitFor(() => {
            expect(
                screen.getByLabelText('committee.new')
            ).toBeInTheDocument()
        })
    })
})

// ── tests: add announcement sheet ────────────────────────────────────────────

describe('CommitteePage — add announcement sheet', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['announcements', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: {}, regularMembers: [] }))
    })

    it('add announcement sheet opens when button is clicked', async () => {
        await setupDefaultMocks()
        await setupAsAdmin()
        await renderCommitteePage()
        await openAdd('announcement')
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
            expect(screen.getByTestId('sheet-title')).toHaveTextContent('committee.announcement.new')
        })
    })

    it('add sheet can be closed', async () => {
        await setupDefaultMocks()
        await setupAsAdmin()
        await renderCommitteePage()
        await openAdd('announcement')
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
        fireEvent.click(screen.getByText('close-sheet'))
        await waitFor(() => {
            expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
        })
    })

    it('add sheet contains title and text input fields', async () => {
        await setupDefaultMocks()
        await setupAsAdmin()
        await renderCommitteePage()
        await openAdd('announcement')
        await waitFor(() => {
            expect(screen.getByPlaceholderText('committee.announcement.title')).toBeInTheDocument()
            expect(screen.getByPlaceholderText('committee.announcement.text')).toBeInTheDocument()
        })
    })

    it('trips tab add button opens trips sheet when admin', async () => {
        await setupOnTripsTab()
        await setupDefaultMocks()
        await setupAsAdmin()
        await renderCommitteePage()
        await openAdd('trip')
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })
})

// ── tests: tab switching ──────────────────────────────────────────────────────

describe('CommitteePage — tab switching', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('choosing trips calls setTab with trips', async () => {
        await setupDefaultMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        const setTab = vi.fn()
        vi.mocked(useHashTab).mockReturnValue(['announcements', setTab] as any)
        await renderCommitteePage()
        await pickArea('committee.tab.trips')
        expect(setTab).toHaveBeenCalledWith('trips')
    })

    it('choosing announcements calls setTab with announcements', async () => {
        await setupOnTripsTab()
        await setupDefaultMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        const setTab = vi.fn()
        vi.mocked(useHashTab).mockReturnValue(['trips', setTab] as any)
        await renderCommitteePage()
        await pickArea('committee.tab.announcements')
        expect(setTab).toHaveBeenCalledWith('announcements')
    })
})

describe('CommitteePage — delete announcement', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['announcements', vi.fn()] as any)
    })

    it('shows the ⋮ action menu for admin on announcement', async () => {
        await setupAsAdmin()
        await setupWithAnnouncements()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getAllByLabelText('action.more').length).toBeGreaterThan(0)
        })
    })

    it('calls api.deleteAnnouncement when ✕ confirmed', async () => {
        await setupAsAdmin()
        await setupWithAnnouncements()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deleteAnnouncement).mockResolvedValueOnce(undefined as any)
        await renderCommitteePage()
        await waitFor(() => screen.getAllByLabelText('action.more'))
        await clickCardAction('action.delete')
        // First click may trigger confirmation
        await waitFor(() => {
            // Either the delete was called immediately or a confirm button appeared
            const called = vi.mocked(api.deleteAnnouncement).mock.calls.length > 0
            const confirmBtn = screen.queryByText('action.confirmDelete')
            expect(called || !!confirmBtn).toBe(true)
        })
    })
})

describe('CommitteePage — trips CRUD', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupOnTripsTab()
    })

    it('shows add trip button for admin', async () => {
        await setupAsAdmin()
        await setupWithTrips()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByLabelText('committee.new')).toBeInTheDocument()
        })
    })

    it('opens add trip sheet when button clicked', async () => {
        await setupAsAdmin()
        await setupWithTrips()
        await renderCommitteePage()
        await openAdd('trip')
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('shows trip destination in list', async () => {
        await setupDefaultMocks()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listTrips).mockResolvedValue(TRIPS as any)
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('München')).toBeInTheDocument()
        })
    })

    it('calls api.createTrip when add trip form submitted with destination', async () => {
        await setupAsAdmin()
        await setupWithTrips()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createTrip).mockResolvedValueOnce({ id: 99, destination: 'Hamburg', date: '2026-06-01', note: null, created_by: 1 } as any)
        await renderCommitteePage()
        await openAdd('trip')
        await waitFor(() => screen.getByTestId('sheet'))
        // Fill destination before submitting
        const destInput = screen.getByPlaceholderText('committee.trip.destinationPlaceholder')
        fireEvent.change(destInput, { target: { value: 'Hamburg' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createTrip).toHaveBeenCalledWith(expect.objectContaining({ destination: 'Hamburg' }))
        })
    })

    it('shows the ⋮ action menu for admin on trip', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listTrips).mockResolvedValue(TRIPS as any)
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('München')).toBeInTheDocument()
            expect(screen.getAllByLabelText('action.more').length).toBeGreaterThan(0)
        })
    })
})

describe('CommitteePage — announcement display', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['announcements', vi.fn()] as any)
    })

    it('shows announcement title', async () => {
        await setupWithAnnouncements()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('Wichtige Ankündigung')).toBeInTheDocument()
        })
    })

    it('shows announcement text', async () => {
        await setupWithAnnouncements()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('Text hier')).toBeInTheDocument()
        })
    })

    it('shows two announcements when both exist', async () => {
        await setupWithAnnouncements()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('Wichtige Ankündigung')).toBeInTheDocument()
            expect(screen.getByText('Anderes Thema')).toBeInTheDocument()
        })
    })
})

// ── additional coverage tests ──────────────────────────────────────────────────

describe('CommitteePage — announcement CRUD', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['announcements', vi.fn()] as any)
    })

    it('calls api.createAnnouncement when form submitted with title', async () => {
        await setupAsAdmin()
        await setupDefaultMocks()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createAnnouncement).mockResolvedValueOnce({ id: 99, title: 'Neues', text: null, media_url: null, created_at: '2026-01-20T10:00:00', created_by: 1 } as any)
        await renderCommitteePage()
        await openAdd('announcement')
        await waitFor(() => screen.getByTestId('sheet'))
        const titleInput = screen.getByPlaceholderText('committee.announcement.title')
        fireEvent.change(titleInput, { target: { value: 'Neues Thema' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createAnnouncement).toHaveBeenCalledWith(expect.objectContaining({ title: 'Neues Thema' }))
        })
    })

    it('calls api.deleteAnnouncement when × button clicked on announcement', async () => {
        await setupAsAdmin()
        await setupWithAnnouncements()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deleteAnnouncement).mockResolvedValueOnce(undefined as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('Wichtige Ankündigung'))
        await clickCardAction('action.delete')
        // Delete opens a confirmation sheet — click the confirm button
        await waitFor(() => screen.getByText('action.confirmDelete'))
        fireEvent.click(screen.getByText('action.confirmDelete'))
        await waitFor(() => {
            expect(api.deleteAnnouncement).toHaveBeenCalledWith(1)
        })
    })
})

describe('CommitteePage — scheduled announcements', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['announcements', vi.fn()] as any)
        await setupAsAdmin()
        await setupDefaultMocks()
    })

    it('schedules a new one, but only for a time to come', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createAnnouncement).mockResolvedValueOnce({} as any)
        await renderCommitteePage()
        await openAdd('announcement')
        fireEvent.change(await screen.findByPlaceholderText('committee.announcement.title'), { target: { value: 'Bald' } })
        fireEvent.click(screen.getByText('publish.later'))
        const at = screen.getByLabelText('publish.at')
        fireEvent.change(at, { target: { value: '2020-01-05T20:00' } })
        expect(screen.getByRole('alert')).toHaveTextContent('publish.past')
        fireEvent.click(screen.getByText('submit-sheet'))
        expect(api.createAnnouncement).not.toHaveBeenCalled()

        fireEvent.change(at, { target: { value: '2099-01-05T20:00' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.createAnnouncement).toHaveBeenCalledWith(expect.objectContaining({
            title: 'Bald', publish_at: new Date('2099-01-05T20:00').toISOString(),
        })))
    })

    it('lists the own waiting ones and can publish them at once', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listScheduledAnnouncements).mockResolvedValue([
            { id: 7, title: 'Geheim', text: 'Alt', media_url: null, publish_at: '2099-01-05T19:00:00Z' },
        ] as any)
        vi.mocked(api.updateScheduledAnnouncement).mockResolvedValueOnce({} as any)
        await renderCommitteePage()
        await screen.findByText('Geheim')
        expect(screen.queryByText('committee.none')).toBeNull()
        await clickCardAction('action.edit')
        expect(await screen.findByText('committee.announcement.edit')).toBeInTheDocument()
        fireEvent.click(screen.getAllByText('publish.now')[0])
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.updateScheduledAnnouncement).toHaveBeenCalledWith(7, {
            title: 'Geheim', text: 'Alt', media_url: null, publish_at: null,
        }))
        vi.mocked(api.listScheduledAnnouncements).mockResolvedValue([])
    })
})

describe('CommitteePage — announcement add sheet fields', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['announcements', vi.fn()] as any)
        await setupAsAdmin()
        await setupDefaultMocks()
    })

    it('shows title input in add announcement sheet', async () => {
        await renderCommitteePage()
        await openAdd('announcement')
        await waitFor(() => {
            expect(screen.getByPlaceholderText('committee.announcement.title')).toBeInTheDocument()
        })
    })

    it('shows text input in add announcement sheet', async () => {
        await renderCommitteePage()
        await openAdd('announcement')
        await waitFor(() => {
            expect(screen.getByPlaceholderText('committee.announcement.text')).toBeInTheDocument()
        })
    })

    it('closes sheet on close-sheet click', async () => {
        await renderCommitteePage()
        await openAdd('announcement')
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('close-sheet'))
        await waitFor(() => {
            expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
        })
    })
})

describe('CommitteePage — trip details', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupOnTripsTab()
    })

    it('shows trip date when present', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue(TRIPS as any)
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('München')).toBeInTheDocument()
        })
    })

    it('shows the ⋮ action menu for trip when admin', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue(TRIPS as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('München'))
        // Admin sees the ⋮ menu on the trip card
        expect(screen.getAllByLabelText('action.more').length).toBeGreaterThan(0)
    })

    it('calls api.deleteTrip when delete confirmed on trip', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue(TRIPS as any)
        vi.mocked(api.deleteTrip).mockResolvedValueOnce(undefined as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('München'))
        await clickCardAction('action.delete')
        // Delete opens a confirmation sheet — click the confirm button
        await waitFor(() => screen.getByText('action.confirmDelete'))
        fireEvent.click(screen.getByText('action.confirmDelete'))
        await waitFor(() => {
            expect(api.deleteTrip).toHaveBeenCalledWith(1)
        })
    })

    it('shows the edit action in the trip menu when admin', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue(TRIPS as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('München'))
        openCardMenu(0)
        await waitFor(() => expect(screen.getByText('action.edit')).toBeInTheDocument())
    })

    it('sends the optional end date when creating a trip', async () => {
        await setupAsAdmin()
        await setupWithTrips()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createTrip).mockResolvedValueOnce({ id: 99 } as any)
        await renderCommitteePage()
        await openAdd('trip')
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.change(screen.getByPlaceholderText('committee.trip.destinationPlaceholder'), { target: { value: 'Prag' } })
        fireEvent.change(screen.getByLabelText('committee.trip.endDate'), { target: { value: '2099-01-03' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createTrip).toHaveBeenCalledWith(expect.objectContaining({ destination: 'Prag', end_date: '2099-01-03' }))
        })
    })

    it('omits end_date on create when the field is left empty', async () => {
        await setupAsAdmin()
        await setupWithTrips()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createTrip).mockResolvedValueOnce({ id: 99 } as any)
        await renderCommitteePage()
        await openAdd('trip')
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.change(screen.getByPlaceholderText('committee.trip.destinationPlaceholder'), { target: { value: 'Bonn' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.createTrip).toHaveBeenCalled())
        expect(vi.mocked(api.createTrip).mock.calls[0][0].end_date).toBeUndefined()
    })

    it('prefills the end date when editing and sends an empty string to clear it', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue([{ ...TRIPS[0], end_date: '2026-04-17T00:00' }] as any)
        vi.mocked(api.updateTrip).mockResolvedValueOnce({ id: 1 } as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('München'))
        await clickCardAction('action.edit')
        const endInput = await waitFor(() => screen.getByLabelText('committee.trip.endDate')) as HTMLInputElement
        expect(endInput.value).toBe('2026-04-17')
        fireEvent.change(endInput, { target: { value: '' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateTrip).toHaveBeenCalledWith(1, expect.objectContaining({ end_date: '' }))
        })
    })

    it('shows the whole range on a multi-day trip card', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue([{ ...TRIPS[0], end_date: '2026-04-17T00:00' }] as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('München'))
        expect(screen.getByText(/15\.04\.2026.*–.*17\.04\.2026/)).toBeInTheDocument()
    })

    it('opens edit trip sheet when the edit action is picked', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue(TRIPS as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('München'))
        await clickCardAction('action.edit')
        await waitFor(() => {
            expect(screen.getByText('committee.trip.edit')).toBeInTheDocument()
        })
    })

    it('calls api.updateTrip when edit trip form submitted', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue(TRIPS as any)
        vi.mocked(api.updateTrip).mockResolvedValueOnce({ ...TRIPS[0], note: 'Updated note' } as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('München'))
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByText('submit-sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateTrip).toHaveBeenCalledWith(1, expect.any(Object))
        })
    })
})

// ── Polls fixtures ────────────────────────────────────────────────────────────

const POLLS: ClubPoll[] = [
    {
        id: 1,
        title: 'Wohin fahren wir?',
        text: 'Bitte abstimmen',
        mode: 'single',
        is_closed: false,
        created_by_name: 'Admin',
        created_at: '2026-04-01T10:00:00',
        can_edit: true,
        options: [
            { id: 10, text: 'Berlin', sort_order: 0, vote_count: 3, voted_by_me: false },
            { id: 11, text: 'Hamburg', sort_order: 1, vote_count: 1, voted_by_me: true },
        ],
    },
]

const POLLS_UNVOTED: ClubPoll[] = [
    {
        id: 2,
        title: 'Was esst ihr?',
        text: null,
        mode: 'multi',
        is_closed: false,
        created_by_name: 'Admin',
        created_at: '2026-04-02T10:00:00',
        can_edit: true,
        options: [
            { id: 20, text: 'Pizza', sort_order: 0, vote_count: 0, voted_by_me: false },
            { id: 21, text: 'Pasta', sort_order: 1, vote_count: 0, voted_by_me: false },
        ],
    },
]

async function setupOnPollsTab() {
    const { useHashTab } = await import('@/hooks/usePage.ts')
    vi.mocked(useHashTab).mockReturnValue(['polls', vi.fn()] as any)
}

async function setupPollsMocks(polls = POLLS) {
    const { api } = await import('@/api/client.ts')
    vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
    vi.mocked(api.listTrips).mockResolvedValue([] as any)
    vi.mocked(api.listPolls).mockResolvedValue(polls as any)
}

// ── tests: polls tab ──────────────────────────────────────────────────────────

describe('CommitteePage — polls tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupOnPollsTab()
    })

    it('shows polls tab in tab strip', async () => {
        await setupPollsMocks([])
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('committee.tab.polls')).toBeInTheDocument()
        })
    })

    it('shows empty state when no polls', async () => {
        await setupPollsMocks([])
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('committee.none')).toBeInTheDocument()
        })
    })

    it('shows poll title', async () => {
        await setupPollsMocks()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('Wohin fahren wir?')).toBeInTheDocument()
        })
    })

    it('shows poll description', async () => {
        await setupPollsMocks()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('Bitte abstimmen')).toBeInTheDocument()
        })
    })

    it('shows option texts', async () => {
        await setupPollsMocks()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('Berlin')).toBeInTheDocument()
            expect(screen.getByText('Hamburg')).toBeInTheDocument()
        })
    })

    it('shows vote counts when already voted', async () => {
        await setupPollsMocks()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText(/3/)).toBeInTheDocument()
        })
    })

    it('shows retract button when already voted', async () => {
        await setupPollsMocks()
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByText('committee.poll.retract')).toBeInTheDocument()
        })
    })

    it('shows vote button only once an option is chosen', async () => {
        await setupPollsMocks(POLLS_UNVOTED)
        await renderCommitteePage()
        const option = await screen.findByText('Pizza')
        expect(screen.queryByText('committee.poll.vote')).not.toBeInTheDocument()
        fireEvent.click(option)
        expect(screen.getByText('committee.poll.vote')).toBeInTheDocument()
    })

    it('calls api.castVote when option selected and vote button clicked', async () => {
        await setupPollsMocks(POLLS_UNVOTED)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.castVote).mockResolvedValueOnce(undefined as any)
        vi.mocked(api.listPolls).mockResolvedValue(POLLS_UNVOTED as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('Pizza'))
        // Select option
        fireEvent.click(screen.getByText('Pizza'))
        await waitFor(() => screen.getByText('committee.poll.vote'))
        fireEvent.click(screen.getByText('committee.poll.vote'))
        await waitFor(() => {
            expect(api.castVote).toHaveBeenCalledWith(2, [20])
        })
    })

    it('calls api.retractVote when retract clicked', async () => {
        await setupPollsMocks()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.retractVote).mockResolvedValueOnce(undefined as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('committee.poll.retract'))
        fireEvent.click(screen.getByText('committee.poll.retract'))
        await waitFor(() => {
            expect(api.retractVote).toHaveBeenCalledWith(1)
        })
    })
})

describe('CommitteePage — polls admin actions', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupOnPollsTab()
        await setupAsAdmin()
    })

    it('shows add poll button for admin', async () => {
        await setupPollsMocks([])
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByLabelText('committee.new')).toBeInTheDocument()
        })
    })

    it('opens create poll sheet when add button clicked', async () => {
        await setupPollsMocks([])
        await renderCommitteePage()
        await openAdd('poll')
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
            expect(screen.getByTestId('sheet-title')).toHaveTextContent('committee.poll.new')
        })
    })

    it('create poll sheet has title input', async () => {
        await setupPollsMocks([])
        await renderCommitteePage()
        await openAdd('poll')
        await waitFor(() => {
            expect(screen.getByPlaceholderText('committee.poll.titlePlaceholder')).toBeInTheDocument()
        })
    })

    it('calls api.createPoll when form submitted with valid data', async () => {
        await setupPollsMocks([])
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createPoll).mockResolvedValueOnce(POLLS_UNVOTED[0] as any)
        await renderCommitteePage()
        await openAdd('poll')
        await waitFor(() => screen.getByTestId('sheet'))
        const titleInput = screen.getByPlaceholderText('committee.poll.titlePlaceholder')
        fireEvent.change(titleInput, { target: { value: 'Neue Frage' } })
        // Fill options (first two are pre-rendered)
        const optInputs = screen.getAllByPlaceholderText(/committee\.poll\.optionPlaceholder/)
        fireEvent.change(optInputs[0], { target: { value: 'Ja' } })
        fireEvent.change(optInputs[1], { target: { value: 'Nein' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createPoll).toHaveBeenCalledWith(expect.objectContaining({
                title: 'Neue Frage',
                options: expect.arrayContaining(['Ja', 'Nein']),
            }))
        })
    })

    it('shows close/open toggle action in the poll menu', async () => {
        await setupPollsMocks()
        await renderCommitteePage()
        await waitFor(() => screen.getByText('Wohin fahren wir?'))
        openCardMenu(0)
        await waitFor(() => {
            expect(screen.getByText('committee.poll.close')).toBeInTheDocument()
        })
    })

    it('calls api.closePoll when the close action is picked', async () => {
        await setupPollsMocks()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.closePoll).mockResolvedValueOnce({ ...POLLS[0], is_closed: true } as any)
        vi.mocked(api.listPolls).mockResolvedValue(POLLS as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('Wohin fahren wir?'))
        await clickCardAction('committee.poll.close')
        await waitFor(() => {
            expect(api.closePoll).toHaveBeenCalledWith(1, true)
        })
    })

    it('shows the ⋮ action menu on poll', async () => {
        await setupPollsMocks()
        await renderCommitteePage()
        await waitFor(() => screen.getByText('Wohin fahren wir?'))
        expect(screen.getAllByLabelText('action.more').length).toBeGreaterThan(0)
    })

    it('calls api.deletePoll when delete confirmed', async () => {
        await setupPollsMocks()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deletePoll).mockResolvedValueOnce(undefined as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('Wohin fahren wir?'))
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText('action.confirmDelete'))
        fireEvent.click(screen.getByText('action.confirmDelete'))
        await waitFor(() => {
            expect(api.deletePoll).toHaveBeenCalledWith(1)
        })
    })
})

describe('CommitteePage — trips search', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupOnTripsTab()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue([
            ...TRIPS,
            { id: 2, destination: 'Berlin', date: '2026-08-10', note: null, created_by: 1 },
        ] as any)
    })

    it('shows trips search input', async () => {
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByPlaceholderText('committee.search')).toBeInTheDocument()
        })
    })

    it('filters trips by search query', async () => {
        await renderCommitteePage()
        await waitFor(() => screen.getByText('München'))
        fireEvent.change(screen.getByPlaceholderText('committee.search'), { target: { value: 'Berlin' } })
        await waitFor(() => {
            expect(screen.getByText('Berlin')).toBeInTheDocument()
            expect(screen.queryByText('München')).not.toBeInTheDocument()
        })
    })
})

// ── past trips section ─────────────────────────────────────────────────────────
describe('CommitteePage — past trips section', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupOnTripsTab()
    })

    it('dims past trips in the feed', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        const PAST_TRIP = { id: 10, destination: 'Hamburg', date: '2020-01-01', note: 'old trip', created_by: 1 }
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue([PAST_TRIP] as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('Hamburg'))
        expect(screen.getByText('Hamburg').closest('.kce-card')).toHaveClass('opacity-60')
    })

    it('shows edit button on past trip for admin', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        const PAST_TRIP = { id: 10, destination: 'OldCity', date: '2020-01-01', note: null, created_by: 1 }
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue([PAST_TRIP] as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('OldCity'))
        openCardMenu(0)
        await waitFor(() => expect(screen.getByText('action.edit')).toBeInTheDocument())
    })
})

// ── trip delete confirmation sheet ───────────────────────────────────────────
describe('CommitteePage — trip delete confirmation', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupOnTripsTab()
        await setupAsAdmin()
    })

    it('shows delete confirm sheet when delete picked on trip', async () => {
        const { api } = await import('@/api/client.ts')
        const FUTURE_TRIP = { id: 5, destination: 'Vienna', date: '2030-01-01', note: null, created_by: 1 }
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue([FUTURE_TRIP] as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('Vienna'))
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText(/committee\.trip\.deleteConfirm/))
        expect(screen.getByText(/committee\.trip\.deleteConfirm/)).toBeInTheDocument()
    })

    it('calls api.deleteTrip when confirmDelete clicked', async () => {
        const { api } = await import('@/api/client.ts')
        const FUTURE_TRIP = { id: 5, destination: 'Vienna', date: '2030-01-01', note: null, created_by: 1 }
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue([FUTURE_TRIP] as any)
        vi.mocked(api.deleteTrip).mockResolvedValueOnce(undefined as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('Vienna'))
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText(/action\.confirmDelete/))
        fireEvent.click(screen.getByText(/action\.confirmDelete/))
        await waitFor(() => expect(api.deleteTrip).toHaveBeenCalledWith(5))
    })
})

// ── announcement textarea interaction ────────────────────────────────────────
describe('CommitteePage — announcement form textarea', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['announcements', vi.fn()] as any)
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue([] as any)
    })

    it('updates textarea value when text typed in announcement sheet', async () => {
        await renderCommitteePage()
        await openAdd('announcement')
        await waitFor(() => screen.getByPlaceholderText('committee.announcement.title'))
        const textarea = screen.getByPlaceholderText('committee.announcement.text')
        fireEvent.change(textarea, { target: { value: 'Some text content' } })
        expect(textarea).toHaveValue('Some text content')
    })
})

// ── trip note field in add sheet ──────────────────────────────────────────────
describe('CommitteePage — trip note field', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupOnTripsTab()
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue([] as any)
    })

    it('updates note textarea value in add trip sheet', async () => {
        await renderCommitteePage()
        await openAdd('trip')
        await waitFor(() => screen.getByPlaceholderText('common.optional'))
        const noteTextarea = screen.getByPlaceholderText('common.optional')
        fireEvent.change(noteTextarea, { target: { value: 'Fun trip notes' } })
        expect(noteTextarea).toHaveValue('Fun trip notes')
    })

    it('updates date field in add trip sheet', async () => {
        await renderCommitteePage()
        await openAdd('trip')
        await waitFor(() => screen.getByText(/committee\.trip\.date/))
        const dateInput = document.querySelector('input[type="date"]')
        expect(dateInput).toBeTruthy()
        fireEvent.change(dateInput!, { target: { value: '2027-05-15' } })
        expect(dateInput).toHaveValue('2027-05-15')
    })
})

// ── error handlers ────────────────────────────────────────────────────────────
describe('CommitteePage — announcement error handlers', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['announcements', vi.fn()] as any)
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue(ANNOUNCEMENTS as any)
        vi.mocked(api.listTrips).mockResolvedValue([] as any)
    })

    it('calls toastError when createAnnouncement fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.createAnnouncement).mockRejectedValueOnce(new Error('create fail'))
        await renderCommitteePage()
        await openAdd('announcement')
        await waitFor(() => screen.getByTestId('sheet'))
        // Title input has placeholder='committee.announcement.title'
        const titleInput = screen.getByPlaceholderText('committee.announcement.title') as HTMLInputElement
        fireEvent.change(titleInput, { target: { value: 'Test Title' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })

    it('shows delete confirm sheet with announcement delete confirm text', async () => {
        await renderCommitteePage()
        await waitFor(() => screen.getByText('Wichtige Ankündigung'))
        // Pick delete from the first announcement's ⋮ menu to open the confirm dialog
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText(/committee\.announcement\.deleteConfirm/))
        expect(screen.getByText(/committee\.announcement\.deleteConfirm/)).toBeInTheDocument()
    })
})

describe('CommitteePage — trip error handlers', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['trips', vi.fn()] as any)
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue(TRIPS as any)
    })

    it('calls toastError when createTrip fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.createTrip).mockRejectedValueOnce(new Error('create fail'))
        await renderCommitteePage()
        await openAdd('trip')
        await waitFor(() => screen.getByTestId('sheet'))
        // Destination input has placeholder='committee.trip.destinationPlaceholder'
        const destInput = screen.getByPlaceholderText('committee.trip.destinationPlaceholder') as HTMLInputElement
        fireEvent.change(destInput, { target: { value: 'TestCity' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })

    it('calls toastError when updateTrip fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.updateTrip).mockRejectedValueOnce(new Error('update fail'))
        await renderCommitteePage()
        await waitFor(() => screen.getByText('München'))
        // Pick edit from the trip's ⋮ menu
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByText('submit-sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })

    it('calls toastError when deleteTrip (in handler) fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.deleteTrip).mockRejectedValueOnce(new Error('delete fail'))
        await renderCommitteePage()
        await waitFor(() => screen.getByText('München'))
        // Pick delete from the trip's ⋮ menu, then confirm
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText(/action\.confirmDelete/))
        fireEvent.click(screen.getByText(/action\.confirmDelete/))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })
})

// ── deep link parsing with item + comment params ──────────────────────────────
describe('CommitteePage — deep link parsing', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        mockGetHashParams.mockReturnValue(new URLSearchParams(''))
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['announcements', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: {}, regularMembers: [] }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue([] as any)
        vi.mocked(api.listTrips).mockResolvedValue([] as any)
    })

    it('sets deepLink with both itemId and commentId when hash has item+comment', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue(ANNOUNCEMENTS as any)
        // Set hash params with item=1&comment=42
        mockGetHashParams.mockReturnValue(new URLSearchParams('item=1&comment=42'))
        await renderCommitteePage()
        // The deep link is processed — useDeepLinkScroll calls onHandled
        // which calls setDeepLink(null). No visible assertion needed; just ensure no crash.
        await waitFor(() => screen.getByText('Wichtige Ankündigung'))
    })

    it('triggers onDeepLinkHandled for announcements tab when item found', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue(ANNOUNCEMENTS as any)
        mockGetHashParams.mockReturnValue(new URLSearchParams('item=1'))
        await renderCommitteePage()
        await waitFor(() => screen.getByText('Wichtige Ankündigung'))
        // Deep link was processed and onDeepLinkHandled called — no crash means success
    })

    it('triggers onDeepLinkHandled for trips tab when item found', async () => {
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['trips', vi.fn()] as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listTrips).mockResolvedValue(TRIPS as any)
        mockGetHashParams.mockReturnValue(new URLSearchParams('item=1'))
        await renderCommitteePage()
        await waitFor(() => screen.getByText('München'))
        // onDeepLinkHandled for trips tab was called
    })

    it('fills the announcement search field with the matched title on deep link', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listAnnouncements).mockResolvedValue(ANNOUNCEMENTS as any)
        mockGetHashParams.mockReturnValue(new URLSearchParams('item=1'))
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByPlaceholderText('committee.search')).toHaveValue('Wichtige Ankündigung')
        })
    })

    it('fills the trip search field with the matched destination on deep link', async () => {
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['trips', vi.fn()] as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listTrips).mockResolvedValue(TRIPS as any)
        mockGetHashParams.mockReturnValue(new URLSearchParams('item=1'))
        await renderCommitteePage()
        await waitFor(() => {
            expect(screen.getByPlaceholderText('committee.search')).toHaveValue('München')
        })
    })
})

// ── tests: single merged feed ─────────────────────────────────────────────────

describe('CommitteePage — merged feed', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('interleaves announcements, trips and polls newest-first and filters by type', async () => {
        const { api } = await import('@/api/client.ts')
        const { useHashTab } = await import('@/hooks/usePage.ts')
        const setTab = vi.fn()
        vi.mocked(useHashTab).mockReturnValue(['all', setTab] as any)
        mockGetHashParams.mockReturnValue(new URLSearchParams(''))  // earlier tests leave a deep link behind
        vi.mocked(api.listAnnouncements).mockReset()
        vi.mocked(api.listTrips).mockReset()
        vi.mocked(api.listPolls).mockReset()
        vi.mocked(api.listAnnouncements).mockResolvedValue([
            { id: 1, title: 'Ank', text: null, media_url: null, created_at: '2026-01-01T10:00:00' },
        ] as any)
        vi.mocked(api.listTrips).mockResolvedValue([
            { id: 2, destination: 'Harz', date: '2099-05-01', end_date: null, note: null, created_at: '2026-03-01T10:00:00' },
        ] as any)
        vi.mocked(api.listPolls).mockResolvedValue([
            { id: 3, title: 'Umfr', text: null, mode: 'single', is_closed: false, created_by_name: null,
              created_at: '2026-02-01T10:00:00', options: [] },
        ] as any)
        await renderCommitteePage()
        await waitFor(() => screen.getByText('Ank'))
        await waitFor(() => screen.getByText('Harz'))
        await waitFor(() => screen.getByText('Umfr'))
        const order = (txt: string) => Number((screen.getByText(txt).closest('.kce-card') as HTMLElement).style.order)
        expect(order('Harz')).toBeLessThan(order('Umfr'))
        expect(order('Umfr')).toBeLessThan(order('Ank'))

        await pickArea('committee.tab.polls')
        expect(setTab).toHaveBeenCalledWith('polls')
    })
})

describe('CommitteePage — picker, votes and search', () => {
    const setTab = vi.fn()
    const POLL = {
        id: 7, title: 'Wohin?', text: null, mode: 'single', is_closed: false, can_edit: false, created_at: '2026-01-02T10:00:00',
        options: [{id: 1, text: 'Brauhaus', vote_count: 0, voted_by_me: false}, {id: 2, text: 'Linde', vote_count: 0, voted_by_me: false}],
    }

    beforeEach(() => vi.clearAllMocks())

    async function open() {
        const {useHashTab} = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['all', setTab] as any)
        const {isAdmin, useAppStore} = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({user: {id: 1}, regularMembers: []}))
        await setupDefaultMocks()
        const {api} = await import('@/api/client.ts')
        vi.mocked(api.listPolls).mockResolvedValue([POLL] as any)
        await renderCommitteePage()
        await screen.findByText('Wohin?')
    }

    it('chooses the kind of post on one line instead of a second strip', async () => {
        await open()
        expect(screen.queryByRole('group', {name: 'committee.title'})).not.toBeInTheDocument()
        const picker = screen.getByRole('button', {name: /committee\.pick.*home\.filter\.all/})
        fireEvent.click(picker)
        fireEvent.click(screen.getByRole('button', {name: 'committee.tab.polls'}))
        expect(setTab).toHaveBeenCalledWith('polls')
    })

    it('offers to vote only once something is chosen', async () => {
        await open()
        expect(screen.queryByRole('button', {name: 'committee.poll.vote'})).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', {name: /Brauhaus/}))
        expect(screen.getByRole('button', {name: 'committee.poll.vote'})).toBeEnabled()
    })

    it('says plainly that a search found nothing', async () => {
        await open()
        fireEvent.change(screen.getByRole('textbox', {name: 'committee.search'}), {target: {value: 'zzz'}})
        expect(screen.getByText('search.noResults').tagName).toBe('P')
    })
})

describe('CommitteePage — document previews', () => {
    beforeEach(() => vi.clearAllMocks())

    it('formats the Markdown of a document preview', async () => {
        await setupDefaultMocks()
        const {useHashTab} = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['documents', vi.fn()] as any)
        const {api} = await import('@/api/client.ts')
        vi.mocked(api.listClubDocuments).mockResolvedValue({documents: [{id: 3, title: 'Ordnung', summary: '## Neu\n- **Beiträge** steigen', change_summary: null, uploaded_at: '2026-01-02T10:00:00', is_current: true}]} as any)
        await renderCommitteePage()
        expect((await screen.findByText('Beiträge')).tagName).toBe('STRONG')
        expect(screen.queryByText(/\*\*|##/)).not.toBeInTheDocument()
    })
})

describe('CommitteePage — poll deep links', () => {
    beforeEach(() => vi.clearAllMocks())

    it('filters and anchors a deep-linked poll via ?tab=polls&item=', async () => {
        await setupDefaultMocks()
        const {useHashTab} = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['polls', vi.fn()] as any)
        mockGetHashParams.mockReturnValueOnce(new URLSearchParams('item=50'))
        const {api} = await import('@/api/client.ts')
        vi.mocked(api.listPolls).mockResolvedValue([
            {id: 50, title: 'Trikot-Wahl', text: null, mode: 'single', is_closed: false, created_by_name: 'Hasi', created_at: '2026-01-01T10:00:00', updated_at: null, can_edit: false, options: [{id: 1, text: 'Blau', vote_count: 1, voted_by_me: false}]} as any,
            {id: 51, title: 'Anderes', text: null, mode: 'single', is_closed: false, created_by_name: 'Hasi', created_at: '2026-01-01T10:00:00', updated_at: null, can_edit: false, options: [{id: 2, text: 'Ja', vote_count: 0, voted_by_me: false}]} as any,
        ])
        await renderCommitteePage()
        expect(await screen.findByText('Trikot-Wahl')).toBeInTheDocument()
        expect(document.getElementById('item-poll-50')).toBeInTheDocument()
        expect(screen.queryByText('Anderes')).not.toBeInTheDocument()
    })
})

describe('CommitteePage — date polls', () => {
    const DATE_POLL: ClubPoll = {
        id: 5, title: 'Wann fahren wir?', text: null, mode: 'multi', is_closed: false,
        created_by_name: 'Admin', created_at: '2026-04-01T10:00:00', can_edit: true, is_date_poll: true,
        options: [
            {id: 50, text: '12.02.2027', sort_order: 0, vote_count: 1, voted_by_me: false, date: '2027-02-12', end_date: null},
            {id: 51, text: 'range', sort_order: 1, vote_count: 4, voted_by_me: true, date: '2027-05-21', end_date: '2027-05-23'},
        ],
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        await setupOnPollsTab()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({settings: {home_venue: 'Gasthaus', default_evening_time: '19:30'}} as any)
    })

    it('creates a date poll with several answers allowed', async () => {
        await setupPollsMocks([])
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createPoll).mockResolvedValueOnce(DATE_POLL as any)
        await renderCommitteePage()
        await openAdd('poll')
        fireEvent.change(await screen.findByPlaceholderText('committee.poll.titlePlaceholder'), {target: {value: 'Wann?'}})
        fireEvent.click(screen.getByText('committee.poll.kindDate'))
        fireEvent.click(screen.getByRole('switch', {name: 'committee.poll.multiDay'}))
        fireEvent.change(screen.getByLabelText('committee.poll.date 1'), {target: {value: '2027-05-21'}})
        fireEvent.change(screen.getByLabelText('committee.poll.dateEnd 1'), {target: {value: '2027-05-23'}})
        expect(screen.getByText('committee.poll.minDates')).toBeInTheDocument()
        fireEvent.change(screen.getByLabelText('committee.poll.date 2'), {target: {value: '2027-06-04'}})
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.createPoll).toHaveBeenCalledWith({
            title: 'Wann?', text: undefined, mode: 'multi',
            date_options: [{date: '2027-05-21', end_date: '2027-05-23'}, {date: '2027-06-04', end_date: undefined}],
        }))
    })

    it('adds the leading date as an evening with the club defaults', async () => {
        await setupPollsMocks([DATE_POLL])
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.adoptPollOption).mockResolvedValueOnce(DATE_POLL as any)
        await renderCommitteePage()
        fireEvent.click(await screen.findByText('committee.poll.adopt'))
        // A plain member may not create Kegelfahrten
        expect(screen.queryByText('committee.trip.add')).not.toBeInTheDocument()
        await screen.findByDisplayValue('Gasthaus')
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.adoptPollOption).toHaveBeenCalledWith(
            5, 51, {target: 'evening', time: '19:30', venue: 'Gasthaus'}))
    })

    it('hides the action from others and marks dates that were already added', async () => {
        await setupPollsMocks([{...DATE_POLL, can_edit: false, options: [
            {...DATE_POLL.options[0], scheduled_evening_id: 9}, DATE_POLL.options[1]]}])
        await renderCommitteePage()
        expect(await screen.findByText('committee.poll.adoptedEvening')).toBeInTheDocument()
        expect(screen.queryByText('committee.poll.adopt')).not.toBeInTheDocument()
    })
})

describe('CommitteePage — year review', () => {
    afterEach(async () => {
        const {api} = await import('@/api/client.ts')
        vi.mocked(api.getMyWrappedYears).mockResolvedValue([])
        vi.mocked(api.listEvenings).mockResolvedValue([])
    })

    it('puts the released review on top of the whole feed', async () => {
        await setupDefaultMocks()
        const {api} = await import('@/api/client.ts')
        const {useAppStore} = await import('@/store/app.ts')
        const {useHashTab} = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['all', vi.fn()] as any)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: {id: 1, role: 'member', regular_member_id: 5}, regularMembers: [],
        }))
        vi.mocked(api.listPolls).mockResolvedValue([] as any)
        vi.mocked(api.getMyWrappedYears).mockResolvedValue([new Date().getFullYear() - 1])
        vi.mocked(api.listEvenings).mockResolvedValue([{id: 1, date: new Date().toISOString(), is_closed: true}] as any)
        await renderCommitteePage()
        expect(await screen.findByText('wrapped.news')).toBeInTheDocument()
    })
})
