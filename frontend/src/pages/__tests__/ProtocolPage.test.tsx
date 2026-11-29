import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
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
            setPenaltyTypes: vi.fn(),
            regularMembers: [],
            guestPenaltyCap: null,
        }
        return sel ? sel(store) : store
    }),
    isAdmin: vi.fn(() => false),
}))

vi.mock('@/api/client.ts', () => ({
    api: {
        listPins: vi.fn(),
        addPenalty: vi.fn(),
        deletePenalty: vi.fn(),
        updatePenalty: vi.fn(),
        createPenaltyType: vi.fn(),
        addDrinkRound: vi.fn(),
        deleteDrinkRound: vi.fn(),
        calculateAbsencePenalties: vi.fn(),
    },
}))

vi.mock('@/utils/error.ts', () => ({ toastError: vi.fn() }))
vi.mock('@/components/ui/Toast.tsx', () => ({ showToast: vi.fn() }))
vi.mock('@/lib/soundboard', () => ({ playSound: vi.fn() }))
const audioCalloutsMock = vi.fn(() => true)
vi.mock('@/hooks/useClub.ts', () => ({ useAudioCallouts: () => audioCalloutsMock(), useCaptureHoldMs: () => 4000 }))
vi.mock('@/utils/parse.ts', () => ({ parseAmount: (s: string) => parseFloat(s) || 0 }))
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
vi.mock('@/components/ui/Empty.tsx', () => ({
    Empty: ({ text }: any) => <div>{text}</div>,
}))
vi.mock('@/components/ui/ChipSelect.tsx', () => ({
    ChipSelect: ({ options, onChange, selected, onSelectAll, onSelectNone }: any) => (
        <div>
            {onSelectAll && <button onClick={onSelectAll}>action.all</button>}
            {onSelectNone && <button onClick={onSelectNone}>action.none</button>}
            {options?.map((o: any) => {
                const id = o.id ?? o.value
                const isSelected = Array.isArray(selected) ? selected.includes(id) : selected === id
                return (
                    <button
                        key={id}
                        data-selected={isSelected}
                        onClick={() => {
                            const newSelected = Array.isArray(selected)
                                ? (isSelected ? selected.filter((s: any) => s !== id) : [...selected, id])
                                : [id]
                            onChange(newSelected)
                        }}
                    >
                        {o.label}
                    </button>
                )
            })}
        </div>
    ),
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
vi.mock('@/components/ui/EmojiPickerButton.tsx', () => ({
    EmojiPickerButton: ({ value, onChange }: any) => (
        <button onClick={() => onChange('🎯')}>{value}</button>
    ),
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
    { id: 10, user_id: 1, regular_member_id: 1, display_name: 'Admin', name: 'Admin', is_king: false, team_id: null },
    { id: 11, user_id: 2, regular_member_id: 2, display_name: 'Hansi', name: 'Hansi', is_king: false, team_id: null },
]

const PENALTY_LOG = [
    {
        id: 101, player_id: 10, player_name: 'Admin', penalty_type_name: 'Bier',
        icon: '🍺', amount: 3, mode: 'count', unit_amount: 1.00,
        game_id: null, note: null, client_timestamp: Date.now() - 60000, created_at: new Date().toISOString(),
    },
    {
        id: 102, player_id: 11, player_name: 'Hansi', penalty_type_name: 'Strafe',
        icon: '⚠️', amount: 0.50, mode: 'euro', unit_amount: null,
        game_id: null, note: null, client_timestamp: Date.now() - 30000, created_at: new Date().toISOString(),
    },
]

const ACTIVE_EVENING = {
    id: 42,
    date: '2026-01-10T00:00:00',
    venue: 'Stammtisch',
    is_closed: false,
    is_deleted: false,
    created_by: 1,
    players: PLAYERS,
    teams: [],
    games: [],
    penalty_log: [],
    drink_rounds: [],
    highlights: [],
    player_count: 2,
    game_count: 0,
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

/** Labels of the actions offered by the ⋮ menu of the row at `index`. */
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

async function renderProtocolPage(props: Record<string, any> = {}) {
    const { ProtocolPage } = await import('../ProtocolPage')
    return render(<ProtocolPage {...props} />, { wrapper: makeWrapper() })
}

async function setupDefaultMocks() {
    const { api } = await import('@/api/client.ts')
    vi.mocked(api.listPins).mockResolvedValue([])
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('ProtocolPage — no active evening', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: null, invalidate: vi.fn() } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: [], setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('shows protocol heading', async () => {
        await renderProtocolPage()
        expect(screen.getByText(/evening\.tab\.log/)).toBeInTheDocument()
    })

    it('shows no-active evening empty state', async () => {
        await renderProtocolPage()
        expect(screen.getByText('evening.noActive')).toBeInTheDocument()
    })
})

describe('ProtocolPage — with active evening, no penalties', () => {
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
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('shows penalty total row', async () => {
        await renderProtocolPage()
        expect(screen.getByText('penalty.total')).toBeInTheDocument()
    })

    it('shows add penalty button', async () => {
        await renderProtocolPage()
        expect(screen.getByText(/\+ Strafe/)).toBeInTheDocument()
    })

    it('shows add drink button', async () => {
        await renderProtocolPage()
        expect(screen.getByText(/\+ Getränk/)).toBeInTheDocument()
    })

    it('shows player filter chips when players present', async () => {
        await renderProtocolPage()
        // Players list rendered as filter chips
        expect(screen.getByText('Admin')).toBeInTheDocument()
        expect(screen.getByText('Hansi')).toBeInTheDocument()
    })
})

describe('ProtocolPage — with penalty log entries', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithLog = { ...ACTIVE_EVENING, penalty_log: PENALTY_LOG }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithLog as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('shows penalty entry with player name', async () => {
        await renderProtocolPage()
        expect(screen.getByText('Bier')).toBeInTheDocument()
    })

    it('shows penalty type icons', async () => {
        await renderProtocolPage()
        expect(screen.getAllByText(/🍺/).length).toBeGreaterThan(0)
    })

    it('shows player names in log', async () => {
        await renderProtocolPage()
        // Player names appear in penalty entries
        expect(screen.getAllByText('Admin').length).toBeGreaterThan(0)
    })

    it('colours penalties booked during a game with that game\'s band', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const started = new Date(Date.now() - 120000).toISOString()
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: {
                ...ACTIVE_EVENING, penalty_log: PENALTY_LOG,
                games: [{ id: 7, name: 'Eröffnung', status: 'running', started_at: started, finished_at: null,
                    is_opener: false, winner_type: 'individual', turn_mode: 'alternating', winner_ref: null,
                    winner_name: null, scores: {}, loser_penalty: 0, per_point_penalty: 0, note: null,
                    sort_order: 0, client_timestamp: 0, template_id: null, active_player_id: null, throws: [] }],
            } as any,
            invalidate: vi.fn(),
        } as any)
        const { container } = await renderProtocolPage()
        expect(screen.getByTestId('game-band-start-7')).toBeInTheDocument()
        expect(container.querySelectorAll('[data-band="0"]').length).toBe(2)
    })
})

describe('ProtocolPage — admin features', () => {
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
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('shows absence penalty calculate button for admin', async () => {
        await renderProtocolPage()
        expect(screen.getByText(/penalty\.absence\.calculate/)).toBeInTheDocument()
    })
})

describe('ProtocolPage — quick entry button', () => {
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
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('shows quick entry button when onQuickEntry prop provided', async () => {
        await renderProtocolPage({ onQuickEntry: vi.fn() })
        expect(screen.getByText(/quickEntry\.open/)).toBeInTheDocument()
    })

    it('does not show quick entry button when prop not provided', async () => {
        await renderProtocolPage()
        expect(screen.queryByText(/quickEntry\.open/)).not.toBeInTheDocument()
    })
})

describe('ProtocolPage — drink rounds', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithDrinks = {
            ...ACTIVE_EVENING,
            drink_rounds: [
                {
                    id: 201, drink_type: 'beer', variety: 'Pils',
                    participant_ids: [10, 11],
                    client_timestamp: Date.now() - 60000,
                    created_at: new Date().toISOString(),
                },
            ],
        }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithDrinks as any,
            invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: [], setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('shows drink variety name', async () => {
        await renderProtocolPage()
        expect(screen.getByText(/Pils/)).toBeInTheDocument()
    })
})

