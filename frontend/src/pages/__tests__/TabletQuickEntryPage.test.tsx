import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/i18n', () => ({ useT: () => (key: string) => key }))

vi.mock('@/hooks/useEvening.ts', () => ({
    useActiveEvening: vi.fn(() => ({
        evening: null,
        invalidate: vi.fn(),
    })),
}))

vi.mock('@/store/app.ts', () => ({
    useAppStore: vi.fn((sel?: any) => {
        const store = {
            user: { ui_design: 'classic' },
            penaltyTypes: [],
            regularMembers: [],
            guestPenaltyCap: null,
        }
        return sel ? sel(store) : store
    }),
    isAdmin: vi.fn(() => false),
}))

vi.mock('@/api/client.ts', () => ({
    api: {
        addPenalty: vi.fn(),
        deletePenalty: vi.fn(),
        createPenaltyType: vi.fn(),
        addDrinkRound: vi.fn(),
        deleteDrinkRound: vi.fn(),
        addGame: vi.fn(),
        startGame: vi.fn(),
        finishGame: vi.fn(),
        setActivePlayer: vi.fn(),
        deleteCameraThrow: vi.fn(),
        updateCameraThrow: vi.fn(),
    },
}))

vi.mock('@/utils/error.ts', () => ({ toastError: vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ showToast: vi.fn() }))
vi.mock('@/lib/turnOrder.ts', () => ({
    buildTurnOrder: vi.fn(() => []),
}))
vi.mock('@/lib/celebrate', () => ({ celebrate: vi.fn() }))
vi.mock('@/lib/soundboard', () => ({ playSound: vi.fn() }))
const throwTrackingMock = vi.fn(() => true)
const audioCalloutsMock = vi.fn(() => true)
vi.mock('@/hooks/useClub.ts', () => ({
    useThrowTracking: () => throwTrackingMock(),
    useAudioCallouts: () => audioCalloutsMock(),
    useCaptureHoldMs: () => 4000,
}))

// ── fixtures ──────────────────────────────────────────────────────────────────

const ADMIN_USER = {
    id: 1, role: 'admin', email: 'admin@test.de', name: 'Admin',
    username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1, ui_design: 'classic' as const,
}

const PENALTY_TYPES = [
    { id: 1, icon: '🍺', name: 'Bier', default_amount: 1.00, sort_order: 1, mode: 'euro', sound_key: 'bell' },
    { id: 2, icon: '⚠️', name: 'Strafe', default_amount: 0.50, sort_order: 2, mode: 'count', sound_key: null },
]

const PLAYERS = [
    { id: 10, user_id: 1, regular_member_id: 1, display_name: 'Admin', name: 'Admin', is_king: false, team_id: 1, is_present: true },
    { id: 11, user_id: 2, regular_member_id: 2, display_name: 'Hansi', name: 'Hansi', is_king: false, team_id: 1, is_present: true },
]

const ACTIVE_EVENING = {
    id: 42,
    date: '2026-01-10T00:00:00',
    venue: 'Stammtisch',
    is_closed: false,
    is_deleted: false,
    created_by: 1,
    players: PLAYERS,
    // Teams are set up as the first step of configuring an evening, so they exist by default in these fixtures
    teams: [{ id: 1, name: 'Team A' }],
    games: [],
    penalty_log: [],
    drink_rounds: [],
    highlights: [],
    player_count: 2,
    game_count: 0,
}

// ── helpers ───────────────────────────────────────────────────────────────────

function makeWrapper() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return function Wrapper({ children }: { children: React.ReactNode }) {
        return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    }
}

async function renderTabletQuickEntry(props: Record<string, any> = {}) {
    const { TabletQuickEntryPage } = await import('../TabletQuickEntryPage')
    return render(
        <TabletQuickEntryPage
            eveningId={42}
            players={PLAYERS as any}
            onClose={vi.fn()}
            {...props}
        />,
        { wrapper: makeWrapper() }
    )
}

// ── tests ─────────────────────────────────────────────────────────────────────

// Reset the throw-tracking flag and turn-order stub before every test — individual tests below
// override them, and without a blanket reset that would silently leak into unrelated tests further
// down the file (mock return values survive vi.clearAllMocks(), which only clears call history).
beforeEach(async () => {
    throwTrackingMock.mockReturnValue(true)
    const { buildTurnOrder } = await import('@/lib/turnOrder.ts')
    vi.mocked(buildTurnOrder).mockReturnValue([])
})

describe('TabletQuickEntryPage — basic rendering', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
    })

    // Without a game the bar says so and offers one action; no heading repeats the page name
    it('shows the no-game line with a new-game button', async () => {
        await renderTabletQuickEntry()
        expect(screen.getByText('quickEntry.noGame')).toBeInTheDocument()
        expect(screen.getByRole('button', {name: /quickEntry\.newGame/})).toBeInTheDocument()
        expect(screen.queryByText(/quickEntry\.title/)).not.toBeInTheDocument()
    })

    it('shows select player prompt when no players selected', async () => {
        await renderTabletQuickEntry()
        expect(screen.getByText('quickEntry.selectPlayer')).toBeInTheDocument()
    })

    it('closes from the icon button in the island band', async () => {
        const onClose = vi.fn()
        await renderTabletQuickEntry({ onClose })
        fireEvent.click(screen.getByRole('button', {name: 'action.close'}))
        expect(onClose).toHaveBeenCalled()
    })

    it('shows player list with names', async () => {
        await renderTabletQuickEntry()
        // Names appear in both column 1 (selection) and column 3 (overview)
        expect(screen.getAllByText('Admin').length).toBeGreaterThanOrEqual(1)
        expect(screen.getAllByText('Hansi').length).toBeGreaterThanOrEqual(1)
    })

    it('shows penalty type buttons', async () => {
        await renderTabletQuickEntry()
        // Penalty buttons render as "🍺 Bier", "⚠️ Strafe"
        expect(screen.getByText(/🍺 Bier/)).toBeInTheDocument()
        expect(screen.getByText(/⚠️ Strafe/)).toBeInTheDocument()
    })

    it('shows drink buttons in the penalty panel', async () => {
        await renderTabletQuickEntry()
        // Drinks now live as inline buttons in column 2 (no header CTA, no sheet)
        expect(screen.getByText(/🍺 drinks\.beer/)).toBeInTheDocument()
        expect(screen.getByText(/🥃 drinks\.shots/)).toBeInTheDocument()
    })
})

describe('TabletQuickEntryPage — player selection', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
    })

    it('shows selected count when player is selected', async () => {
        await renderTabletQuickEntry()
        // Click first 'Admin' = the column-1 selection button
        fireEvent.click(screen.getAllByText('Admin')[0])
        await waitFor(() => {
            expect(screen.getByText(/quickEntry\.selected/)).toBeInTheDocument()
        })
    })

    it('shows Ich badge for current user', async () => {
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await renderTabletQuickEntry()
        // Ich badge appears in both selection column and overview column
        expect(screen.getAllByText('common.me').length).toBeGreaterThanOrEqual(1)
    })
})

describe('TabletQuickEntryPage — running game', () => {
    const RUNNING_GAME = {
        id: 1, name: 'Hauptspiel', status: 'running', is_opener: true,
        sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 2.00,
        per_point_penalty: 0, winner_type: 'individual', turn_mode: 'alternating',
        started_at: '2026-01-10T20:30:00', finished_at: null,
        note: '', is_deleted: false, game_players: [],
        throws: [],
        active_player_id: null,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithGame = { ...ACTIVE_EVENING, games: [RUNNING_GAME] }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithGame as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)  // admin to see finish game button
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.setActivePlayer).mockResolvedValue(undefined as any)
    })

    it('shows running game name in header', async () => {
        await renderTabletQuickEntry()
        expect(screen.getByText(/Hauptspiel/)).toBeInTheDocument()
    })

    it('shows finish game button for admin', async () => {
        await renderTabletQuickEntry()
        expect(screen.getByText(/quickEntry\.finishGame/)).toBeInTheDocument()
    })
})

describe('TabletQuickEntryPage — turn order gated by throw tracking', () => {
    const RUNNING_GAME = {
        id: 1, name: 'Hauptspiel', status: 'running', is_opener: true,
        sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 2.00,
        per_point_penalty: 0, winner_type: 'individual', turn_mode: 'alternating',
        started_at: '2026-01-10T20:30:00', finished_at: null,
        note: '', is_deleted: false, game_players: [],
        throws: [],
        active_player_id: null,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithGame = { ...ACTIVE_EVENING, games: [RUNNING_GAME] }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithGame as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.setActivePlayer).mockResolvedValue(undefined as any)
        const { buildTurnOrder } = await import('@/lib/turnOrder.ts')
        vi.mocked(buildTurnOrder).mockReturnValue(PLAYERS as any)
        throwTrackingMock.mockReturnValue(true)
    })

    it('shows the turn-order row when throw tracking is on', async () => {
        await renderTabletQuickEntry()
        expect(screen.getByText('quickEntry.currentPlayer')).toBeInTheDocument()
        expect(screen.getByText(/quickEntry\.advanceTurn/)).toBeInTheDocument()
    })

    it('hides the turn-order row when throw tracking is off', async () => {
        throwTrackingMock.mockReturnValue(false)
        await renderTabletQuickEntry()
        expect(screen.queryByText('quickEntry.currentPlayer')).not.toBeInTheDocument()
        expect(screen.queryByText(/quickEntry\.advanceTurn/)).not.toBeInTheDocument()
    })
})

describe('TabletQuickEntryPage — recent log entries', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithLog = {
            ...ACTIVE_EVENING,
            penalty_log: [
                {
                    id: 101, player_id: 10, player_name: 'Admin', penalty_type_name: 'Bier',
                    icon: '🍺', amount: 2, mode: 'count', unit_amount: 1.00,
                    game_id: null, note: null, client_timestamp: Date.now() - 60000, created_at: new Date().toISOString(),
                },
            ],
        }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithLog as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
    })

    it('shows recent penalty entries', async () => {
        await renderTabletQuickEntry()
        expect(screen.getByText(/Bier/)).toBeInTheDocument()
    })
})

