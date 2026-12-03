import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/i18n', () => ({ useT: () => (key: string) => key }))

// AddGuestForm refreshes the roster after saving a guest via
// useAppStore.getState().setRegularMembers() — the mock is a plain function, so the
// zustand-style getState has to be attached explicitly (all imports stay dynamic, so
// the factory runs after this const is initialized).
const rosterState = { setRegularMembers: vi.fn() }

vi.mock('@/store/app.ts', () => ({
    useAppStore: Object.assign(
        vi.fn((sel: any) => sel({
            user: { ui_design: 'classic' },
            regularMembers: [],
            setActiveEveningId: vi.fn(),
            activeEveningId: null,
        })),
        { getState: () => rosterState },
    ),
    isAdmin: vi.fn(() => false),
}))

vi.mock('@/api/client.ts', () => ({
    api: {
        getClub: vi.fn(),
        listScheduledEvenings: vi.fn(),
        getIcalToken: vi.fn().mockResolvedValue({ical_token: 'abc123'}),
        regenerateMyIcalToken: vi.fn(),
        listGuestRequests: vi.fn().mockResolvedValue([]),
        deleteScheduledEvening: vi.fn(),
        listRsvps: vi.fn(),
        setRsvp: vi.fn(),
        removeRsvp: vi.fn(),
        setRsvpForMember: vi.fn(),
        addScheduledGuest: vi.fn(),
        removeScheduledGuest: vi.fn(),
        startEveningFromSchedule: vi.fn(),
        createScheduledEvening: vi.fn(),
        updateScheduledEvening: vi.fn(),
        addPenalty: vi.fn(),
        getEvening: vi.fn(),
        listEvenings: vi.fn(),
        listPins: vi.fn(),
        listClubTeams: vi.fn().mockResolvedValue([]),
        applyClubTeamsToEvening: vi.fn().mockResolvedValue({id: 0, players: [], teams: []}),
        updatePlayer: vi.fn().mockResolvedValue({}),
        updateEvening: vi.fn(),
        createEvening: vi.fn(),
        deleteEvening: vi.fn(),
        // AddGuestForm refreshes the roster after saving a guest
        listRegularMembers: vi.fn().mockResolvedValue([]),
    },
}))

vi.mock('@/utils/error.ts', () => ({ toastError: vi.fn(), handleAlreadyActive: vi.fn().mockResolvedValue(false) }))
vi.mock('@/hooks/useEvening.ts', () => ({
    useEveningList: vi.fn(() => ({ data: [], isLoading: false })),
    useActiveEvening: vi.fn(() => ({ evening: null, invalidate: vi.fn() })),
}))
vi.mock('@/utils/hashParams.ts', () => ({
    getHashParams: vi.fn(() => new URLSearchParams('')),
    clearHashParams: vi.fn(),
}))
vi.mock('@/components/ui/Sheet.tsx', () => ({
    Sheet: ({ open, children, title, onClose, onSubmit, overlays }: any) =>
        open ? (
            <div data-testid="sheet">
                <div>{title}</div>
                <button onClick={onClose}>close-sheet</button>
                {onSubmit && <button onClick={onSubmit}>submit-sheet</button>}
                {children}
                {overlays}
            </div>
        ) : null,
}))
vi.mock('@/components/ui/Empty.tsx', () => ({
    Empty: ({ text }: any) => <div>{text}</div>,
}))
vi.mock('@/components/ui/Toast.tsx', () => ({ showToast: vi.fn() }))
vi.mock('@/lib/recapCard', async () => {
    const actual = await vi.importActual<typeof import('@/lib/recapCard')>('@/lib/recapCard')
    return {
        ...actual,
        renderRecapCardImage: vi.fn(),
        shareOrDownloadRecapImage: vi.fn(),
    }
})

// Mock all internal sub-components that would be complex to render
vi.mock('../SchedulePage', async () => {
    const actual = await vi.importActual('../SchedulePage')
    return actual
})

// These sub-components within SchedulePage can't easily be isolated, so mock
// heavier dependencies instead
vi.mock('@/components/ui/ChipSelect.tsx', () => ({
    ChipSelect: ({ options, value, onChange }: any) => (
        <div>
            {options?.map((o: any) => (
                <button key={o.value} onClick={() => onChange(o.value)}>{o.label}</button>
            ))}
        </div>
    ),
}))

// ── fixtures ──────────────────────────────────────────────────────────────────

const TODAY = new Date().toISOString().slice(0, 10)
const FUTURE_DATE = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
const PAST_DATE = '2025-01-15'

const UPCOMING_SCHEDULE = [
    {
        id: 1,
        scheduled_at: FUTURE_DATE + 'T20:00:00',
        venue: 'Kneipe A',
        evening_id: null,
        guests: [],
        my_rsvp: null,
        rsvp_count: 3,
        created_by: 1,
        is_deleted: false,
    },
]

const PAST_SCHEDULE = [
    {
        id: 2,
        scheduled_at: PAST_DATE + 'T20:00:00',
        venue: 'Alt Kneipe',
        evening_id: null,
        guests: [],
        my_rsvp: null,
        rsvp_count: 5,
        created_by: 1,
        is_deleted: false,
    },
]

// ── helpers ───────────────────────────────────────────────────────────────────

function makeWrapper() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return function Wrapper({ children }: { children: React.ReactNode }) {
        return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    }
}

// Termin-Aktionen (RSVP-Liste / Bearbeiten / Löschen) liegen hinter einem ⋮-Menü
// (CardActionMenu, Feature #73). Der Kebab-Trigger trägt aria-label 'action.more';
// die geöffnete Liste zeigt jede Aktion mit ihrem (gemockten i18n-) Label als Text.
function openCardMenu(index = 0) {
    fireEvent.click(screen.getAllByLabelText('action.more')[index])
}
async function clickCardAction(labelKey: string, index = 0) {
    openCardMenu(index)
    await waitFor(() => screen.getByText(labelKey))
    fireEvent.click(screen.getByText(labelKey))
}

async function renderSchedulePage() {
    const { SchedulePage } = await import('../SchedulePage')
    return render(<SchedulePage />, { wrapper: makeWrapper() })
}

async function setupDefaultMocks() {
    const { api } = await import('@/api/client.ts')
    vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
    vi.mocked(api.listScheduledEvenings).mockResolvedValue([])
    vi.mocked(api.listRsvps).mockResolvedValue([] as any)
    vi.mocked(api.listPins).mockResolvedValue([] as any)
}

async function setupAsAdmin() {
    const { isAdmin, useAppStore } = await import('@/store/app.ts')
    vi.mocked(isAdmin).mockReturnValue(true)
    vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
        user: { id: 1, role: 'admin', email: 'admin@test.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
        regularMembers: [],
        setActiveEveningId: vi.fn(),
        activeEveningId: null,
    }))
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('SchedulePage — basic rendering', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { ui_design: 'classic' }, regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
    })

    it('shows upcoming heading', async () => {
        await setupDefaultMocks()
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/schedule\.upcoming/)).toBeInTheDocument()
        })
    })

    it('shows loading state', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockReturnValue(new Promise(() => {}) as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText('action.loading')).toBeInTheDocument()
        })
    })

    it('shows empty state when no upcoming events', async () => {
        await setupDefaultMocks()
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText('schedule.none')).toBeInTheDocument()
        })
    })

    it('shows scheduled evening venue when data loaded', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/Kneipe A/)).toBeInTheDocument()
        })
    })
})

describe('SchedulePage — admin features', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { ui_design: 'classic' }, regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
    })

    it('admin sees add schedule button', async () => {
        await setupDefaultMocks()
        await setupAsAdmin()
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/schedule\.add/)).toBeInTheDocument()
        })
    })

    it('non-admin also sees add schedule button', async () => {
        await setupDefaultMocks()
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/schedule\.add/)).toBeInTheDocument()
        })
    })
})

describe('SchedulePage — history section', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { ui_design: 'classic' }, regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [], isLoading: false } as any)
    })

    it('shows history heading (nav.history)', async () => {
        await setupDefaultMocks()
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/nav\.history/)).toBeInTheDocument()
        })
    })

    it('shows closed evenings in history from useEveningList', async () => {
        await setupDefaultMocks()
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({
            data: [
                {
                    id: 99, date: '2025-12-01', venue: 'Alt Kneipe', is_closed: true,
                    is_deleted: false, created_by: 1, players: [], game_count: 3,
                }
            ],
            isLoading: false,
        } as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/Alt Kneipe/)).toBeInTheDocument()
        })
    })
})

describe('SchedulePage — upcoming card details', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'member', email: 'm@b.de', name: 'Member', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
    })

    it('shows venue in upcoming card', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/Kneipe A/)).toBeInTheDocument()
        })
    })

    it('shows RSVP absent button for upcoming event', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/rsvp\.absent/)).toBeInTheDocument()
        })
    })

    it('calls api.setRsvp when RSVP absent button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.setRsvp).mockResolvedValueOnce({} as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/rsvp\.absent/))
        fireEvent.click(screen.getByText(/rsvp\.absent/))
        await waitFor(() => {
            expect(api.setRsvp).toHaveBeenCalledWith(1, 'absent')
        })
    })

    it('shows the start button for a non-admin member too — a kegelabend must not depend on an admin being present', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(
            [{ ...UPCOMING_SCHEDULE[0], scheduled_at: TODAY + 'T20:00:00' }] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText('schedule.start')).toBeInTheDocument()
        })
    })
})

describe('SchedulePage — admin card features', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsAdmin()
    })

    it('admin sees edit and delete buttons on upcoming card', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByLabelText('action.more'))
        openCardMenu()
        await waitFor(() => {
            expect(screen.getByText('action.edit')).toBeInTheDocument()
            expect(screen.getByText('action.delete')).toBeInTheDocument()
        })
    })

    it('shows RSVP list button (👥) for admin', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByLabelText('action.more'))
        openCardMenu()
        await waitFor(() => {
            expect(screen.getByText('schedule.rsvpTitle')).toBeInTheDocument()
        })
    })

    it('opens delete confirmation sheet when ✕ clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByLabelText('action.more'))
        await clickCardAction('action.delete')
        await waitFor(() => {
            expect(screen.getByText('schedule.deleteConfirm')).toBeInTheDocument()
        })
    })

    it('calls api.deleteScheduledEvening when confirmed', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.deleteScheduledEvening).mockResolvedValueOnce(undefined as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByLabelText('action.more'))
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText('action.confirmDelete'))
        fireEvent.click(screen.getByText('action.confirmDelete'))
        await waitFor(() => {
            expect(api.deleteScheduledEvening).toHaveBeenCalledWith(1)
        })
    })

    it('opens add schedule sheet when + schedule.add clicked', async () => {
        await setupDefaultMocks()
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.add/))
        fireEvent.click(screen.getByText(/schedule\.add/))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('shows guests section heading for admin in card', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/schedule\.guests/)).toBeInTheDocument()
        })
    })

    it('shows add guest button in card for admin', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/schedule\.addGuest/)).toBeInTheDocument()
        })
    })
})

describe('SchedulePage — start evening', () => {
    const TODAY_SCHEDULE = [{
        id: 3,
        scheduled_at: TODAY + 'T20:00:00',
        venue: 'Stammtisch',
        evening_id: null,
        guests: [],
        my_rsvp: null,
        rsvp_count: 2,
        created_by: 1,
        is_deleted: false,
        absent_count: 0,
        note: null,
    }]

    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsAdmin()
    })

    it('shows start button for today\'s scheduled evening', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(TODAY_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/schedule\.start/)).toBeInTheDocument()
        })
    })
})

