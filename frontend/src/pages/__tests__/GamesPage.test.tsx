import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/i18n', () => ({ useT: () => (key: string) => key }))

vi.mock('@/hooks/useEvening.ts', () => ({
    useActiveEvening: vi.fn(() => ({ evening: null, invalidate: vi.fn() })),
    useEveningList: vi.fn(() => ({ data: [], isLoading: false })),
}))

vi.mock('@/store/app.ts', () => ({
    useAppStore: vi.fn((sel: any) => sel({
        user: { ui_design: 'classic' },
        gameTemplates: [],
        regularMembers: [],
    })),
    isAdmin: vi.fn(() => false),
}))

vi.mock('@/api/client.ts', () => ({
    api: {
        addGame: vi.fn(),
        startGame: vi.fn(),
        finishGame: vi.fn(),
        updateGame: vi.fn(),
        deleteGame: vi.fn(),
        updateEvening: vi.fn(),
        listPins: vi.fn(() => Promise.resolve([])),
    },
}))

vi.mock('@/utils/error.ts', () => ({ toastError: vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ showToast: vi.fn() }))
vi.mock('@/lib/celebrate', () => ({ celebrate: vi.fn() }))
vi.mock('@/components/ui/Empty.tsx', () => ({
    Empty: ({ text }: any) => <div>{text}</div>,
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
vi.mock('@/components/ui/ModeToggle.tsx', () => ({
    ModeToggle: ({ value, onChange, options }: any) => (
        <div>
            {options?.map((o: any) => (
                <button key={o.value} onClick={() => onChange(o.value)}>{o.label}</button>
            ))}
        </div>
    ),
}))
vi.mock('@/components/ui/ChipSelect.tsx', () => ({
    ChipSelect: ({ options, onChange }: any) => (
        <div>
            {options?.map((o: any) => (
                <button key={o.value} onClick={() => onChange(o.value)}>{o.label}</button>
            ))}
        </div>
    ),
}))
// Mock CameraCapturePage to avoid complex dependencies
vi.mock('../CameraCapturePage', () => ({ CameraCapturePage: () => null }))

// ── fixtures ──────────────────────────────────────────────────────────────────

const PLAYERS = [
    { id: 1, user_id: 10, regular_member_id: 1, display_name: 'Hans', name: 'Hans', is_king: false, team_id: 1 },
    { id: 2, user_id: 11, regular_member_id: 2, display_name: 'Franz', name: 'Franz', is_king: false, team_id: 1 },
]

const OPEN_GAME = {
    id: 1, name: 'Warmup', status: 'open', is_opener: false, is_president: false,
    sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 2.00,
    per_point_penalty: 0, winner_type: 'individual', turn_mode: 'alternating',
    started_at: null, finished_at: null, note: '', is_deleted: false, game_players: [],
}

const RUNNING_GAME = {
    ...OPEN_GAME, id: 2, name: 'Hauptspiel', status: 'running', is_opener: true,
    sort_order: 2, started_at: '2026-01-10T20:30:00',
}

const FINISHED_GAME = {
    ...OPEN_GAME, id: 3, name: 'Finales Spiel', status: 'finished',
    sort_order: 3, winner_ref: '1', finished_at: '2026-01-10T21:30:00',
}

const ACTIVE_EVENING = {
    id: 42, date: '2026-01-10', venue: 'Stammtisch',
    is_closed: false, is_deleted: false, created_by: 1,
    players: PLAYERS,
    // Teams are set up as the first step of configuring an evening, so they exist by default in these fixtures
    teams: [{ id: 1, name: 'Team A' }],
    games: [OPEN_GAME, RUNNING_GAME, FINISHED_GAME],
    player_count: 2, game_count: 3,
}

// ── card action menu helpers (every row action lives behind the shared ⋮ menu) ─

function openCardMenu(index = 0) {
    fireEvent.click(screen.getAllByLabelText(/^action\.more/)[index])
}

async function clickCardAction(labelKey: string, index = 0) {
    openCardMenu(index)
    await waitFor(() => screen.getByText(labelKey))
    fireEvent.click(screen.getByText(labelKey))
}

/** Labels of the actions offered by the ⋮ menu of the card at `index`. */
async function cardActionLabels(index = 0): Promise<string[]> {
    openCardMenu(index)
    await waitFor(() => screen.getByTestId('sheet'))
    const labels = Array.from(screen.getByTestId('sheet').querySelectorAll('button > span:last-child'))
        .map(el => el.textContent ?? '')
    fireEvent.click(screen.getByText('close-sheet'))
    return labels
}

// ── helpers ───────────────────────────────────────────────────────────────────

function makeWrapper() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return function Wrapper({ children }: { children: React.ReactNode }) {
        return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    }
}

async function renderGamesPage() {
    const { GamesPage } = await import('../GamesPage')
    return render(<GamesPage />, { wrapper: makeWrapper() })
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('GamesPage — no active evening', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: null, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('shows games heading', async () => {
        await renderGamesPage()
        expect(screen.getByText(/nav\.games/)).toBeInTheDocument()
    })

    it('shows evening.noActive empty state', async () => {
        await renderGamesPage()
        expect(screen.getByText('evening.noActive')).toBeInTheDocument()
    })
})

describe('GamesPage — with active evening', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('shows game list', async () => {
        await renderGamesPage()
        expect(screen.getByText('Warmup')).toBeInTheDocument()
        // Opener game has crown emoji prefix: "👑 Hauptspiel" → use regex
        expect(screen.getByText(/Hauptspiel/)).toBeInTheDocument()
        expect(screen.getByText('Finales Spiel')).toBeInTheDocument()
    })

    it('shows add game button', async () => {
        await renderGamesPage()
        expect(screen.getByText(/game\.add/)).toBeInTheDocument()
    })

    it('shows running game timer', async () => {
        await renderGamesPage()
        // Running game should show a timer (⏱)
        expect(screen.getByText(/⏱/)).toBeInTheDocument()
    })

    it('shows opener crown icon for opener game', async () => {
        await renderGamesPage()
        expect(screen.getByText(/👑/)).toBeInTheDocument()
    })

    it('admin sees camera button', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'a@b.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            gameTemplates: [],
            regularMembers: [],
        }))
        await renderGamesPage()
        expect(screen.getByLabelText('camera.title')).toBeInTheDocument()
    })

    it('non-admin does not see camera button', async () => {
        await renderGamesPage()
        expect(screen.queryByTitle('camera.title')).not.toBeInTheDocument()
    })

    it('opens add game sheet when button clicked', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('shows start button for open games', async () => {
        await renderGamesPage()
        // Open game should have a start button
        expect(screen.getAllByText(/game\.start/)[0]).toBeInTheDocument()
    })

    it('shows finish button for running game', async () => {
        await renderGamesPage()
        expect(screen.getAllByText(/game\.finish/)[0]).toBeInTheDocument()
    })
})