// ─────────────────────────────────────────────────────────────────────────────
// Penalty logging
// ─────────────────────────────────────────────────────────────────────────────

describe('TabletQuickEntryPage — penalty logging', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addPenalty).mockResolvedValue([] as any)
    })

    it('calls api.addPenalty when player selected and penalty button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        // Select a player (first match = column 1 selection button)
        fireEvent.click(screen.getAllByText('Admin')[0])
        // Click penalty button (🍺 Bier)
        await waitFor(() => {
            fireEvent.click(screen.getByText(/🍺 Bier/))
        })
        await waitFor(() => {
            expect(api.addPenalty).toHaveBeenCalledWith(42, expect.objectContaining({
                player_ids: [10],
                penalty_type_name: 'Bier',
                icon: '🍺',
                mode: 'count',
            }))
        })
    })

    it('does not call api.addPenalty when no player selected', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        // Do NOT select a player, just click penalty
        fireEvent.click(screen.getByText(/🍺 Bier/))
        await waitFor(() => expect(api.addPenalty).not.toHaveBeenCalled())
    })

    it('deselects all players after successful penalty log', async () => {
        await renderTabletQuickEntry()
        fireEvent.click(screen.getAllByText('Admin')[0])
        await waitFor(() => expect(screen.getByText(/1 quickEntry\.selected/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/🍺 Bier/))
        await waitFor(() => expect(screen.getByText('quickEntry.selectPlayer')).toBeInTheDocument())
    })

    // "Person, penalty, next person, penalty" must come out the same on a slow network
    it('charges the next person alone while an earlier booking is still saving', async () => {
        const { api } = await import('@/api/client.ts')
        const arrivals: Array<(value: unknown) => void> = []
        vi.mocked(api.addPenalty).mockImplementation(() => new Promise(resolve => { arrivals.push(resolve) }) as any)
        await renderTabletQuickEntry()
        fireEvent.click(screen.getAllByText('Admin')[0])
        fireEvent.click(screen.getByText(/⚠️ Strafe/))
        fireEvent.click(screen.getAllByText('Hansi')[0])
        fireEvent.click(screen.getByText(/⚠️ Strafe/))  // the same button, still saving the first one
        fireEvent.click(screen.getByText(/🍺 Bier/))    // nobody selected any more
        await waitFor(() => expect(api.addPenalty).toHaveBeenCalledTimes(2))
        expect(vi.mocked(api.addPenalty).mock.calls.map(c => c[1].player_ids)).toEqual([[10], [11]])
        await act(async () => { arrivals.forEach(resolve => resolve([])) })
        expect(screen.getByText('quickEntry.selectPlayer')).toBeInTheDocument()
    })

    // It can fail long after the tap: selecting the players again would charge them with the next one
    it('names a failed booking instead of selecting its players again', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        let fail!: (reason: unknown) => void
        vi.mocked(api.addPenalty)
            .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }) as any)
            .mockResolvedValue([] as any)
        await renderTabletQuickEntry()
        fireEvent.click(screen.getAllByText('Admin')[0])
        fireEvent.click(screen.getByText(/⚠️ Strafe/))
        fireEvent.click(screen.getAllByText('Hansi')[0])
        await act(async () => { fireEvent.click(screen.getByText(/🍺 Bier/)) })
        await act(async () => { fail(new Error('HTTP 504')) })
        expect(vi.mocked(toastError).mock.calls[0][0]).toEqual(new Error('capture.lost: Strafe – Admin (HTTP 504)'))
        expect(screen.getByText('quickEntry.selectPlayer')).toBeInTheDocument()
        fireEvent.click(screen.getAllByText('Hansi')[0])
        await act(async () => { fireEvent.click(screen.getByText(/⚠️ Strafe/)) })
        expect(vi.mocked(api.addPenalty).mock.calls.map(c => c[1].player_ids)).toEqual([[10], [11], [11]])
    })

    it('never reports "not booked" when a gateway error (502/504) reaches reportNotBooked (#44)', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.addPenalty).mockRejectedValueOnce(Object.assign(new Error('HTTP 504'), {status: 504}))
        await renderTabletQuickEntry()
        fireEvent.click(screen.getAllByText('Admin')[0])
        await act(async () => { fireEvent.click(screen.getByText(/⚠️ Strafe/)) })
        const shown = vi.mocked(toastError).mock.calls[0][0] as Error
        expect(shown.message).toContain('sync.unanswered')
        expect(shown.message).not.toContain('capture.lost')
    })

    it('calls api.addPenalty with multiple player ids when multiple selected', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getAllByText('Admin')[0])
        fireEvent.click(screen.getAllByText('Hansi')[0])
        await waitFor(() => {
            fireEvent.click(screen.getByText(/🍺 Bier/))
        })
        await waitFor(() => {
            expect(api.addPenalty).toHaveBeenCalledWith(42, expect.objectContaining({
                player_ids: expect.arrayContaining([10, 11]),
            }))
        })
    })

    it('plays the penalty type sound_key after logging', async () => {
        const { playSound } = await import('@/lib/soundboard')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getAllByText('Admin')[0])
        await waitFor(() => {
            fireEvent.click(screen.getByText(/🍺 Bier/))
        })
        await waitFor(() => {
            expect(playSound).toHaveBeenCalledWith('bell')
        })
    })

    it('passes a null sound_key through unchanged for a penalty type with no sound (no-op, per soundboard tests)', async () => {
        const { playSound } = await import('@/lib/soundboard')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getAllByText('Admin')[0])
        await waitFor(() => {
            fireEvent.click(screen.getByText(/⚠️ Strafe/))
        })
        await waitFor(() => expect(screen.getByText('quickEntry.selectPlayer')).toBeInTheDocument())
        expect(playSound).toHaveBeenCalledWith(null)
    })
})

// ─────────────────────────────────────────────────────────────────────────────
// Drink logging
// ─────────────────────────────────────────────────────────────────────────────

describe('TabletQuickEntryPage — drink logging (inline panel flow)', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addDrinkRound).mockResolvedValue({} as any)
    })

    it('calls api.addDrinkRound with beer + selected players when beer button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        // Select a player in column 1, then tap the inline 🍺 button
        fireEvent.click(screen.getAllByText('Admin')[0])
        await waitFor(() => {
            fireEvent.click(screen.getByText(/🍺 drinks\.beer/))
        })
        await waitFor(() => {
            expect(api.addDrinkRound).toHaveBeenCalledWith(42, expect.objectContaining({
                drink_type: 'beer',
                participant_ids: [10],
            }))
        })
    })

    it('calls api.addDrinkRound with shots when shots button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getAllByText('Admin')[0])
        await waitFor(() => {
            fireEvent.click(screen.getByText(/🥃 drinks\.shots/))
        })
        await waitFor(() => {
            expect(api.addDrinkRound).toHaveBeenCalledWith(42, expect.objectContaining({
                drink_type: 'shots',
                participant_ids: [10],
            }))
        })
    })

    it('logs a drink round for multiple selected players', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getAllByText('Admin')[0])
        fireEvent.click(screen.getAllByText('Hansi')[0])
        await waitFor(() => {
            fireEvent.click(screen.getByText(/🍺 drinks\.beer/))
        })
        await waitFor(() => {
            expect(api.addDrinkRound).toHaveBeenCalledWith(42, expect.objectContaining({
                drink_type: 'beer',
                participant_ids: expect.arrayContaining([10, 11]),
            }))
        })
    })

    it('does not call api.addDrinkRound when no player selected', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        // No selection — the inline drink button is disabled
        fireEvent.click(screen.getByText(/🍺 drinks\.beer/))
        await waitFor(() => expect(api.addDrinkRound).not.toHaveBeenCalled())
    })

    it('deselects all players after a drink round is logged', async () => {
        await renderTabletQuickEntry()
        fireEvent.click(screen.getAllByText('Admin')[0])
        await waitFor(() => expect(screen.getByText(/1 quickEntry\.selected/)).toBeInTheDocument())
        fireEvent.click(screen.getByText(/🍺 drinks\.beer/))
        await waitFor(() => expect(screen.getByText('quickEntry.selectPlayer')).toBeInTheDocument())
    })

    it('invalidates member-balances and guest-balances after logging a drink round', async () => {
        const { api } = await import('@/api/client.ts')
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        const spy = vi.spyOn(qc, 'invalidateQueries')
        const { TabletQuickEntryPage } = await import('../TabletQuickEntryPage')
        render(
            <QueryClientProvider client={qc}>
                <TabletQuickEntryPage eveningId={42} players={PLAYERS as any} onClose={vi.fn()} />
            </QueryClientProvider>
        )
        fireEvent.click(screen.getAllByText('Admin')[0])
        await waitFor(() => {
            fireEvent.click(screen.getByText(/🍺 drinks\.beer/))
        })
        await waitFor(() => expect(api.addDrinkRound).toHaveBeenCalled())
        await waitFor(() => {
            expect(spy).toHaveBeenCalledWith({queryKey: ['member-balances']})
            expect(spy).toHaveBeenCalledWith({queryKey: ['guest-balances']})
        })
    })
})

// ─────────────────────────────────────────────────────────────────────────────
// Per-player overview column
// ─────────────────────────────────────────────────────────────────────────────