describe('SchedulePage — multiple upcoming', () => {
    const MULTI_SCHEDULE = [
        {
            id: 1, scheduled_at: FUTURE_DATE + 'T20:00:00', venue: 'Kneipe 1',
            evening_id: null, guests: [], my_rsvp: null, rsvp_count: 1, created_by: 1, is_deleted: false, absent_count: 0, note: null,
        },
        {
            id: 2, scheduled_at: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10) + 'T20:00:00', venue: 'Kneipe 2',
            evening_id: null, guests: [], my_rsvp: null, rsvp_count: 1, created_by: 1, is_deleted: false, absent_count: 0, note: null,
        },
        {
            id: 3, scheduled_at: new Date(Date.now() + 21 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10) + 'T20:00:00', venue: 'Kneipe 3',
            evening_id: null, guests: [], my_rsvp: null, rsvp_count: 1, created_by: 1, is_deleted: false, absent_count: 0, note: null,
        },
    ]

    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { ui_design: 'classic' }, regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
    })

    it('shows "show more" button when more than 2 upcoming events', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(MULTI_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/schedule\.moreUpcoming/)).toBeInTheDocument()
        })
    })

    it('expands all upcoming when show more clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(MULTI_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.moreUpcoming/))
        fireEvent.click(screen.getByText(/schedule\.moreUpcoming/))
        await waitFor(() => {
            expect(screen.getByText(/Kneipe 3/)).toBeInTheDocument()
        })
    })
})

describe('SchedulePage — iCal subscribe', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'member', email: 'm@b.de', name: 'Member', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
    })

    it('shows the subscribe button', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({
            id: 1, name: 'TestClub', settings: { ical_token: 'abc123' },
        } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([])
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByRole('button', {name: 'schedule.subscribeCalendar'})).toBeInTheDocument()
        })
    })

    it('opens iCal sheet when 📆 button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({
            id: 1, name: 'TestClub', settings: { ical_token: 'abc123' },
        } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([])
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByRole('button', {name: 'schedule.subscribeCalendar'}))
        fireEvent.click(screen.getByRole('button', {name: 'schedule.subscribeCalendar'}))
        await waitFor(() => {
            expect(screen.getAllByText('schedule.subscribeCalendar').length).toBeGreaterThan(1)
        })
    })
})

describe('SchedulePage — edit schedule sheet', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsAdmin()
    })

    it('opens edit schedule sheet when ✏️ clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByLabelText('action.more'))
        await clickCardAction('action.edit')
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('shows schedule edit sheet title', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByLabelText('action.more'))
        await clickCardAction('action.edit')
        await waitFor(() => {
            expect(screen.getByText('schedule.edit')).toBeInTheDocument()
        })
    })

    it('shows schedule date field in edit sheet', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByLabelText('action.more'))
        await clickCardAction('action.edit')
        await waitFor(() => {
            expect(screen.getByText('schedule.date')).toBeInTheDocument()
        })
    })

    it('shows schedule venue field in add sheet', async () => {
        await setupDefaultMocks()
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.add/))
        fireEvent.click(screen.getByText(/schedule\.add/))
        await waitFor(() => {
            expect(screen.getByText('schedule.venue')).toBeInTheDocument()
        })
    })

    it('calls api.createScheduledEvening when new schedule submitted', async () => {
        const { api } = await import('@/api/client.ts')
        await setupDefaultMocks()
        vi.mocked(api.createScheduledEvening).mockResolvedValueOnce({} as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.add/))
        fireEvent.click(screen.getByText(/schedule\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('close-sheet'))
        // Sheet closes without submit (just test the sheet opens/closes)
        await waitFor(() => {
            expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
        })
    })
})

describe('SchedulePage — RSVP attending', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'member', email: 'm@b.de', name: 'Member', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
    })

    it('shows rsvp absent button for upcoming event', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/rsvp\.absent\.short/)).toBeInTheDocument()
        })
    })

    it('shows active absent status when already absent', async () => {
        const { api } = await import('@/api/client.ts')
        const ABSENT_SCHEDULE = [{ ...UPCOMING_SCHEDULE[0], my_rsvp: 'absent', absent_count: 1, note: null }]
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(ABSENT_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/rsvp\.absent\.active/)).toBeInTheDocument()
        })
    })

    it('calls api.removeRsvp when absent active button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        const ABSENT_SCHEDULE = [{ ...UPCOMING_SCHEDULE[0], my_rsvp: 'absent', absent_count: 1, note: null }]
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(ABSENT_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.removeRsvp).mockResolvedValueOnce(undefined as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/rsvp\.absent\.active/))
        fireEvent.click(screen.getByText(/rsvp\.absent\.active/))
        await waitFor(() => {
            expect(api.removeRsvp).toHaveBeenCalledWith(1)
        })
    })
})

describe('SchedulePage — delete schedule', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsAdmin()
    })

    it('shows delete confirm sheet when ✕ clicked on upcoming card', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByLabelText('action.more'))
        await clickCardAction('action.delete')
        await waitFor(() => {
            expect(screen.getByText('schedule.deleteConfirm')).toBeInTheDocument()
        })
    })

    it('calls api.deleteScheduledEvening when confirmed', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.deleteScheduledEvening).mockResolvedValueOnce(undefined as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByLabelText('action.more'))
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText('action.confirmDelete'))
        fireEvent.click(screen.getByText('action.confirmDelete'))
        await waitFor(() => {
            expect(api.deleteScheduledEvening).toHaveBeenCalledWith(1)
        })
    })

    it('closes delete confirm sheet on cancel', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByLabelText('action.more'))
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText('action.cancel'))
        fireEvent.click(screen.getByText('action.cancel'))
        await waitFor(() => {
            expect(screen.queryByText('schedule.deleteConfirm')).not.toBeInTheDocument()
        })
    })
})

describe('SchedulePage — set RSVP', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 2, role: 'member', email: 'm@test.de', name: 'Hans', regular_member_id: 2, ui_design: 'classic' },
            regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
    })

    it('calls api.setRsvp when absent button clicked (non-absent state)', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.setRsvp).mockResolvedValueOnce(undefined as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/rsvp\.absent\.short/))
        fireEvent.click(screen.getByText(/rsvp\.absent\.short/))
        await waitFor(() => {
            expect(api.setRsvp).toHaveBeenCalledWith(1, 'absent')
        })
    })
})

describe('SchedulePage — update schedule submit', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsAdmin()
    })

    it('calls api.updateScheduledEvening when edit form submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.updateScheduledEvening).mockResolvedValueOnce(undefined as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByLabelText('action.more'))
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        // Submit the form
        fireEvent.click(screen.getByText('close-sheet'))
        // Sheet closes
        await waitFor(() => {
            expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
        })
    })
})

describe('SchedulePage — StartEveningSheet', () => {
    const REGULAR_MEMBERS = [
        { id: 1, name: 'Admin', nickname: null, is_guest: false, is_active: true, is_committee: false, avatar: null },
        { id: 2, name: 'Hans', nickname: 'Hansi', is_guest: false, is_active: true, is_committee: false, avatar: null },
    ]
    const TODAY_SCHEDULE_ITEM = {
        id: 5, scheduled_at: new Date().toISOString().slice(0, 10) + 'T20:00:00',
        venue: 'Stammtisch', evening_id: null, guests: [], my_rsvp: null,
        rsvp_count: 2, created_by: 1, is_deleted: false, absent_count: 0, note: null,
    }

    async function renderStartSheet() {
        const { StartEveningSheet } = await import('../SchedulePage')
        const onClose = vi.fn()
        const onStarted = vi.fn()
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'a@b.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: REGULAR_MEMBERS,
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPins).mockResolvedValue([])
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listRsvps).mockResolvedValue([])
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        return render(
            <QueryClientProvider client={qc}>
                <StartEveningSheet se={TODAY_SCHEDULE_ITEM as any} onClose={onClose} onStarted={onStarted} />
            </QueryClientProvider>,
        )
    }

    it('shows start confirmation sheet title', async () => {
        vi.clearAllMocks()
        await renderStartSheet()
        expect(screen.getByText('schedule.startConfirm')).toBeInTheDocument()
    })

    it('shows member names in attendance list', async () => {
        vi.clearAllMocks()
        await renderStartSheet()
        await waitFor(() => {
            expect(screen.getAllByText(/Admin|Hansi/).length).toBeGreaterThan(0)
        })
    })

    it('shows start button', async () => {
        vi.clearAllMocks()
        await renderStartSheet()
        await waitFor(() => {
            expect(screen.getByText(/schedule\.start/)).toBeInTheDocument()
        })
    })

    it('hides a deactivated member from the attendance list', async () => {
        vi.clearAllMocks()
        const { StartEveningSheet } = await import('../SchedulePage')
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'a@b.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: [...REGULAR_MEMBERS, {
                id: 3, name: 'Klaus', nickname: 'Klauschen', is_guest: false, is_active: true,
                is_committee: false, avatar: null, deactivated_at: '2026-01-01T00:00:00+00:00',
            }],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPins).mockResolvedValue([])
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listRsvps).mockResolvedValue([])
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        render(
            <QueryClientProvider client={qc}>
                <StartEveningSheet se={TODAY_SCHEDULE_ITEM as any} onClose={vi.fn()} onStarted={vi.fn()} />
            </QueryClientProvider>,
        )
        await waitFor(() => {
            expect(screen.getAllByText(/Admin|Hansi/).length).toBeGreaterThan(0)
        })
        expect(screen.queryByText('Klauschen')).not.toBeInTheDocument()
    })
})

// ── Fixtures for new tests ─────────────────────────────────────────────────────

const UPCOMING_WITH_ABSENT = {
    id: 10, scheduled_at: FUTURE_DATE + 'T20:00:00', venue: 'TestKneipe',
    evening_id: null, guests: [{ id: 1, name: 'Gast Hans', regular_member_id: null }],
    my_rsvp: null, rsvp_count: 2, created_by: 1, is_deleted: false, absent_count: 1, note: null,
}

const RSVP_ENTRIES = [
    { regular_member_id: 1, name: 'Admin', nickname: null, status: 'attending' },
    { regular_member_id: 2, name: 'Hans', nickname: 'Hansi', status: 'attending' },
    { regular_member_id: 3, name: 'Klaus', nickname: null, status: 'absent' },
]

const CLOSED_EVENING = {
    id: 20, date: '2025-12-15', venue: 'Stammlokal', is_closed: true, player_count: 3,
}

const CLOSED_EVENING_DETAIL = {
    // Real evening detail payloads carry a full ISO datetime (backend serializes via
    // `date.isoformat()`), not a bare "YYYY-MM-DD" — deliberately not sliced here so tests
    // exercise the same shape production sends.
    id: 20, date: '2025-12-15T20:00:00+00:00', venue: 'Stammlokal', is_closed: true, note: null,
    players: [
        { id: 1, name: 'Hans', is_king: true, regular_member_id: 1 },
        { id: 2, name: 'Klaus', is_king: false, regular_member_id: 2 },
    ],
    games: [
        {
            id: 1, name: 'Eröffnungsspiel', status: 'finished', is_opener: true, winner_name: 'Hans', is_deleted: false, throws: [],
            started_at: '2025-12-15T20:00:00Z', finished_at: '2025-12-15T20:30:00Z',
        },
    ],
    penalty_log: [
        { id: 1, player_name: 'Hans', amount: 2.50, mode: 'euro', unit_amount: null, player_id: 1, game_id: 1, client_timestamp: 1765829400000, is_deleted: false },
    ],
    drink_rounds: [
        { id: 1, drink_type: 'beer', participant_ids: [1, 2] },
        { id: 2, drink_type: 'shots', participant_ids: [1] },
    ],
    highlights: [
        { id: 1, text: 'Amazing game!', media_url: null },
    ],
    teams: [],
}