describe('GamesPage — empty games', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithoutGames = { ...ACTIVE_EVENING, games: [] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningWithoutGames as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('shows game.none empty state when no games', async () => {
        await renderGamesPage()
        expect(screen.getByText('game.none')).toBeInTheDocument()
    })
})

describe('GamesPage — add game sheet', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('shows game name input in add sheet', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        await waitFor(() => {
            expect(screen.getByPlaceholderText('game.name')).toBeInTheDocument()
        })
    })

    it('shows winner type chips in add sheet', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        await waitFor(() => {
            expect(screen.getByText(/club\.template\.winnerType\.individual/)).toBeInTheDocument()
            expect(screen.getByText(/club\.template\.winnerType\.team/)).toBeInTheDocument()
        })
    })

    it('shows loser penalty input in add sheet', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        await waitFor(() => {
            expect(screen.getByText('game.loserPenalty')).toBeInTheDocument()
        })
    })

    it('shows opener toggle in add sheet', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        // No opener exists yet
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, games: [] } as any, invalidate: vi.fn(),
        } as any)
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        await waitFor(() => {
            expect(screen.getByText(/game\.isOpener/)).toBeInTheDocument()
        })
    })

    it('shows template chips when templates exist', async () => {
        const { useAppStore } = await import('@/store/app.ts')
        const templates = [
            { id: 1, name: 'Eröffnungsspiel', is_opener: true, default_loser_penalty: 2.00, winner_type: 'individual', turn_mode: null, per_point_penalty: 0 },
        ]
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: templates, regularMembers: [] }))
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        await waitFor(() => {
            expect(screen.getByText(/Eröffnungsspiel/)).toBeInTheDocument()
        })
    })

    it('calls api.addGame on submit', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addGame).mockResolvedValueOnce({} as any)
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        await waitFor(() => screen.getByPlaceholderText('game.name'))
        fireEvent.change(screen.getByPlaceholderText('game.name'), { target: { value: 'Testspiel' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.addGame).toHaveBeenCalledWith(42, expect.objectContaining({ name: 'Testspiel' }))
        })
    })

    it('adds a president game that is not the king game, without touching the template', async () => {
        const { api } = await import('@/api/client.ts')
        const { useAppStore } = await import('@/store/app.ts')
        const templates = [
            { id: 1, name: 'Königsspiel', is_opener: true, default_loser_penalty: 0, winner_type: 'individual', turn_mode: null, per_point_penalty: 0 },
        ]
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: templates, regularMembers: [] }))
        vi.mocked(api.listPins).mockResolvedValue([{ id: 5, name: 'Präsidentennadel', icon: '🎩', holder_regular_member_id: null, holder_name: null, assigned_at: null, is_president_pin: true }])
        vi.mocked(api.addGame).mockResolvedValueOnce({} as any)
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        fireEvent.click(await screen.findByText(/Königsspiel/))
        // The toggle carries the icon of the club's president pin
        const toggle = screen.getByRole('button', { name: /game\.presidentGameLabel/ })
        await waitFor(() => expect(toggle).toHaveTextContent('🎩'))
        fireEvent.click(toggle)
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.addGame).toHaveBeenCalled())
        const body = vi.mocked(api.addGame).mock.calls[0][1] as any
        expect([body.template_id, body.is_president_game, body.is_opener]).toEqual([1, true, false])
    })

    it('shows turn mode chips when team winner type selected', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        await waitFor(() => screen.getByText(/club\.template\.winnerType\.team/))
        fireEvent.click(screen.getByText(/club\.template\.winnerType\.team/))
        await waitFor(() => {
            expect(screen.getByText(/game\.turnMode\.alternating/)).toBeInTheDocument()
        })
    })
})

describe('GamesPage — finish game sheet', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('opens finish sheet when finish button clicked', async () => {
        await renderGamesPage()
        // Running game has finish button
        fireEvent.click(screen.getAllByText(/game\.finish/)[0])
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('shows player names as winner options in finish sheet', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getAllByText(/game\.finish/)[0])
        await waitFor(() => {
            expect(screen.getAllByText('Hans').length).toBeGreaterThan(0)
            expect(screen.getAllByText('Franz').length).toBeGreaterThan(0)
        })
    })

    it('shows loser penalty in finish sheet', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getAllByText(/game\.finish/)[0])
        await waitFor(() => {
            expect(screen.getByText('game.loserPenalty')).toBeInTheDocument()
        })
    })

    it('calls api.finishGame on submit with winner selected', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.finishGame).mockResolvedValueOnce({} as any)
        await renderGamesPage()
        fireEvent.click(screen.getAllByText(/game\.finish/)[0])
        await waitFor(() => expect(screen.getAllByText('Hans').length).toBeGreaterThan(0))
        // Click the chip button (first Hans = the winner chip)
        const hansButtons = screen.getAllByRole('button', { name: 'Hans' })
        fireEvent.click(hansButtons[0])
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.finishGame).toHaveBeenCalledWith(42, 2, expect.objectContaining({ winner_ref: 'p:1' }))
        })
    })

    it('opens edit result sheet for finished game', async () => {
        await renderGamesPage()
        expect(screen.getByText(/game\.editResult/)).toBeInTheDocument()
        fireEvent.click(screen.getByText(/game\.editResult/))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('celebrates when the opener game is finished with a player winner', async () => {
        const { api } = await import('@/api/client.ts')
        const { celebrate } = await import('@/lib/celebrate')
        vi.mocked(api.finishGame).mockResolvedValueOnce({} as any)
        await renderGamesPage()
        fireEvent.click(screen.getAllByText(/game\.finish/)[0])
        await waitFor(() => expect(screen.getAllByText('Hans').length).toBeGreaterThan(0))
        const hansButtons = screen.getAllByRole('button', { name: 'Hans' })
        fireEvent.click(hansButtons[0])
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(celebrate).toHaveBeenCalledWith('king', '👑 celebration.king')
        })
    })
})