describe('TabletQuickEntryPage — overview column', () => {
    const EVENING_WITH_PENALTIES = {
        ...ACTIVE_EVENING,
        penalty_log: [
            // Admin: 2× Bier (1.00) + 3× Strafe (0.50) → 2.00 + 1.50 = 3.50
            { id: 1, player_id: 10, player_name: 'Admin', penalty_type_name: 'Bier',
              icon: '🍺', amount: 2, mode: 'count', unit_amount: 1.00,
              game_id: null, note: null, client_timestamp: Date.now(), created_at: '' },
            { id: 2, player_id: 10, player_name: 'Admin', penalty_type_name: 'Strafe',
              icon: '⚠️', amount: 3, mode: 'count', unit_amount: 0.50,
              game_id: null, note: null, client_timestamp: Date.now(), created_at: '' },
            // Hansi: 1× Bier (1.00) → 1.00
            { id: 3, player_id: 11, player_name: 'Hansi', penalty_type_name: 'Bier',
              icon: '🍺', amount: 1, mode: 'count', unit_amount: 1.00,
              game_id: null, note: null, client_timestamp: Date.now(), created_at: '' },
        ],
        drink_rounds: [
            { id: 1, drink_type: 'beer', participant_ids: [10, 11], client_timestamp: Date.now() },
            { id: 2, drink_type: 'shots', participant_ids: [10], client_timestamp: Date.now() },
        ],
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: EVENING_WITH_PENALTIES as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
    })

    it('renders overview column heading', async () => {
        await renderTabletQuickEntry()
        expect(screen.getByText('quickEntry.overview')).toBeInTheDocument()
    })

    it('renders per-player penalty totals (count-mode + euro-mode), euro-formatted', async () => {
        await renderTabletQuickEntry()
        // Admin: 3.50 € — unique to overview (no penalty group has 3.50)
        expect(screen.getByText(/3,50/)).toBeInTheDocument()
        // Hansi: 1.00 € — appears as penalty group label too, so check ≥ 2 occurrences
        expect(screen.getAllByText(/1,00/).length).toBeGreaterThanOrEqual(2)
    })

    it('renders grand total of all penalties', async () => {
        await renderTabletQuickEntry()
        expect(screen.getByText('quickEntry.totalPenalty')).toBeInTheDocument()
        // Total = 3.50 + 1.00 = 4.50
        expect(screen.getByText(/4,50/)).toBeInTheDocument()
    })

    it('shows drink counts per player when drink rounds exist', async () => {
        await renderTabletQuickEntry()
        // Admin: 1 beer + 1 shot → "🍺 1" and "🥃 1" should appear
        expect(screen.getByText(/🥃 1/)).toBeInTheDocument()
        // Two players have "🍺 1" (Admin + Hansi participated in beer round)
        expect(screen.getAllByText(/🍺 1/).length).toBeGreaterThanOrEqual(2)
    })

    it('does not render ×N booking count badges on penalty buttons', async () => {
        await renderTabletQuickEntry()
        expect(screen.queryByTestId('penalty-count-1')).not.toBeInTheDocument()
        expect(screen.queryByTestId('penalty-count-2')).not.toBeInTheDocument()
    })

    it('draws a bar per player on a shared scale (top player = full bar)', async () => {
        await renderTabletQuickEntry()
        await waitFor(() => {
            const top = screen.getByTestId('overview-bar-10').querySelector('[data-segment="penalty"]') as HTMLElement
            const other = screen.getByTestId('overview-bar-11').querySelector('[data-segment="penalty"]') as HTMLElement
            expect(top.style.width).toBe('100%')
            expect(parseFloat(other.style.width)).toBeCloseTo((1 / 3.5) * 100, 1)
        })
    })

    it('places every drink round on the evening timeline', async () => {
        await renderTabletQuickEntry()
        const tl = screen.getByTestId('drink-timeline')
        expect(tl.querySelectorAll('[data-drink="beer"]')).toHaveLength(1)
        expect(tl.querySelectorAll('[data-drink="shots"]')).toHaveLength(1)
    })
})

describe('TabletQuickEntryPage — booking feedback', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any,
            invalidate: vi.fn(),
        } as any)
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addPenalty).mockResolvedValue([] as any)
        vi.mocked(api.addDrinkRound).mockResolvedValue({} as any)
    })

    it('lights up the booked player row with the amount', async () => {
        await renderTabletQuickEntry()
        expect(screen.queryByTestId('drink-timeline')).not.toBeInTheDocument()
        fireEvent.click(screen.getAllByText('Hansi')[0])
        fireEvent.click(screen.getByText(/⚠️ Strafe/))
        await waitFor(() => {
            expect(screen.getByTestId('overview-row-11')).toHaveAttribute('data-booked', 'true')
        })
        expect(screen.getByTestId('overview-row-11')).toHaveTextContent('+0,50')
        expect(screen.getByTestId('overview-row-10')).not.toHaveAttribute('data-booked')
    })

    it('marks drink bookings with the drink icon', async () => {
        await renderTabletQuickEntry()
        fireEvent.click(screen.getAllByText('Admin')[0])
        fireEvent.click(screen.getByText(/🥃 drinks\.shots/))
        await waitFor(() => {
            expect(screen.getByTestId('overview-row-10')).toHaveTextContent('+🥃')
        })
    })
})

describe('TabletQuickEntryPage — overview totals (no guest cap, present players only)', () => {
    // Admin (member): 7×0.50 = 3.50
    // Hansi (guest): 18×0.50 = 9.00 — shown in full, the treasury-only cap is NOT applied here
    // Absence entry (player_id null): 2.00 — excluded from the present-players overview
    const GUEST_PLAYERS = [
        { id: 10, user_id: 1, regular_member_id: 1, display_name: 'Admin', name: 'Admin', is_king: false, team_id: null, is_present: true },
        { id: 11, user_id: 2, regular_member_id: 2, display_name: 'Hansi', name: 'Hansi', is_king: false, team_id: null, is_present: true },
    ]
    const REGULAR_MEMBERS = [
        { id: 1, name: 'Admin', nickname: null, is_guest: false },
        { id: 2, name: 'Hansi', nickname: null, is_guest: true },
    ]
    const EVENING_WITH_GUEST = {
        ...ACTIVE_EVENING,
        players: GUEST_PLAYERS,
        penalty_log: [
            { id: 1, player_id: 10, player_name: 'Admin', penalty_type_name: 'Strafe',
              icon: '⚠️', amount: 7, mode: 'count', unit_amount: 0.50,
              game_id: null, note: null, client_timestamp: Date.now(), created_at: '' },
            { id: 2, player_id: 11, player_name: 'Hansi', penalty_type_name: 'Strafe',
              icon: '⚠️', amount: 18, mode: 'count', unit_amount: 0.50,
              game_id: null, note: null, client_timestamp: Date.now(), created_at: '' },
            // Retroactive absence entry (no present player)
            { id: 3, player_id: null, player_name: null, regular_member_id: 9, penalty_type_name: 'Abwesenheit',
              icon: '🚫', amount: 2.00, mode: 'euro', unit_amount: null,
              game_id: null, note: null, client_timestamp: Date.now(), created_at: '' },
        ],
        drink_rounds: [],
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: EVENING_WITH_GUEST as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, regularMembers: REGULAR_MEMBERS, guestPenaltyCap: 5.00 }
            return sel ? sel(store) : store
        })
    })

    it('Σ total sums present players uncapped, excluding absence entries', async () => {
        await renderTabletQuickEntry({ players: GUEST_PLAYERS })
        // Σ = Admin 3.50 + Hansi 9.00 (uncapped) = 12.50 — the 2.00 absence entry is NOT counted
        expect(screen.getByText('quickEntry.totalPenalty')).toBeInTheDocument()
        expect(screen.getByText(/12,50/)).toBeInTheDocument()
        expect(screen.queryByText(/14,50/)).not.toBeInTheDocument()
    })

    it('Ø average uses the actual penalties per present player', async () => {
        await renderTabletQuickEntry({ players: GUEST_PLAYERS })
        // Ø = (Admin 3.50 + Hansi 9.00) / 2 present players = 6.25
        expect(screen.getByText('quickEntry.averagePenalty')).toBeInTheDocument()
        expect(screen.getByText(/6,25/)).toBeInTheDocument()
    })

    it('guest row shows the real uncapped penalty, not the cap', async () => {
        await renderTabletQuickEntry({ players: GUEST_PLAYERS })
        // Hansi (guest) row shows the full 9.00 — the 5.00 cap is never applied here
        expect(screen.getByText(/9,00/)).toBeInTheDocument()
        expect(screen.queryByText(/5,00/)).not.toBeInTheDocument()
    })
})

describe('TabletQuickEntryPage — overview column with running game', () => {
    const RUNNING_GAME_WITH_THROWS = {
        id: 1, name: 'Hauptspiel', status: 'running', is_opener: true,
        sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 2.00,
        per_point_penalty: 0, winner_type: 'individual', turn_mode: 'alternating',
        started_at: '2026-01-10T20:30:00', finished_at: null,
        note: '', is_deleted: false, game_players: [],
        active_player_id: null,
        throws: [
            { id: 1, throw_num: 1, pins: 7, cumulative: 7, pin_states: Array(9).fill(false), player_id: 10 },
            { id: 2, throw_num: 2, pins: 5, cumulative: 12, pin_states: Array(9).fill(false), player_id: 10 },
        ],
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, games: [RUNNING_GAME_WITH_THROWS] } as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.setActivePlayer).mockResolvedValue(undefined as any)
    })

    it('shows current cumulative score for player with throws', async () => {
        await renderTabletQuickEntry()
        // Admin (player_id 10) → cumulative 12 from last throw
        expect(screen.getByText(/🎳 12/)).toBeInTheDocument()
    })
})

// ─────────────────────────────────────────────────────────────────────────────
// Select all / none
// ─────────────────────────────────────────────────────────────────────────────

describe('TabletQuickEntryPage — select all / none', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
    })

    it('selects all players when action.all clicked', async () => {
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText('action.all'))
        await waitFor(() => {
            expect(screen.getByText(/2 quickEntry\.selected/)).toBeInTheDocument()
        })
    })

    it('deselects all when action.none clicked after selecting', async () => {
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText('action.all'))
        await waitFor(() => screen.getByText(/quickEntry\.selected/))
        fireEvent.click(screen.getByText('action.none'))
        await waitFor(() => {
            expect(screen.getByText('quickEntry.selectPlayer')).toBeInTheDocument()
        })
    })
})