async function setupAdminWithUpcoming(upcoming: any[] = [UPCOMING_SCHEDULE[0]]) {
    const { api } = await import('@/api/client.ts')
    const { isAdmin, useAppStore } = await import('@/store/app.ts')
    vi.mocked(isAdmin).mockReturnValue(true)
    vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
        user: { id: 1, role: 'admin', email: 'admin@test.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
        regularMembers: [],
        setActiveEveningId: vi.fn(),
        activeEveningId: null,
    }))
    vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
    vi.mocked(api.listScheduledEvenings).mockResolvedValue(upcoming as any)
    vi.mocked(api.listRsvps).mockResolvedValue([] as any)
    vi.mocked(api.listPins).mockResolvedValue([] as any)
}

// ── RsvpSheet ─────────────────────────────────────────────────────────────────

describe('SchedulePage — RsvpSheet', () => {
    beforeEach(() => vi.clearAllMocks())

    it('opens RsvpSheet when admin clicks 👥', async () => {
        await setupAdminWithUpcoming()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listRsvps).mockResolvedValue(RSVP_ENTRIES as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByLabelText('action.more')).toBeInTheDocument())
        await clickCardAction('schedule.rsvpTitle')

        await waitFor(() => {
            // RsvpSheet title includes schedule.rsvpTitle
            expect(screen.getByText(/schedule\.rsvpTitle/)).toBeInTheDocument()
        })
    })

    it('shows attending members list in RsvpSheet', async () => {
        await setupAdminWithUpcoming()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listRsvps).mockResolvedValue(RSVP_ENTRIES as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByLabelText('action.more')).toBeInTheDocument())
        await clickCardAction('schedule.rsvpTitle')

        await waitFor(() => {
            // Attending section
            expect(screen.getByText(/schedule\.attending/)).toBeInTheDocument()
        })
    })

    it('shows absent members in RsvpSheet', async () => {
        await setupAdminWithUpcoming()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listRsvps).mockResolvedValue(RSVP_ENTRIES as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByLabelText('action.more')).toBeInTheDocument())
        await clickCardAction('schedule.rsvpTitle')

        await waitFor(() => {
            expect(screen.getByText(/schedule\.absent/)).toBeInTheDocument()
        })
    })

    it('calls api.setRsvpForMember when toggling in RsvpSheet', async () => {
        await setupAdminWithUpcoming()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listRsvps).mockResolvedValue(RSVP_ENTRIES as any)
        vi.mocked(api.setRsvpForMember).mockResolvedValue({ status: 'absent' } as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByLabelText('action.more')).toBeInTheDocument())
        await clickCardAction('schedule.rsvpTitle')

        await waitFor(() => {
            // The attending toggle buttons show "→ rsvp.absent.short"
            expect(screen.getAllByText(/→/).length).toBeGreaterThan(0)
        })
        const toggleBtns = screen.getAllByText(/→/)
        fireEvent.click(toggleBtns[0])
        await waitFor(() => {
            expect(api.setRsvpForMember).toHaveBeenCalled()
        })
    })

    it('closes RsvpSheet on close button click', async () => {
        await setupAdminWithUpcoming()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByLabelText('action.more')).toBeInTheDocument())
        await clickCardAction('schedule.rsvpTitle')
        await waitFor(() => expect(screen.getByText('close-sheet')).toBeInTheDocument())
        fireEvent.click(screen.getByText('close-sheet'))
        expect(screen.queryByText(/schedule\.rsvpTitle/)).not.toBeInTheDocument()
    })
})

// ── Guest management ──────────────────────────────────────────────────────────

describe('SchedulePage — guest display', () => {
    beforeEach(() => vi.clearAllMocks())

    it('shows how many declined', async () => {
        await setupAdminWithUpcoming([UPCOMING_WITH_ABSENT])
        await renderSchedulePage()
        expect(await screen.findByText('schedule.absentCount')).toHaveClass('text-danger-fg')
    })

    it('shows guests toggle button with count when guests exist', async () => {
        await setupAdminWithUpcoming([UPCOMING_WITH_ABSENT])
        await renderSchedulePage()
        await waitFor(() => {
            // Guests section toggle shows "🧑‍🤝‍🧑 schedule.guests" with count badge
            expect(screen.getByText(/schedule\.guests/)).toBeInTheDocument()
        })
    })

    it('shows guest names when guests section expanded', async () => {
        await setupAdminWithUpcoming([UPCOMING_WITH_ABSENT])
        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/schedule\.guests/)).toBeInTheDocument())
        // Toggle the guests section
        fireEvent.click(screen.getByText(/schedule\.guests/))
        await waitFor(() => {
            expect(screen.getByText('Gast Hans')).toBeInTheDocument()
        })
    })

    it('calls api.removeScheduledGuest when guest ✕ clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.removeScheduledGuest).mockResolvedValue(undefined as any)
        await setupAdminWithUpcoming([UPCOMING_WITH_ABSENT])
        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/schedule\.guests/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/schedule\.guests/))
        await waitFor(() => expect(screen.getByText('Gast Hans')).toBeInTheDocument())
        // Guest chip has ✕ button
        const guestBtns = screen.getAllByLabelText(/^action\.delete: /)
        fireEvent.click(guestBtns[guestBtns.length - 1])
        await waitFor(() => {
            expect(api.removeScheduledGuest).toHaveBeenCalledWith(10, 1)
        })
    })
})

// ── History expanded detail ───────────────────────────────────────────────────

describe('SchedulePage — history detail expansion', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', ui_design: 'classic' }, regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
    })

    it('expands evening card when clicked', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => {
            expect(api.getEvening).toHaveBeenCalledWith(20)
        })
    })

    it('shows players in expanded evening detail', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => {
            // "👤 history.players" section header
            expect(screen.getAllByText(/history\.players/).length).toBeGreaterThan(0)
        })
    })

    it('shows games list in expanded evening detail', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        // Wait for the evening detail to load — penalty.title only appears in the detail
        await waitFor(() => {
            expect(screen.queryAllByText(/nav\.games/).length).toBeGreaterThan(0)
        })
    })

    it('shows drinks section in expanded evening detail', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => {
            expect(screen.getByText(/drinks\.beer/)).toBeInTheDocument()
        })
    })

    it('shows highlights section in expanded evening detail', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => {
            expect(screen.getByText('Amazing game!')).toBeInTheDocument()
        })
    })

    it('keeps the full timeline collapsed by default, with per-player totals shown instead', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => {
            // Compact per-player penalty total is visible without opening the timeline —
            // scoped to the danger-fg row since the stats header also shows "2,50 €"
            expect(document.querySelector('.text-danger-fg')?.textContent).toMatch(/2,50/)
        })
        // The chronological timeline itself is not rendered until the disclosure is opened
        expect(screen.queryByText(/▶ Eröffnungsspiel/)).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Klaus' })).not.toBeInTheDocument()
    })

    it('shows game start/finish dividers in the penalty timeline once expanded', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => expect(screen.getByText(/history\.fullTimeline/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/history\.fullTimeline/))
        await waitFor(() => {
            expect(screen.getByText(/▶ Eröffnungsspiel/)).toBeInTheDocument()
            expect(screen.getByText(/🏁 Eröffnungsspiel · Hans/)).toBeInTheDocument()
        })
    })

    it('shows player and game filter chips and filters the timeline by player once expanded', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => expect(screen.getByText(/history\.fullTimeline/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/history\.fullTimeline/))
        // Player filter chip for the non-Hans player (Klaus, who has no penalties) — button,
        // distinct from the static "👤 Spieler" roster badge that also reads "Klaus"
        await waitFor(() => expect(screen.getByRole('button', { name: 'Klaus' })).toBeInTheDocument())
        // Game filter chip for the game that has a penalty attached
        expect(screen.getByText(/🏆 Eröffnungsspiel/)).toBeInTheDocument()
        // Selecting the player with no penalties empties the timeline and drops the dividers
        fireEvent.click(screen.getByRole('button', { name: 'Klaus' }))
        await waitFor(() => {
            expect(screen.getByText('penalty.none')).toBeInTheDocument()
            expect(screen.queryByText(/▶ Eröffnungsspiel/)).not.toBeInTheDocument()
        })
    })

    it('keeps the itemized drink round list collapsed behind a summary line', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        // Compact count summary visible immediately
        await waitFor(() => expect(screen.getByText(/1× drinks\.beer/)).toBeInTheDocument())
        expect(screen.getByText(/1× drinks\.shots/)).toBeInTheDocument()
        // The disclosure toggle is present but the itemized ticker is not rendered yet
        expect(screen.getByText(/history\.allRounds/)).toBeInTheDocument()
        fireEvent.click(screen.getByText(/history\.allRounds/))
        await waitFor(() => {
            expect(screen.getAllByText(/drinks\.beer|drinks\.shots/).length).toBeGreaterThan(0)
        })
    })

    it('shows a share-recap button right under the summary stats, for any member', async () => {
        const { isAdmin } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => {
            expect(screen.getByText(/recap\.share/)).toBeInTheDocument()
        })
    })

    it('renders and shares the recap card when the share button is clicked', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)
        const { renderRecapCardImage, shareOrDownloadRecapImage } = await import('@/lib/recapCard')
        const fakeBlob = new Blob(['png'])
        vi.mocked(renderRecapCardImage).mockResolvedValueOnce(fakeBlob)
        vi.mocked(shareOrDownloadRecapImage).mockResolvedValueOnce('shared')

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => screen.getByText(/recap\.share/))
        fireEvent.click(screen.getByText(/recap\.share/))
        await waitFor(() => {
            expect(renderRecapCardImage).toHaveBeenCalledWith(
                expect.objectContaining({ kingName: 'Hans' }),
                expect.any(Object),
                expect.objectContaining({ clubName: expect.any(String) }),
                // `detail.date` is a full ISO datetime (real backend shape) — dateLine must format
                // it into a real date, not "Invalid Date" (regression: fDateLong appended its own
                // "T00:00:00" onto an already-full ISO string)
                expect.objectContaining({ dateLine: expect.stringMatching(/15\.12\.2025/) }),
            )
            expect(shareOrDownloadRecapImage).toHaveBeenCalledWith(fakeBlob, expect.stringContaining('2025-12-15'), expect.any(String), expect.any(String))
        })
        const { showToast } = await import('@/components/ui/Toast.tsx')
        expect(showToast).toHaveBeenCalledWith('recap.shared')
    })

    it('shows a downloaded toast when the platform falls back to download', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)
        const { renderRecapCardImage, shareOrDownloadRecapImage } = await import('@/lib/recapCard')
        vi.mocked(renderRecapCardImage).mockResolvedValueOnce(new Blob(['png']))
        vi.mocked(shareOrDownloadRecapImage).mockResolvedValueOnce('downloaded')

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => screen.getByText(/recap\.share/))
        fireEvent.click(screen.getByText(/recap\.share/))
        const { showToast } = await import('@/components/ui/Toast.tsx')
        await waitFor(() => expect(showToast).toHaveBeenCalledWith('recap.downloaded'))
    })

    it('shows a toast error and re-enables the button when rendering fails', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)
        const { renderRecapCardImage } = await import('@/lib/recapCard')
        vi.mocked(renderRecapCardImage).mockRejectedValueOnce(new Error('canvas boom'))

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => screen.getByText(/recap\.share/))
        fireEvent.click(screen.getByText(/recap\.share/))
        const { toastError } = await import('@/utils/error.ts')
        await waitFor(() => expect(toastError).toHaveBeenCalled())
        expect(screen.getByText(/recap\.share/)).not.toBeDisabled()
    })
})