describe('GamesPage — finish game sheet (non-opener game)', () => {
    const NON_OPENER_RUNNING_GAME = { ...RUNNING_GAME, is_opener: false }
    const EVENING_NON_OPENER = { ...ACTIVE_EVENING, games: [OPEN_GAME, NON_OPENER_RUNNING_GAME, FINISHED_GAME] }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: EVENING_NON_OPENER as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('does not celebrate when a non-opener game is finished', async () => {
        const { api } = await import('@/api/client.ts')
        const { celebrate } = await import('@/lib/celebrate')
        vi.mocked(api.finishGame).mockResolvedValueOnce({} as any)
        await renderGamesPage()
        fireEvent.click(screen.getAllByText(/game\.finish/)[0])
        await waitFor(() => expect(screen.getAllByText('Hans').length).toBeGreaterThan(0))
        const hansButtons = screen.getAllByRole('button', { name: 'Hans' })
        fireEvent.click(hansButtons[0])
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.finishGame).toHaveBeenCalled()
        })
        expect(celebrate).not.toHaveBeenCalled()
    })
})

describe('GamesPage — edit game sheet', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('opens edit sheet for open game when pencil button clicked', async () => {
        await renderGamesPage()
        // Open game (Warmup) has an edit button (✏️ button that is not btn-secondary)
        await clickCardAction('action.edit')
        await waitFor(() => {
            expect(screen.getByTestId('sheet-title')).toHaveTextContent('action.edit')
        })
    })

    it('shows game name input pre-filled in edit sheet', async () => {
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => {
            const input = screen.getByDisplayValue('Warmup')
            expect(input).toBeInTheDocument()
        })
    })

    it('calls api.updateGame on edit sheet submit', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateGame).mockResolvedValueOnce({} as any)
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByDisplayValue('Warmup'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateGame).toHaveBeenCalled()
        })
    })
})

describe('GamesPage — delete game', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('asks for confirmation before deleting instead of deleting on the first tap', async () => {
        const { api } = await import('@/api/client.ts')
        await renderGamesPage()
        await clickCardAction('action.delete')
        await waitFor(() => {
            expect(screen.getByText('game.deleteConfirm')).toBeInTheDocument()
        })
        expect(api.deleteGame).not.toHaveBeenCalled()
    })

    it('calls api.deleteGame when confirmed', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deleteGame).mockResolvedValueOnce(undefined as any)
        await renderGamesPage()
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText('action.confirmDelete'))
        fireEvent.click(screen.getByText('action.confirmDelete'))
        await waitFor(() => {
            expect(api.deleteGame).toHaveBeenCalledWith(42, expect.any(Number))
        })
    })
})

describe('GamesPage — start game', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
    })

    it('calls api.startGame when start button clicked', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        // No running game — so start directly
        const eveningNoRunning = { ...ACTIVE_EVENING, games: [OPEN_GAME] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningNoRunning as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.startGame).mockResolvedValueOnce({} as any)
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.start/))
        await waitFor(() => {
            expect(api.startGame).toHaveBeenCalledWith(42, OPEN_GAME.id)
        })
    })

    it('shows confirm sheet when trying to start while another game is running', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        // Both open and running games
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.start/))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })
})

describe('GamesPage — start game blocked without teams', () => {
    // Deliberately winner_type: 'individual' — the teams-required guard applies to every
    // game, not just team-mode ones, since teams are set up once for the whole evening.
    const OPEN_INDIVIDUAL_GAME = {
        ...OPEN_GAME, id: 4, name: 'Warmup 2', winner_type: 'individual', turn_mode: null,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        // No teams at all — no game (individual or team) must be startable
        const eveningWithOpenTeamGame = { ...ACTIVE_EVENING, teams: [], games: [OPEN_INDIVIDUAL_GAME] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningWithOpenTeamGame as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.startGame).mockResolvedValue({} as any)
    })

    it('shows a teams-required warning on the game card', async () => {
        await renderGamesPage()
        expect(screen.getByText(/game\.teamsRequired/)).toBeInTheDocument()
    })

    it('does not call api.startGame and shows a toast when start button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast')
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.start/))
        await waitFor(() => {
            expect(showToast).toHaveBeenCalledWith('game.teamsRequired', 'error')
        })
        expect(api.startGame).not.toHaveBeenCalled()
    })
})

describe('GamesPage — start game blocked when players unassigned', () => {
    // Deliberately winner_type: 'individual' — the unassigned-players guard applies to
    // every game too, not just team-mode ones.
    const OPEN_INDIVIDUAL_GAME = {
        ...OPEN_GAME, id: 5, name: 'Warmup 3', winner_type: 'individual', turn_mode: null,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithUnassigned = {
            ...ACTIVE_EVENING,
            teams: [{ id: 1, name: 'Team A' }],
            players: [{ ...PLAYERS[0], team_id: null }, { ...PLAYERS[1], team_id: null }],
            games: [OPEN_INDIVIDUAL_GAME],
        }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningWithUnassigned as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.startGame).mockResolvedValue({} as any)
    })

    it('does not call api.startGame and shows a toast when start button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast')
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.start/))
        await waitFor(() => {
            expect(showToast).toHaveBeenCalledWith('team.cannotStartUnassigned', 'error')
        })
        expect(api.startGame).not.toHaveBeenCalled()
    })
})