// ─────────────────────────────────────────────────────────────────────────────
// Finish game flow
// ─────────────────────────────────────────────────────────────────────────────

describe('TabletQuickEntryPage — finish game flow', () => {
    const RUNNING_GAME = {
        id: 1, name: 'Hauptspiel', status: 'running', is_opener: true,
        sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 2.00,
        per_point_penalty: 0, winner_type: 'individual', turn_mode: 'alternating',
        started_at: '2026-01-10T20:30:00', finished_at: null,
        note: '', is_deleted: false, game_players: [], throws: [], active_player_id: null,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithGame = { ...ACTIVE_EVENING, games: [RUNNING_GAME] }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithGame as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.finishGame).mockResolvedValue(undefined as any)
        vi.mocked(api.setActivePlayer).mockResolvedValue(undefined as any)
    })

    it('opens finish game panel when finish button clicked', async () => {
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        await waitFor(() => {
            expect(screen.getByText(/quickEntry\.selectWinner/)).toBeInTheDocument()
        })
    })

    it('shows player names as winner options', async () => {
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        await waitFor(() => {
            expect(screen.getAllByText('Admin').length).toBeGreaterThan(0)
            expect(screen.getAllByText('Hansi').length).toBeGreaterThan(0)
        })
    })

    // Finishing is a sheet like every other form: the header keeps its height and the capture
    // columns stay where they are underneath.
    it('finishes the game in a sheet that leaves the capture columns in place', async () => {
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        const sheet = await screen.findByRole('dialog')
        expect(sheet).toContainElement(screen.getByTestId('finish-panel'))
        expect(within(sheet).getByRole('button', {name: /game\.finish/})).toHaveAttribute('type', 'submit')
        expect(screen.getByText('penalty.who').closest('.hidden')).toBeNull()

        fireEvent.click(within(sheet).getByRole('button', {name: 'action.close'}))
        expect(screen.queryByTestId('finish-panel')).not.toBeInTheDocument()
    })

    // Another device can finish the game while the panel is open here. Nothing of it may carry over.
    it('drops a half-filled panel when its game ends elsewhere', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const show = (...games: object[]) => vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, games } as any, invalidate: vi.fn(),
        } as any)
        const { TabletQuickEntryPage } = await import('../TabletQuickEntryPage')
        const element = () => <TabletQuickEntryPage eveningId={42} players={PLAYERS as any} onClose={vi.fn()} />
        const view = await renderTabletQuickEntry()

        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        fireEvent.click(within(screen.getByTestId('finish-panel')).getByRole('button', {name: 'Hansi'}))

        show({ ...RUNNING_GAME, status: 'finished' }, { ...RUNNING_GAME, id: 2, status: 'open' })
        view.rerender(element())
        expect(screen.queryByTestId('finish-panel')).not.toBeInTheDocument()

        show({ ...RUNNING_GAME, status: 'finished' }, { ...RUNNING_GAME, id: 2 })
        view.rerender(element())
        expect(screen.queryByTestId('finish-panel')).not.toBeInTheDocument()
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        expect(within(screen.getByTestId('finish-panel')).getByRole('button', {name: 'Hansi'})).not.toHaveClass('active')
        expect(screen.getByText(/game\.finish/)).toBeDisabled()
    })

    it('keeps the panel input when an offline game gets its real id on sync', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const show = (...games: object[]) => vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, games } as any, invalidate: vi.fn(),
        } as any)
        const { TabletQuickEntryPage } = await import('../TabletQuickEntryPage')
        const element = () => <TabletQuickEntryPage eveningId={42} players={PLAYERS as any} onClose={vi.fn()} />
        show({ ...RUNNING_GAME, id: -1700000000000 })
        const view = await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        fireEvent.click(within(screen.getByTestId('finish-panel')).getByRole('button', {name: 'Hansi'}))

        show()  // the queue is empty, the evening not yet refetched
        view.rerender(element())
        show({ ...RUNNING_GAME, id: 7 })
        view.rerender(element())

        expect(within(screen.getByTestId('finish-panel')).getByRole('button', {name: 'Hansi'})).toHaveClass('active')
    })

    it('calls api.finishGame when winner selected and confirm clicked', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        await waitFor(() => screen.getByText(/quickEntry\.selectWinner/))
        // Select winner (Admin, player id 10, ref = p:10) — chip in the finish panel.
        // The finish panel is rendered BEFORE the three-column player list in the DOM,
        // so the first match of 'Admin' is the finish panel chip button.
        const winnerButtons = screen.getAllByText('Admin')
        fireEvent.click(winnerButtons[0])
        // Wait for the submit button to become enabled (winnerRef state update)
        await waitFor(() => expect(screen.getByText(/game\.finish/)).not.toBeDisabled())
        fireEvent.click(screen.getByText(/game\.finish/))
        await waitFor(() => {
            expect(api.finishGame).toHaveBeenCalledWith(42, 1, expect.objectContaining({
                winner_ref: 'p:10',
                winner_name: 'Admin',
            }))
        })
    })

    it('celebrates when the opener game is finished with a player winner', async () => {
        const { celebrate } = await import('@/lib/celebrate')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        await waitFor(() => screen.getByText(/quickEntry\.selectWinner/))
        const winnerButtons = screen.getAllByText('Admin')
        fireEvent.click(winnerButtons[0])
        await waitFor(() => expect(screen.getByText(/game\.finish/)).not.toBeDisabled())
        fireEvent.click(screen.getByText(/game\.finish/))
        await waitFor(() => {
            expect(celebrate).toHaveBeenCalledWith('king', '👑 celebration.king')
        })
    })

    it('shows a loser penalty preview once a winner is selected, even with per_point_penalty 0', async () => {
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        await waitFor(() => screen.getByText(/quickEntry\.selectWinner/))
        expect(screen.queryByText(/game\.perPointPreview/)).not.toBeInTheDocument()
        const winnerButtons = screen.getAllByText('Admin')
        fireEvent.click(winnerButtons[0])
        await waitFor(() => {
            expect(screen.getByText(/game\.perPointPreview/)).toBeInTheDocument()
            expect(screen.getAllByText('Hansi').length).toBeGreaterThan(1)
            expect(screen.getAllByText(/2,00.€/).length).toBeGreaterThan(0)
        })
    })

    it('closes finish panel when its sheet is closed', async () => {
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        await waitFor(() => screen.getByText(/quickEntry\.selectWinner/))
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {name: 'action.close'}))
        await waitFor(() => {
            expect(screen.queryByText(/quickEntry\.selectWinner/)).not.toBeInTheDocument()
        })
    })

    it('shows score inputs for each player in finish panel', async () => {
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        await waitFor(() => screen.getByText(/quickEntry\.selectWinner/))
        expect(screen.getByText(/game\.scores/)).toBeInTheDocument()
        const inputs = screen.getAllByPlaceholderText('0')
        expect(inputs.length).toBeGreaterThanOrEqual(2)
    })

    it('includes manually entered scores in api.finishGame call', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        await waitFor(() => screen.getByText(/quickEntry\.selectWinner/))
        const inputs = screen.getAllByPlaceholderText('0')
        fireEvent.change(inputs[0], { target: { value: '42' } })
        const winnerButtons = screen.getAllByText('Admin')
        fireEvent.click(winnerButtons[0])
        await waitFor(() => expect(screen.getByText(/game\.finish/)).not.toBeDisabled())
        fireEvent.click(screen.getByText(/game\.finish/))
        await waitFor(() => {
            expect(api.finishGame).toHaveBeenCalledWith(42, 1, expect.objectContaining({
                scores: expect.objectContaining({ 'p:10': 42 }),
            }))
        })
    })

    it('invalidates member-balances and guest-balances after finishing a game', async () => {
        const { api } = await import('@/api/client.ts')
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithGame = { ...ACTIVE_EVENING, games: [RUNNING_GAME] }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithGame as any,
            invalidate: vi.fn(),
        } as any)
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        const spy = vi.spyOn(qc, 'invalidateQueries')
        const { TabletQuickEntryPage } = await import('../TabletQuickEntryPage')
        render(
            <QueryClientProvider client={qc}>
                <TabletQuickEntryPage eveningId={42} players={PLAYERS as any} onClose={vi.fn()} />
            </QueryClientProvider>
        )
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        await waitFor(() => screen.getByText(/quickEntry\.selectWinner/))
        const winnerButtons = screen.getAllByText('Admin')
        fireEvent.click(winnerButtons[0])
        await waitFor(() => expect(screen.getByText(/game\.finish/)).not.toBeDisabled())
        fireEvent.click(screen.getByText(/game\.finish/))
        await waitFor(() => expect(api.finishGame).toHaveBeenCalled())
        await waitFor(() => {
            expect(spy).toHaveBeenCalledWith({queryKey: ['member-balances']})
            expect(spy).toHaveBeenCalledWith({queryKey: ['guest-balances']})
        })
    })
})

describe('TabletQuickEntryPage — winner preselected from the scores', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const game = {
            id: 1, name: 'Hausnummer', status: 'running', is_opener: false, winner_from_score: true,
            sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 1, per_point_penalty: 0,
            winner_type: 'individual', turn_mode: 'alternating', started_at: '2026-01-10T20:30:00',
            finished_at: null, note: '', is_deleted: false, game_players: [], throws: [], active_player_id: null,
        }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, games: [game] } as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.finishGame).mockResolvedValue(undefined as any)
    })

    it('finishes with the best score as winner without picking one', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        const panel = await screen.findByTestId('finish-panel')
        fireEvent.change(within(panel).getByLabelText('Admin'), { target: { value: '12' } })
        fireEvent.change(within(panel).getByLabelText('Hansi'), { target: { value: '20' } })
        expect(within(panel).getByRole('button', { name: 'Hansi' })).toHaveClass('active')
        expect(within(panel).getByText('game.winnerFromScoreHint')).toBeInTheDocument()
        fireEvent.click(within(panel).getByRole('button', { name: /game\.finish/ }))
        await waitFor(() => expect(api.finishGame).toHaveBeenCalledWith(42, 1, expect.objectContaining({ winner_ref: 'p:11' })))
    })
})

