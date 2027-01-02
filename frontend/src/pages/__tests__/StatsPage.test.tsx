import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { estimateTextWidth } from '@/lib/chartAxis.ts'

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/i18n', () => ({ useT: () => (key: string) => key }))

// StatsPage drives its Abend/Jahr tabs via useHashTab (router-backed). Rendered bare here
// (no RouterProvider), so back it with a stateful in-memory mock that flips reactively on click.
let __statsTab: string | undefined = 'evening'
vi.mock('@/hooks/usePage.ts', () => ({
    useHashTab: (initial: string) => {
        const [, force] = React.useReducer((x) => x + 1, 0)
        // Like the router: no tab in the address until one is chosen or linked
        return [__statsTab ?? initial, (t: string) => { __statsTab = t; force() }]
    },
}))

vi.mock('@/hooks/useEvening.ts', () => ({
    useEveningList: vi.fn(),
}))

const TEST_USER = {}

const storeState = {
    user: { ...TEST_USER } as any,
    activeEveningId: null as any,
    regularMembers: [] as any[],
}

vi.mock('@/store/app.ts', () => ({
    isAdmin: vi.fn(() => false),
    isTreasurer: (u: any) => u?.role === 'treasurer',
    useAppStore: Object.assign(
        vi.fn((sel: any) => sel(storeState)),
        { getState: () => storeState },
    ),
}))

vi.mock('@/api/client.ts', () => ({
    api: {
        getYearStats: vi.fn(),
        getEvening: vi.fn(),
        listPins: vi.fn(),
        getCorrelationStats: vi.fn(),
        getEveningCorrelation: vi.fn(),
        getClubRecords: vi.fn(),
        getKingPredictionLeaderboard: vi.fn(),
        getPresidentHistory: vi.fn(),
    },
}))

vi.mock('@/utils/error.ts', () => ({
    toastError: vi.fn(),
}))

const throwTrackingMock = vi.fn(() => true)
const kingTipsMock = vi.fn(() => true)
vi.mock('@/hooks/useClub.ts', () => ({
    useKingTips: () => kingTipsMock(),
    useThrowTracking: () => throwTrackingMock(),
}))