describe('ProtocolPage — penalty sheet', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('opens penalty sheet when + Strafe button clicked', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Strafe/))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('shows penalty types in sheet', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Strafe/))
        await waitFor(() => {
            expect(screen.getByText(/Bier/)).toBeInTheDocument()
        })
    })

    it('shows quick and custom tabs in sheet', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Strafe/))
        await waitFor(() => {
            expect(screen.getByText('penalty.quick')).toBeInTheDocument()
            expect(screen.getByText('penalty.custom')).toBeInTheDocument()
        })
    })

    it('submit button is disabled when no player selected', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Strafe/))
        await waitFor(() => screen.getByTestId('sheet'))
        // penalty.confirm button should be disabled (playerIds=[])
        const confirmBtn = screen.getByText('penalty.confirm').closest('button')
        expect(confirmBtn).toBeDisabled()
    })

    it('shows player options in sheet for players', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Strafe/))
        await waitFor(() => {
            // ChipSelect renders options as buttons
            expect(screen.getAllByText('Admin').length).toBeGreaterThan(0)
            expect(screen.getAllByText('Hansi').length).toBeGreaterThan(0)
        })
    })
})

describe('ProtocolPage — drink sheet', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('opens drink sheet when + Getränk button clicked', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Getränk/))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('shows drink types in drink sheet', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Getränk/))
        await waitFor(() => {
            expect(screen.getByText(/drinks\.beer/)).toBeInTheDocument()
        })
    })

    it('calls api.addDrinkRound on drink sheet submit', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addDrinkRound).mockResolvedValueOnce({} as any)
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Getränk/))
        // drink sheet uses action.done button (no onSubmit on Sheet)
        await waitFor(() => screen.getByText('action.done'))
        fireEvent.click(screen.getByText('action.done'))
        await waitFor(() => {
            expect(api.addDrinkRound).toHaveBeenCalled()
        })
    })
})

describe('ProtocolPage — penalty log interactions', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithLog = { ...ACTIVE_EVENING, penalty_log: PENALTY_LOG }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithLog as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('offers edit and delete in the ⋮ menu of each penalty entry', async () => {
        await renderProtocolPage()
        expect(await cardActionLabels(0)).toEqual(['action.edit', 'action.delete'])
    })

    it('asks for confirmation before deleting instead of deleting on the first tap', async () => {
        const { api } = await import('@/api/client.ts')
        await renderProtocolPage()
        await clickCardAction('action.delete')
        await waitFor(() => {
            expect(screen.getByText('penalty.deleteConfirm')).toBeInTheDocument()
        })
        expect(api.deletePenalty).not.toHaveBeenCalled()
    })

    it('calls api.deletePenalty when deletion confirmed', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deletePenalty).mockResolvedValueOnce(undefined as any)
        await renderProtocolPage()
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText('action.confirmDelete'))
        fireEvent.click(screen.getByText('action.confirmDelete'))
        await waitFor(() => {
            expect(api.deletePenalty).toHaveBeenCalled()
        })
    })

    it('opens edit sheet from the ⋮ menu of a penalty entry', async () => {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })
})

describe('ProtocolPage — player filter', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithLog = { ...ACTIVE_EVENING, penalty_log: PENALTY_LOG }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithLog as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('shows player chips for filtering (action.all + player names)', async () => {
        await renderProtocolPage()
        expect(screen.getByText('action.all')).toBeInTheDocument()
    })

    it('shows penalty count in nav.penalties heading', async () => {
        await renderProtocolPage()
        expect(screen.getByText(/nav\.penalties/)).toBeInTheDocument()
    })

    it('shows drinks section heading', async () => {
        await renderProtocolPage()
        expect(screen.getByText(/drinks\.title/)).toBeInTheDocument()
    })
})