describe('TabletQuickEntryPage — finish a manual-penalties game', () => {
    const MANUAL_GAME = {
        id: 1, name: 'Strafenspiel', status: 'running', is_opener: false, manual_penalties: true,
        sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 2.00,
        per_point_penalty: 0, winner_type: 'individual', turn_mode: 'alternating',
        started_at: '2026-01-10T20:30:00', finished_at: null,
        note: '', is_deleted: false, game_players: [], throws: [], active_player_id: null,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, games: [MANUAL_GAME] } as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.finishGame).mockResolvedValue(undefined as any)
    })

    it('books the per-player penalties instead of the loser penalty', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.finishGame/))
        await waitFor(() => screen.getByText(/quickEntry\.selectWinner/))
        expect(screen.queryByText(/game\.perPointPreview/)).not.toBeInTheDocument()
        fireEvent.click(screen.getAllByText('Admin')[0])
        fireEvent.change(screen.getByLabelText('game.manualPenalties: Hansi'), { target: { value: '1,5' } })
        // Admin's field is still empty — finishing stays blocked until it holds an amount, 0 included
        expect(screen.getByText(/game\.finish/).closest('button')).toBeDisabled()
        fireEvent.change(screen.getByLabelText('game.manualPenalties: Admin'), { target: { value: '0' } })
        await waitFor(() => expect(screen.getByText(/game\.finish/)).not.toBeDisabled())
        fireEvent.click(screen.getByText(/game\.finish/))
        await waitFor(() => expect(api.finishGame).toHaveBeenCalled())
        const body = vi.mocked(api.finishGame).mock.calls[0][2] as any
        expect(body.winner_ref).toBe('p:10')
        expect(body.loser_penalty).toBeUndefined()
        expect(body.player_penalties).toEqual({ 'p:11': 1.5 })
    })
})

// ─────────────────────────────────────────────────────────────────────────────
// Alle Neune celebration on new-throw arrival
// ─────────────────────────────────────────────────────────────────────────────

describe('TabletQuickEntryPage — alle neune celebration', () => {
    const gameWithThrows = (throws: any[]) => ({
        id: 1, name: 'Hauptspiel', status: 'running', is_opener: true,
        sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 2.00,
        per_point_penalty: 0, winner_type: 'individual', turn_mode: 'alternating',
        started_at: '2026-01-10T20:30:00', finished_at: null,
        note: '', is_deleted: false, game_players: [], active_player_id: null,
        throws,
    })

    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.setActivePlayer).mockResolvedValue(undefined as any)
    })

    it('celebrates when a newly-arrived throw has 9 pins', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const { celebrate } = await import('@/lib/celebrate')
        const { TabletQuickEntryPage } = await import('../TabletQuickEntryPage')

        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, games: [gameWithThrows([
                { id: 1, throw_num: 1, pins: 7, cumulative: 7, pin_states: Array(9).fill(false), player_id: 10 },
            ])] } as any,
            invalidate: vi.fn(),
        } as any)
        const { rerender } = await renderTabletQuickEntry()

        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, games: [gameWithThrows([
                { id: 1, throw_num: 1, pins: 7, cumulative: 7, pin_states: Array(9).fill(false), player_id: 10 },
                { id: 2, throw_num: 2, pins: 9, cumulative: 16, pin_states: Array(9).fill(true), player_id: 10 },
            ])] } as any,
            invalidate: vi.fn(),
        } as any)
        rerender(<TabletQuickEntryPage eveningId={42} players={PLAYERS as any} onClose={vi.fn()} />)

        await waitFor(() => {
            expect(celebrate).toHaveBeenCalledWith('allnine', '🎯 celebration.allnine')
        })
    })

    it('does not celebrate for a normal (non-9) throw', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const { celebrate } = await import('@/lib/celebrate')
        const { TabletQuickEntryPage } = await import('../TabletQuickEntryPage')

        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, games: [gameWithThrows([
                { id: 1, throw_num: 1, pins: 7, cumulative: 7, pin_states: Array(9).fill(false), player_id: 10 },
            ])] } as any,
            invalidate: vi.fn(),
        } as any)
        const { rerender } = await renderTabletQuickEntry()

        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, games: [gameWithThrows([
                { id: 1, throw_num: 1, pins: 7, cumulative: 7, pin_states: Array(9).fill(false), player_id: 10 },
                { id: 2, throw_num: 2, pins: 5, cumulative: 12, pin_states: Array(9).fill(false), player_id: 10 },
            ])] } as any,
            invalidate: vi.fn(),
        } as any)
        rerender(<TabletQuickEntryPage eveningId={42} players={PLAYERS as any} onClose={vi.fn()} />)

        await waitFor(() => {
            expect(screen.getByText(/🎳 12/)).toBeInTheDocument()
        })
        expect(celebrate).not.toHaveBeenCalled()
    })

})

// ─────────────────────────────────────────────────────────────────────────────
// New game auto-start
// ─────────────────────────────────────────────────────────────────────────────

describe('TabletQuickEntryPage — new game auto-start', () => {
    const GAME_TEMPLATE = {
        id: 5, name: 'Hauptspiel', is_opener: false, winner_type: 'individual',
        turn_mode: 'alternating', default_loser_penalty: 2.00, per_point_penalty: 0,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, games: [] } as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, gameTemplates: [GAME_TEMPLATE], regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addGame).mockResolvedValue({ id: 99, name: 'Hauptspiel' } as any)
        vi.mocked(api.startGame).mockResolvedValue(undefined as any)
    })

    it('opens the template picker when the island requests the game action without a game', async () => {
        await renderTabletQuickEntry()
        const {requestQuickEntryGameAction} = await import('@/lib/quickEntryEvents.ts')
        act(() => requestQuickEntryGameAction())
        expect(await screen.findByText('Hauptspiel')).toBeInTheDocument()
    })

    it('calls api.startGame immediately after api.addGame when creating a game', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.newGame/))
        await waitFor(() => screen.getByText('Hauptspiel'))
        fireEvent.click(screen.getByText('Hauptspiel'))
        fireEvent.click(screen.getByRole('button', {name: 'game.start'}))
        await waitFor(() => {
            expect(api.addGame).toHaveBeenCalledWith(42, expect.objectContaining({
                name: 'Hauptspiel',
                template_id: 5,
            }))
            expect(api.startGame).toHaveBeenCalledWith(42, 99, undefined)
        })
    })

    it('waits for the start button, so the game can be made the president game first', async () => {
        const { api } = await import('@/api/client.ts')
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null,
                gameTemplates: [{ ...GAME_TEMPLATE, name: 'Königsspiel', is_opener: true }] }
            return sel ? sel(store) : store
        })
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.newGame/))
        fireEvent.click(await screen.findByText(/Königsspiel/))
        expect(api.addGame).not.toHaveBeenCalled()
        // The opener template comes as the king game; the president switch turns that off
        expect(screen.getByRole('button', {name: /game\.isOpener/})).toHaveAttribute('aria-pressed', 'true')
        fireEvent.click(screen.getByRole('button', {name: /game\.presidentGameLabel/}))
        expect(screen.getByRole('button', {name: /game\.isOpener/})).toHaveAttribute('aria-pressed', 'false')
        fireEvent.click(screen.getByRole('button', {name: 'game.start'}))
        await waitFor(() => {
            expect(api.addGame).toHaveBeenCalledWith(42, expect.objectContaining({
                name: 'Königsspiel', is_opener: false, is_president_game: true,
            }))
        })
    })

    it('offers king and president only for individual games', async () => {
        const { api } = await import('@/api/client.ts')
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null,
                gameTemplates: [{ ...GAME_TEMPLATE, name: 'Teamspiel', winner_type: 'team' }] }
            return sel ? sel(store) : store
        })
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.newGame/))
        fireEvent.click(await screen.findByText('Teamspiel'))
        expect(screen.queryByRole('button', {name: /game\.presidentGameLabel/})).not.toBeInTheDocument()
        expect(screen.queryByRole('button', {name: /game\.isOpener/})).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', {name: 'game.start'}))
        await waitFor(() => {
            expect(api.addGame).toHaveBeenCalledWith(42, expect.objectContaining({is_opener: false}))
        })
    })
})

describe('TabletQuickEntryPage — new game auto-start blocked without teams', () => {
    // Deliberately winner_type: 'individual' — teams are set up once for the whole evening,
    // so the guard blocks auto-start for every template, not just team-mode ones.
    const GAME_TEMPLATE_NO_TEAMS = {
        id: 6, name: 'Warmup', is_opener: false, winner_type: 'individual',
        turn_mode: null, default_loser_penalty: 2.00, per_point_penalty: 0,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, teams: [], games: [] } as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, gameTemplates: [GAME_TEMPLATE_NO_TEAMS], regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addGame).mockResolvedValue({ id: 100, name: 'Warmup' } as any)
        vi.mocked(api.startGame).mockResolvedValue(undefined as any)
    })

    it('creates the game but does not auto-start it, showing a toast instead', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/quickEntry\.newGame/))
        await waitFor(() => screen.getByText('Warmup'))
        fireEvent.click(screen.getByText('Warmup'))
        fireEvent.click(screen.getByRole('button', {name: 'game.start'}))
        await waitFor(() => {
            expect(api.addGame).toHaveBeenCalledWith(42, expect.objectContaining({
                name: 'Warmup',
                template_id: 6,
            }))
            expect(showToast).toHaveBeenCalledWith('game.teamsRequired', 'error')
        })
        expect(api.startGame).not.toHaveBeenCalled()
    })
})