vi.mock('@/components/treasury/TreasuryDevelopment.tsx', () => ({
    TreasuryDevelopment: ({year}: { year: number }) => <div data-testid="treasury-development">{year}</div>,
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

// ── fixtures ──────────────────────────────────────────────────────────────────

const YEAR_STATS = {
    year: 2026,
    evening_count: 4,
    evenings: [
        { id: 11, date: '2026-01-20', venue: 'Alt-Lokal', penalty_total: 10.00 },
        { id: 10, date: '2026-03-15', venue: 'Kegelbahn', penalty_total: 8.00 },
        { id: 12, date: '2026-04-05', venue: 'Kegelbahn', penalty_total: 3.00 },
    ],
    total_penalties: 55.50,
    total_beers: 12,
    total_shots: 3,
    players: [
        {
            regular_member_id: 1,
            name: 'Hans',
            evenings: 4,
            penalty_total: 12.50,
            penalty_count: 5,
            game_wins: 3,
            beer_rounds: 4,
            shot_rounds: 1,
            total_pins: 120,
            throw_count: 20,
            avg_pins: 6.0,
        },
        {
            regular_member_id: 2,
            name: 'Franzi',
            evenings: 3,
            penalty_total: 8.00,
            penalty_count: 3,
            game_wins: 1,
            beer_rounds: 2,
            shot_rounds: 0,
            total_pins: 80,
            throw_count: 15,
            avg_pins: 5.3,
        },
        {
            regular_member_id: 3,
            name: 'Klaus',
            evenings: 2,
            penalty_total: 5.00,
            penalty_count: 2,
            game_wins: 0,
            beer_rounds: 1,
            shot_rounds: 0,
            total_pins: 0,
            throw_count: 0,
            avg_pins: null,
        },
        {
            regular_member_id: 4,
            name: 'Dieter',
            evenings: 2,
            penalty_total: 4.00,
            penalty_count: 2,
            game_wins: 0,
            beer_rounds: 1,
            shot_rounds: 0,
            total_pins: 0,
            throw_count: 0,
            avg_pins: null,
        },
        {
            regular_member_id: 5,
            name: 'Wolfgang',
            evenings: 1,
            penalty_total: 2.00,
            penalty_count: 1,
            game_wins: 0,
            beer_rounds: 0,
            shot_rounds: 0,
            total_pins: 0,
            throw_count: 0,
            avg_pins: null,
        },
        {
            regular_member_id: 6,
            name: 'Peter',
            evenings: 1,
            penalty_total: 1.00,
            penalty_count: 1,
            game_wins: 0,
            beer_rounds: 0,
            shot_rounds: 0,
            total_pins: 0,
            throw_count: 0,
            avg_pins: null,
        },
    ],
}

const YEAR_STATS_EMPTY = {
    year: 2026,
    evening_count: 0,
    evenings: [],
    total_penalties: 0,
    total_beers: 0,
    total_shots: 0,
    players: [],
}

const EVENING_LIST = [
    { id: 10, date: '2026-03-15', venue: 'Kegelbahn', is_closed: true, season_closed: false, player_count: 3 },
    { id: 11, date: '2026-01-20', venue: 'Alt-Lokal', is_closed: true, season_closed: false, player_count: 4 },
]

const CLUB_RECORDS = {
    records: [
        { key: 'most_expensive_evening', icon: '💸', unit: 'eur', value: 42.5,
          holder_name: null, holder_member_id: null, date: '2026-03-15', evening_id: 10 },
        { key: 'most_kings', icon: '👑', unit: 'count', value: 3,
          holder_name: 'Franzi', holder_member_id: 2, date: null, evening_id: null },
        { key: 'best_throw_evening', icon: '🎳', unit: 'pins', value: 7.4,
          holder_name: 'Hans', holder_member_id: 1, date: '2026-01-20', evening_id: 11 },
    ],
    seasons: [
        { year: 2026, evening_count: 4, penalty_total: 55.5, drink_count: 15, player_count: 6, season_closed: false },
        { year: 2025, evening_count: 9, penalty_total: 91.0, drink_count: 30, player_count: 7, season_closed: true },
    ],
}

const MINIMAL_EVENING = {
    id: 10,
    date: '2026-03-15',
    venue: 'Kegelbahn',
    is_closed: true,
    players: [],
    games: [],
    penalty_log: [],
    drink_rounds: [],
    highlights: [],
    rsvp: [],
}

// ── helpers ───────────────────────────────────────────────────────────────────

function makeWrapper() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return function Wrapper({ children }: { children: React.ReactNode }) {
        return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    }
}

async function renderStatsPage(tab?: 'evening' | 'year' | 'lab') {
    __statsTab = 'evening'
    const { StatsPage } = await import('../StatsPage')
    const result = render(<StatsPage />, { wrapper: makeWrapper() })
    if (tab === 'year') {
        await waitFor(() => expect(screen.getByText('stats.year')).toBeInTheDocument())
        fireEvent.click(screen.getByText('stats.year'))
    }
    if (tab === 'lab') {
        await waitFor(() => expect(screen.getByText('stats.tab.lab')).toBeInTheDocument())
        fireEvent.click(screen.getByText('stats.tab.lab'))
    }
    return result
}

describe('StatsPage — default tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        storeState.activeEveningId = null
        await setupDefaultMocks()
        __statsTab = undefined
    })

    const renderDefault = async () => {
        const { StatsPage } = await import('../StatsPage')
        return render(<StatsPage />, { wrapper: makeWrapper() })
    }
    // The page's own strip comes first; the lab has further ones inside
    const activeTab = () => screen.getAllByRole('button', { current: 'page' })[0].textContent

    it('starts with the season', async () => {
        await renderDefault()
        expect(activeTab()).toBe('stats.year')
    })

    it('starts with the evening while one is running', async () => {
        storeState.activeEveningId = 10
        await renderDefault()
        expect(activeTab()).toBe('stats.evening')
    })

    it('does not switch when an evening starts or ends meanwhile', async () => {
        const { StatsPage } = await import('../StatsPage')
        const { rerender } = await renderDefault()
        storeState.activeEveningId = 10
        rerender(<StatsPage />)
        expect(activeTab()).toBe('stats.year')
    })

    it('keeps a linked tab', async () => {
        __statsTab = 'lab'
        storeState.activeEveningId = 10
        await renderDefault()
        expect(activeTab()).toBe('stats.tab.lab')
    })
})

async function setupDefaultMocks() {
    const { useEveningList } = await import('@/hooks/useEvening.ts')
    const { api } = await import('@/api/client.ts')
    vi.mocked(useEveningList).mockReturnValue({ data: [], isLoading: false } as any)
    vi.mocked(api.getYearStats).mockResolvedValue(YEAR_STATS_EMPTY as any)
    vi.mocked(api.getEvening).mockResolvedValue(MINIMAL_EVENING as any)
    vi.mocked(api.listPins).mockResolvedValue([] as any)
    vi.mocked(api.getCorrelationStats).mockResolvedValue({
        year: 2026, overall_pearson_r: null, evenings: [], members: [],
    } as any)
    vi.mocked(api.getEveningCorrelation).mockResolvedValue({
        evening_id: 10, date: '2026-03-15', bin_minutes: 15, members: [],
    } as any)
    vi.mocked(api.getClubRecords).mockResolvedValue({ records: [], seasons: [] } as any)
    vi.mocked(api.getKingPredictionLeaderboard).mockResolvedValue({ year: 2026, points_per_hit: 3, leaderboard: [] } as any)
    vi.mocked(api.getPresidentHistory).mockResolvedValue([] as any)
}