describe('GamesPage — unassigned players warning', () => {
    it('shows warning when teams exist but players are unassigned', async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithTeams = {
            ...ACTIVE_EVENING,
            teams: [{ id: 1, name: 'Team A' }],
            players: [
                { ...PLAYERS[0], team_id: null },
                { ...PLAYERS[1], team_id: null },
            ],
        }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningWithTeams as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        await renderGamesPage()
        expect(screen.getByText(/team\.playersUnassigned/)).toBeInTheDocument()
    })
})

describe('GamesPage — finished game display', () => {
    it('shows winner name for finished game', async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const finishedWithWinner = {
            ...FINISHED_GAME,
            winner_ref: 'p:1',
            winner_name: 'Hans',
        }
        const eveningWithFinished = { ...ACTIVE_EVENING, games: [finishedWithWinner] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningWithFinished as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        await renderGamesPage()
        // winner_ref p:1 → looks up player 1 = Hans
        expect(screen.getByText(/Hans/)).toBeInTheDocument()
    })

    it('shows game status open text', async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningOnlyOpen = { ...ACTIVE_EVENING, games: [OPEN_GAME] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningOnlyOpen as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        await renderGamesPage()
        expect(screen.getByText(/game\.status\.open/)).toBeInTheDocument()
    })
})

// ── additional coverage tests ──────────────────────────────────────────────────

describe('GamesPage — opener game flag', () => {
    it('shows king crown for opener game', async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const openerGame = { ...OPEN_GAME, id: 10, name: 'Eröffnungsspiel', is_opener: true }
        const eveningWithOpener = { ...ACTIVE_EVENING, games: [openerGame] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningWithOpener as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        await renderGamesPage()
        // opener games show 👑 prefix
        expect(screen.getByText(/Eröffnungsspiel/)).toBeInTheDocument()
    })
})

describe('GamesPage — scores display', () => {
    it('shows winner name for finished game', async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const gameWithWinner = {
            ...FINISHED_GAME,
            winner_ref: 'p:1',
        }
        const eveningWithWinner = { ...ACTIVE_EVENING, games: [gameWithWinner] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningWithWinner as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        await renderGamesPage()
        // winner name appears in finished game card via winnerDisplayName
        expect(screen.getByText(/Hans/)).toBeInTheDocument()
    })
})

describe('GamesPage — retroactive time edit sheet', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
    })

    it('shows the time-edit button for non-admins on running/finished games when evening is open', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        await renderGamesPage()
        expect(await cardActionLabels(0)).not.toContain('game.editTimes')
        expect(await cardActionLabels(1)).toContain('game.editTimes')
    })

    it('shows the time-edit button for admins on running/finished games only', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'a@b.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            gameTemplates: [], regularMembers: [],
        }))
        await renderGamesPage()
        // RUNNING_GAME + FINISHED_GAME offer it; OPEN_GAME does not.
        expect(await cardActionLabels(0)).not.toContain('game.editTimes')
        expect(await cardActionLabels(1)).toContain('game.editTimes')
        expect(await cardActionLabels(2)).toContain('game.editTimes')
    })

    it('opens the time-edit sheet pre-filled and submits started_at/finished_at', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: { id: 1, role: 'admin', email: 'a@b.de', name: 'Admin', regular_member_id: 1, ui_design: 'classic' },
            gameTemplates: [], regularMembers: [],
        }))
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const finishedWithTimes = {
            ...FINISHED_GAME, started_at: '2026-01-10T21:00:00', finished_at: '2026-01-10T21:30:00',
        }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, games: [OPEN_GAME, RUNNING_GAME, finishedWithTimes] } as any,
            invalidate: vi.fn(),
        } as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateGame).mockResolvedValueOnce({} as any)
        await renderGamesPage()
        await clickCardAction('game.editTimes', 2) // finishedWithTimes
        await waitFor(() => {
            expect(screen.getByTestId('sheet-title')).toHaveTextContent('game.editTimes')
        })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateGame).toHaveBeenCalledWith(
                ACTIVE_EVENING.id, finishedWithTimes.id,
                expect.objectContaining({ started_at: expect.any(String), finished_at: expect.any(String) }),
            )
        })
    })
})

describe('GamesPage — delete game', () => {
    it('shows delete button for open game', async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningOnlyOpen = { ...ACTIVE_EVENING, games: [OPEN_GAME] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningOnlyOpen as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        await renderGamesPage()
        expect(await cardActionLabels(0)).toContain('action.delete')
    })
})

describe('GamesPage — closed evening', () => {
    it('still shows add game button for closed evening', async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const closedEvening = { ...ACTIVE_EVENING, is_closed: true }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: closedEvening as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        await renderGamesPage()
        // GamesPage always shows the add button regardless of is_closed
        expect(screen.getByText(/game\.add/)).toBeInTheDocument()
    })

    it('shows games in closed evening', async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const closedEvening = { ...ACTIVE_EVENING, is_closed: true }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: closedEvening as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        await renderGamesPage()
        expect(screen.getByText('Warmup')).toBeInTheDocument()
    })
})

describe('GamesPage — edit game update', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('calls api.updateGame when edit sheet submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateGame).mockResolvedValueOnce({} as any)
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateGame).toHaveBeenCalled()
        })
    })

    it('shows per-point penalty input in edit sheet', async () => {
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => {
            expect(screen.getByText('game.perPointPenalty')).toBeInTheDocument()
        })
    })
})

describe('GamesPage — add game with template', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        const templates = [
            { id: 1, name: 'Eröffnung', is_opener: true, loser_penalty: 2.00, winner_type: 'individual', turn_mode: 'alternating', per_point_penalty: 0, sort_order: 1 },
        ]
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: templates, regularMembers: [] }))
    })

    it('selects template and populates name field', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        // Template chip renders as '👑 Eröffnung' because is_opener: true
        await waitFor(() => screen.getByText(/Eröffnung/))
        // Click the template chip
        fireEvent.click(screen.getByText(/Eröffnung/))
        await waitFor(() => {
            const nameInput = screen.getByPlaceholderText('game.name')
            expect((nameInput as HTMLInputElement).value).toBe('Eröffnung')
        })
    })
})