describe('TabletQuickEntryPage — new game auto-start blocked when players unassigned', () => {
    const GAME_TEMPLATE_NO_TEAMS = {
        id: 7, name: 'Warmup', is_opener: false, winner_type: 'individual',
        turn_mode: null, default_loser_penalty: 2.00, per_point_penalty: 0,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: {
                ...ACTIVE_EVENING,
                teams: [{ id: 1, name: 'Team A' }],
                players: [{ ...PLAYERS[0], team_id: null }, { ...PLAYERS[1], team_id: null }],
                games: [],
            } as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, gameTemplates: [GAME_TEMPLATE_NO_TEAMS], regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addGame).mockResolvedValue({ id: 101, name: 'Warmup' } as any)
        vi.mocked(api.startGame).mockResolvedValue(undefined as any)
    })

    it('creates the game but does not auto-start it, showing a toast instead', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast')
        const unassignedPlayers = [{ ...PLAYERS[0], team_id: null }, { ...PLAYERS[1], team_id: null }]
        await renderTabletQuickEntry({ players: unassignedPlayers })
        fireEvent.click(screen.getByText(/quickEntry\.newGame/))
        await waitFor(() => screen.getByText('Warmup'))
        fireEvent.click(screen.getByText('Warmup'))
        fireEvent.click(screen.getByRole('button', {name: 'game.start'}))
        await waitFor(() => {
            expect(showToast).toHaveBeenCalledWith('team.cannotStartUnassigned', 'error')
        })
        expect(api.startGame).not.toHaveBeenCalled()
    })
})

// ─────────────────────────────────────────────────────────────────────────────
// Throw strip
// ─────────────────────────────────────────────────────────────────────────────

describe('TabletQuickEntryPage — throw strip', () => {
    const RUNNING_GAME_WITH_THROWS = {
        id: 1, name: 'Hauptspiel', status: 'running', is_opener: true,
        sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 2.00,
        per_point_penalty: 0, winner_type: 'individual', turn_mode: 'alternating',
        started_at: '2026-01-10T20:30:00', finished_at: null,
        note: '', is_deleted: false, game_players: [],
        active_player_id: null,
        throws: [
            { id: 1, throw_num: 1, pins: 7, cumulative: 7, pin_states: Array(9).fill(false), player_id: 10 },
            { id: 2, throw_num: 2, pins: 5, cumulative: 12, pin_states: Array(9).fill(false), player_id: 11 },
        ],
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithGame = { ...ACTIVE_EVENING, games: [RUNNING_GAME_WITH_THROWS] }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithGame as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.setActivePlayer).mockResolvedValue(undefined as any)
        vi.mocked(api.deleteCameraThrow).mockResolvedValue(undefined as any)
    })

    it('shows the throws newest first, named after the thrower', async () => {
        await renderTabletQuickEntry()
        const ribbon = screen.getByTestId('throw-ribbon')
        const cells = within(ribbon).getAllByRole('button', {name: /^quickEntry\.throw /})
        expect(cells.map(c => c.getAttribute('aria-label'))).toEqual([
            'quickEntry.throw 2: Hansi, 5',
            'quickEntry.throw 1: Admin, 7',
        ])
    })

    it('carries no per-throw icon buttons in the strip', async () => {
        await renderTabletQuickEntry()
        expect(screen.queryByLabelText('quickEntry.voidThrow')).not.toBeInTheDocument()
        expect(screen.queryByLabelText('quickEntry.editThrow')).not.toBeInTheDocument()
    })

    it('shows pin counts in strip', async () => {
        await renderTabletQuickEntry()
        // pins 7 and 5 shown
        expect(screen.getByText('7')).toBeInTheDocument()
        expect(screen.getByText('5')).toBeInTheDocument()
    })

    it('voids a throw from its sheet', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByRole('button', {name: /^quickEntry\.throw 2:/}))
        const sheet = await screen.findByRole('dialog')
        expect(within(sheet).getByText('quickEntry.throw 2 · Hansi')).toBeInTheDocument()
        fireEvent.click(within(sheet).getByText('quickEntry.voidThrow'))
        await waitFor(() => {
            expect(api.deleteCameraThrow).toHaveBeenCalledWith(42, 1, 2)
        })
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    })

    it('keeps the throw sheet open when voiding fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.deleteCameraThrow).mockRejectedValueOnce(new Error('nope'))
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByRole('button', {name: /^quickEntry\.throw 2:/}))
        fireEvent.click(within(await screen.findByRole('dialog')).getByText('quickEntry.voidThrow'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
        expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('lets an admin correct a throw in its sheet', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateCameraThrow).mockResolvedValue(undefined as any)
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByRole('button', {name: /^quickEntry\.throw 1:/}))
        const sheet = await screen.findByRole('dialog')
        fireEvent.click(within(sheet).getByText('quickEntry.editThrow'))
        fireEvent.change(within(sheet).getByLabelText('quickEntry.pins'), {target: {value: '9'}})
        fireEvent.change(within(sheet).getByLabelText('quickEntry.gameScore'), {target: {value: '9'}})
        fireEvent.click(within(sheet).getByRole('button', {name: 'action.save'}))
        await waitFor(() => {
            expect(api.updateCameraThrow).toHaveBeenCalledWith(42, 1, 1, {pins: 9, cumulative: 9})
        })
    })

    it('offers no correction to members', async () => {
        const { isAdmin } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByRole('button', {name: /^quickEntry\.throw 1:/}))
        const sheet = await screen.findByRole('dialog')
        expect(within(sheet).queryByText('quickEntry.editThrow')).not.toBeInTheDocument()
        expect(within(sheet).getByText('quickEntry.voidThrow')).toBeInTheDocument()
    })

    it('opens the pin heatmap in a sheet', async () => {
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByRole('button', {name: 'quickEntry.heatmap'}))
        const sheet = await screen.findByRole('dialog')
        expect(within(sheet).getByText('quickEntry.heatmapHint')).toBeInTheDocument()
        expect(within(sheet).getAllByTestId(/^heatmap-pin-/)).toHaveLength(9)
    })
})

// ─────────────────────────────────────────────────────────────────────────────
// Recent event deletion
// ─────────────────────────────────────────────────────────────────────────────

describe('TabletQuickEntryPage — recent event deletion', () => {
    const EVENING_WITH_LOG = {
        ...ACTIVE_EVENING,
        penalty_log: [
            {
                id: 101, player_id: 10, player_name: 'Admin', penalty_type_name: 'Bier',
                icon: '🍺', amount: 1, mode: 'count', unit_amount: 1.00,
                game_id: null, note: null, client_timestamp: Date.now() - 60000, created_at: new Date().toISOString(),
            },
        ],
        drink_rounds: [],
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: EVENING_WITH_LOG as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deletePenalty).mockResolvedValue(undefined as any)
    })

    it('shows recent events section label', async () => {
        await renderTabletQuickEntry()
        // recentEvents.length > 0 causes the section to render
        expect(screen.getByText('quickEntry.recent')).toBeInTheDocument()
    })

    it('confirms before deleting — first click shows 🗑 icon', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        // The recent event button initially shows the event icon (🍺).
        // Find it by its accessible name which includes 'Admin' (label span).
        // The player column also has an 'Admin' button, so take the last match.
        const adminBtns = screen.getAllByRole('button', { name: /Admin/ })
        fireEvent.click(adminBtns[adminBtns.length - 1]) // first click → confirming
        // After first click the button switches to 🗑 icon — API not yet called
        await waitFor(() => expect(screen.getByText('🗑')).toBeInTheDocument())
        expect(api.deletePenalty).not.toHaveBeenCalled()
    })

    it('calls api.deletePenalty on second click (confirmed)', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        // First click: event button → sets confirmingKey (shows 🗑 icon)
        const adminBtns = screen.getAllByRole('button', { name: /Admin/ })
        fireEvent.click(adminBtns[adminBtns.length - 1])
        await waitFor(() => screen.getByText('🗑'))
        // Second click on the same button (now the 🗑 icon's parent button)
        fireEvent.click(screen.getByText('🗑').closest('button')!)
        await waitFor(() => {
            expect(api.deletePenalty).toHaveBeenCalledWith(42, 101)
        })
    })

    it('cancels delete confirmation when tapping somewhere outside', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        const adminBtns = screen.getAllByRole('button', { name: /Admin/ })
        const recentBtn = adminBtns[adminBtns.length - 1]
        fireEvent.click(recentBtn)
        await waitFor(() => expect(screen.getByText('🗑')).toBeInTheDocument())

        // Tap outside (e.g. on a non-focusable section label / background)
        fireEvent.pointerDown(screen.getByText('quickEntry.overview'))
        await waitFor(() => expect(screen.queryByText('🗑')).not.toBeInTheDocument())
        expect(api.deletePenalty).not.toHaveBeenCalled()

        // Tapping the recent entry again enters confirmation rather than deleting immediately
        fireEvent.click(recentBtn)
        await waitFor(() => expect(screen.getByText('🗑')).toBeInTheDocument())
        expect(api.deletePenalty).not.toHaveBeenCalled()

        // Click outside also cancels
        fireEvent.click(screen.getByText('quickEntry.recent'))
        await waitFor(() => expect(screen.queryByText('🗑')).not.toBeInTheDocument())
        expect(api.deletePenalty).not.toHaveBeenCalled()
    })

    it('shows why a pending entry could not be cancelled instead of reporting it as removed', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const cancelPendingItem = vi.fn(() => Promise.reject(new Error('already sent')))
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...EVENING_WITH_LOG, penalty_log: [{ ...EVENING_WITH_LOG.penalty_log[0], id: -3000000001 }] } as any,
            invalidate: vi.fn(), cancelPendingItem,
        } as any)
        const { toastError } = await import('@/utils/error.ts')
        const receipts = vi.fn()
        window.addEventListener('kegelkasse:quick-entry-event', receipts)
        await renderTabletQuickEntry()
        const adminBtns = screen.getAllByRole('button', { name: /Admin/ })
        fireEvent.click(adminBtns[adminBtns.length - 1])
        await waitFor(() => expect(toastError).toHaveBeenCalledWith(new Error('already sent')))
        expect(receipts).not.toHaveBeenCalled()
        window.removeEventListener('kegelkasse:quick-entry-event', receipts)
    })

    it('cancels delete confirmation on Escape key', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        const adminBtns = screen.getAllByRole('button', { name: /Admin/ })
        fireEvent.click(adminBtns[adminBtns.length - 1])
        await waitFor(() => expect(screen.getByText('🗑')).toBeInTheDocument())

        fireEvent.keyDown(document, { key: 'Escape' })
        await waitFor(() => expect(screen.queryByText('🗑')).not.toBeInTheDocument())
        expect(api.deletePenalty).not.toHaveBeenCalled()
    })
})