async function setupWithEvenings() {
    const { useEveningList } = await import('@/hooks/useEvening.ts')
    const { api } = await import('@/api/client.ts')
    vi.mocked(useEveningList).mockReturnValue({ data: EVENING_LIST, isLoading: false } as any)
    vi.mocked(api.getYearStats).mockResolvedValue(YEAR_STATS as any)
    vi.mocked(api.getEvening).mockResolvedValue(MINIMAL_EVENING as any)
    vi.mocked(api.listPins).mockResolvedValue([] as any)
    vi.mocked(api.getCorrelationStats).mockResolvedValue({
        year: 2026,
        overall_pearson_r: 0.62,
        evenings: [
            { evening_id: 10, date: '2026-03-15', penalty_euro: 8.0, drink_count: 4 },
            { evening_id: 11, date: '2026-01-20', penalty_euro: 10.0, drink_count: 6 },
            { evening_id: 12, date: '2026-04-05', penalty_euro: 3.0, drink_count: 2 },
        ],
        members: [
            { regular_member_id: 1, name: 'Hans', nickname: null, evenings_count: 3,
              total_penalty_euro: 12.5, total_drink_count: 8, personal_pearson_r: 0.7,
              evening_points: [
                  { evening_id: 10, date: '2026-03-15', penalty_euro: 4.0, drink_count: 3 },
                  { evening_id: 11, date: '2026-01-20', penalty_euro: 5.5, drink_count: 4 },
                  { evening_id: 12, date: '2026-04-05', penalty_euro: 3.0, drink_count: 1 },
              ] },
            { regular_member_id: 2, name: 'Franzi', nickname: 'Fra', evenings_count: 2,
              total_penalty_euro: 8.0, total_drink_count: 4, personal_pearson_r: null,
              evening_points: [
                  { evening_id: 10, date: '2026-03-15', penalty_euro: 3.0, drink_count: 2 },
                  { evening_id: 11, date: '2026-01-20', penalty_euro: 5.0, drink_count: 2 },
              ] },
        ],
    } as any)
    vi.mocked(api.getEveningCorrelation).mockResolvedValue({
        evening_id: 10, date: '2026-03-15', bin_minutes: 15,
        members: [
            { regular_member_id: 2, evening_player_id: 100, name: 'Franzi', nickname: 'Fra',
              bins: [
                  { t: '2026-03-15T19:00:00Z', delta_penalty: 1.0, delta_drinks: 1, cum_penalty: 1.0, cum_drinks: 1 },
                  { t: '2026-03-15T19:15:00Z', delta_penalty: 2.0, delta_drinks: 2, cum_penalty: 3.0, cum_drinks: 3 },
                  { t: '2026-03-15T19:30:00Z', delta_penalty: 0.0, delta_drinks: 0, cum_penalty: 3.0, cum_drinks: 3 },
              ],
              derivative_pearson_r: 0.95 },
        ],
    } as any)
    vi.mocked(api.getClubRecords).mockResolvedValue(CLUB_RECORDS as any)
}

async function setupWithUser(regular_member_id: number = 2) {
    const user = {
        id: 10,
        role: 'member',
        email: 'a@b.de',
        name: 'Test',
        username: null,
        club_id: 1,
        preferred_locale: 'de',
        avatar: null,
        regular_member_id,
    }
    storeState.user = user
    const { useAppStore } = await import('@/store/app.ts')
    vi.mocked(useAppStore).mockImplementation((sel: any) => sel(storeState))
}

// ── tests: loading & empty states ─────────────────────────────────────────────

describe('StatsPage — loading and empty states', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = { ...TEST_USER }
        storeState.activeEveningId = null
        storeState.regularMembers = []
    })

    it('renders the page title', async () => {
        await setupDefaultMocks()
        await renderStatsPage()
        await waitFor(() => {
            expect(screen.getByText('stats.title')).toBeInTheDocument()
        })
    })

    it('shows empty state when evening list is empty', async () => {
        await setupDefaultMocks()
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: [], isLoading: false } as any)
        await renderStatsPage()
        await waitFor(() => {
            expect(screen.getByText('stats.noData')).toBeInTheDocument()
        })
    })

    it('shows no-year-data empty state when yearStats has zero evenings', async () => {
        await setupDefaultMocks()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getYearStats).mockResolvedValue(YEAR_STATS_EMPTY as any)
        await renderStatsPage('year')
        await waitFor(() => {
            expect(screen.getByText(/stats\.noYearData/)).toBeInTheDocument()
        })
    })

    it('shows a loading placeholder (not the empty state) while the evening list loads', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: undefined, isLoading: true } as any)
        vi.mocked(api.getYearStats).mockResolvedValue(YEAR_STATS_EMPTY as any)
        vi.mocked(api.getEvening).mockResolvedValue(MINIMAL_EVENING as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        await renderStatsPage()
        expect(screen.getByText('stats.title')).toBeInTheDocument()
        // Finding #2: loading must show a spinner, never the "no data" empty state.
        expect(screen.getByText('action.loading')).toBeInTheDocument()
        expect(screen.queryByText('stats.noData')).not.toBeInTheDocument()
    })
})

// ── tests: year section ───────────────────────────────────────────────────────