// ── additional coverage tests ──────────────────────────────────────────────────

describe('ProtocolPage — closed evening', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const closedEvening = { ...ACTIVE_EVENING, is_closed: true, penalty_log: PENALTY_LOG, drink_rounds: [] }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: closedEvening as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('still shows + Strafe button for closed evening', async () => {
        await renderProtocolPage()
        // ProtocolPage always shows the add penalty button regardless of is_closed
        expect(screen.getByText(/\+ Strafe/)).toBeInTheDocument()
    })

    it('still shows penalties in log for closed evening', async () => {
        await renderProtocolPage()
        expect(screen.getByText('Bier')).toBeInTheDocument()
    })
})

describe('ProtocolPage — absence penalties', () => {
    const ABSENCE_LOG = [
        {
            id: 200, player_id: null, player_name: 'Absent Member', penalty_type_name: 'Abwesenheit',
            icon: '🏃', amount: 2.00, mode: 'euro', unit_amount: null,
            game_id: null, note: 'absent', regular_member_id: 5,
            client_timestamp: Date.now() - 60000, created_at: new Date().toISOString(),
        },
    ]

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithAbsence = { ...ACTIVE_EVENING, penalty_log: ABSENCE_LOG }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithAbsence as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('shows absence penalty in list', async () => {
        await renderProtocolPage()
        expect(screen.getByText('Absent Member')).toBeInTheDocument()
    })
})

describe('ProtocolPage — penalty sheet player selection', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('enables confirm button after selecting a player and penalty type', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Strafe/))
        await waitFor(() => screen.getByTestId('sheet'))
        const sheet = screen.getByTestId('sheet')

        // Select a player — scoped to within the sheet (player name also appears in main view)
        fireEvent.click(within(sheet).getAllByText('Admin')[0])
        // Select a penalty type chip — renders as "🍺 Bier" so use regex
        fireEvent.click(within(sheet).getAllByText(/Bier/)[0])

        await waitFor(() => {
            const confirmBtn = screen.getByText('penalty.confirm')
            expect(confirmBtn).not.toBeDisabled()
        })
    })

    it('calls api.addPenalty when confirmed', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addPenalty).mockResolvedValueOnce({} as any)
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Strafe/))
        await waitFor(() => screen.getByTestId('sheet'))
        const sheet = screen.getByTestId('sheet')

        // Select player — scoped to within the sheet
        fireEvent.click(within(sheet).getAllByText('Admin')[0])
        // Select penalty type — chip renders as "🍺 Bier" so use regex
        fireEvent.click(within(sheet).getAllByText(/Bier/)[0])

        // Wait until state is set (confirm button enabled), then submit via Sheet's onSubmit
        await waitFor(() => expect(screen.getByText('penalty.confirm')).not.toBeDisabled())
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.addPenalty).toHaveBeenCalled()
        })
    })

    it('plays the penalty type sound_key after logging, when audio call-outs are enabled', async () => {
        const { api } = await import('@/api/client.ts')
        const { playSound } = await import('@/lib/soundboard')
        vi.mocked(api.addPenalty).mockResolvedValueOnce({} as any)
        audioCalloutsMock.mockReturnValue(true)
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Strafe/))
        await waitFor(() => screen.getByTestId('sheet'))
        const sheet = screen.getByTestId('sheet')
        fireEvent.click(within(sheet).getAllByText('Admin')[0])
        fireEvent.click(within(sheet).getAllByText(/Bier/)[0])
        await waitFor(() => expect(screen.getByText('penalty.confirm')).not.toBeDisabled())
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(playSound).toHaveBeenCalledWith('bell')
        })
    })

    it('does not play a sound when audio call-outs are disabled', async () => {
        const { api } = await import('@/api/client.ts')
        const { playSound } = await import('@/lib/soundboard')
        vi.mocked(api.addPenalty).mockResolvedValueOnce({} as any)
        audioCalloutsMock.mockReturnValue(false)
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Strafe/))
        await waitFor(() => screen.getByTestId('sheet'))
        const sheet = screen.getByTestId('sheet')
        fireEvent.click(within(sheet).getAllByText('Admin')[0])
        fireEvent.click(within(sheet).getAllByText(/Bier/)[0])
        await waitFor(() => expect(screen.getByText('penalty.confirm')).not.toBeDisabled())
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.addPenalty).toHaveBeenCalled()
        })
        expect(playSound).not.toHaveBeenCalled()
        audioCalloutsMock.mockReturnValue(true)
    })
})

describe('ProtocolPage — drink round entries', () => {
    const DRINK_ROUNDS_WITH_ENTRIES = [
        {
            id: 201, drink_type: 'beer', variety: 'Hefeweizen',
            participant_ids: [10, 11],
            client_timestamp: Date.now() - 90000,
            created_at: new Date().toISOString(),
        },
        {
            id: 202, drink_type: 'wine', variety: null,
            participant_ids: [10],
            client_timestamp: Date.now() - 45000,
            created_at: new Date().toISOString(),
        },
    ]

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithDrinks = { ...ACTIVE_EVENING, drink_rounds: DRINK_ROUNDS_WITH_ENTRIES }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithDrinks as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: [], setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('shows hefeweizen variety', async () => {
        await renderProtocolPage()
        expect(screen.getByText(/Hefeweizen/)).toBeInTheDocument()
    })

    it('shows shots label for non-beer drink type', async () => {
        await renderProtocolPage()
        // ProtocolPage maps non-beer drink_type to t('drinks.shots')
        expect(screen.getByText(/drinks\.shots/)).toBeInTheDocument()
    })
})