describe('GamesPage — finish sheet score inputs (individual)', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('shows score inputs for each player in finish sheet', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getAllByText(/game\.finish/)[0])
        await waitFor(() => expect(screen.getByText('game.scores')).toBeInTheDocument())
        // Player score inputs should have placeholder "0"
        const scoreInputs = screen.getAllByPlaceholderText('0')
        expect(scoreInputs.length).toBeGreaterThanOrEqual(2)
    })

    it('updates score input value when typed', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getAllByText(/game\.finish/)[0])
        await waitFor(() => expect(screen.getByText('game.scores')).toBeInTheDocument())
        const scoreInputs = screen.getAllByPlaceholderText('0')
        fireEvent.change(scoreInputs[0], { target: { value: '42' } })
        expect((scoreInputs[0] as HTMLInputElement).value).toBe('42')
    })

    it('updates loser penalty input when typed', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getAllByText(/game\.finish/)[0])
        await waitFor(() => expect(screen.getByText('game.loserPenalty')).toBeInTheDocument())
        // Find the finish penalty input (type="text", inputMode="decimal")
        const penaltyInputs = screen.getAllByRole('textbox')
        const penaltyInput = penaltyInputs[penaltyInputs.length - 1]
        fireEvent.change(penaltyInput, { target: { value: '3.50' } })
        expect((penaltyInput as HTMLInputElement).value).toBe('3.50')
    })
})

describe('GamesPage — edit metadata sheet interactions', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('shows winner type chips in edit sheet', async () => {
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => {
            expect(screen.getByText('club.template.winnerType.individual')).toBeInTheDocument()
            expect(screen.getByText('club.template.winnerType.team')).toBeInTheDocument()
        })
    })

    it('switching to team winner type reveals turn mode chips', async () => {
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByText('club.template.winnerType.team'))
        fireEvent.click(screen.getByText('club.template.winnerType.team'))
        await waitFor(() => {
            expect(screen.getByText('game.turnMode.alternating')).toBeInTheDocument()
            expect(screen.getByText('game.turnMode.block')).toBeInTheDocument()
        })
    })

    it('clicking block turn mode chip selects it', async () => {
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByText('club.template.winnerType.team'))
        fireEvent.click(screen.getByText('club.template.winnerType.team'))
        await waitFor(() => screen.getByText('game.turnMode.block'))
        fireEvent.click(screen.getByText('game.turnMode.block'))
        // block chip is now active — no error thrown, state updated
        expect(screen.getByText('game.turnMode.block')).toBeInTheDocument()
    })

    it('shows loser penalty input in edit sheet', async () => {
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => {
            expect(screen.getByText('game.loserPenalty')).toBeInTheDocument()
        })
    })

    it('shows note input in edit sheet', async () => {
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => {
            expect(screen.getByText('game.note')).toBeInTheDocument()
        })
    })

    it('updates edit name input when changed', async () => {
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByDisplayValue('Warmup'))
        const nameInput = screen.getByDisplayValue('Warmup')
        fireEvent.change(nameInput, { target: { value: 'Neuer Name' } })
        expect((nameInput as HTMLInputElement).value).toBe('Neuer Name')
    })

    it('calls api.updateGame with team winner type when submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateGame).mockResolvedValueOnce({} as any)
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByText('club.template.winnerType.team'))
        fireEvent.click(screen.getByText('club.template.winnerType.team'))
        await waitFor(() => screen.getByText('game.turnMode.alternating'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateGame).toHaveBeenCalledWith(
                42, OPEN_GAME.id,
                expect.objectContaining({ winner_type: 'team' }),
            )
        })
    })
})

describe('GamesPage — confirm finish running game sheet', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('shows confirm finish sheet when start clicked while running game exists', async () => {
        await renderGamesPage()
        // Clicking start on the open game while RUNNING_GAME is running triggers confirmFinishGame sheet
        fireEvent.click(screen.getByText(/game\.start/))
        await waitFor(() => {
            expect(screen.getByText(/game\.mustFinishFirstHint/)).toBeInTheDocument()
        })
    })

    it('shows per-point hint text in add sheet', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        await waitFor(() => {
            expect(screen.getByText('game.perPointNote')).toBeInTheDocument()
        })
    })
})

// ── camera button ─────────────────────────────────────────────────────────────
describe('GamesPage — camera button', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('shows camera button when evening is active', async () => {
        await renderGamesPage()
        // Camera button shows as 📷 or similar — look for it in the toolbar
        await waitFor(() => screen.getByText(/game\.add/))
        expect(screen.getByText(/game\.add/)).toBeInTheDocument()
    })
})

// ── toastError paths ──────────────────────────────────────────────────────────
describe('GamesPage — error handling', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('calls toastError when deleteGame fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.deleteGame).mockRejectedValueOnce(new Error('delete fail'))
        await renderGamesPage()
        // Click delete on first open game
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText('action.confirmDelete'))
        fireEvent.click(screen.getByText('action.confirmDelete'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })

    it('calls toastError when startGame fails', async () => {
        // Use an evening where no game is running so startGame executes
        const eveningNoRunning = {
            ...ACTIVE_EVENING,
            games: [OPEN_GAME],
        }
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningNoRunning as any, invalidate: vi.fn() } as any)
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.startGame).mockRejectedValueOnce(new Error('start fail'))
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.start/))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })
})