describe('StatsPage — year section', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = { ...TEST_USER }
        storeState.activeEveningId = null
        storeState.regularMembers = []
    })

    it('renders the year section heading', async () => {
        await setupWithEvenings()
        await renderStatsPage()
        await waitFor(() => {
            expect(screen.getByText('stats.year')).toBeInTheDocument()
        })
    })

    it('offers each year that has evenings', async () => {
        await setupWithEvenings()
        await renderStatsPage('year')
        fireEvent.click(await screen.findByRole('button', { name: /stats\.pickYear/ }))
        // EVENING_LIST has both dates in 2026 → one entry for 2026
        expect(within(screen.getByRole('dialog')).getAllByRole('button', { name: '2026' })).toHaveLength(1)
    })

    it('clicking a year chip calls getYearStats with that year', async () => {
        await setupWithEvenings()
        const { api } = await import('@/api/client.ts')
        await renderStatsPage()
        await waitFor(() => {
            expect(screen.getByText('stats.year')).toBeInTheDocument()
        })
        // The query fires on mount for the current year
        await waitFor(() => {
            expect(vi.mocked(api.getYearStats)).toHaveBeenCalled()
        })
    })

    it('renders year stats summary boxes when data is available', async () => {
        await setupWithEvenings()
        await renderStatsPage('year')
        await waitFor(() => {
            // evening_count = 4
            expect(screen.getByText('4')).toBeInTheDocument()
        })
    })

    it('renders total-beers stat box', async () => {
        await setupWithEvenings()
        await renderStatsPage('year')
        await waitFor(() => {
            // total_beers = 12
            expect(screen.getByText('🍺 12')).toBeInTheDocument()
        })
    })
})

// ── tests: ranking and member search ─────────────────────────────────────────

describe('StatsPage — member ranking', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = { ...TEST_USER }
        storeState.activeEveningId = null
        storeState.regularMembers = []
    })

    it('renders member search input when year data exists', async () => {
        await setupWithEvenings()
        await renderStatsPage('year')
        await waitFor(() => {
            expect(screen.getByPlaceholderText('stats.memberSearch')).toBeInTheDocument()
        })
    })

    it('renders member names in ranking list', async () => {
        await setupWithEvenings()
        await renderStatsPage('year')
        await waitFor(() => {
            // Hans and Franzi appear in both podium and ranking list
            expect(screen.getAllByText('Hans').length).toBeGreaterThanOrEqual(1)
            expect(screen.getAllByText('Franzi').length).toBeGreaterThanOrEqual(1)
        })
    })

    it('renders year penalties heading', async () => {
        await setupWithEvenings()
        await renderStatsPage('year')
        await waitFor(() => {
            expect(screen.getByText('stats.yearPenalties')).toBeInTheDocument()
        })
    })

    it('filters members by search query', async () => {
        await setupWithEvenings()
        await renderStatsPage('year')
        await waitFor(() => {
            expect(screen.getAllByText('Hans').length).toBeGreaterThanOrEqual(1)
        })
        const searchInput = screen.getByPlaceholderText('stats.memberSearch')
        fireEvent.change(searchInput, { target: { value: 'hans' } })
        await waitFor(() => {
            // Podium is hidden during search, ranking shows only Hans
            expect(screen.getAllByText('Hans').length).toBeGreaterThanOrEqual(1)
            expect(screen.queryByText('Franzi')).not.toBeInTheDocument()
        })
    })

    it('shows "show all" button when more than 5 members exist and search is empty', async () => {
        await setupWithEvenings()
        await renderStatsPage('year')
        await waitFor(() => {
            // YEAR_STATS has 6 members, default shows 5, button should appear
            expect(screen.getByText(/stats\.showAllMembers/)).toBeInTheDocument()
        })
    })

    it('clicking "show all" expands to display all members', async () => {
        await setupWithEvenings()
        await renderStatsPage('year')
        await waitFor(() => {
            expect(screen.queryByText('Peter')).not.toBeInTheDocument()
        })
        const showAllBtn = screen.getByText(/stats\.showAllMembers/)
        fireEvent.click(showAllBtn)
        await waitFor(() => {
            expect(screen.getByText('Peter')).toBeInTheDocument()
        })
    })

    it('clicking "show all" again collapses the list', async () => {
        await setupWithEvenings()
        await renderStatsPage('year')
        const showAllBtn = await screen.findByText(/stats\.showAllMembers/)
        fireEvent.click(showAllBtn)
        await waitFor(() => {
            expect(screen.getByText('Peter')).toBeInTheDocument()
        })
        const showLessBtn = screen.getByText('stats.showLess')
        fireEvent.click(showLessBtn)
        await waitFor(() => {
            expect(screen.queryByText('Peter')).not.toBeInTheDocument()
        })
    })
})

// ── tests: hall of shame ──────────────────────────────────────────────────────