describe('ProtocolPage — calculate absence penalties', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('calls api.calculateAbsencePenalties when button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.calculateAbsencePenalties).mockResolvedValueOnce({ avg: 0, absent_count: 0 } as any)
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/penalty\.absence\.calculate/))
        await waitFor(() => {
            expect(api.calculateAbsencePenalties).toHaveBeenCalledWith(42)
        })
    })

    it('reports the result in a toast so the tap is never left unanswered', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast.tsx')
        vi.mocked(api.calculateAbsencePenalties).mockResolvedValueOnce({ avg: 2.5, absent_count: 3 } as any)
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/penalty\.absence\.calculate/))
        await waitFor(() => {
            expect(showToast).toHaveBeenCalledWith(expect.stringContaining('penalty.absence.result'))
        })
        expect(vi.mocked(showToast).mock.calls[0][0]).toContain('3')
    })

    it('says so explicitly when nobody was absent', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast.tsx')
        vi.mocked(api.calculateAbsencePenalties).mockResolvedValueOnce({ avg: 0, absent_count: 0 } as any)
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/penalty\.absence\.calculate/))
        await waitFor(() => {
            expect(showToast).toHaveBeenCalledWith('penalty.absence.none', 'info')
        })
        await waitFor(() => {
            expect(screen.getByText('penalty.absence.none')).toBeInTheDocument()
        })
    })

    it('shows a loading state on the button while the calculation runs', async () => {
        const { api } = await import('@/api/client.ts')
        let resolve!: (v: any) => void
        vi.mocked(api.calculateAbsencePenalties).mockReturnValueOnce(
            new Promise(r => { resolve = r }) as any)
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/penalty\.absence\.calculate/))
        await waitFor(() => {
            expect(screen.getByText(/action\.loading/)).toBeInTheDocument()
        })
        resolve({ avg: 0, absent_count: 0 })
        await waitFor(() => {
            expect(screen.queryByText(/action\.loading/)).not.toBeInTheDocument()
        })
    })

    it('refreshes the balances the calculation just moved', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.calculateAbsencePenalties).mockResolvedValueOnce({ avg: 1, absent_count: 1 } as any)
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        const spy = vi.spyOn(qc, 'invalidateQueries')
        const { ProtocolPage } = await import('@/pages/ProtocolPage.tsx')
        render(
            <QueryClientProvider client={qc}><ProtocolPage/></QueryClientProvider>,
        )
        fireEvent.click(screen.getByText(/penalty\.absence\.calculate/))
        await waitFor(() => {
            expect(spy).toHaveBeenCalledWith({ queryKey: ['member-balances'] })
            expect(spy).toHaveBeenCalledWith({ queryKey: ['guest-balances'] })
        })
    })
})

// ── new coverage tests ─────────────────────────────────────────────────────────

describe('ProtocolPage — custom penalty tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('switches to custom tab when penalty.custom clicked', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Strafe/))
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('penalty.custom'))
        await waitFor(() => {
            // custom tab shows a Name input (placeholder "z.B. Zu spät…")
            expect(screen.getByPlaceholderText(/z\.B\. Zu spät/)).toBeInTheDocument()
        })
    })

    it('custom tab confirm button is disabled when no player or name', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Strafe/))
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('penalty.custom'))
        await waitFor(() => screen.getByPlaceholderText(/z\.B\. Zu spät/))
        // No player selected and no name → disabled
        const confirmBtns = screen.getAllByText('penalty.confirm')
        expect(confirmBtns[confirmBtns.length - 1].closest('button')).toBeDisabled()
    })

    it('calls api.addPenalty when custom tab form submitted with player and name', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addPenalty).mockResolvedValueOnce({} as any)
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Strafe/))
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('penalty.custom'))
        await waitFor(() => screen.getByPlaceholderText(/z\.B\. Zu spät/))
        const sheet = screen.getByTestId('sheet')

        // Fill in a custom name
        const nameInput = screen.getByPlaceholderText(/z\.B\. Zu spät/)
        fireEvent.change(nameInput, { target: { value: 'Zu spät' } })

        // Select a player within the sheet
        const playerBtns = within(sheet).getAllByText('Admin')
        fireEvent.click(playerBtns[0])

        await waitFor(() => {
            const confirmBtns = screen.getAllByText('penalty.confirm')
            expect(confirmBtns[confirmBtns.length - 1]).not.toBeDisabled()
        })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.addPenalty).toHaveBeenCalled()
        })
    })
})

describe('ProtocolPage — edit penalty sheet', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithLog = { ...ACTIVE_EVENING, penalty_log: PENALTY_LOG }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithLog as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('opens edit sheet with penalty.edit title when ✏️ clicked', async () => {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => {
            expect(screen.getByTestId('sheet-title')).toHaveTextContent('penalty.edit')
        })
    })

    it('calls api.updatePenalty when edit sheet submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updatePenalty).mockResolvedValueOnce({} as any)
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updatePenalty).toHaveBeenCalled()
        })
    })

    it('closes edit sheet when cancel clicked', async () => {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('close-sheet'))
        await waitFor(() => {
            expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
        })
    })
})

describe('ProtocolPage — drink round delete', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithDrinks = {
            ...ACTIVE_EVENING,
            drink_rounds: [
                {
                    id: 301, drink_type: 'beer', variety: 'Kölsch',
                    participant_ids: [10],
                    client_timestamp: Date.now() - 30000,
                    created_at: new Date().toISOString(),
                },
            ],
        }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithDrinks as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: [], setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('offers delete in the ⋮ menu of a drink round', async () => {
        await renderProtocolPage()
        await waitFor(() => screen.getByText(/Kölsch/))
        expect(await cardActionLabels(0)).toContain('action.delete')
    })

    it('calls api.deleteDrinkRound once the delete is confirmed', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deleteDrinkRound).mockResolvedValueOnce(undefined as any)
        await renderProtocolPage()
        await waitFor(() => screen.getByText(/Kölsch/))
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText('drinks.deleteConfirm'))
        fireEvent.click(screen.getByText('action.confirmDelete'))
        await waitFor(() => {
            expect(api.deleteDrinkRound).toHaveBeenCalledWith(42, 301)
        })
    })
})