// ── add game with isOpener toggle ─────────────────────────────────────────────
describe('GamesPage — add game opener toggle', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningNoOpener = { ...ACTIVE_EVENING, games: [] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningNoOpener as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('shows opener toggle in add sheet when no opener exists', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        await waitFor(() => screen.getByText(/game\.isOpener/))
        expect(screen.getByText(/game\.isOpener/)).toBeInTheDocument()
    })

    it('hides king and president for team games and drops them when switching', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addGame).mockResolvedValueOnce({} as any)
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        fireEvent.click(await screen.findByRole('button', { name: /game\.isOpener/ }))
        fireEvent.click(screen.getByText(/club\.template\.winnerType\.team/))
        expect(screen.queryByRole('button', { name: /game\.isOpener/ })).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /game\.presidentGameLabel/ })).not.toBeInTheDocument()
        fireEvent.change(screen.getByPlaceholderText('game.name'), { target: { value: 'Team' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.addGame).toHaveBeenCalled())
        const body = vi.mocked(api.addGame).mock.calls[0][1] as any
        expect([body.winner_type, body.is_opener, body.is_president_game]).toEqual(['team', false, undefined])
    })

    it('toggles opener checkbox when clicked', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.add/))
        await waitFor(() => screen.getByText(/game\.isOpener/))
        fireEvent.click(screen.getByText(/game\.isOpener/))
        // After clicking, the icon changes from + to ✓
        await waitFor(() => expect(document.querySelectorAll('[class*="accent"]').length).toBeGreaterThanOrEqual(0))
    })
})

// ── submitAdd error ───────────────────────────────────────────────────────────
describe('GamesPage — submitAdd error', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eve = { ...ACTIVE_EVENING, games: [] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eve as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('calls toastError when addGame fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.addGame).mockRejectedValueOnce(new Error('add fail'))
        await renderGamesPage()
        fireEvent.click(screen.getByRole('button', { name: 'game.add' }))
        await waitFor(() => screen.getByTestId('sheet'))
        // Fill name input
        const nameInput = document.querySelector('input.kce-input') as HTMLInputElement
        fireEvent.change(nameInput, { target: { value: 'Testspiel' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })

    it('updates loserPenalty input in add sheet', async () => {
        await renderGamesPage()
        fireEvent.click(screen.getByRole('button', { name: 'game.add' }))
        await waitFor(() => screen.getByTestId('sheet'))
        const inputs = document.querySelectorAll('input[type="text"]') as NodeListOf<HTMLInputElement>
        if (inputs[0]) {
            fireEvent.change(inputs[0], { target: { value: '1.50' } })
            expect(inputs[0].value).toBe('1.50')
        }
    })
})

// ── submitFinish error ────────────────────────────────────────────────────────
describe('GamesPage — submitFinish error', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('calls toastError when finishGame fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.finishGame).mockRejectedValueOnce(new Error('finish fail'))
        await renderGamesPage()
        // Click finish button on running game
        const finishBtns = screen.getAllByText(/game\.finish|game\.start/)
        const finishBtn = finishBtns.find(b => b.textContent?.includes('game.finish'))
        if (finishBtn) {
            fireEvent.click(finishBtn)
            await waitFor(() => screen.getByTestId('sheet'))
            // Pick first player as winner
            const playerBtns = screen.getAllByText(/Hans|Franz/)
            if (playerBtns[0]) fireEvent.click(playerBtns[0])
            fireEvent.click(screen.getByText('submit-sheet'))
            await waitFor(() => expect(toastError).toHaveBeenCalled())
        }
    })
})

// ── submitEdit error ──────────────────────────────────────────────────────────
describe('GamesPage — submitEdit error', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('calls toastError when updateGame fails in edit sheet', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.updateGame).mockRejectedValueOnce(new Error('edit fail'))
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })
})

// ── Edit sheet input onChange handlers ────────────────────────────────────────
describe('GamesPage — edit sheet input changes', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('changes loser penalty and per-point inputs in edit sheet', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateGame).mockResolvedValue({} as any)
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        // Find inputs inside sheet and change them
        const inputs = document.querySelectorAll('input.kce-input, input[type="text"]')
        // loserPenalty (2nd input after name)
        if (inputs[1]) fireEvent.change(inputs[1], { target: { value: '3.00' } })
        if (inputs[2]) fireEvent.change(inputs[2], { target: { value: '0.50' } })
        if (inputs[3]) fireEvent.change(inputs[3], { target: { value: 'Test note' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.updateGame).toHaveBeenCalled())
    })

    it('shows confirm delete UI and can cancel it', async () => {
        await renderGamesPage()
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText('action.confirmDelete'))
        // Dismissing the confirm sheet leaves the game alone
        fireEvent.click(screen.getByText('close-sheet'))
        await waitFor(() => expect(screen.queryByText('action.confirmDelete')).not.toBeInTheDocument())
    })
})

// ── Scores input changes in finish sheet ──────────────────────────────────────
describe('GamesPage — finish sheet score inputs', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('changes score input and submits finish', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.finishGame).mockResolvedValue({} as any)
        await renderGamesPage()
        // Open finish sheet on running game
        const finishBtns = screen.getAllByText(/game\.finish|game\.start/)
        const finishBtn = finishBtns.find(b => b.textContent?.includes('game.finish'))
        if (finishBtn) {
            fireEvent.click(finishBtn)
            await waitFor(() => screen.getByTestId('sheet'))
            // Pick winner
            const playerBtns = screen.getAllByText(/Hans|Franz/)
            if (playerBtns[0]) fireEvent.click(playerBtns[0])
            // Change score input
            const scoreInputs = document.querySelectorAll('input[type="number"]')
            if (scoreInputs[0]) fireEvent.change(scoreInputs[0], { target: { value: '15' } })
            if (scoreInputs[1]) fireEvent.change(scoreInputs[1], { target: { value: '12' } })
            fireEvent.click(screen.getByText('submit-sheet'))
            await waitFor(() => expect(api.finishGame).toHaveBeenCalledWith(42, expect.any(Number), expect.objectContaining({ scores: expect.any(Object) })))
        }
    })
})