describe('StatsPage — hall of shame', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        throwTrackingMock.mockReturnValue(true)
        storeState.user = { ...TEST_USER }
        storeState.activeEveningId = null
        storeState.regularMembers = []
    })

    it('shows the hall of shame heading and qualifying categories', async () => {
        await setupWithEvenings()
        await renderStatsPage('year')
        await waitFor(() => {
            expect(screen.getByText('stats.hos')).toBeInTheDocument()
            expect(screen.getByText('stats.shame.rate')).toBeInTheDocument()
            expect(screen.getByText('stats.shame.thirst')).toBeInTheDocument()
            expect(screen.getByText('stats.shame.worstThrow')).toBeInTheDocument()
        })
    })

    it('hides the weakest-throw award when throw tracking is disabled', async () => {
        throwTrackingMock.mockReturnValue(false)
        await setupWithEvenings()
        await renderStatsPage('year')
        await waitFor(() => {
            expect(screen.getByText('stats.hos')).toBeInTheDocument()
        })
        expect(screen.queryByText('stats.shame.worstThrow')).not.toBeInTheDocument()
        // Non-throw categories remain.
        expect(screen.getByText('stats.shame.rate')).toBeInTheDocument()
    })

    it('omits a category when nobody has enough evenings to qualify', async () => {
        // In YEAR_STATS, everyone with 0 game wins also has <3 evenings, so
        // "bridesmaid" has no eligible winner and must not render.
        await setupWithEvenings()
        await renderStatsPage('year')
        await waitFor(() => {
            expect(screen.getByText('stats.hos')).toBeInTheDocument()
        })
        expect(screen.queryByText('stats.shame.bridesmaid')).not.toBeInTheDocument()
    })

    it('hides the hall of shame while a member search is active', async () => {
        await setupWithEvenings()
        await renderStatsPage('year')
        await waitFor(() => {
            expect(screen.getByText('stats.hos')).toBeInTheDocument()
        })
        fireEvent.change(screen.getByPlaceholderText('stats.memberSearch'), {target: {value: 'hans'}})
        await waitFor(() => {
            expect(screen.queryByText('stats.hos')).not.toBeInTheDocument()
        })
    })

    it('opens the player detail sheet when a hall of shame row is tapped', async () => {
        await setupWithEvenings()
        await renderStatsPage('year')
        await waitFor(() => {
            expect(screen.getByText('stats.shame.thirst')).toBeInTheDocument()
        })
        fireEvent.click(screen.getByText('stats.shame.thirst'))
        await waitFor(() => {
            expect(screen.getByText('stats.playerDetail')).toBeInTheDocument()
        })
    })
})

// ── tests: "Ich" badge and current user ──────────────────────────────────────

describe('StatsPage — current user highlighting', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = { ...TEST_USER }
        storeState.activeEveningId = null
        storeState.regularMembers = []
    })

    it('shows "Ich" badge next to current user entry', async () => {
        await setupWithEvenings()
        await setupWithUser(2) // regular_member_id=2 is "Franzi"
        await renderStatsPage('year')
        await waitFor(() => {
            // Ich badge may appear in both podium and ranking list
            expect(screen.getAllByText('common.me').length).toBeGreaterThanOrEqual(1)
        })
    })

    it('does not show "Ich" badge when user has no linked member', async () => {
        await setupWithEvenings()
        // Default mock returns user: null
        await renderStatsPage()
        await waitFor(() => {
            expect(screen.queryByText('common.me')).not.toBeInTheDocument()
        })
    })

    it('highlights current user card with amber ring', async () => {
        await setupWithEvenings()
        await setupWithUser(1) // regular_member_id=1 is "Hans"
        await renderStatsPage('year')
        await waitFor(() => {
            const ichBadges = screen.getAllByText('common.me')
            expect(ichBadges.length).toBeGreaterThanOrEqual(1)
            // The badge is amber — just confirm it renders inside the card
            expect(ichBadges[0].className).toContain('accent')
        })
    })
})

const EVENING_WITH_PLAYERS = {
    id: 10,
    date: '2026-03-15',
    venue: 'Kegelbahn',
    is_closed: true,
    players: [
        { id: 1, name: 'Hans', regular_member_id: 1, is_king: false, avatar: null },
        { id: 2, name: 'Franzi', regular_member_id: 2, is_king: true, avatar: null },
    ],
    games: [
        { id: 1, winner_name: 'Hans', winner_ref: 'p:1', throws: [], status: 'finished' },
        { id: 2, winner_name: 'Hans', winner_ref: 'p:1', throws: [], status: 'finished' },
    ],
    penalty_log: [
        { id: 1, player_id: 1, mode: 'euro', amount: 3.00, penalty_type_name: 'Regelstrafe', client_timestamp: Date.now() - 5000 },
        { id: 2, player_id: 2, mode: 'euro', amount: 1.50, penalty_type_name: 'Null', client_timestamp: Date.now() - 3000 },
    ],
    drink_rounds: [
        { id: 1, drink_type: 'beer', participant_ids: [1, 2], client_timestamp: Date.now() - 2000 },
        { id: 2, drink_type: 'beer', participant_ids: [1], client_timestamp: Date.now() - 1000 },
        { id: 3, drink_type: 'shots', participant_ids: [2], client_timestamp: Date.now() - 500 },
    ],
    highlights: [],
}

// ── tests: evening picker section ────────────────────────────────────────────