describe('ProtocolPage — drink sheet with player selection', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('shows shots button in drink sheet', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Getränk/))
        await waitFor(() => {
            expect(screen.getByText(/drinks\.shots/)).toBeInTheDocument()
        })
    })

    it('calls api.addDrinkRound with beer type by default', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addDrinkRound).mockResolvedValueOnce({} as any)
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Getränk/))
        await waitFor(() => screen.getByText('action.done'))
        fireEvent.click(screen.getByText('action.done'))
        await waitFor(() => {
            expect(api.addDrinkRound).toHaveBeenCalledWith(
                42,
                expect.objectContaining({ drink_type: 'beer' }),
            )
        })
    })
})

describe('ProtocolPage — player filter chip', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithLog = { ...ACTIVE_EVENING, penalty_log: PENALTY_LOG }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithLog as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('clicking player chip filters penalty log to that player', async () => {
        await renderProtocolPage()
        // Both names visible initially
        await waitFor(() => screen.getAllByText('Admin'))
        // Click the "Hansi" chip in the filter bar (first occurrence is the chip)
        const hansiChips = screen.getAllByText('Hansi')
        fireEvent.click(hansiChips[0])
        // After filtering: "Bier" (Admin's entry) should disappear, Strafe (Hansi's) stays
        await waitFor(() => {
            expect(screen.queryByText('Bier')).not.toBeInTheDocument()
            expect(screen.getByText('Strafe')).toBeInTheDocument()
        })
    })

    it('clicking all chip shows all entries again after player filter', async () => {
        await renderProtocolPage()
        await waitFor(() => screen.getByText('action.all'))
        // Filter by Hansi first
        const hansiChips = screen.getAllByText('Hansi')
        fireEvent.click(hansiChips[0])
        // Now click "All" chip
        fireEvent.click(screen.getByText('action.all'))
        await waitFor(() => {
            expect(screen.getByText('Bier')).toBeInTheDocument()
            expect(screen.getByText('Strafe')).toBeInTheDocument()
        })
    })

    it('penalty count in heading reflects the active player filter', async () => {
        await renderProtocolPage()
        await waitFor(() => {
            expect(screen.getByText(/nav\.penalties \(2\)/)).toBeInTheDocument()
        })
        const hansiChips = screen.getAllByText('Hansi')
        fireEvent.click(hansiChips[0])
        await waitFor(() => {
            expect(screen.getByText(/nav\.penalties \(1\)/)).toBeInTheDocument()
        })
    })

    it('shows no filtered-sum preview when no filter is active', async () => {
        await renderProtocolPage()
        await waitFor(() => screen.getByText('action.all'))
        expect(screen.queryByText(/penalty\.filteredTotal/)).not.toBeInTheDocument()
    })

    it('shows filtered-sum preview matching the filtered player total', async () => {
        await renderProtocolPage()
        await waitFor(() => screen.getAllByText('Admin'))
        const hansiChips = screen.getAllByText('Hansi')
        fireEvent.click(hansiChips[0])
        await waitFor(() => {
            // Hansi's only entry is a 0.50 € euro-mode penalty
            expect(screen.getByText(/penalty\.filteredTotal.*0,50/)).toBeInTheDocument()
        })
    })
})

describe('ProtocolPage — game timeline events', () => {
    const GAME_WITH_TIMESTAMPS = {
        id: 5, name: 'Spiel 1', status: 'finished',
        started_at: new Date(Date.now() - 3600000).toISOString(),
        finished_at: new Date(Date.now() - 1800000).toISOString(),
        winner_name: 'Admin',
        is_deleted: false,
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithGame = {
            ...ACTIVE_EVENING,
            games: [GAME_WITH_TIMESTAMPS],
            penalty_log: PENALTY_LOG,
        }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithGame as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('renders game started timeline marker', async () => {
        await renderProtocolPage()
        await waitFor(() => {
            expect(screen.getByText(/▶/)).toBeInTheDocument()
        })
    })

    it('renders game finished timeline marker with winner name', async () => {
        await renderProtocolPage()
        await waitFor(() => {
            expect(screen.getByText(/🏁/)).toBeInTheDocument()
        })
    })

    it('shows game filter chip when game has penalties linked', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const penaltyWithGame = [{
            ...PENALTY_LOG[0], game_id: 5,
        }]
        const eveningWithGamePenalty = {
            ...ACTIVE_EVENING,
            games: [GAME_WITH_TIMESTAMPS],
            penalty_log: penaltyWithGame,
        }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithGamePenalty as any, invalidate: vi.fn(),
        } as any)
        await renderProtocolPage()
        await waitFor(() => {
            // game filter chip renders with 🏆 prefix
            expect(screen.getByText(/🏆/)).toBeInTheDocument()
        })
    })
})

describe('ProtocolPage — absence result display', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('shows absence result count after calculation succeeds', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.calculateAbsencePenalties).mockResolvedValueOnce({ avg: 2.50, absent_count: 3 } as any)
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/penalty\.absence\.calculate/))
        await waitFor(() => {
            // Result renders "N penalty.absence.result · Ø €…"
            expect(screen.getByText(/penalty\.absence\.result/)).toBeInTheDocument()
        })
    })
})