// ─────────────────────────────────────────────────────────────────────────────
// Start game (open game)
// ─────────────────────────────────────────────────────────────────────────────

describe('TabletQuickEntryPage — start game', () => {
    const OPEN_GAME = {
        id: 3, name: 'Eröffnungsspiel', status: 'open', is_opener: true,
        sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 0,
        per_point_penalty: 0, winner_type: 'individual', turn_mode: 'alternating',
        started_at: null, finished_at: null,
        note: '', is_deleted: false, game_players: [], throws: [], active_player_id: null,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithOpenGame = { ...ACTIVE_EVENING, games: [OPEN_GAME] }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithOpenGame as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.startGame).mockResolvedValue(undefined as any)
        vi.mocked(api.setActivePlayer).mockResolvedValue(undefined as any)
    })

    it('shows start game button for admin with open game', async () => {
        await renderTabletQuickEntry()
        expect(screen.getByText(/game\.start/)).toBeInTheDocument()
    })

    it('marks the game bar while the game has not been started', async () => {
        await renderTabletQuickEntry()
        const bar = screen.getByTestId('game-bar')
        expect(bar).toHaveClass('bg-accent-tint')
        expect(within(bar).getByText('quickEntry.notStarted')).toBeInTheDocument()
    })

    it('calls api.startGame when start button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/game\.start/))
        await waitFor(() => {
            expect(api.startGame).toHaveBeenCalledWith(42, 3, undefined)
        })
    })

    it('starts the open game when the island requests the game action', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()
        const {requestQuickEntryGameAction} = await import('@/lib/quickEntryEvents.ts')
        act(() => requestQuickEntryGameAction())
        await waitFor(() => {
            expect(api.startGame).toHaveBeenCalledWith(42, 3, undefined)
        })
    })
})

describe('TabletQuickEntryPage — penalty booked while no game runs', () => {
    const OPEN_GAME = {
        id: 3, name: 'Eröffnungsspiel', status: 'open', is_opener: false,
        sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 0,
        per_point_penalty: 0, winner_type: 'individual', turn_mode: 'alternating',
        started_at: null, finished_at: null,
        note: '', is_deleted: false, game_players: [], throws: [], active_player_id: null,
    }
    const penaltyAt = (client_timestamp: number) => ({
        id: client_timestamp, player_id: 10, team_id: null, regular_member_id: 1, game_id: null,
        player_name: 'Admin', penalty_type_name: 'Bier', icon: '🍺', amount: 1, mode: 'count',
        unit_amount: 1, client_timestamp,
    })

    async function showEvening(evening: Record<string, unknown>) {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: evening as any, invalidate: vi.fn() } as any)
    }

    async function renderAndBook(games: unknown[]) {
        await showEvening({ ...ACTIVE_EVENING, games, penalty_log: [penaltyAt(Date.now() - 60_000)] })
        const { TabletQuickEntryPage } = await import('../TabletQuickEntryPage')
        const element = () => <TabletQuickEntryPage eveningId={42} players={PLAYERS as any} onClose={vi.fn()}/>
        const view = render(element(), { wrapper: makeWrapper() })
        // Penalties from before the quick entry opened never ask
        expect(screen.queryByTestId('no-game-prompt')).not.toBeInTheDocument()
        const bookedAt = Date.now() + 1000
        await showEvening({ ...ACTIVE_EVENING, games, penalty_log: [penaltyAt(bookedAt)] })
        view.rerender(element())
        return { view, element, bookedAt }
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null, gameTemplates: [] }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.startGame).mockResolvedValue(undefined as any)
    })

    it('asks to start the open game and starts it at the booked penalty', async () => {
        const { api } = await import('@/api/client.ts')
        const { bookedAt } = await renderAndBook([OPEN_GAME])
        const prompt = await screen.findByTestId('no-game-prompt')
        fireEvent.click(within(prompt).getByRole('button', { name: 'quickEntry.noGamePrompt.start' }))
        await waitFor(() => expect(api.startGame).toHaveBeenCalledWith(42, 3, bookedAt))
    })

    it('offers a new game when none is set up', async () => {
        await renderAndBook([])
        const prompt = await screen.findByTestId('no-game-prompt')
        expect(within(prompt).getByText('quickEntry.noGamePrompt.newMessage')).toBeInTheDocument()
        expect(within(prompt).getByText(/quickEntry\.newGame/)).toBeInTheDocument()
    })

    it('does not ask again for this game once declined', async () => {
        const { view, element } = await renderAndBook([OPEN_GAME])
        fireEvent.click(within(await screen.findByTestId('no-game-prompt')).getByText('quickEntry.noGamePrompt.withoutGame'))
        await waitFor(() => expect(screen.queryByTestId('no-game-prompt')).not.toBeInTheDocument())
        await showEvening({ ...ACTIVE_EVENING, games: [OPEN_GAME], penalty_log: [penaltyAt(Date.now() + 5000)] })
        view.rerender(element())
        expect(screen.queryByTestId('no-game-prompt')).not.toBeInTheDocument()
    })
})

describe('TabletQuickEntryPage — game start/finish is not admin-gated', () => {
    // Backend (require_club_member) and GamesPage.tsx both let any club member
    // start/finish games — Quick Entry must not be stricter than that.
    const OPEN_GAME = {
        id: 3, name: 'Eröffnungsspiel', status: 'open', is_opener: true,
        sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 0,
        per_point_penalty: 0, winner_type: 'individual', turn_mode: 'alternating',
        started_at: null, finished_at: null,
        note: '', is_deleted: false, game_players: [], throws: [], active_player_id: null,
    }
    const RUNNING_GAME = {
        ...OPEN_GAME, id: 4, status: 'running', started_at: '2026-01-10T20:30:00',
    }

    async function setUpAsMember(games: any[]) {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, games } as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ...ADMIN_USER, role: 'member' }, penaltyTypes: PENALTY_TYPES, gameTemplates: [], regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.startGame).mockResolvedValue(undefined as any)
        vi.mocked(api.setActivePlayer).mockResolvedValue(undefined as any)
    }

    it('shows the start button for a non-admin member with an open game', async () => {
        await setUpAsMember([OPEN_GAME])
        await renderTabletQuickEntry()
        expect(screen.getByText(/game\.start/)).toBeInTheDocument()
    })

    it('shows the finish game button for a non-admin member with a running game', async () => {
        await setUpAsMember([RUNNING_GAME])
        await renderTabletQuickEntry()
        expect(screen.getByText(/quickEntry\.finishGame/)).toBeInTheDocument()
    })

    it('shows the new-game button for a non-admin member with no active game', async () => {
        await setUpAsMember([])
        await renderTabletQuickEntry()
        expect(screen.getByText(/quickEntry\.newGame/)).toBeInTheDocument()
    })
})

describe('TabletQuickEntryPage — start game blocked without teams', () => {
    // Deliberately winner_type: 'individual' — the teams-required guard applies to every
    // game, not just team-mode ones, since teams are set up once for the whole evening.
    const OPEN_INDIVIDUAL_GAME = {
        id: 4, name: 'Warmup 2', status: 'open', is_opener: false,
        sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 0,
        per_point_penalty: 0, winner_type: 'individual', turn_mode: null,
        started_at: null, finished_at: null,
        note: '', is_deleted: false, game_players: [], throws: [], active_player_id: null,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        // No teams on the evening — no game (individual or team) must be startable
        const eveningWithOpenTeamGame = { ...ACTIVE_EVENING, teams: [], games: [OPEN_INDIVIDUAL_GAME] }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithOpenTeamGame as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.startGame).mockResolvedValue(undefined as any)
    })

    it('shows the missing teams in the game line', async () => {
        await renderTabletQuickEntry()
        expect(within(screen.getByTestId('game-bar')).getByText('quickEntry.noTeams')).toBeInTheDocument()
    })

    it('does not call api.startGame and shows a toast when start button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast')
        await renderTabletQuickEntry()
        fireEvent.click(screen.getByText(/game\.start/))
        await waitFor(() => {
            expect(showToast).toHaveBeenCalledWith('game.teamsRequired', 'error')
        })
        expect(api.startGame).not.toHaveBeenCalled()
    })
})