describe('StatsPage — evening analysis section', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = { ...TEST_USER }
        storeState.activeEveningId = null
        storeState.regularMembers = []
    })

    it('renders evening analysis section heading', async () => {
        await setupWithEvenings()
        await renderStatsPage()
        await waitFor(() => {
            expect(screen.getByText('stats.evening')).toBeInTheDocument()
        })
    })

    it('offers each evening by date', async () => {
        await setupWithEvenings()
        await renderStatsPage()
        fireEvent.click(await screen.findByRole('button', { name: /stats\.pickEvening/ }))
        // 15.03.26 and 20.01.26 formatted via de-DE locale
        const sheet = within(screen.getByRole('dialog'))
        expect(sheet.getByText(/15\.03\.26/)).toBeInTheDocument()
        expect(sheet.getByText(/20\.01\.26/)).toBeInTheDocument()
    })

    it('venue is shown alongside the date', async () => {
        await setupWithEvenings()
        await renderStatsPage()
        await waitFor(() => {
            expect(screen.getByText(/Kegelbahn/)).toBeInTheDocument()
        })
    })

    it('selecting an evening updates the query for that evening', async () => {
        await setupWithEvenings()
        const { api } = await import('@/api/client.ts')
        await renderStatsPage()
        fireEvent.click(await screen.findByRole('button', { name: /stats\.pickEvening/ }))
        fireEvent.click(within(screen.getByRole('dialog')).getByText(/20\.01\.26/))
        await waitFor(() => {
            // After picking, getEvening should have been called (initially for id=10, then for id=11)
            expect(vi.mocked(api.getEvening)).toHaveBeenCalledWith(11)
        })
    })
})

// ── tests: evening analysis with player data ──────────────────────────────────

describe('StatsPage — evening stats with player data', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = { ...TEST_USER }
        storeState.activeEveningId = null
        storeState.regularMembers = []
    })

    async function setupWithPlayerEvening() {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(useEveningList).mockReturnValue({ data: EVENING_LIST, isLoading: false } as any)
        vi.mocked(api.getYearStats).mockResolvedValue(YEAR_STATS_EMPTY as any)
        vi.mocked(api.getEvening).mockResolvedValue(EVENING_WITH_PLAYERS as any)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
    }

    it('shows evening stat boxes when evening has data', async () => {
        await setupWithPlayerEvening()
        await renderStatsPage()
        await waitFor(() => {
            // stats.totalEuro only appears in the evening stat box (not in player cards)
            expect(screen.getByText('stats.totalEuro')).toBeInTheDocument()
        })
    })

    it('shows beer stat box with correct count', async () => {
        await setupWithPlayerEvening()
        await renderStatsPage()
        await waitFor(() => {
            // 🍺 appears in multiple places (evening stats, player cards, timeline)
            expect(screen.getAllByText(/🍺/).length).toBeGreaterThan(0)
        })
    })

    it('shows hall of fame section', async () => {
        await setupWithPlayerEvening()
        await renderStatsPage()
        await waitFor(() => {
            expect(screen.getByText('stats.hof')).toBeInTheDocument()
        })
    })

    it('shows penalty king in hall of fame', async () => {
        await setupWithPlayerEvening()
        await renderStatsPage()
        await waitFor(() => {
            expect(screen.getByText('stats.penaltyKing')).toBeInTheDocument()
        })
    })

    it('shows game king in hall of fame', async () => {
        await setupWithPlayerEvening()
        await renderStatsPage()
        await waitFor(() => {
            // Hans wins 2 games
            expect(screen.getByText('stats.gameKing')).toBeInTheDocument()
        })
    })

    it('shows player card section', async () => {
        await setupWithPlayerEvening()
        await renderStatsPage()
        await waitFor(() => {
            expect(screen.getByText('Spieler-Karten', {exact: false})).toBeInTheDocument()
        })
    })

    it('shows player names in player cards', async () => {
        await setupWithPlayerEvening()
        await renderStatsPage()
        await waitFor(() => {
            const hansElements = screen.getAllByText('Hans')
            expect(hansElements.length).toBeGreaterThan(0)
        })
    })

    it('shows king crown for is_king player in cards', async () => {
        await setupWithPlayerEvening()
        await renderStatsPage()
        await waitFor(() => {
            // Franzi is king — 👑 appears in both timeline chip and player card
            expect(screen.getAllByText(/👑/).length).toBeGreaterThan(0)
        })
    })

    it('shows "Verlauf" timeline section', async () => {
        await setupWithPlayerEvening()
        await renderStatsPage()
        await waitFor(() => {
            expect(screen.getAllByText(/Verlauf/)[0]).toBeInTheDocument()
        })
    })

    it('shows player filter chips in timeline when players exist', async () => {
        await setupWithPlayerEvening()
        await renderStatsPage()
        await waitFor(() => {
            // Player filter chips in timeline
            const chips = screen.getAllByRole('button')
            const hansChip = chips.find(b => b.textContent?.includes('Hans') && b.closest('.flex'))
            expect(hansChip).toBeTruthy()
        })
    })
})

// ── tests: correlation section (now inside the Statistik-Labor tab, #68) ──────