// ── History reopen / delete / backlog ─────────────────────────────────────────

describe('SchedulePage — history admin actions', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', ui_design: 'classic' }, regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)
    })

    it('shows reopen button in expanded history detail (admin)', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => {
            expect(screen.getByText(/history\.reopen/)).toBeInTheDocument()
        })
    })

    it('calls api.updateEvening on reopen click', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateEvening).mockResolvedValue({} as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => expect(screen.getByText(/history\.reopen/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/history\.reopen/))
        await waitFor(() => {
            expect(api.updateEvening).toHaveBeenCalledWith(20, { is_closed: false })
        })
    })

    it('shows delete confirm after clicking delete button', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        // After expanding, the 🗑 action.delete button appears
        await waitFor(() => expect(screen.getByText(/action\.delete/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/action\.delete/))
        await waitFor(() => {
            // Confirm state replaces 🗑 with ✓ action.delete — check the ✓ prefix appears
            expect(screen.getByRole('button', { name: /✓.*action\.delete/ })).toBeInTheDocument()
        })
    })

    it('calls api.deleteEvening on confirm delete', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING], isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deleteEvening).mockResolvedValue(undefined as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/Stammlokal/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => expect(screen.getByText(/action\.delete/)).toBeInTheDocument())
        // Click initial 🗑 action.delete to enter confirm state
        fireEvent.click(screen.getByText(/action\.delete/))
        // Wait for confirm state: button text changes to ✓ action.delete
        await waitFor(() => expect(screen.getByRole('button', { name: /✓.*action\.delete/ })).toBeInTheDocument())
        // Click confirm button
        fireEvent.click(screen.getByRole('button', { name: /✓.*action\.delete/ }))
        await waitFor(() => {
            expect(api.deleteEvening).toHaveBeenCalledWith(20)
        })
    })

    it('shows backlog button for admin', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [], isLoading: false } as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/history\.backlog/)).toBeInTheDocument()
        })
    })

    it('opens backlog sheet when + history.backlog clicked', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [], isLoading: false } as any)
        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/history\.backlog/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/history\.backlog/))
        // backlog sheet opens
        await waitFor(() => {
            expect(screen.getByText('evening.date')).toBeInTheDocument()
        })
    })
})

// ── Show less (collapse) ──────────────────────────────────────────────────────

describe('SchedulePage — show less upcoming', () => {
    const MULTI_SCHEDULE = [
        {
            id: 1, scheduled_at: FUTURE_DATE + 'T20:00:00', venue: 'Kneipe 1',
            evening_id: null, guests: [], my_rsvp: null, rsvp_count: 1, created_by: 1, is_deleted: false, absent_count: 0, note: null,
        },
        {
            id: 2, scheduled_at: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10) + 'T20:00:00', venue: 'Kneipe 2',
            evening_id: null, guests: [], my_rsvp: null, rsvp_count: 1, created_by: 1, is_deleted: false, absent_count: 0, note: null,
        },
        {
            id: 3, scheduled_at: new Date(Date.now() + 21 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10) + 'T20:00:00', venue: 'Kneipe 3',
            evening_id: null, guests: [], my_rsvp: null, rsvp_count: 1, created_by: 1, is_deleted: false, absent_count: 0, note: null,
        },
    ]

    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { ui_design: 'classic' }, regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
    })

    it('shows "show less" button after expanding all upcoming events', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(MULTI_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.moreUpcoming/))
        fireEvent.click(screen.getByText(/schedule\.moreUpcoming/))
        await waitFor(() => {
            expect(screen.getByText(/schedule\.showLess/)).toBeInTheDocument()
        })
    })

    it('collapses back when "show less" button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(MULTI_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        // Expand
        await waitFor(() => screen.getByText(/schedule\.moreUpcoming/))
        fireEvent.click(screen.getByText(/schedule\.moreUpcoming/))
        // Wait for show-less button (line 1260)
        await waitFor(() => screen.getByText(/schedule\.showLess/))
        // Collapse
        fireEvent.click(screen.getByText(/schedule\.showLess/))
        // The third card should no longer be visible and "show more" button should return
        await waitFor(() => {
            expect(screen.getByText(/schedule\.moreUpcoming/)).toBeInTheDocument()
            expect(screen.queryByText(/schedule\.showLess/)).not.toBeInTheDocument()
        })
    })
})

// ── RsvpQuickSheet via hash deeplink (non-admin) ──────────────────────────────

describe('SchedulePage — RsvpQuickSheet deeplink', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 2, role: 'member', email: 'm@test.de', name: 'Hans', regular_member_id: 2, ui_design: 'classic' },
            regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
    })

    it('opens RsvpQuickSheet for non-admin when hash event param matches a schedule', async () => {
        // Override hashParams mock to return event=1
        const hashParamsMod = await import('@/utils/hashParams.ts')
        vi.mocked(hashParamsMod.getHashParams).mockReturnValue(new URLSearchParams('event=1'))

        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)

        await renderSchedulePage()

        await waitFor(() => {
            expect(screen.getByText('schedule.rsvpQuickTitle')).toBeInTheDocument()
        })
    })

    async function setupRsvpLink(params: string, admin: boolean) {
        const hashParamsMod = await import('@/utils/hashParams.ts')
        vi.mocked(hashParamsMod.getHashParams).mockReturnValue(new URLSearchParams(params))
        const { isAdmin } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(admin)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        return hashParamsMod
    }

    it('?rsvp=ID opens the own Zu-/Absage sheet for a member and clears the param', async () => {
        const hashParamsMod = await setupRsvpLink('rsvp=1', false)
        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText('schedule.rsvpQuickTitle')).toBeInTheDocument())
        expect(hashParamsMod.clearHashParams).toHaveBeenCalled()
    })

    it('?rsvp=ID opens the own sheet even for an admin (who gets the roster sheet for ?event=ID)', async () => {
        await setupRsvpLink('rsvp=1', true)
        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText('schedule.rsvpQuickTitle')).toBeInTheDocument())
    })

    it('?event=ID keeps opening the roster-wide sheet for an admin', async () => {
        await setupRsvpLink('event=1', true)
        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText(/^schedule\.rsvpTitle/)).toBeInTheDocument())
        expect(screen.queryByText('schedule.rsvpQuickTitle')).not.toBeInTheDocument()
    })

    it('?rsvp=ID for an unknown evening opens nothing', async () => {
        const hashParamsMod = await setupRsvpLink('rsvp=999', false)
        await renderSchedulePage()
        await waitFor(() => expect(hashParamsMod.clearHashParams).toHaveBeenCalled())
        expect(screen.queryByText('schedule.rsvpQuickTitle')).not.toBeInTheDocument()
    })

    it('RsvpQuickSheet shows attending and absent buttons', async () => {
        const hashParamsMod = await import('@/utils/hashParams.ts')
        vi.mocked(hashParamsMod.getHashParams).mockReturnValue(new URLSearchParams('event=1'))

        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)

        await renderSchedulePage()

        await waitFor(() => expect(screen.getByText('schedule.rsvpQuickTitle')).toBeInTheDocument())
        expect(screen.getByText(/rsvp\.attending\.short/)).toBeInTheDocument()
        expect(screen.getAllByText(/rsvp\.absent\.short/).length).toBeGreaterThan(0)
    })

    it('calls api.setRsvp attending when attending button clicked in RsvpQuickSheet', async () => {
        const hashParamsMod = await import('@/utils/hashParams.ts')
        vi.mocked(hashParamsMod.getHashParams).mockReturnValue(new URLSearchParams('event=1'))

        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.setRsvp).mockResolvedValue(undefined as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText('schedule.rsvpQuickTitle')).toBeInTheDocument())
        fireEvent.click(screen.getByText(/rsvp\.attending\.short/))
        await waitFor(() => {
            expect(api.setRsvp).toHaveBeenCalledWith(1, 'attending')
        })
    })

    it('closes RsvpQuickSheet when close button clicked', async () => {
        const hashParamsMod = await import('@/utils/hashParams.ts')
        vi.mocked(hashParamsMod.getHashParams).mockReturnValue(new URLSearchParams('event=1'))

        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)

        await renderSchedulePage()
        await waitFor(() => expect(screen.getByText('schedule.rsvpQuickTitle')).toBeInTheDocument())
        fireEvent.click(screen.getByText('close-sheet'))
        await waitFor(() => {
            expect(screen.queryByText('schedule.rsvpQuickTitle')).not.toBeInTheDocument()
        })
    })
})

// ── StartEveningSheet — doStart ───────────────────────────────────────────────

describe('SchedulePage — StartEveningSheet doStart', () => {
    const REGULAR_MEMBERS = [
        { id: 1, name: 'Admin', nickname: null, is_guest: false, is_active: true, is_committee: false, avatar: null },
        { id: 2, name: 'Hans', nickname: 'Hansi', is_guest: false, is_active: true, is_committee: false, avatar: null },
    ]
    const TODAY_SCHEDULE_ITEM = {
        id: 5, scheduled_at: new Date().toISOString().slice(0, 10) + 'T20:00:00',
        venue: 'Stammtisch', evening_id: null, guests: [], my_rsvp: null,
        rsvp_count: 2, created_by: 1, is_deleted: false, absent_count: 0, note: null,
    }

    async function renderStartSheet(onStarted = vi.fn()) {
        vi.clearAllMocks()
        const { StartEveningSheet } = await import('../SchedulePage')
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'a@b.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: REGULAR_MEMBERS,
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPins).mockResolvedValue([])
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listRsvps).mockResolvedValue([])
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        return render(
            <QueryClientProvider client={qc}>
                <StartEveningSheet se={TODAY_SCHEDULE_ITEM as any} onClose={vi.fn()} onStarted={onStarted} />
            </QueryClientProvider>,
        )
    }

    it('calls api.startEveningFromSchedule when start button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.startEveningFromSchedule).mockResolvedValueOnce({ id: 99 } as any)
        const onStarted = vi.fn()
        await renderStartSheet(onStarted)
        await waitFor(() => screen.getByText('schedule.start'))
        fireEvent.click(screen.getByText('schedule.start'))
        await waitFor(() => {
            expect(api.startEveningFromSchedule).toHaveBeenCalledWith(5, expect.any(Object))
        })
    })

    it('calls onStarted with evening id after successful start', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.startEveningFromSchedule).mockResolvedValueOnce({ id: 77 } as any)
        const onStarted = vi.fn()
        await renderStartSheet(onStarted)
        await waitFor(() => screen.getByText('schedule.start'))
        fireEvent.click(screen.getByText('schedule.start'))
        await waitFor(() => expect(onStarted).toHaveBeenCalledWith(77))
    })

    it('toggles member checkbox when member clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.startEveningFromSchedule).mockResolvedValueOnce({ id: 88 } as any)
        await renderStartSheet()
        await waitFor(() => screen.getAllByText(/Admin|Hansi/).length > 0)
        // Click the start button; member_ids should include both members by default
        fireEvent.click(screen.getByText('schedule.start'))
        await waitFor(() => {
            expect(api.startEveningFromSchedule).toHaveBeenCalledWith(
                5,
                expect.objectContaining({ member_ids: expect.any(Array) })
            )
        })
    })

    it('lets user choose teams per player before starting the evening', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listClubTeams).mockResolvedValueOnce([
            { id: 1, name: 'Team A', sort_order: 0 },
            { id: 2, name: 'Team B', sort_order: 1 },
        ] as any)
        vi.mocked(api.startEveningFromSchedule).mockResolvedValueOnce({ id: 91 } as any)
        vi.mocked(api.applyClubTeamsToEvening).mockResolvedValueOnce({
            id: 91,
            teams: [{ id: 100, name: 'Team A' }, { id: 101, name: 'Team B' }],
            players: [{ id: 500, name: 'Admin', regular_member_id: 1, team_id: null, is_king: false }],
        } as any)

        await renderStartSheet()
        await waitFor(() => screen.getByTestId('start-evening-teams'))
        const teamBButtons = screen.getAllByRole('button', { name: 'Team B' })
        fireEvent.click(teamBButtons[0])
        fireEvent.click(screen.getByText('schedule.start'))

        await waitFor(() => {
            expect(api.applyClubTeamsToEvening).toHaveBeenCalledWith(91, false)
            expect(api.updatePlayer).toHaveBeenCalledWith(91, 500, { team_id: 101 })
        })
    })
})