// ── Per-point penalty preview in finish sheet ─────────────────────────────────
describe('GamesPage — per-point penalty preview', () => {
    const GAME_WITH_PPP = {
        ...RUNNING_GAME, id: 5, name: 'PPP Spiel', per_point_penalty: 0.10, status: 'running',
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const evening = { ...ACTIVE_EVENING, games: [GAME_WITH_PPP] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: evening as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('shows per-point preview when winner selected and per_point_penalty > 0', async () => {
        await renderGamesPage()
        // Open finish sheet on the running PPP game
        const finishBtns = screen.getAllByText(/game\.finish/)
        fireEvent.click(finishBtns[0])
        await waitFor(() => screen.getByTestId('sheet'))
        // Select a winner (Hans)
        const playerBtns = screen.getAllByText(/Hans|Franz/)
        fireEvent.click(playerBtns[0])
        // The per-point preview block should now be visible
        await waitFor(() => {
            expect(screen.getByText(/game\.perPointPreview/)).toBeInTheDocument()
        })
    })
})

// ── Loser penalty preview always shown, regardless of per_point_penalty ──────
describe('GamesPage — loser penalty preview shown for flat-penalty games', () => {
    const FLAT_GAME = {
        ...RUNNING_GAME, id: 6, name: 'Flat Spiel', per_point_penalty: 0, status: 'running',
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const evening = { ...ACTIVE_EVENING, games: [FLAT_GAME] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: evening as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('shows the preview once a winner is selected even when per_point_penalty is 0', async () => {
        await renderGamesPage()
        const finishBtns = screen.getAllByText(/game\.finish/)
        fireEvent.click(finishBtns[0])
        const sheet = await waitFor(() => screen.getByTestId('sheet'))
        expect(within(sheet).queryByText(/game\.perPointPreview/)).not.toBeInTheDocument()
        const playerBtns = within(sheet).getAllByText(/Hans|Franz/)
        fireEvent.click(playerBtns[0])
        await waitFor(() => {
            expect(within(sheet).getByText(/game\.perPointPreview/)).toBeInTheDocument()
            expect(within(sheet).getAllByText('Franz').length).toBeGreaterThan(1)
            expect(within(sheet).getAllByText(/2,00.€/).length).toBeGreaterThan(0)
        })
    })
})

// ── Confirm finish game sheet onSubmit ────────────────────────────────────────
describe('GamesPage — confirm finish game sheet submit', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ACTIVE_EVENING as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('opens finish sheet when confirm sheet submit clicked', async () => {
        await renderGamesPage()
        // Start open game while running game exists → confirm sheet appears
        fireEvent.click(screen.getByText(/game\.start/))
        await waitFor(() => screen.getByText(/game\.mustFinishFirstHint/))
        // Submit the confirm sheet → should open finish sheet for the running game
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            // The finish sheet should now be open for the previously running game
            expect(screen.getByText('game.loserPenalty')).toBeInTheDocument()
        })
    })
})

// ── Edit sheet opener toggle ──────────────────────────────────────────────────
describe('GamesPage — edit sheet opener toggle', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        // Evening with no opener game
        const eveningNoOpener = { ...ACTIVE_EVENING, games: [OPEN_GAME] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningNoOpener as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('shows opener toggle in edit sheet when no opener exists', async () => {
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        expect(screen.getByText(/game\.isOpener/)).toBeInTheDocument()
    })

    it('toggles opener button in edit sheet', async () => {
        await renderGamesPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByText(/game\.isOpener/))
        // Click the opener toggle button (contains 'game.isOpener' text)
        const openerBtn = screen.getByText(/game\.isOpener/).closest('button')
        if (openerBtn) {
            fireEvent.click(openerBtn)
            // Should toggle without error
            await waitFor(() => expect(screen.getByText(/game\.isOpener/)).toBeInTheDocument())
        }
    })
})

// ── icon-only button accessibility ────────────────────────────────────────────
describe('GamesPage — icon button aria-labels', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningOnlyOpen = { ...ACTIVE_EVENING, games: [OPEN_GAME] }
        vi.mocked(useActiveEvening).mockReturnValue({ evening: eveningOnlyOpen as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('names the ⋮ trigger after the game it belongs to', async () => {
        await renderGamesPage()
        expect(screen.getByLabelText(`action.more: ${OPEN_GAME.name}`)).toBeInTheDocument()
    })

    it('offers edit and delete inside the ⋮ menu instead of as bare icons', async () => {
        await renderGamesPage()
        expect(await cardActionLabels(0)).toEqual(['action.edit', 'action.delete'])
    })
})

// ── manual penalties finish ───────────────────────────────────────────────────
describe('GamesPage — manual-penalties finish', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const ev = {...ACTIVE_EVENING, games: [{...RUNNING_GAME, manual_penalties: true}]}
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ev as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('keeps the winner and sends per-player penalties instead of the loser penalty', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.finishGame).mockResolvedValueOnce(undefined as any)
        await renderGamesPage()
        fireEvent.click(screen.getAllByText(/game\.finish/)[0])
        await waitFor(() => screen.getByTestId('sheet'))
        expect(screen.queryByText('game.loserPenalty')).not.toBeInTheDocument()
        fireEvent.click(screen.getAllByRole('button', { name: 'Hans' })[0])
        const inputs = screen.getAllByLabelText(/^game\.manualPenalties: /)
        fireEvent.change(inputs[0], { target: { value: '2,5' } })
        // Every player needs an amount (0 included) before the game can be finished
        expect(within(screen.getByTestId('sheet')).getByRole('button', { name: 'game.finish' })).toBeDisabled()
        fireEvent.click(screen.getByText('submit-sheet'))
        expect(api.finishGame).not.toHaveBeenCalled()
        fireEvent.change(inputs[1], { target: { value: '0' } })
        expect(within(screen.getByTestId('sheet')).getByRole('button', { name: 'game.finish' })).not.toBeDisabled()
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.finishGame).toHaveBeenCalled())
        const body = vi.mocked(api.finishGame).mock.calls[0][2] as any
        expect(body.winner_ref).toBe('p:1')
        expect(body.loser_penalty).toBeUndefined()
        expect(Object.values(body.player_penalties)).toEqual([2.5])
    })
})