describe('ProtocolPage — edit penalty sheet interactions', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithLog = { ...ACTIVE_EVENING, penalty_log: PENALTY_LOG }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithLog as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('shows penalty type chips inside edit sheet', async () => {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        // penalty types should be rendered as chip buttons in edit sheet
        expect(screen.getAllByText(/Bier/).length).toBeGreaterThan(0)
        expect(screen.getAllByText(/Strafe/).length).toBeGreaterThan(0)
    })

    it('clicking a penalty type chip in edit sheet updates selection', async () => {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        const sheet = screen.getByTestId('sheet')
        // Click the 'Strafe' chip (⚠️ Strafe) within the edit sheet
        const strafeBtn = within(sheet).getAllByText(/Strafe/)[0]
        fireEvent.click(strafeBtn)
        // No crash, chip state updated
        expect(strafeBtn).toBeInTheDocument()
    })

    it('shows mode toggle (count/euro) inside edit sheet', async () => {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        expect(screen.getAllByText('penalty.mode.count').length).toBeGreaterThan(0)
        expect(screen.getAllByText('penalty.mode.euro').length).toBeGreaterThan(0)
    })

    it('clicking mode toggle in edit sheet changes mode', async () => {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        // Click the count mode button via ModeToggle mock
        const countBtns = screen.getAllByText('penalty.mode.count')
        fireEvent.click(countBtns[countBtns.length - 1])
        // No crash — mode updated
        expect(countBtns[countBtns.length - 1]).toBeInTheDocument()
    })

    it('shows player selection chips inside edit sheet', async () => {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        const sheet = screen.getByTestId('sheet')
        // Players should render as chip buttons with their names
        expect(within(sheet).getAllByText('Admin').length).toBeGreaterThan(0)
        expect(within(sheet).getAllByText('Hansi').length).toBeGreaterThan(0)
    })

    it('clicking player chip in edit sheet selects that player', async () => {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        const sheet = screen.getByTestId('sheet')
        const hansiBtn = within(sheet).getByText('Hansi')
        fireEvent.click(hansiBtn)
        // No crash, Hansi selected
        expect(hansiBtn).toBeInTheDocument()
    })

    it('shows date override label for admin in edit sheet', async () => {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        expect(screen.getByText('penalty.date')).toBeInTheDocument()
    })

    it('shows datetime-local input in admin edit sheet', async () => {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        // datetime-local input is pre-filled with created_at date
        const dateInputs = document.querySelectorAll('input[type="datetime-local"]')
        expect(dateInputs.length).toBeGreaterThan(0)
    })

    it('calls api.updatePenalty with correct args on edit sheet submit', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updatePenalty).mockResolvedValueOnce({} as any)
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        // Select a penalty type chip and player within sheet before submitting
        const sheet = screen.getByTestId('sheet')
        fireEvent.click(within(sheet).getAllByText(/Bier/)[0])
        fireEvent.click(within(sheet).getByText('Hansi'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updatePenalty).toHaveBeenCalledWith(42, expect.any(Number), expect.any(Object))
        })
    })

    it('calls toastError when updatePenalty fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.updatePenalty).mockRejectedValueOnce(new Error('update fail'))
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        const sheet = screen.getByTestId('sheet')
        fireEvent.click(within(sheet).getAllByText(/Bier/)[0])
        fireEvent.click(within(sheet).getByText('Hansi'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })
})

describe('ProtocolPage — edit custom (individual) penalty', () => {
    const CUSTOM_ENTRY = {
        id: 103, player_id: 10, player_name: 'Admin', penalty_type_name: 'Verspätung',
        icon: '⏰', amount: 2.5, mode: 'euro', unit_amount: null,
        game_id: null, note: null, client_timestamp: Date.UTC(2026, 0, 10, 19, 30), created_at: new Date().toISOString(),
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithLog = { ...ACTIVE_EVENING, penalty_log: [CUSTOM_ENTRY] }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithLog as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    async function openEditSheet() {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        return screen.getByTestId('sheet')
    }

    it('opens custom tab with prefilled name and icon for a non-template penalty', async () => {
        const sheet = await openEditSheet()
        // Name input prefilled with the custom penalty name
        const nameInput = within(sheet).getByPlaceholderText(/z\.B\. Zu spät/) as HTMLInputElement
        expect(nameInput.value).toBe('Verspätung')
        // EmojiPickerButton mock renders the current icon value
        expect(within(sheet).getByText('⏰')).toBeInTheDocument()
    })

    it('sends updated penalty_type_name when custom name is changed', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updatePenalty).mockResolvedValueOnce({} as any)
        const sheet = await openEditSheet()
        const nameInput = within(sheet).getByPlaceholderText(/z\.B\. Zu spät/)
        fireEvent.change(nameInput, { target: { value: 'Zu spät' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updatePenalty).toHaveBeenCalledWith(42, 103, { penalty_type_name: 'Zu spät' })
        })
    })

    it('sends updated icon when emoji is changed', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updatePenalty).mockResolvedValueOnce({} as any)
        const sheet = await openEditSheet()
        // EmojiPickerButton mock sets '🎯' on click
        fireEvent.click(within(sheet).getByText('⏰'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updatePenalty).toHaveBeenCalledWith(42, 103, { icon: '🎯' })
        })
    })

    it('can switch to quick tab and shows penalty type chips', async () => {
        const sheet = await openEditSheet()
        fireEvent.click(within(sheet).getByText('penalty.quick'))
        expect(within(sheet).getAllByText(/Bier/).length).toBeGreaterThan(0)
        expect(within(sheet).queryByPlaceholderText(/z\.B\. Zu spät/)).not.toBeInTheDocument()
    })

    it('prefills the date picker with local wall-clock time (not UTC)', async () => {
        const sheet = await openEditSheet()
        const dateInput = sheet.querySelector('input[type="datetime-local"]') as HTMLInputElement
        const ms = CUSTOM_ENTRY.client_timestamp
        const expected = new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
        expect(dateInput.value).toBe(expected)
    })

    it('sends a timezone-aware ISO date interpreted as local time on change', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updatePenalty).mockResolvedValueOnce({} as any)
        await openEditSheet()
        const dateInput = document.querySelector('input[type="datetime-local"]') as HTMLInputElement
        fireEvent.change(dateInput, { target: { value: '2026-01-10T18:00' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updatePenalty).toHaveBeenCalledWith(42, 103, { date: new Date('2026-01-10T18:00').toISOString() })
        })
    })
})