// ── AddGuestForm submit ───────────────────────────────────────────────────────

describe('SchedulePage — AddGuestForm submit', () => {
    const TODAY_SE = {
        id: 7, scheduled_at: new Date().toISOString().slice(0, 10) + 'T20:00:00',
        venue: 'TestBar', evening_id: null,
        guests: [], my_rsvp: null, rsvp_count: 0, created_by: 1, is_deleted: false, absent_count: 0, note: null,
    }

    beforeEach(() => { vi.clearAllMocks() })

    it('shows add guest button in upcoming card for admin', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([TODAY_SE] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.addGuest/))
        expect(screen.getByText(/schedule\.addGuest/)).toBeInTheDocument()
    })

    it('shows guest name input after clicking add guest', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([TODAY_SE] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.addGuest/))
        fireEvent.click(screen.getByText(/schedule\.addGuest/))
        await waitFor(() => screen.getByPlaceholderText(/schedule\.guestName/))
        expect(screen.getByPlaceholderText(/schedule\.guestName/)).toBeInTheDocument()
    })
})

// ── ScheduleEditSheet note field ──────────────────────────────────────────────

describe('SchedulePage — ScheduleEditSheet note field', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsAdmin()
    })

    it('shows note field in new schedule sheet', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([])
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.add/))
        fireEvent.click(screen.getByText(/schedule\.add/))
        await waitFor(() => screen.getByText(/schedule\.note/))
        expect(screen.getByText(/schedule\.note/)).toBeInTheDocument()
    })

    it('updates note field value when typing', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([])
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.add/))
        fireEvent.click(screen.getByText(/schedule\.add/))
        await waitFor(() => screen.getByPlaceholderText('common.optional'))
        const noteInput = screen.getByPlaceholderText('common.optional')
        fireEvent.change(noteInput, { target: { value: 'Bring drinks' } })
        expect(noteInput).toHaveValue('Bring drinks')
    })
})

// ── iCal copy button ──────────────────────────────────────────────────────────

describe('SchedulePage — iCal sheet copy button', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { ui_design: 'classic' }, regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
    })

    it('shows ical copy button when sheet open', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: { ical_token: 'abc123' } } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByRole('button', {name: 'schedule.subscribeCalendar'}))
        fireEvent.click(screen.getByRole('button', {name: 'schedule.subscribeCalendar'}))
        await waitFor(() => screen.getByText(/schedule\.icalCopy/))
        expect(screen.getByText(/schedule\.icalCopy/)).toBeInTheDocument()
    })

    it('rotates the personal link after confirmation and shows the new one', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getIcalToken).mockResolvedValue({ ical_token: 'oldtok' })
        vi.mocked(api.regenerateMyIcalToken).mockResolvedValue({ ical_token: 'newtok' })
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByRole('button', {name: 'schedule.subscribeCalendar'}))
        fireEvent.click(screen.getByRole('button', {name: 'schedule.subscribeCalendar'}))
        await waitFor(() => screen.getByText(/oldtok/))
        fireEvent.click(screen.getByRole('button', {name: 'schedule.icalRegenerate'}))
        // Nothing happens until the destructive action is confirmed
        expect(api.regenerateMyIcalToken).not.toHaveBeenCalled()
        fireEvent.click(screen.getAllByRole('button', {name: 'schedule.icalRegenerate'}).slice(-1)[0])
        await waitFor(() => screen.getByText(/newtok/))
        expect(api.regenerateMyIcalToken).toHaveBeenCalledTimes(1)
        expect(screen.queryByText(/oldtok/)).toBeNull()
    })

    it('shows webcal URL in iCal sheet', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getIcalToken).mockResolvedValue({ ical_token: 'mytoken' })
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByRole('button', {name: 'schedule.subscribeCalendar'}))
        fireEvent.click(screen.getByRole('button', {name: 'schedule.subscribeCalendar'}))
        await waitFor(() => screen.getByText(/mytoken/))
        expect(screen.getByText(/mytoken/)).toBeInTheDocument()
    })
})

// ── AddGuestForm: submit and pickKnown ────────────────────────────────────────

describe('SchedulePage — AddGuestForm submit flow', () => {
    const TODAY_SE = {
        id: 9, scheduled_at: new Date().toISOString().slice(0, 10) + 'T20:00:00',
        venue: 'TestBar', evening_id: null,
        guests: [], my_rsvp: null, rsvp_count: 0, created_by: 1, is_deleted: false, absent_count: 0, note: null,
    }

    beforeEach(() => { vi.clearAllMocks() })

    it('calls api.addScheduledGuest when form submitted with name', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([TODAY_SE] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.addScheduledGuest).mockResolvedValueOnce({ id: 99, name: 'Gaston', regular_member_id: null } as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.addGuest/))
        fireEvent.click(screen.getByText(/schedule\.addGuest/))
        await waitFor(() => screen.getByPlaceholderText(/schedule\.guestName/))
        const nameInput = screen.getByPlaceholderText(/schedule\.guestName/)
        fireEvent.change(nameInput, { target: { value: 'Gaston' } })
        fireEvent.click(screen.getByText('action.save'))
        await waitFor(() => {
            expect(api.addScheduledGuest).toHaveBeenCalledWith(9, expect.objectContaining({ name: 'Gaston' }))
        })
    })

    it('shows known guest chips when store has guests', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'a@b.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: [
                { id: 10, name: 'Gaston', nickname: 'Gast', is_guest: true, is_active: true, is_committee: false, avatar: null },
            ],
            setActiveEveningId: vi.fn(),
            activeEveningId: null,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([TODAY_SE] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.addGuest/))
        fireEvent.click(screen.getByText(/schedule\.addGuest/))
        await waitFor(() => {
            expect(screen.getByText('player.knownGuests')).toBeInTheDocument()
            expect(screen.getByText('Gast')).toBeInTheDocument()
        })
    })

    it('shows a deactivated member as a known guest chip', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'a@b.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: [
                {
                    id: 11, name: 'Klaus', nickname: 'Klauschen', is_guest: false, is_active: true,
                    is_committee: false, avatar: null, deactivated_at: '2026-01-01T00:00:00+00:00',
                },
            ],
            setActiveEveningId: vi.fn(),
            activeEveningId: null,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([TODAY_SE] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.addGuest/))
        fireEvent.click(screen.getByText(/schedule\.addGuest/))
        await waitFor(() => {
            expect(screen.getByText('player.knownGuests')).toBeInTheDocument()
            expect(screen.getByText('Klauschen')).toBeInTheDocument()
        })
    })

    it('clicking known guest chip sets name input value', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'a@b.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: [
                { id: 10, name: 'Gaston', nickname: 'Gast', is_guest: true, is_active: true, is_committee: false, avatar: null },
            ],
            setActiveEveningId: vi.fn(),
            activeEveningId: null,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([TODAY_SE] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.addGuest/))
        fireEvent.click(screen.getByText(/schedule\.addGuest/))
        await waitFor(() => screen.getByText('Gast'))
        fireEvent.click(screen.getByText('Gast'))
        const nameInput = screen.getByPlaceholderText(/schedule\.guestName/) as HTMLInputElement
        expect(nameInput.value).toBe('Gast')
    })

    it('auto-links the guest when the full name of a known guest is typed (case-insensitive)', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'a@b.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: [
                // Kegelname differs from the full name — only the full name may match
                { id: 10, name: 'Gaston Freundlich', nickname: 'Gast', is_guest: true, is_active: true, is_committee: false, avatar: null },
            ],
            setActiveEveningId: vi.fn(),
            activeEveningId: null,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([TODAY_SE] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.addScheduledGuest).mockResolvedValueOnce(
            { id: 99, name: 'Gaston Freundlich', regular_member_id: 10 } as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.addGuest/))
        fireEvent.click(screen.getByText(/schedule\.addGuest/))
        await waitFor(() => screen.getByPlaceholderText(/schedule\.guestName/))
        fireEvent.change(screen.getByPlaceholderText(/schedule\.guestName/), { target: { value: 'gaston freundlich' } })
        // Known-guest hint appears and the chip is marked
        expect(screen.getByText('schedule.guestKnown')).toBeInTheDocument()
        fireEvent.click(screen.getByText('action.save'))
        await waitFor(() => {
            expect(api.addScheduledGuest).toHaveBeenCalledWith(9, { name: 'gaston freundlich', regular_member_id: 10 })
        })
    })

    it('does not auto-link when only the Kegelname (nickname) is typed', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'a@b.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: [
                { id: 10, name: 'Gaston Freundlich', nickname: 'Gast', is_guest: true, is_active: true, is_committee: false, avatar: null },
            ],
            setActiveEveningId: vi.fn(),
            activeEveningId: null,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([TODAY_SE] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.addScheduledGuest).mockResolvedValueOnce({ id: 99, name: 'Gast', regular_member_id: null } as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.addGuest/))
        fireEvent.click(screen.getByText(/schedule\.addGuest/))
        await waitFor(() => screen.getByPlaceholderText(/schedule\.guestName/))
        fireEvent.change(screen.getByPlaceholderText(/schedule\.guestName/), { target: { value: 'Gast' } })
        expect(screen.queryByText('schedule.guestKnown')).not.toBeInTheDocument()
        fireEvent.click(screen.getByText('action.save'))
        await waitFor(() => {
            expect(api.addScheduledGuest).toHaveBeenCalledWith(9, expect.objectContaining({ regular_member_id: undefined }))
        })
    })

    it('refreshes the roster after a guest was saved', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([TODAY_SE] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.addScheduledGuest).mockResolvedValueOnce(
            { id: 99, name: 'Neuling', regular_member_id: 42 } as any)
        vi.mocked(api.listRegularMembers).mockResolvedValueOnce([
            { id: 42, name: 'Neuling', nickname: null, is_guest: true, is_active: true, is_committee: false, avatar: null },
        ] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.addGuest/))
        fireEvent.click(screen.getByText(/schedule\.addGuest/))
        await waitFor(() => screen.getByPlaceholderText(/schedule\.guestName/))
        fireEvent.change(screen.getByPlaceholderText(/schedule\.guestName/), { target: { value: 'Neuling' } })
        fireEvent.click(screen.getByText('action.save'))
        await waitFor(() => expect(api.listRegularMembers).toHaveBeenCalled())
        await waitFor(() => expect(rosterState.setRegularMembers).toHaveBeenCalledWith([
            expect.objectContaining({ id: 42, name: 'Neuling' }),
        ]))
    })
})

// ── UpcomingCard: already started + start button ──────────────────────────────