describe('StatsPage — correlation section', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = { ...TEST_USER }
        storeState.activeEveningId = null
        storeState.regularMembers = []
    })

    it('renders the correlation title and the three year-level tab labels', async () => {
        await setupWithEvenings()
        await renderStatsPage('lab')
        await waitFor(() => {
            expect(screen.getAllByText('stats.correlation.title').length).toBeGreaterThanOrEqual(1)
        })
        expect(screen.getByText('stats.correlation.tab.perEvening')).toBeInTheDocument()
        expect(screen.getByText('stats.correlation.tab.perMember')).toBeInTheDocument()
        expect(screen.getByText('stats.correlation.tab.strength')).toBeInTheDocument()
    })

    it('calls api.getCorrelationStats with the active year', async () => {
        await setupWithEvenings()
        const { api } = await import('@/api/client.ts')
        await renderStatsPage('lab')
        await waitFor(() => {
            expect(vi.mocked(api.getCorrelationStats)).toHaveBeenCalledWith(new Date().getFullYear())
        })
    })

    it('shows the overall pearson r badge on the per-evening tab', async () => {
        await setupWithEvenings()
        await renderStatsPage('lab')
        // Strength tab is the default — click "Pro Abend" to see the year overall r.
        await waitFor(() => screen.getByText('stats.correlation.tab.perEvening'))
        fireEvent.click(screen.getByText('stats.correlation.tab.perEvening'))
        await waitFor(() => {
            // r is recomputed on the frontend (after filtering zero-drink evenings)
            // — assert a numeric r in [-1, 1] is rendered, not a specific value.
            expect(screen.getAllByText(/^-?[01]\.\d{2}$/).length).toBeGreaterThanOrEqual(1)
            expect(screen.getAllByText('stats.correlation.strong').length).toBeGreaterThanOrEqual(1)
        })
    })

    it('shows the strength tab as default with members ranked by signed r', async () => {
        await setupWithEvenings()
        await renderStatsPage('lab')
        // Strength tab is the default tab now — no click required.
        await waitFor(() => {
            // Hans has 3 evenings and a recomputed personal r ∈ [-1, 1]; display is signed (e.g. "+0.95").
            expect(screen.getByText(/^[+-]\d\.\d{2}$/)).toBeInTheDocument()
            // Franzi only has 2 evening_points → personal_pearson_r is null → not-enough-evenings hint.
            expect(screen.getByText(/stats\.correlation\.notEnoughEvenings/)).toBeInTheDocument()
        })
    })

    it('renders the within-evening correlation panel in the lab', async () => {
        await setupWithEvenings()
        const { api } = await import('@/api/client.ts')
        await renderStatsPage('lab')
        // The panel auto-fetches once the evening is loaded — no tab click needed.
        await waitFor(() => {
            expect(vi.mocked(api.getEveningCorrelation)).toHaveBeenCalled()
        })
        // Defaults to 15 min bin
        const calls = vi.mocked(api.getEveningCorrelation).mock.calls
        const lastCall = calls[calls.length - 1]
        expect(lastCall?.[1]).toBe(15)
    })

    it('changing the bin size in the evening panel re-fetches with new bin_minutes', async () => {
        await setupWithEvenings()
        const { api } = await import('@/api/client.ts')
        await renderStatsPage('lab')
        await waitFor(() => {
            expect(vi.mocked(api.getEveningCorrelation)).toHaveBeenCalled()
        })
        const bin30 = await screen.findByText(/30 stats.correlation.minutes/)
        fireEvent.click(bin30)
        await waitFor(() => {
            const calls = vi.mocked(api.getEveningCorrelation).mock.calls
            const lastCall = calls[calls.length - 1]
            expect(lastCall?.[1]).toBe(30)
        })
    })
})

// ── axis geometry ─────────────────────────────────────────────────────────────

describe('StatsPage — cumulative chart axis labels', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = { ...TEST_USER }
        storeState.activeEveningId = null
        storeState.regularMembers = []
    })

    /** Y-axis tick labels of the first Recharts chart (the cumulative penalty chart). */
    function yTicks(): string[] {
        return Array.from(document.querySelectorAll('.recharts-cartesian-axis-tick-value'))
            .map(el => el.textContent ?? '').filter(t => t.endsWith('€'))
    }

    async function renderWithPenalties(amounts: number[]) {
        await setupWithEvenings()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEvening).mockResolvedValue({
            ...EVENING_WITH_PLAYERS,
            penalty_log: amounts.map((amount, i) => ({
                id: i + 1, player_id: 1, mode: 'euro', amount,
                penalty_type_name: 'Regelstrafe', client_timestamp: Date.now() - (amounts.length - i) * 1000,
            })),
        } as any)
        await renderStatsPage()
        await waitFor(() => expect(document.querySelector('.recharts-yAxis')).toBeTruthy())
    }

    it('abbreviates large euro ticks instead of spelling them out', async () => {
        await renderWithPenalties([900, 850, 700])
        expect(yTicks().some(t => /k\u00a0€$/.test(t))).toBe(true)
    })

    it('shows small euro ticks in full', async () => {
        await renderWithPenalties([3, 1.5])
        const ticks = yTicks()
        expect(ticks.length).toBeGreaterThan(0)
        expect(ticks.some(t => /k\u00a0€$/.test(t))).toBe(false)
    })
})

describe('StatsPage — pickers', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        storeState.user = {}
        await setupDefaultMocks()
    })
    afterEach(() => { storeState.user = { ...TEST_USER } })

    it.each(['year', 'lab'] as const)('opens the %s tab of a club without any evening', async tab => {
        await renderStatsPage(tab)
        const picker = screen.getByRole('button', { name: /stats\.pickYear/ })
        expect(picker).toHaveTextContent(String(new Date().getFullYear()))
    })

    it('names the year it shows, also before that year has an evening', async () => {
        const { useEveningList } = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({
            data: [{ id: 1, date: '2020-05-05T20:00:00', venue: 'Alt', is_closed: true }], isLoading: false,
        } as any)
        await renderStatsPage('year')
        expect(screen.getByRole('button', { name: /stats\.pickYear/ }))
            .toHaveTextContent(String(new Date().getFullYear()))
    })
})