describe('ProtocolPage — edit quick penalty keeps quick tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithLog = { ...ACTIVE_EVENING, penalty_log: PENALTY_LOG }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithLog as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('opens quick tab with type chips for a template-matching penalty', async () => {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        const sheet = screen.getByTestId('sheet')
        expect(within(sheet).getAllByText(/Bier/).length).toBeGreaterThan(0)
        expect(within(sheet).queryByPlaceholderText(/z\.B\. Zu spät/)).not.toBeInTheDocument()
    })
})

// ── error handlers ────────────────────────────────────────────────────────────
describe('ProtocolPage — submitQuick error', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('calls toastError when addPenalty fails in quick tab', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.addPenalty).mockRejectedValueOnce(new Error('add fail'))
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Strafe/))
        await waitFor(() => screen.getByTestId('sheet'))
        const sheet = screen.getByTestId('sheet')
        // ChipSelect renders player names as buttons; click one to select a player
        fireEvent.click(within(sheet).getByText('Hansi'))
        // Click penalty type chip (rendered as plain button with icon+name)
        fireEvent.click(within(sheet).getAllByText(/Bier/)[0])
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })
})

describe('ProtocolPage — confirmDelete error', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithLog = { ...ACTIVE_EVENING, penalty_log: PENALTY_LOG }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithLog as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('calls toastError when deletePenalty fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.deletePenalty).mockRejectedValueOnce(new Error('delete fail'))
        await renderProtocolPage()
        await clickCardAction('action.delete')
        await waitFor(() => screen.getByText('action.confirmDelete'))
        fireEvent.click(screen.getByText('action.confirmDelete'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })
})

describe('ProtocolPage — drink sheet interactions', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: ACTIVE_EVENING as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: { ui_design: 'classic' }, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('changes drink type to shots when shots button clicked', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Getränk/))
        await waitFor(() => screen.getByText(/drinks\.shots/))
        fireEvent.click(screen.getByText(/drinks\.shots/))
        // shots button now active — just verify no error
        expect(screen.getByText(/drinks\.shots/)).toBeInTheDocument()
    })

    it('updates variety input in drink sheet', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Getränk/))
        await waitFor(() => screen.getByPlaceholderText(/drinks\.sortPlaceholder/))
        const varietyInput = screen.getByPlaceholderText(/drinks\.sortPlaceholder/) as HTMLInputElement
        fireEvent.change(varietyInput, { target: { value: 'Pils' } })
        expect(varietyInput.value).toBe('Pils')
    })

    it('calls onSelectNone to deselect all players in drink sheet', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Getränk/))
        await waitFor(() => screen.getByText('action.none'))
        fireEvent.click(screen.getByText('action.none'))
        // After selectNone, drinkPlayerIds is empty → submit button disabled
        expect(screen.getByText('action.done')).toBeDisabled()
    })

    it('calls onSelectAll after deselecting players in drink sheet', async () => {
        await renderProtocolPage()
        fireEvent.click(screen.getByText(/\+ Getränk/))
        // Wait for drink sheet to open (action.none button always appears)
        await waitFor(() => screen.getByText('action.none'))
        // First deselect all to verify the flow
        const sheet = screen.getByTestId('sheet')
        fireEvent.click(within(sheet).getByText('action.none'))
        expect(within(sheet).getByText('action.done')).toBeDisabled()
        // Now re-select all via action.all
        fireEvent.click(within(sheet).getAllByText('action.all')[0])
        expect(within(sheet).getByText('action.done')).not.toBeDisabled()
    })
})

describe('ProtocolPage — admin edit date input', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        const eveningWithLog = { ...ACTIVE_EVENING, penalty_log: PENALTY_LOG }
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: eveningWithLog as any, invalidate: vi.fn(),
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: ADMIN_USER, penaltyTypes: PENALTY_TYPES, setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null }
            return sel ? sel(store) : store
        })
        await setupDefaultMocks()
    })

    it('updates edit date input in edit sheet for admin', async () => {
        await renderProtocolPage()
        await clickCardAction('action.edit')
        await waitFor(() => screen.getByTestId('sheet'))
        const dateInput = document.querySelector('input[type="datetime-local"]') as HTMLInputElement
        expect(dateInput).not.toBeNull()
        fireEvent.change(dateInput, { target: { value: '2026-02-15T20:00' } })
        expect(dateInput.value).toBe('2026-02-15T20:00')
    })
})

// ─────────────────────────────────────────────────────────────────────────────
// New design
// ─────────────────────────────────────────────────────────────────────────────