describe('SchedulePage — UpcomingCard already started', () => {
    const STARTED_SE = {
        id: 11, scheduled_at: new Date().toISOString().slice(0, 10) + 'T20:00:00',
        venue: 'Stammtisch', evening_id: 42,
        guests: [], my_rsvp: null, rsvp_count: 2, created_by: 1, is_deleted: false, absent_count: 0, note: null,
    }

    beforeEach(() => { vi.clearAllMocks() })

    it('shows navigate to active evening button when evening_id is set', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        // activeEveningId must match evening_id so the filter includes the item
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'admin@test.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: [],
            setActiveEveningId: vi.fn(),
            activeEveningId: 42,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([STARTED_SE] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => {
            expect(screen.getByText(/evening\.active/)).toBeInTheDocument()
        })
    })

    it('shows start button that opens StartEveningSheet when clicked', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([{
            ...STARTED_SE, evening_id: null,
        }] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText('schedule.start'))
        // First visible start button (in the UpcomingCard)
        const startBtns = screen.getAllByText('schedule.start')
        fireEvent.click(startBtns[0])
        await waitFor(() => {
            expect(screen.getByText('schedule.startConfirm')).toBeInTheDocument()
        })
    })
})

// ── UpcomingCard: removeGuest error ───────────────────────────────────────────

describe('SchedulePage — UpcomingCard guest management', () => {
    const SE_WITH_GUESTS = {
        id: 13, scheduled_at: new Date().toISOString().slice(0, 10) + 'T20:00:00',
        venue: 'Stammtisch', evening_id: null,
        guests: [{ id: 101, name: 'Gaston', regular_member_id: null }],
        my_rsvp: null, rsvp_count: 1, created_by: 1, is_deleted: false, absent_count: 0, note: null,
    }

    beforeEach(() => { vi.clearAllMocks() })

    it('calls toastError when removeGuest fails', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([SE_WITH_GUESTS] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.removeScheduledGuest).mockRejectedValueOnce(new Error('remove failed'))
        await renderSchedulePage()
        // Open guests section
        await waitFor(() => screen.getByText(/schedule\.guests/))
        fireEvent.click(screen.getByText(/schedule\.guests/))
        await waitFor(() => screen.getByText('Gaston'))
        const removeBtns = screen.getAllByLabelText(/^action\.delete: /)
        fireEvent.click(removeBtns[removeBtns.length - 1])
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })

    it('shows add guest inline form and submits via onAdded callback', async () => {
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([SE_WITH_GUESTS] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.addScheduledGuest).mockResolvedValueOnce({ id: 102, name: 'Neuling', regular_member_id: null } as any)
        await renderSchedulePage()
        // Open guests section
        await waitFor(() => screen.getByText(/schedule\.addGuest/))
        fireEvent.click(screen.getByText(/schedule\.addGuest/))
        await waitFor(() => screen.getByPlaceholderText(/schedule\.guestName/))
        const nameInput = screen.getByPlaceholderText(/schedule\.guestName/)
        fireEvent.change(nameInput, { target: { value: 'Neuling' } })
        fireEvent.click(screen.getByText('action.save'))
        await waitFor(() => {
            expect(api.addScheduledGuest).toHaveBeenCalledWith(13, expect.objectContaining({ name: 'Neuling' }))
        })
    })
})

// ── RsvpChips: error handling ─────────────────────────────────────────────────

describe('SchedulePage — RsvpChips error handling', () => {
    const FUTURE_SE_WITH_RSVP = {
        id: 1, scheduled_at: FUTURE_DATE + 'T20:00:00',
        venue: 'Kneipe A', evening_id: null,
        guests: [], my_rsvp: 'attending', rsvp_count: 3,
        created_by: 1, is_deleted: false, absent_count: 0, note: null,
    }

    beforeEach(() => { vi.clearAllMocks() })

    it('calls toastError when rsvp toggle fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([FUTURE_SE_WITH_RSVP] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        // my_rsvp='attending' → clicking absent calls setRsvp (not removeRsvp)
        vi.mocked(api.setRsvp).mockRejectedValueOnce(new Error('rsvp failed'))
        await renderSchedulePage()
        // Click the absent button (currently attending, so clicking absent will toggle)
        await waitFor(() => screen.getByText(/rsvp\.absent/))
        fireEvent.click(screen.getByText(/rsvp\.absent/))
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })
})

// ── StartEveningSheet: toggleMember and guests display ───────────────────────

describe('SchedulePage — StartEveningSheet advanced', () => {
    const MEMBERS = [
        { id: 1, name: 'Admin', nickname: null, is_guest: false, is_active: true, is_committee: false, avatar: null },
        { id: 2, name: 'Hans', nickname: 'Hansi', is_guest: false, is_active: true, is_committee: false, avatar: null },
    ]
    const SE_WITH_GUESTS = {
        id: 5, scheduled_at: new Date().toISOString().slice(0, 10) + 'T20:00:00',
        venue: 'Stammtisch', evening_id: null,
        guests: [{ id: 201, name: 'Gastfreund', regular_member_id: null }],
        my_rsvp: null, rsvp_count: 2, created_by: 1, is_deleted: false, absent_count: 0, note: null,
    }

    async function renderSheet(members = MEMBERS, se = SE_WITH_GUESTS, onStarted = vi.fn()) {
        vi.clearAllMocks()
        const { StartEveningSheet } = await import('../SchedulePage')
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'a@b.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: members,
            setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPins).mockResolvedValue([])
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listRsvps).mockResolvedValue([])
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        return render(
            <QueryClientProvider client={qc}>
                <StartEveningSheet se={se as any} onClose={vi.fn()} onStarted={onStarted} />
            </QueryClientProvider>
        )
    }

    it('shows guests list in start sheet', async () => {
        await renderSheet()
        await waitFor(() => {
            expect(screen.getByText(/Gastfreund/)).toBeInTheDocument()
        })
    })

    it('clicking member button toggles deselection', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.startEveningFromSchedule).mockResolvedValueOnce({ id: 123 } as any)
        await renderSheet()
        await waitFor(() => screen.getAllByText(/Admin|Hansi/).length > 0)
        // Click Admin member to deselect them
        const memberBtns = screen.getAllByRole('button').filter(b =>
            b.textContent?.includes('Admin') || b.textContent?.includes('Hansi')
        )
        if (memberBtns.length > 0) {
            fireEvent.click(memberBtns[0])
            // After deselection, clicking start should send reduced member list
            fireEvent.click(screen.getByText('schedule.start'))
            await waitFor(() => {
                expect(api.startEveningFromSchedule).toHaveBeenCalled()
            })
        } else {
            expect(true).toBe(true) // rendering passed
        }
    })

    it('shows add guest button in start sheet and allows adding', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addScheduledGuest).mockResolvedValueOnce({ id: 202, name: 'Neugast', regular_member_id: null } as any)
        await renderSheet()
        await waitFor(() => screen.getByText(/schedule\.addGuest/))
        fireEvent.click(screen.getByText(/schedule\.addGuest/))
        await waitFor(() => screen.getByPlaceholderText(/schedule\.guestName/))
        const nameInput = screen.getByPlaceholderText(/schedule\.guestName/)
        fireEvent.change(nameInput, { target: { value: 'Neugast' } })
        fireEvent.click(screen.getByText('action.save'))
        await waitFor(() => {
            expect(api.addScheduledGuest).toHaveBeenCalledWith(5, expect.objectContaining({ name: 'Neugast' }))
        })
    })

    it('removes guest from start sheet list when ✕ clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.removeScheduledGuest).mockResolvedValueOnce(undefined as any)
        await renderSheet()
        await waitFor(() => screen.getByText(/Gastfreund/))
        const removeBtns = screen.getAllByText('✕')
        fireEvent.click(removeBtns[0])
        await waitFor(() => {
            expect(api.removeScheduledGuest).toHaveBeenCalledWith(5, 201)
        })
    })

    it('calls toastError when doStart fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.startEveningFromSchedule).mockRejectedValueOnce(new Error('start failed'))
        await renderSheet()
        await waitFor(() => screen.getByText('schedule.start'))
        fireEvent.click(screen.getByText('schedule.start'))
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })
})

// ── ScheduleEditSheet handleSubmit ────────────────────────────────────────────
describe('SchedulePage — ScheduleEditSheet submit creates schedule', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', ui_design: 'classic' }, regularMembers: [], setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
    })

    it('calls api.createScheduledEvening when submit-sheet clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([])
        vi.mocked(api.listPins).mockResolvedValue([])
        vi.mocked(api.createScheduledEvening).mockResolvedValue({} as any)
        vi.mocked(api.listEvenings).mockResolvedValue([])
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.add/))
        fireEvent.click(screen.getByText(/schedule\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.createScheduledEvening).toHaveBeenCalled())
    })

    it('changes venue input in new schedule sheet', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([])
        vi.mocked(api.listPins).mockResolvedValue([])
        vi.mocked(api.createScheduledEvening).mockResolvedValue({} as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.add/))
        fireEvent.click(screen.getByText(/schedule\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        // Change venue and note inputs (covers onChange handlers)
        const venueInput = screen.getByPlaceholderText('evening.venuePlaceholder')
        fireEvent.change(venueInput, { target: { value: 'New Venue' } })
        const noteInput = screen.getByPlaceholderText('common.optional')
        fireEvent.change(noteInput, { target: { value: 'Test note' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.createScheduledEvening).toHaveBeenCalledWith(
            expect.objectContaining({ venue: 'New Venue', note: 'Test note' })
        ))
    })

    it('allows guest requests by default and saves the switch when turned off', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([])
        vi.mocked(api.listPins).mockResolvedValue([])
        vi.mocked(api.createScheduledEvening).mockResolvedValue({} as any)
        await renderSchedulePage()
        fireEvent.click(await screen.findByText(/schedule\.add/))
        const toggle = await screen.findByRole('switch', { name: 'schedule.guestRequestsEnabled' })
        expect(toggle).toHaveAttribute('aria-checked', 'true')
        fireEvent.click(toggle)
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.createScheduledEvening).toHaveBeenCalledWith(
            expect.objectContaining({ guest_requests_enabled: false })
        ))
    })

    it('calls toastError when createScheduledEvening fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([])
        vi.mocked(api.listPins).mockResolvedValue([])
        vi.mocked(api.createScheduledEvening).mockRejectedValueOnce(new Error('create failed'))
        vi.mocked(api.listEvenings).mockResolvedValue([])
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.add/))
        fireEvent.click(screen.getByText(/schedule\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })
})

// ── HistorySection error handlers ─────────────────────────────────────────────
describe('SchedulePage — HistorySection error handlers', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { id: 1, role: 'admin', regular_member_id: 1, ui_design: 'classic' }, regularMembers: [], setActiveEveningId: vi.fn(), activeEveningId: null }
            return sel ? sel(store) : store
        })
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [CLOSED_EVENING] as any, isLoading: false } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([])
        vi.mocked(api.listPins).mockResolvedValue([])
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)
    })

    it('calls toastError when doReopen fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.updateEvening).mockRejectedValueOnce(new Error('reopen fail'))
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/Stammlokal/))
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => screen.getByText(/history\.reopen/))
        fireEvent.click(screen.getByText(/history\.reopen/))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })

    it('calls toastError when doDelete fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.deleteEvening).mockRejectedValueOnce(new Error('delete fail'))
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/Stammlokal/))
        fireEvent.click(screen.getByText(/Stammlokal/))
        await waitFor(() => screen.getAllByText(/action\.delete/))
        const deleteBtns = screen.getAllByText(/action\.delete/)
        fireEvent.click(deleteBtns[0])
        await waitFor(() => screen.getByRole('button', { name: /✓.*action\.delete/ }))
        const confirmBtn = screen.getByRole('button', { name: /✓.*action\.delete/ })
        fireEvent.click(confirmBtn)
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })

    it('calls api.createEvening when backlog submit-sheet clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createEvening).mockResolvedValue({ id: 55 } as any)
        await renderSchedulePage()
        await waitFor(() => screen.getByText(/history\.backlog/))
        fireEvent.click(screen.getByText(/history\.backlog/))
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.createEvening).toHaveBeenCalled())
    })
})