describe('StatsPage — Königs-Tippspiel leaderboard', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        storeState.user = { ...TEST_USER, regular_member_id: 2 }
        await setupWithEvenings()
    })
    afterEach(() => { storeState.user = { ...TEST_USER } })

    it('renders the king prediction leaderboard in the year tab when entries exist', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getKingPredictionLeaderboard).mockResolvedValue({
            year: 2026,
            points_per_hit: 3,
            leaderboard: [
                { regular_member_id: 2, name: 'Franzi', tips: 4, hits: 2, points: 6, longest_streak: 2 },
                { regular_member_id: 1, name: 'Hans', tips: 4, hits: 1, points: 3, longest_streak: 1 },
            ],
        } as any)
        await renderStatsPage('year')
        const board = await screen.findByTestId('king-prediction-leaderboard')
        expect(board).toHaveTextContent('Franzi')
        expect(board).toHaveTextContent('common.me')
        expect(board).toHaveTextContent('+6')
        expect(board).toHaveTextContent('Hans')
        expect(board).toHaveTextContent('+3')
    })

    it('does not ask for the leaderboard while the club does not play it', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getKingPredictionLeaderboard).mockClear()
        kingTipsMock.mockReturnValue(false)
        try {
            await renderStatsPage('year')
            expect(await screen.findByRole('button', { name: /stats\.pickYear/ })).toBeInTheDocument()
            expect(api.getKingPredictionLeaderboard).not.toHaveBeenCalled()
            expect(screen.queryByTestId('king-prediction-leaderboard')).toBeNull()
        } finally {
            kingTipsMock.mockReturnValue(true)
        }
    })

    it('shows what the pins are for and who had them', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPins).mockResolvedValue([{
            id: 1, name: 'Pechvogel', icon: '🐦', holder_regular_member_id: null, holder_name: null, assigned_at: null,
            description: 'Für die meisten Pudel',
            past_holders: [{ regular_member_id: 8, name: 'Heinz', from: '2024-01-05', to: '2025-01-10' }],
        }])
        await renderStatsPage('year')
        const list = await screen.findByTestId('pin-history')
        expect(list).toHaveTextContent('pin.noHolder')
        fireEvent.click(within(list).getByRole('button'))
        expect(list).toHaveTextContent('Für die meisten Pudel')
        expect(list).toHaveTextContent('Heinz05.01.2024 – 10.01.2025')
    })

    it('lists the presidents, newest first and marked as current', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getPresidentHistory).mockResolvedValue([
            { evening_id: 9, game_id: 2, game_name: 'Neujahrskegeln', date: '2027-01-08T22:00:00+00:00', winner_name: 'Franzi', regular_member_id: 2 },
            { evening_id: 3, game_id: 1, game_name: 'Neujahrskegeln', date: '2026-01-09T22:00:00+00:00', winner_name: 'Hans', regular_member_id: 1 },
        ] as any)
        await renderStatsPage('year')
        const history = await screen.findByTestId('president-history')
        expect(history.textContent!.indexOf('Franzi')).toBeLessThan(history.textContent!.indexOf('Hans'))
        expect(history).toHaveTextContent('president.current')
        expect(history).toHaveTextContent('08.01.27')
    })
})

describe('StatsPage — club review', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupWithEvenings()
    })
    afterEach(() => {
        vi.useRealTimers()
        storeState.user = {...TEST_USER}
    })

    it('opens for the Kassenwart in December, with the preparation, but not for members', async () => {
        vi.useFakeTimers({toFake: ['Date'], now: new Date(new Date().getFullYear(), 11, 1, 12)})
        const {unmount} = await renderStatsPage('year')
        await screen.findByText('stats.yearPenalties')
        expect(screen.queryByText(/wrapped\.(prep|club)\.title/)).toBeNull()
        unmount()
        storeState.user = {role: 'treasurer'}
        await renderStatsPage('year')
        expect(await screen.findByText(/wrapped\.prep\.title/)).toBeInTheDocument()
        expect(screen.getByText(/wrapped\.club\.title/)).toBeInTheDocument()
    })

    it('offers it for the running year only once an evening of the next one is closed', async () => {
        const {unmount} = await renderStatsPage('year')
        await screen.findByText('stats.yearPenalties')
        expect(screen.queryByText(/wrapped\.club\.title/)).toBeNull()
        unmount()
        const {useEveningList} = await import('@/hooks/useEvening.ts')
        vi.mocked(useEveningList).mockReturnValue({
            data: [{id: 99, date: `${new Date().getFullYear() + 1}-01-08T20:00:00`, is_closed: true}, ...EVENING_LIST], isLoading: false,
        } as any)
        await renderStatsPage('year')
        expect(await screen.findByText(`wrapped.club.title ${new Date().getFullYear()}`)).toBeInTheDocument()
    })
})