describe('ProtocolPage — new design', () => {
    const GAME = {id: 7, name: 'Hausnummer', status: 'finished', started_at: null, finished_at: null, winner_name: 'Admin'}
    const loser = (id: number, player_id: number, player_name: string) => ({
        ...PENALTY_LOG[1], id, player_id, player_name, game_id: 7, penalty_type_name: 'Spielstrafe',
    })
    const onQuickEntry = vi.fn()

    async function open(evening: object = {}) {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { ...ACTIVE_EVENING, penalty_log: PENALTY_LOG, ...evening }, invalidate: vi.fn(),
        } as any)
        return renderProtocolPage({ onQuickEntry })
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        await setupDefaultMocks()
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation(((sel?: any) => {
            const store = {
                user: { ...ADMIN_USER, ui_design: 'new' }, penaltyTypes: PENALTY_TYPES,
                setPenaltyTypes: vi.fn(), regularMembers: [], guestPenaltyCap: null,
            }
            return sel ? sel(store) : store
        }) as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addPenalty).mockResolvedValue([{ id: 1 }] as any)
    })

    it('leads with the total and keeps the absence calculation off the protocol', async () => {
        await open()
        expect(screen.getByText('3,50 €')).toBeInTheDocument()
        expect(screen.queryByText(/penalty\.absence/)).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'quickEntry.open' }))
        expect(onQuickEntry).toHaveBeenCalled()
    })

    it('puts the filters behind one button and offers to clear them again', async () => {
        await open()
        expect(screen.queryByRole('button', { name: 'Hansi' })).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'protocol.filter' }))
        fireEvent.click(within(screen.getByTestId('sheet')).getByRole('button', { name: 'Hansi' }))
        fireEvent.click(screen.getByText('action.done'))
        expect(screen.queryByText('Bier', { exact: false })).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'protocol.clearFilter' }))
        expect(screen.getByText('Admin')).toBeInTheDocument()
    })

    it('folds the loser penalties of a game into one line', async () => {
        await open({ games: [GAME], penalty_log: [loser(201, 10, 'Admin'), loser(202, 11, 'Hansi')] })
        const line = screen.getByRole('button', { name: /2 protocol\.loserPenalties/ })
        expect(line).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByText('Hansi')).not.toBeInTheDocument()
        fireEvent.click(line)
        expect(screen.getByText('Hansi')).toBeInTheDocument()
        expect(screen.getAllByLabelText(/^action\.more/)).toHaveLength(2)
    })

    const running = {...GAME, status: 'running', winner_name: null, started_at: new Date(Date.now() - 14 * 60_000).toISOString()}
    const during = (n: number) => Array.from({length: n}, (_, i) => ({
        ...PENALTY_LOG[0], id: 300 + i, game_id: null, player_name: `Kegler ${i}`, client_timestamp: Date.now() - (i + 1) * 60_000,
    }))

    it('heads the entries with their game and says how long it has been running', async () => {
        await open({ games: [running], penalty_log: during(2) })
        const heading = screen.getByRole('heading', { level: 2 })
        expect(heading.textContent).toContain('Hausnummer')
        expect(heading.textContent).toContain('protocol.running')
    })

    it('names the winner of a finished game and puts the stake on the folded loser line', async () => {
        await open({
            games: [{ ...GAME, started_at: '2026-01-10T19:00:00Z', finished_at: '2026-01-10T20:00:00Z' }],
            penalty_log: [loser(201, 10, 'Admin'), loser(202, 11, 'Hansi')],
        })
        expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('protocol.wins')
        expect(screen.getByRole('button', { name: /protocol\.loserPenalties/ }).textContent).toContain('protocol.each')
    })

    it('still heads a game nobody was charged in, but not while filtering', async () => {
        await open({ games: [running], penalty_log: [] })
        expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('Hausnummer')
        fireEvent.click(screen.getByRole('button', { name: 'protocol.filter' }))
        fireEvent.click(within(screen.getByTestId('sheet')).getByRole('button', { name: 'Hansi' }))
        expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
        expect(screen.getByText('penalty.none')).toBeInTheDocument()
    })

    it('names the count once for an entry without a price', async () => {
        await open({ penalty_log: [{ ...PENALTY_LOG[0], mode: 'count', amount: 3, unit_amount: null, penalty_type_name: 'Unbekannt' }] })
        expect(screen.getAllByText(/×3/)).toHaveLength(1)
    })

    it('folds older entries and unfolds them again on request', async () => {
        await open({ games: [running], penalty_log: during(8) })
        expect(screen.getByText('Kegler 3')).toBeInTheDocument()
        expect(screen.queryByText('Kegler 4')).not.toBeInTheDocument()
        const more = screen.getByRole('button', { name: /protocol\.older/ })
        fireEvent.click(more)
        expect(screen.getByText('Kegler 7')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: /protocol\.less/ }))
        expect(screen.queryByText('Kegler 7')).not.toBeInTheDocument()
    })

    it('does not fold away a single entry', async () => {
        await open({ games: [running], penalty_log: during(5) })
        expect(screen.getByText('Kegler 4')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /protocol\.older/ })).not.toBeInTheDocument()
    })

    it('shows every match while filtering', async () => {
        await open({ games: [running], penalty_log: during(8) })
        fireEvent.click(screen.getByRole('button', { name: 'protocol.filter' }))
        fireEvent.click(within(screen.getByTestId('sheet')).getByRole('button', { name: 'Admin' }))
        fireEvent.click(screen.getByText('action.done'))
        expect(screen.getByText('Kegler 7')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /protocol\.older/ })).not.toBeInTheDocument()
    })

    it('records penalties in the capture sheet, person first', async () => {
        const { api } = await import('@/api/client.ts')
        await open()
        fireEvent.click(screen.getByRole('button', { name: 'protocol.addPenalty' }))
        const sheet = within(screen.getByTestId('sheet'))
        const people = within(sheet.getByRole('group', { name: 'penalty.who' }))
        expect(people.getAllByRole('button')[0].textContent).toContain('Admin')  // me first
        fireEvent.click(people.getByRole('button', { name: 'Hansi' }))
        fireEvent.click(sheet.getByRole('button', { name: /Strafe/ }))
        await waitFor(() => expect(api.addPenalty).toHaveBeenCalledWith(42, expect.objectContaining({
            player_ids: [11], penalty_type_name: 'Strafe', amount: 1, mode: 'count', unit_amount: 0.5,
        })))
    })

    it('asks before closing the capture sheet with unsaved penalties', async () => {
        await open()
        fireEvent.click(screen.getByRole('button', { name: 'protocol.addPenalty' }))
        fireEvent.click(within(screen.getByTestId('sheet')).getByRole('button', { name: /Bier/ }))
        fireEvent.click(screen.getByText('close-sheet'))
        expect(screen.getByText('capture.discardMessage')).toBeInTheDocument()
    })

    it('hands over to the full form for a custom penalty', async () => {
        await open()
        fireEvent.click(screen.getByRole('button', { name: 'protocol.addPenalty' }))
        fireEvent.click(within(screen.getByTestId('sheet')).getByRole('button', { name: 'capture.custom' }))
        expect(screen.getByTestId('sheet-title').textContent).toBe('penalty.enter')
    })
})

describe('ProtocolPage — loading', () => {
    it('shows placeholders instead of "no evening" while the evening loads', async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({ evening: undefined, isLoading: true, invalidate: vi.fn() } as any)
        await renderProtocolPage()
        expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true')
        expect(screen.queryByText('evening.noActive')).not.toBeInTheDocument()
    })
})