describe('TabletQuickEntryPage — start game blocked when players unassigned', () => {
    const OPEN_INDIVIDUAL_GAME = {
        id: 5, name: 'Warmup 3', status: 'open', is_opener: false,
        sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 0,
        per_point_penalty: 0, winner_type: 'individual', turn_mode: null,
        started_at: null, finished_at: null,
        note: '', is_deleted: false, game_players: [], throws: [], active_player_id: null,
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
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithUnassigned as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.startGame).mockResolvedValue(undefined as any)
    })

    it('shows the unassigned players in the game line', async () => {
        await renderTabletQuickEntry({ players: [{ ...PLAYERS[0], team_id: null }, { ...PLAYERS[1], team_id: null }] })
        expect(within(screen.getByTestId('game-bar')).getByText('quickEntry.unassigned')).toBeInTheDocument()
    })

    it('does not call api.startGame and shows a toast when start button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast')
        await renderTabletQuickEntry({ players: [{ ...PLAYERS[0], team_id: null }, { ...PLAYERS[1], team_id: null }] })
        fireEvent.click(screen.getByText(/game\.start/))
        await waitFor(() => {
            expect(showToast).toHaveBeenCalledWith('team.cannotStartUnassigned', 'error')
        })
        expect(api.startGame).not.toHaveBeenCalled()
    })
})

describe('TabletQuickEntryPage — mobile layout and Dynamic Island notifications', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addPenalty).mockResolvedValue({} as any)
        vi.mocked(api.addDrinkRound).mockResolvedValue({} as any)
    })

    it('switches between mobile Buchen and Stand panes', async () => {
        await renderTabletQuickEntry()
        const bookTab = screen.getByTestId('quick-entry-tab-book')
        const overviewTab = screen.getByTestId('quick-entry-tab-overview')
        expect(bookTab).toHaveAttribute('aria-pressed', 'true')
        expect(overviewTab).toHaveAttribute('aria-pressed', 'false')

        fireEvent.click(overviewTab)
        expect(bookTab).toHaveAttribute('aria-pressed', 'false')
        expect(overviewTab).toHaveAttribute('aria-pressed', 'true')

        fireEvent.click(bookTab)
        expect(bookTab).toHaveAttribute('aria-pressed', 'true')
        expect(overviewTab).toHaveAttribute('aria-pressed', 'false')
    })

    it('dispatches QUICK_ENTRY_EVENT to the Dynamic Island when logging a penalty or drink', async () => {
        const { QUICK_ENTRY_EVENT } = await import('@/lib/quickEntryEvents.ts')
        const events: any[] = []
        const handler = (ev: Event) => events.push((ev as CustomEvent).detail)
        window.addEventListener(QUICK_ENTRY_EVENT, handler)
        try {
            await renderTabletQuickEntry()
            fireEvent.click(screen.getAllByText('Hansi')[0])
            fireEvent.click(screen.getByText(/🍺 Bier/))
            await waitFor(() => {
                expect(events).toContainEqual(expect.objectContaining({
                    kind: 'penalty',
                    title: 'Bier',
                    subtitle: 'Hansi',
                }))
            })

            fireEvent.click(screen.getAllByText('Hansi')[0])
            fireEvent.click(screen.getByText(/🍺 drinks\.beer/))
            await waitFor(() => {
                expect(events).toContainEqual(expect.objectContaining({
                    kind: 'drink',
                    icon: '🍺',
                    subtitle: 'Hansi',
                    badge: '1×',
                }))
            })
        } finally {
            window.removeEventListener(QUICK_ENTRY_EVENT, handler)
        }
    })

    it('books a custom penalty directly from the classic quick entry view', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addPenalty).mockResolvedValue([{ id: 77 }] as any)
        const { QUICK_ENTRY_EVENT } = await import('@/lib/quickEntryEvents.ts')
        const events: any[] = []
        const handler = (ev: Event) => events.push((ev as CustomEvent).detail)
        window.addEventListener(QUICK_ENTRY_EVENT, handler)
        try {
            await renderTabletQuickEntry()
            fireEvent.click(screen.getAllByText('Hansi')[0])
            fireEvent.click(screen.getByRole('button', { name: 'capture.custom' }))

            const sheet = screen.getByRole('dialog')
            expect(within(sheet).getByRole('button', { name: /Hansi/ })).toHaveClass('active')
            fireEvent.change(within(sheet).getByPlaceholderText('penalty.namePlaceholder'), { target: { value: 'Bahn kaputt' } })
            fireEvent.change(within(sheet).getByPlaceholderText('0.00'), { target: { value: '5,00' } })
            await act(async () => {
                fireEvent.submit(within(sheet).getByRole('button', { name: 'penalty.confirm' }).closest('form')!)
            })

            await waitFor(() => {
                expect(api.addPenalty).toHaveBeenCalledWith(42, expect.objectContaining({
                    player_ids: [11],
                    penalty_type_name: 'Bahn kaputt',
                    amount: 5,
                    mode: 'euro',
                }))
                expect(events).toContainEqual(expect.objectContaining({
                    kind: 'penalty',
                    title: 'Bahn kaputt',
                    subtitle: 'Hansi',
                }))
            })
        } finally {
            window.removeEventListener(QUICK_ENTRY_EVENT, handler)
        }
    })
})

describe('TabletQuickEntryPage — team quick-select & collapsible mobile cockpit (R67)', () => {
    const RUNNING_GAME = {
        id: 1, name: 'Hauptspiel', status: 'running', is_opener: true,
        sort_order: 1, winner_ref: null, scores: {}, loser_penalty: 2.00,
        per_point_penalty: 0, winner_type: 'individual', turn_mode: 'alternating',
        started_at: '2026-01-10T20:30:00', finished_at: null,
        note: '', is_deleted: false, game_players: [],
        throws: [], active_player_id: null,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        localStorage.clear()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const teamedPlayers = [
            { id: 10, regular_member_id: 1, name: 'Admin', nickname: null, is_king: false, team_id: 1 },
            { id: 11, regular_member_id: 2, name: 'Hansi', nickname: null, is_king: false, team_id: 1 },
            { id: 12, regular_member_id: 3, name: 'Gerd', nickname: null, is_king: false, team_id: 2 },
        ]
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: {
                ...ACTIVE_EVENING,
                teams: [{ id: 1, name: 'Team A' }, { id: 2, name: 'Team B' }],
                players: teamedPlayers,
                games: [RUNNING_GAME],
            } as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.setActivePlayer).mockResolvedValue(undefined as any)
        vi.mocked(api.addPenalty).mockResolvedValue([{ id: 91 }] as any)
        const { buildTurnOrder } = await import('@/lib/turnOrder.ts')
        vi.mocked(buildTurnOrder).mockReturnValue([teamedPlayers[1]] as any)
        throwTrackingMock.mockReturnValue(true)
    })

    it('selects team or active thrower in one tap and books penalties cleanly', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTabletQuickEntry()

        // Tap active thrower chip (Hansi)
        const currentChip = screen.getByTestId('quick-select-current')
        expect(currentChip).toHaveTextContent('Hansi')
        fireEvent.click(currentChip)
        expect(currentChip).toHaveAttribute('aria-pressed', 'true')

        // Tap Team A (selects missing Admin + keeps Hansi -> both selected)
        const teamAChip = screen.getByTestId('quick-select-team-1')
        fireEvent.click(teamAChip)
        expect(teamAChip).toHaveAttribute('aria-pressed', 'true')

        fireEvent.click(screen.getByText(/⚠️ Strafe/))
        await waitFor(() => {
            expect(api.addPenalty).toHaveBeenCalledWith(42, expect.objectContaining({
                player_ids: [11, 10],
                penalty_type_name: 'Strafe',
            }))
        })
    })

    it('collapses and expands the mobile game cockpit, keeps switchTeam in block mode, and persists preference', async () => {
        await renderTabletQuickEntry()

        expect(screen.queryByTestId('game-bar-collapsed')).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'quickEntry.collapseCockpit' }))

        const collapsed = screen.getByTestId('game-bar-collapsed')
        expect(collapsed).toBeInTheDocument()
        expect(collapsed).toHaveTextContent('Hauptspiel')
        expect(collapsed).toHaveTextContent('Hansi')
        expect(localStorage.getItem('kegelkasse-qe-cockpit-collapsed')).toBe('true')
        expect(screen.getByTestId('game-bar')).toHaveClass('hidden', 'lg:grid')

        fireEvent.click(screen.getByRole('button', { name: 'quickEntry.expandCockpit' }))
        expect(screen.queryByTestId('game-bar-collapsed')).not.toBeInTheDocument()
        expect(localStorage.getItem('kegelkasse-qe-cockpit-collapsed')).toBe('false')
    })

    it('shows the game on one line without a fold toggle or turn mode when throws are not tracked', async () => {
        throwTrackingMock.mockReturnValue(false)
        localStorage.setItem('kegelkasse-qe-cockpit-collapsed', 'true')
        await renderTabletQuickEntry()
        expect(screen.queryByTestId('game-bar-collapsed')).not.toBeInTheDocument()
        expect(screen.getByTestId('game-bar')).not.toHaveClass('hidden')
        expect(screen.queryByRole('button', { name: 'quickEntry.collapseCockpit' })).not.toBeInTheDocument()
        expect(screen.queryByText(/game\.turnMode\./)).not.toBeInTheDocument()
    })

    it('keeps switchTeam accessible in collapsed block-mode cockpit', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: {
                ...ACTIVE_EVENING,
                teams: [{ id: 1, name: 'Team A' }, { id: 2, name: 'Team B' }],
                players: [
                    { id: 10, regular_member_id: 1, name: 'Admin', nickname: null, is_king: false, team_id: 1 },
                    { id: 11, regular_member_id: 2, name: 'Hansi', nickname: null, is_king: false, team_id: 1 },
                    { id: 12, regular_member_id: 3, name: 'Gerd', nickname: null, is_king: false, team_id: 2 },
                ],
                games: [{ ...RUNNING_GAME, turn_mode: 'block' }],
            } as any,
            invalidate: vi.fn(),
        } as any)
        localStorage.setItem('kegelkasse-qe-cockpit-collapsed', 'true')

        await renderTabletQuickEntry()
        const collapsed = screen.getByTestId('game-bar-collapsed')
        expect(within(collapsed).getByRole('button', { name: /quickEntry\.switchTeam/ })).toBeInTheDocument()
    })
})