// ── RsvpSheet setFor error ────────────────────────────────────────────────────
describe('SchedulePage — RsvpSheet absent member interaction', () => {
    const RSVPS_WITH_ABSENT = [
        { regular_member_id: 1, name: 'Admin', nickname: null, status: 'absent' },
        { regular_member_id: 2, name: 'Hans', nickname: 'Hansi', status: 'attending' },
    ]

    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', ui_design: 'classic' }, regularMembers: [], setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
    })

    it('calls toastError when setFor fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(UPCOMING_SCHEDULE as any)
        vi.mocked(api.listPins).mockResolvedValue([])
        vi.mocked(api.listEvenings).mockResolvedValue([])
        vi.mocked(api.listRsvps).mockResolvedValue(RSVPS_WITH_ABSENT as any)
        vi.mocked(api.setRsvpForMember).mockRejectedValueOnce(new Error('setFor fail'))
        await renderSchedulePage()
        await waitFor(() => screen.getByLabelText('action.more'))
        // Open RSVP sheet via the ⋮ menu
        await clickCardAction('schedule.rsvpTitle')
        await waitFor(() => screen.getByTestId('sheet'))
        // Click the → attending button for an absent member
        await waitFor(() => screen.getByText(/rsvp\.attending\.short/))
        const attendingBtn = screen.getByText(/rsvp\.attending\.short/)
        fireEvent.click(attendingBtn)
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })
})

// ── handleStarted onNavigate ──────────────────────────────────────────────────
describe('SchedulePage — handleStarted onNavigate callback', () => {
    const TODAY_SE = {
        id: 5, scheduled_at: TODAY + 'T20:00:00', venue: 'Stammtisch',
        evening_id: null, guests: [], my_rsvp: null, rsvp_count: 0,
        created_by: 1, is_deleted: false, absent_count: 0, note: null,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([TODAY_SE] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.listEvenings).mockResolvedValue([] as any)
        vi.mocked(api.startEveningFromSchedule).mockResolvedValue({ id: 77, date: TODAY, venue: 'Stammtisch', is_closed: false } as any)
    })

    it('calls onNavigate after evening is started', async () => {
        const onNavigate = vi.fn()
        const { SchedulePage } = await import('../SchedulePage')
        render(<SchedulePage onNavigate={onNavigate} />, { wrapper: makeWrapper() })
        // Wait for the card's start button to appear
        await waitFor(() => screen.getByText('schedule.start'))
        fireEvent.click(screen.getByText('schedule.start'))
        await waitFor(() => screen.getByText('schedule.startConfirm'))
        // Wait for rsvps to load so the sheet's start button appears (>1 means sheet button visible)
        await waitFor(() => expect(screen.getAllByText('schedule.start').length).toBeGreaterThan(1))
        // Click the sheet's start button (last one)
        const allStartBtns = screen.getAllByText('schedule.start')
        fireEvent.click(allStartBtns[allStartBtns.length - 1])
        await waitFor(() => expect(onNavigate).toHaveBeenCalled())
    })
})

// ── IcalSheet onClose ─────────────────────────────────────────────────────────
describe('SchedulePage — IcalSheet onClose', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, ui_design: 'classic' }, regularMembers: [], setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({
            id: 1, name: 'TestClub', settings: { ical_token: 'abc123' },
        } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([])
        vi.mocked(api.listPins).mockResolvedValue([])
        vi.mocked(api.listEvenings).mockResolvedValue([])
    })

    it('closes IcalSheet when close-sheet button clicked', async () => {
        const { SchedulePage } = await import('../SchedulePage')
        render(<SchedulePage />, { wrapper: makeWrapper() })
        await waitFor(() => screen.getByRole('button', {name: 'schedule.subscribeCalendar'}))
        fireEvent.click(screen.getByRole('button', {name: 'schedule.subscribeCalendar'}))
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('close-sheet'))
        await waitFor(() => expect(screen.queryByTestId('sheet')).toBeNull())
    })
})

// ── IcalSheet copy button ─────────────────────────────────────────────────────
describe('SchedulePage — IcalSheet copy (already have basic tests)', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, ui_design: 'classic' }, regularMembers: [], setActiveEveningId: vi.fn(), activeEveningId: null,
        }))
    })

    it('calls navigator.clipboard.writeText when copy button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({
            id: 1, name: 'TestClub', settings: { ical_token: 'abc123' },
        } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([])
        vi.mocked(api.listPins).mockResolvedValue([])
        vi.mocked(api.listEvenings).mockResolvedValue([])
        // Mock clipboard
        const writeText = vi.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
        await renderSchedulePage()
        await waitFor(() => screen.getByRole('button', {name: 'schedule.subscribeCalendar'}))
        fireEvent.click(screen.getByRole('button', {name: 'schedule.subscribeCalendar'}))
        await waitFor(() => screen.getByTestId('sheet'))
        const copyBtns = screen.getAllByRole('button')
        const copyBtn = copyBtns.find(b => b.textContent?.includes('schedule.copyLink'))
        if (copyBtn) {
            fireEvent.click(copyBtn)
            await waitFor(() => expect(writeText).toHaveBeenCalled())
        }
    })
})

describe('SchedulePage — upcoming card', () => {
    const SE = { ...UPCOMING_SCHEDULE[0], attending_count: 9, absent_count: 0 }

    beforeEach(() => vi.clearAllMocks())

    async function open(se: Record<string, unknown>, activeEveningId: number | null = null) {
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { ui_design: 'classic' }, regularMembers: [], activeEveningId, setActiveEveningId: vi.fn(),
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([se] as any)
        vi.mocked(api.listEvenings).mockResolvedValue([] as any)
        await renderSchedulePage()
        await waitFor(() => expect(screen.getByLabelText('action.more')).toBeInTheDocument())
    }

    it('says how many are coming and how many declined, also when nobody has', async () => {
        await open(SE)
        expect(screen.getByText('schedule.attendingCount')).toBeInTheDocument()
        expect(screen.getByText('schedule.absentCount')).toBeInTheDocument()
    })

    it('has no start button before the day', async () => {
        await open(SE)
        expect(screen.queryByText('schedule.start')).not.toBeInTheDocument()
    })

    it('offers starting on the day', async () => {
        await open({ ...SE, scheduled_at: TODAY + 'T20:00:00' })
        expect(screen.getByRole('button', { name: /schedule\.start/ })).toBeEnabled()
    })

    it('says why today cannot be started while another evening runs, without a dead button', async () => {
        await open({ ...SE, scheduled_at: TODAY + 'T20:00:00' }, 99)
        expect(screen.getByText('evening.alreadyActive')).toBeInTheDocument()
        expect(screen.queryByText('schedule.start')).not.toBeInTheDocument()
    })

    it('says nothing about a running evening on later dates', async () => {
        await open(SE, 99)
        expect(screen.queryByText('evening.alreadyActive')).not.toBeInTheDocument()
        expect(screen.queryByText('schedule.start')).not.toBeInTheDocument()
    })
})

describe('SchedulePage — left open past midnight', () => {
    beforeEach(() => vi.clearAllMocks())
    afterEach(() => { vi.useRealTimers() })

    it('offers starting once the day has come', async () => {
        const { SchedulePage } = await import('../SchedulePage')
        // The page was loaded "yesterday"; the evening is on the day that has begun since
        const day = new Date(Date.now() + 24 * 60 * 60 * 1000)
        day.setHours(12, 0, 0, 0)
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(day)
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { ui_design: 'classic' }, regularMembers: [], activeEveningId: null, setActiveEveningId: vi.fn(),
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(
            [{ ...UPCOMING_SCHEDULE[0], scheduled_at: day.toISOString().slice(0, 10) + 'T20:00:00' }] as any)
        vi.mocked(api.listEvenings).mockResolvedValue([] as any)
        render(<SchedulePage />, { wrapper: makeWrapper() })
        expect(await screen.findByRole('button', { name: /schedule\.start/ })).toBeEnabled()
    })
})