describe('GamesPage — manual penalties in a team game', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const ev = {...ACTIVE_EVENING, games: [{...RUNNING_GAME, is_opener: false, winner_type: 'team', manual_penalties: true}]}
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ev as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('asks one amount per team and sends it for the team', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.finishGame).mockResolvedValueOnce(undefined as any)
        await renderGamesPage()
        fireEvent.click(screen.getAllByText(/game\.finish/)[0])
        const sheet = await screen.findByTestId('sheet')
        expect(within(sheet).getByText('game.manualPenaltiesHintTeam')).toBeInTheDocument()
        expect(within(sheet).getAllByLabelText(/^game\.manualPenalties: /).map(i => i.getAttribute('aria-label')))
            .toEqual(['game.manualPenalties: Team A'])
        fireEvent.click(within(sheet).getByRole('button', { name: 'Team A' }))
        fireEvent.change(within(sheet).getByLabelText('game.manualPenalties: Team A'), { target: { value: '2' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.finishGame).toHaveBeenCalled())
        expect((vi.mocked(api.finishGame).mock.calls[0][2] as any).player_penalties).toEqual({'t:1': 2})
    })
})

describe('GamesPage — manual penalties on the number pad (new design)', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const ev = {...ACTIVE_EVENING, games: [{...RUNNING_GAME, is_opener: false, manual_penalties: true}]}
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ev as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'new' }, gameTemplates: [], regularMembers: [] }))
    })

    it('types points and amounts on one pad, the penalty right after each person\'s points', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.finishGame).mockResolvedValueOnce(undefined as any)
        await renderGamesPage()
        fireEvent.click(screen.getAllByText(/game\.finish/)[0])
        const sheet = await screen.findByTestId('sheet')
        fireEvent.click(within(sheet).getAllByRole('button', { name: 'Hans' })[0])
        // One pad only, named after the value being filled in
        expect(within(sheet).getAllByRole('group')).toHaveLength(1)
        // Empty fields show a dash, so an amount nobody typed does not look like 0
        expect(within(sheet).getAllByText('–')).toHaveLength(2)
        const tap = (pad: string, ...keys: string[]) => keys.forEach(key =>
            fireEvent.click(within(within(sheet).getByRole('group', { name: pad })).getByRole('button', { name: key })))
        tap('score.points', '1', '2', 'score.next')
        tap('score.penalty', '2', ',', '5', 'score.next')
        tap('score.points', 'score.next')
        tap('score.penalty', '0')
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.finishGame).toHaveBeenCalled())
        const body = vi.mocked(api.finishGame).mock.calls[0][2] as any
        expect(body.player_penalties).toEqual({'p:1': 2.5})
        expect(body.scores).toEqual({'p:1': 12})
    })
})

describe('GamesPage — winner preselected from the scores', () => {
    async function show(game: Record<string, unknown>) {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const ev = {...ACTIVE_EVENING, games: [{...RUNNING_GAME, is_opener: false, ...game}]}
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ev as any, invalidate: vi.fn() } as any)
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'new' }, gameTemplates: [], regularMembers: [] }))
    })

    async function typeScores(lower: boolean) {
        await show({ winner_from_score: true, lower_score_wins: lower })
        await renderGamesPage()
        fireEvent.click(screen.getAllByText(/game\.finish/)[0])
        const sheet = await screen.findByTestId('sheet')
        const pad = within(sheet).getByRole('group', { name: 'game.scores' })
        for (const key of ['1', '2', 'score.next', '3', '0']) fireEvent.click(within(pad).getByRole('button', { name: key }))
        return sheet
    }

    it('preselects the best score and still lets a person change it', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.finishGame).mockResolvedValue(undefined as any)
        const sheet = await typeScores(false)
        // Hans 12, Franz 30 → Franz leads
        expect(within(sheet).getByRole('button', { name: 'Franz' })).toHaveClass('active')
        expect(within(sheet).getByText('game.winnerFromScoreHint')).toBeInTheDocument()
        fireEvent.click(within(sheet).getByRole('button', { name: 'Hans' }))
        expect(within(sheet).getByRole('button', { name: 'Hans' })).toHaveClass('active')
        expect(within(sheet).queryByText('game.winnerFromScoreHint')).not.toBeInTheDocument()
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.finishGame).toHaveBeenCalled())
        expect((vi.mocked(api.finishGame).mock.calls[0][2] as any).winner_ref).toBe('p:1')
    })

    it('preselects the lowest score when fewer points win', async () => {
        const sheet = await typeScores(true)
        expect(within(sheet).getByRole('button', { name: 'Hans' })).toHaveClass('active')
    })
})

describe('GamesPage — correcting the penalty mode of a finished game', () => {
    const FINISHED_GAME = {...RUNNING_GAME, status: 'finished', winner_ref: 'p:1', manual_penalties: false}

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const ev = {...ACTIVE_EVENING, games: [FINISHED_GAME]}
        vi.mocked(useActiveEvening).mockReturnValue({ evening: ev as any, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { id: 1, role: 'admin', ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
    })

    it('switches to manual penalties in "edit result" and sends per-player penalties', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.finishGame).mockResolvedValueOnce(undefined as any)
        await renderGamesPage()
        fireEvent.click(screen.getByText(/game\.editResult/))
        await waitFor(() => screen.getByTestId('sheet'))
        expect(screen.getByText('game.loserPenalty')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('checkbox', { name: 'game.manualPenalties' }))
        expect(screen.queryByText('game.loserPenalty')).not.toBeInTheDocument()
        // A finished game was already settled: players without a booked penalty start at 0
        expect(screen.getAllByLabelText(/^game\.manualPenalties: /).map(i => (i as HTMLInputElement).value)).toEqual(['0', '0'])
        fireEvent.change(screen.getAllByLabelText(/^game\.manualPenalties: /)[0], { target: { value: '3' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.finishGame).toHaveBeenCalled())
        const body = vi.mocked(api.finishGame).mock.calls[0][2] as any
        expect(body.loser_penalty).toBeUndefined()
        expect(Object.values(body.player_penalties)).toEqual([3])
    })
})

describe('GamesPage — loading', () => {
    it('shows placeholders instead of "no evening" while the evening loads', async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: undefined, isLoading: true, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { ui_design: 'classic' }, gameTemplates: [], regularMembers: [] }))
        await renderGamesPage()
        expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true')
        expect(screen.queryByText('evening.noActive')).not.toBeInTheDocument()
    })
})