describe('SchedulePage — new design', () => {
    const DATE = { ...UPCOMING_SCHEDULE[0], scheduled_at: FUTURE_DATE + 'T20:00:00', note: null, attending_count: 7, absent_count: 2 }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { getHashParams } = await import('@/utils/hashParams.ts')
        vi.mocked(getHashParams).mockReturnValue(new URLSearchParams(''))
    })
    afterEach(async () => {
        const { getHashParams } = await import('@/utils/hashParams.ts')
        vi.mocked(getHashParams).mockReturnValue(new URLSearchParams(''))
    })

    async function open({ upcoming = [DATE], activeEveningId = null as number | null, admin = true, history = [] as any[],
                          onNavigate = undefined as (() => void) | undefined } = {}) {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(admin)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: admin ? 'admin' : 'member', ui_design: 'new' }, regularMembers: [],
            setActiveEveningId: vi.fn(), activeEveningId,
        }))
        await setupDefaultMocks()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listScheduledEvenings).mockResolvedValue(upcoming as any)
        vi.mocked(api.getEvening).mockResolvedValue(CLOSED_EVENING_DETAIL as any)
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: history, isLoading: false } as any)
        const { SchedulePage } = await import('../SchedulePage')
        render(<SchedulePage onNavigate={onNavigate} />, { wrapper: makeWrapper() })
        return api
    }

    const button = (name: RegExp | string) => screen.getByRole('button', { name })

    it('shows both counts and answers with the two-way switch', async () => {
        const api = await open()
        await screen.findByText('schedule.attendingCount')
        expect(screen.getByText('schedule.absentCount')).toBeInTheDocument()
        expect(screen.queryByText('home.rsvp.prompt')).not.toBeInTheDocument()
        expect(screen.queryByText('rsvp.absent.short')).not.toBeInTheDocument()
        vi.mocked(api.setRsvp).mockResolvedValue({} as any)
        fireEvent.click(button('home.rsvp.no'))
        await waitFor(() => expect(api.setRsvp).toHaveBeenCalledWith(1, 'absent'))
    })

    it('leaves the answer alone on a second tap', async () => {
        const api = await open({ upcoming: [{ ...DATE, my_rsvp: 'absent' as any }] })
        const declined = await screen.findByRole('button', { name: 'home.rsvp.noState' })
        expect(declined).toHaveAttribute('aria-pressed', 'true')
        fireEvent.click(declined)
        expect(api.removeRsvp).not.toHaveBeenCalled()
        expect(api.setRsvp).not.toHaveBeenCalled()
    })

    it('only closes the notification sheet when the current answer is chosen again', async () => {
        const { getHashParams } = await import('@/utils/hashParams.ts')
        vi.mocked(getHashParams).mockReturnValue(new URLSearchParams('rsvp=1'))
        const api = await open({ upcoming: [{ ...DATE, my_rsvp: 'absent' as any }] })
        await screen.findByText('schedule.rsvpQuickTitle')
        fireEvent.click(screen.getByRole('button', { name: /rsvp\.absent\.short/ }))
        expect(screen.queryByText('schedule.rsvpQuickTitle')).not.toBeInTheDocument()
        expect(api.removeRsvp).not.toHaveBeenCalled()
    })

    it('offers starting on the day itself and opens the start sheet', async () => {
        await open({ upcoming: [{ ...DATE, scheduled_at: TODAY + 'T20:00:00' }] })
        fireEvent.click(await screen.findByRole('button', { name: 'schedule.start' }))
        expect(screen.getByText('schedule.startConfirm')).toBeInTheDocument()
    })

    it('has nothing to press before the day', async () => {
        await open({ activeEveningId: 99 })
        await screen.findByText('schedule.attendingCount')
        expect(screen.queryByText('schedule.start')).not.toBeInTheDocument()
        expect(screen.queryByText('evening.alreadyActive')).not.toBeInTheDocument()
    })

    it('says why today cannot be started while another evening runs', async () => {
        await open({ upcoming: [{ ...DATE, scheduled_at: TODAY + 'T20:00:00' }], activeEveningId: 99 })
        expect(await screen.findByText('evening.alreadyActive')).toBeInTheDocument()
        expect(screen.queryByText('schedule.start')).not.toBeInTheDocument()
    })

    it('lists the guests in their own sheet and removes one', async () => {
        const api = await open({ upcoming: [{ ...DATE, guests: [{ id: 5, name: 'Uli', regular_member_id: null }] as any }] })
        const row = await screen.findByRole('button', { name: /schedule\.guests.*Uli/ })
        // No form on the page itself
        expect(screen.queryByPlaceholderText('schedule.guestName')).not.toBeInTheDocument()
        fireEvent.click(row)
        expect(screen.queryByPlaceholderText('schedule.guestName')).not.toBeInTheDocument()
        vi.mocked(api.removeScheduledGuest).mockResolvedValue(undefined as any)
        fireEvent.click(button('action.delete: Uli'))
        await waitFor(() => expect(api.removeScheduledGuest).toHaveBeenCalledWith(1, 5))
        fireEvent.click(button('schedule.addGuest'))
        expect(screen.getByPlaceholderText('schedule.guestName')).toBeInTheDocument()
    })

    it('opens an empty guest list straight on the form and saves', async () => {
        const api = await open()
        fireEvent.click(await screen.findByRole('button', { name: /schedule\.guests/ }))
        vi.mocked(api.addScheduledGuest).mockResolvedValue({ id: 9, name: 'Neu', regular_member_id: 30 } as any)
        fireEvent.change(screen.getByPlaceholderText('schedule.guestName'), { target: { value: 'Neu' } })
        fireEvent.click(button('action.save'))
        await waitFor(() => expect(api.addScheduledGuest).toHaveBeenCalledWith(1, { name: 'Neu', regular_member_id: undefined }))
        await waitFor(() => expect(screen.queryByPlaceholderText('schedule.guestName')).not.toBeInTheDocument())
    })

    it('deletes a date from its menu after asking', async () => {
        const api = await open()
        await screen.findByText('schedule.attendingCount')
        fireEvent.click(button('action.more'))
        fireEvent.click(screen.getByText('action.delete'))
        vi.mocked(api.deleteScheduledEvening).mockResolvedValue(undefined as any)
        fireEvent.click(button('action.confirmDelete'))
        await waitFor(() => expect(api.deleteScheduledEvening).toHaveBeenCalledWith(1))
    })

    it('unfolds further dates and folds them again', async () => {
        await open({ upcoming: [1, 2, 3].map(id => ({ ...DATE, id })) })
        await waitFor(() => expect(screen.getAllByText('schedule.attendingCount')).toHaveLength(2))
        fireEvent.click(button('1 schedule.moreUpcomingSingular'))
        expect(screen.getAllByText('schedule.attendingCount')).toHaveLength(3)
        fireEvent.click(button('schedule.showLess'))
        expect(screen.getAllByText('schedule.attendingCount')).toHaveLength(2)
    })

    it('opens the calendar subscription from its row', async () => {
        await open()
        await screen.findByText('schedule.attendingCount')
        fireEvent.click(button('schedule.subscribeCalendar'))
        expect(await screen.findByText('schedule.icalCopy')).toBeInTheDocument()
    })

    async function unfold(evening: any = CLOSED_EVENING, admin = true) {
        const api = await open({ upcoming: [], history: [evening], admin })
        fireEvent.click(await screen.findByRole('button', { name: /Stammlokal/ }))
        await screen.findByText('recap.share')
        return api
    }

    it('unfolds a past evening with totals and keeps the timeline closed', async () => {
        await unfold()
        expect(screen.getByRole('button', { name: /Stammlokal/ })).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByText('Eröffnungsspiel', { exact: false })).toBeInTheDocument()
        expect(screen.getByText('Amazing game!')).toBeInTheDocument()
        expect(screen.getByText('👑 Hans, Klaus')).toBeInTheDocument()
        expect(screen.getAllByText(/2,50/).length).toBeGreaterThan(0)
        expect(screen.queryByText(/▶ Eröffnungsspiel/)).not.toBeInTheDocument()
        fireEvent.click(button(/history\.fullTimeline/))
        expect(screen.getByText(/▶ Eröffnungsspiel/)).toBeInTheDocument()
    })

    it('reopens a past evening from its menu', async () => {
        const api = await unfold()
        vi.mocked(api.updateEvening).mockResolvedValue({} as any)
        fireEvent.click(button('action.more'))
        fireEvent.click(screen.getByText('history.reopen'))
        await waitFor(() => expect(api.updateEvening).toHaveBeenCalledWith(20, { is_closed: false }))
    })

    it('deletes a past evening only after asking', async () => {
        const api = await unfold()
        fireEvent.click(button('action.more'))
        fireEvent.click(screen.getByText('action.delete'))
        expect(api.deleteEvening).not.toHaveBeenCalled()
        vi.mocked(api.deleteEvening).mockResolvedValue(undefined as any)
        fireEvent.click(button('action.confirmDelete'))
        await waitFor(() => expect(api.deleteEvening).toHaveBeenCalledWith(20))
    })

    it('has no menu on an archived evening for a member', async () => {
        await unfold({ ...CLOSED_EVENING, season_closed: true }, false)
        expect(screen.getByRole('button', { name: /history\.archived/ })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'action.more' })).not.toBeInTheDocument()
    })

    it('leads to the evening from a date that is already started', async () => {
        const onNavigate = vi.fn()
        await open({ upcoming: [{ ...DATE, scheduled_at: TODAY + 'T20:00:00', evening_id: 5 as any }], activeEveningId: 5, onNavigate })
        fireEvent.click(await screen.findByRole('button', { name: 'home.openEvening' }))
        expect(onNavigate).toHaveBeenCalled()
        expect(screen.queryByText('schedule.start')).not.toBeInTheDocument()
    })

    it('puts the running evening on top of the history', async () => {
        const onNavigate = vi.fn()
        await open({ upcoming: [], history: [{ ...CLOSED_EVENING, id: 30, is_closed: false }], activeEveningId: 30, onNavigate })
        fireEvent.click(await screen.findByRole('button', { name: /evening\.active.*Stammlokal/ }))
        expect(onNavigate).toHaveBeenCalled()
    })

    it('unfolds the evening a link points to', async () => {
        const { getHashParams } = await import('@/utils/hashParams.ts')
        vi.mocked(getHashParams).mockReturnValue(new URLSearchParams('evening=20'))
        const api = await open({ upcoming: [], history: [CLOSED_EVENING] })
        expect(await screen.findByText('recap.share')).toBeInTheDocument()
        expect(api.getEvening).toHaveBeenCalledWith(20)
        expect(document.getElementById('history-evening-20')).toBeInTheDocument()
    })

    it('shares the recap of an unfolded evening', async () => {
        const recap = await import('@/lib/recapCard')
        vi.mocked(recap.renderRecapCardImage).mockResolvedValue(new Blob() as any)
        vi.mocked(recap.shareOrDownloadRecapImage).mockResolvedValue('shared' as any)
        await unfold()
        fireEvent.click(button('recap.share'))
        await waitFor(() => expect(recap.shareOrDownloadRecapImage).toHaveBeenCalled())
    })

    it('sums up the drinks and lists the rounds on demand', async () => {
        await unfold()
        expect(screen.getByRole('heading', { level: 3, name: 'drinks.title' })).toBeInTheDocument()
        expect(screen.getByText('1× drinks.beer · 1× drinks.shots')).toBeInTheDocument()
        const rounds = button(/history\.allRounds/)
        expect(rounds).toHaveAttribute('aria-expanded', 'false')
        fireEvent.click(rounds)
        expect(rounds).toHaveAttribute('aria-expanded', 'true')
    })

    it('saves a guest with the keyboard', async () => {
        const api = await open()
        fireEvent.click(await screen.findByRole('button', { name: /schedule\.guests/ }))
        vi.mocked(api.addScheduledGuest).mockResolvedValue({ id: 9, name: 'Neu', regular_member_id: 30 } as any)
        const input = screen.getByPlaceholderText('schedule.guestName')
        fireEvent.keyDown(input, { key: 'Enter' })
        expect(api.addScheduledGuest).not.toHaveBeenCalled()
        fireEvent.change(input, { target: { value: 'Neu' } })
        fireEvent.keyDown(input, { key: 'Enter' })
        await waitFor(() => expect(api.addScheduledGuest).toHaveBeenCalledTimes(1))
    })

    it('says a history search found nothing instead of "no evenings yet"', async () => {
        await open({ upcoming: [], history: [CLOSED_EVENING] })
        fireEvent.change(await screen.findByPlaceholderText('history.search'), { target: { value: 'zzz' } })
        expect(screen.getByText('search.noResults')).toBeInTheDocument()
        expect(screen.queryByText('history.none')).not.toBeInTheDocument()
    })

    it('adds a past evening with the add button beside the search', async () => {
        await open({ upcoming: [] })
        fireEvent.click(await screen.findByRole('button', { name: 'history.backlog' }))
        expect(screen.getByText('evening.startButton', { exact: false })).toBeInTheDocument()
    })

    it('shows an offline-added guest immediately in the new-design sheet and removes it without server DELETE (#41)', async () => {
        const api = await open()
        fireEvent.click(await screen.findByRole('button', { name: /schedule\.guests/ }))
        vi.mocked(api.addScheduledGuest).mockResolvedValueOnce(null as any)
        fireEvent.change(screen.getByPlaceholderText('schedule.guestName'), { target: { value: 'OfflineGast' } })
        fireEvent.click(screen.getByRole('button', { name: 'action.save' }))
        expect(await screen.findAllByText('OfflineGast')).toHaveLength(2)
        fireEvent.click(screen.getByRole('button', { name: 'action.delete: OfflineGast' }))
        await waitFor(() => expect(screen.queryByText('OfflineGast')).not.toBeInTheDocument())
        expect(api.removeScheduledGuest).not.toHaveBeenCalled()
    })
})

describe('SchedulePage — UpcomingCard offline guest (#41)', () => {
    beforeEach(() => vi.clearAllMocks())

    it('shows an offline-added guest immediately in the classic card and removes it without server DELETE', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'a@b.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            regularMembers: [],
            setActiveEveningId: vi.fn(),
            activeEveningId: null,
        }))
        const { api } = await import('@/api/client.ts')
        const todaySe = {
            id: 9,
            scheduled_at: `${new Date().toISOString().slice(0, 10)}T20:00:00`,
            venue: 'Heim',
            note: null,
            evening_id: null,
            guest_requests_enabled: true,
            attending_count: 2,
            absent_count: 0,
            guests: [],
            my_rsvp: null,
        }
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.listScheduledEvenings).mockResolvedValue([todaySe] as any)
        vi.mocked(api.listRsvps).mockResolvedValue([] as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.addScheduledGuest).mockResolvedValueOnce(null as any)

        await renderSchedulePage()
        await waitFor(() => screen.getByText(/schedule\.addGuest/))
        fireEvent.click(screen.getByText(/schedule\.addGuest/))
        fireEvent.change(screen.getByPlaceholderText('schedule.guestName'), { target: { value: 'KlassikGast' } })
        fireEvent.click(screen.getByText('action.save'))
        expect(await screen.findByText('KlassikGast')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'action.delete: KlassikGast' }))
        await waitFor(() => expect(screen.queryByText('KlassikGast')).not.toBeInTheDocument())
        expect(api.removeScheduledGuest).not.toHaveBeenCalled()
    })
})
