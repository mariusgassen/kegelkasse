/** The new design's quick entry: the page, the capture model and the booking, with a mocked server. */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {act, fireEvent, render, screen, within} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {offlineQueue} from '@/offlineQueue.ts'
import {toastError} from '@/utils/error.ts'
import {showToast} from '@/components/ui/Toast.tsx'
import {useAppStore} from '@/store/app.ts'
import {HOLD_MS} from '@/lib/capture.ts'
import {QUICK_ENTRY_EVENT, type QuickEntryEventDetail} from '@/lib/quickEntryEvents.ts'
import {TabletQuickEntryPage} from '@/pages/TabletQuickEntryPage.tsx'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key, t: (key: string) => key}))
vi.mock('@/api/client.ts', () => ({
    api: {
        addPenalty: vi.fn(), deletePenalty: vi.fn(), addDrinkRound: vi.fn(), deleteDrinkRound: vi.fn(),
        createPenaltyType: vi.fn(),
        getEvening: vi.fn(),
        setActivePlayer: vi.fn(() => Promise.resolve()), finishGame: vi.fn(() => Promise.resolve()),
    },
}))
vi.mock('@/offlineQueue.ts', () => ({offlineQueue: {getAll: vi.fn(), remove: vi.fn()}}))
vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))
vi.mock('@/components/ui/Toast.tsx', () => ({showToast: vi.fn()}))
const throwTrackingMock = vi.fn(() => false)
vi.mock('@/hooks/useClub.ts', () => ({
    useThrowTracking: () => throwTrackingMock(),
    useAudioCallouts: () => false,
    useCaptureHoldMs: () => HOLD_MS,
}))

const evening = {
    id: 42, date: '2026-01-10T00:00:00', venue: 'Stammtisch', is_closed: false, teams: [], highlights: [],
    games: [] as object[],
    players: [
        {id: 11, regular_member_id: 2, name: 'Hansi', nickname: null, is_king: false, team_id: null as number | null},
        {id: 10, regular_member_id: 1, name: 'Admin', nickname: null, is_king: false, team_id: null as number | null},
    ],
    penalty_log: [] as object[], drink_rounds: [] as object[],
}
const invalidate = vi.fn(() => Promise.resolve())
const cancelPendingItem = vi.fn(() => Promise.resolve())
vi.mock('@/hooks/useEvening.ts', () => ({
    useActiveEvening: () => ({evening, invalidate, cancelPendingItem}),
}))

const PENALTY_TYPES = [
    {id: 1, icon: '🚫', name: 'Gosse', default_amount: 0.1, sound_key: null},
    {id: 2, icon: '💥', name: 'Bande', default_amount: 0.5, sound_key: null},
]

const events: QuickEntryEventDetail[] = []
const collect = (e: Event) => events.push((e as CustomEvent<QuickEntryEventDetail>).detail)
const last = () => events[events.length - 1]
const onClose = vi.fn()

function open() {
    const client = new QueryClient()
    const page = () => (
        <QueryClientProvider client={client}>
            <TabletQuickEntryPage eveningId={42} players={evening.players as never} onClose={onClose}/>
        </QueryClientProvider>
    )
    const view = render(page())
    return {rerender: () => act(async () => { view.rerender(page()) }), unmount: view.unmount}
}

const board = () => within(screen.getByTestId('capture-board'))
const person = (name: string) => within(board().getByRole('region', {name: 'penalty.who'})).getByRole('button', {name: new RegExp(`^${name}`)})
const penalty = (name: string) => within(board().getByRole('region', {name: 'capture.penalties'})).getByRole('button', {name: new RegExp(name)})
const tap = (element: HTMLElement) => act(async () => { fireEvent.click(element) })
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
/** Takes the island's full receipt up on its undo: it follows the pause, small ones before it offer nothing. */
const undoReceipt = async () => {
    if (!last()?.undo) await wait(HOLD_MS + 10)
    const receipt = last()
    await act(async () => { receipt.undo!() })
}
const sent = () => vi.mocked(api.addPenalty).mock.calls.map(([, body]) =>
    [body.player_ids, body.penalty_type_name, body.amount])

beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    throwTrackingMock.mockReturnValue(false)
    events.length = 0
    evening.teams = []
    evening.players.forEach(p => { p.team_id = null })
    evening.penalty_log = []
    evening.drink_rounds = []
    evening.games = []
    let id = 100
    vi.mocked(api.addPenalty).mockImplementation(() => Promise.resolve([{id: ++id}] as never))
    vi.mocked(api.deletePenalty).mockResolvedValue(undefined)
    vi.mocked(api.addDrinkRound).mockResolvedValue({id: 7} as never)
    vi.mocked(offlineQueue.getAll).mockResolvedValue([])
    vi.mocked(offlineQueue.remove).mockResolvedValue(undefined)
    vi.mocked(api.getEvening).mockResolvedValue({penalty_log: [], drink_rounds: []} as never)
    cancelPendingItem.mockResolvedValue(undefined)
    useAppStore.setState({
        user: {id: 1, ui_design: 'new', regular_member_id: 1} as never,
        penaltyTypes: PENALTY_TYPES as never, regularMembers: [], gameTemplates: [],
    })
    window.addEventListener(QUICK_ENTRY_EVENT, collect)
})

afterEach(() => {
    evening.teams = []
    evening.players.forEach(p => { p.team_id = null })
    window.removeEventListener(QUICK_ENTRY_EVENT, collect)
    useAppStore.setState({user: null, penaltyTypes: [], regularMembers: [], gameTemplates: []})
    vi.useRealTimers()
})

describe('quick entry — new design', () => {
    it('replaces the classic columns and lists the signed-in member first', () => {
        open()
        const people = within(board().getByRole('region', {name: 'penalty.who'})).getAllByRole('button', {pressed: false})
        expect(people.map(b => b.textContent?.slice(0, 5))).toContain('Admin')
        expect(people.findIndex(b => b.textContent?.startsWith('Admin'))).toBeLessThan(people.findIndex(b => b.textContent?.startsWith('Hansi')))
        expect(screen.getByTestId('quick-entry-tab-overview').parentElement).toHaveClass('hidden')
        expect(screen.queryByText('quickEntry.overview')).not.toBeInTheDocument()
    })

    it('books every tap for the selected person at once, also while earlier ones are still saving', async () => {
        vi.mocked(api.addPenalty).mockReturnValue(new Promise(() => {}))
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await tap(penalty('Gosse'))
        await tap(penalty('Bande'))
        expect(sent()).toEqual([[[11], 'Gosse', 1], [[11], 'Gosse', 1], [[11], 'Bande', 1]])
        expect(vi.mocked(api.addPenalty).mock.calls[0][1]).toMatchObject({mode: 'count', unit_amount: 0.1})
        const stamps = vi.mocked(api.addPenalty).mock.calls.map(c => c[1].client_timestamp)
        expect(new Set(stamps).size).toBe(3)
        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'true')
        expect(within(screen.getByTestId('capture-status')).getAllByText('capture.saving')).toHaveLength(3)
    })

    it('lets the selection go after a pause, and then collects instead of booking', async () => {
        open()
        await tap(person('Hansi'))
        await wait(HOLD_MS - 100)
        await tap(penalty('Gosse'))  // a tap starts the pause over
        await wait(HOLD_MS - 100)
        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'true')
        await wait(200)
        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'false')
        await tap(penalty('Bande'))
        expect(api.addPenalty).toHaveBeenCalledTimes(1)
    })

    // Live updates, camera throws and finished saves re-render the page all the time
    it('keeps a selected person until a penalty starts the timer, then releases despite re-renders', async () => {
        const page = open()
        await tap(person('Hansi'))
        await wait(HOLD_MS * 2)
        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'true')
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(0)

        await tap(penalty('Gosse'))
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(1)
        for (let i = 0; i < 4; i++) {
            await wait(HOLD_MS / 3)
            await page.rerender()
        }
        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'false')
        await tap(penalty('Bande'))
        expect(api.addPenalty).toHaveBeenCalledTimes(1)
    })

    it('collects penalties and saves them all with the tap on a person', async () => {
        open()
        await tap(penalty('Gosse'))
        await tap(penalty('Bande'))
        await tap(penalty('Gosse'))
        expect(api.addPenalty).not.toHaveBeenCalled()
        expect(screen.getByText('capture.unsaved')).toBeInTheDocument()
        await tap(person('Hansi'))
        expect(sent()).toEqual([[[11], 'Gosse', 2], [[11], 'Bande', 1]])
        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'false')
    })

    it('asks before closing with collected penalties that are not saved', async () => {
        open()
        await tap(penalty('Gosse'))
        await tap(screen.getByRole('button', {name: 'action.close'}))
        expect(onClose).not.toHaveBeenCalled()
        expect(screen.getByText('capture.discardMessage')).toBeInTheDocument()
        await tap(within(screen.getByRole('dialog')).getByRole('button', {name: 'capture.discard'}))
        expect(onClose).toHaveBeenCalled()
    })

    // The evening ended on another device, or "back": the screen goes without anyone being asked
    it('says which collected penalties were not booked when the screen closes under them', async () => {
        const page = open()
        await tap(penalty('Gosse'))
        await tap(penalty('Gosse'))
        await tap(penalty('Bande'))
        page.unmount()
        expect(showToast).toHaveBeenCalledExactlyOnceWith('capture.lost: Gosse ×2, Bande', 'error')
    })

    it('says nothing after the user discarded them, or once they were handed out', async () => {
        const discarded = open()
        await tap(penalty('Gosse'))
        await tap(screen.getByRole('button', {name: 'action.close'}))
        await tap(within(screen.getByRole('dialog')).getByRole('button', {name: 'capture.discard'}))
        discarded.unmount()
        const handedOut = open()
        await tap(board().getByRole('switch', {name: 'capture.several'}))
        await tap(penalty('Gosse'))
        await tap(person('Hansi'))
        handedOut.unmount()
        expect(showToast).not.toHaveBeenCalled()
    })

    it('takes a booking back from the receipt', async () => {
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        expect(last()).toMatchObject({kind: 'penalty', title: 'Gosse', subtitle: 'Hansi'})
        await undoReceipt()
        expect(api.deletePenalty).toHaveBeenCalledWith(42, 101)
    })

    it('takes back a booking that is still on its way once it has arrived', async () => {
        let arrive!: (value: unknown) => void
        vi.mocked(api.addPenalty).mockReturnValue(new Promise(r => { arrive = r }) as never)
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await undoReceipt()
        expect(api.deletePenalty).not.toHaveBeenCalled()
        await act(async () => { arrive([{id: 500}]) })
        expect(api.deletePenalty).toHaveBeenCalledWith(42, 500)
    })

    it('removes an offline booking from the queue instead of asking the server', async () => {
        vi.mocked(api.addPenalty).mockResolvedValue(null as never)
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        const stamp = vi.mocked(api.addPenalty).mock.calls[0][1].client_timestamp
        vi.mocked(offlineQueue.getAll).mockResolvedValue([
            {id: 3, method: 'POST', path: '/evening/42/penalties', body: {client_timestamp: stamp - 1}, timestamp: 0},
            {id: 4, method: 'POST', path: '/evening/42/penalties', body: {client_timestamp: stamp}, timestamp: 0},
        ])
        await undoReceipt()
        expect(offlineQueue.remove).toHaveBeenCalledExactlyOnceWith(4)
        expect(api.deletePenalty).not.toHaveBeenCalled()
    })

    /** Books one penalty while offline and returns its client timestamp. */
    async function bookOffline() {
        vi.mocked(api.addPenalty).mockResolvedValue(null as never)
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        return vi.mocked(api.addPenalty).mock.calls[0][1].client_timestamp
    }

    it('asks the server for a booking the sync has sent in the meantime', async () => {
        const stamp = await bookOffline()
        vi.mocked(api.getEvening).mockResolvedValue({
            penalty_log: [{id: 899, client_timestamp: stamp - 1}, {id: 900, client_timestamp: stamp}], drink_rounds: [],
        } as never)
        await undoReceipt()
        expect(api.getEvening).toHaveBeenCalledWith(42)
        expect(api.deletePenalty).toHaveBeenCalledExactlyOnceWith(42, 900)
        expect(last()).toMatchObject({kind: 'undo'})
    })

    it('leaves an entry in the queue that was sent and never answered', async () => {
        const stamp = await bookOffline()
        vi.mocked(offlineQueue.getAll).mockResolvedValue([
            {id: 4, method: 'POST', path: '/evening/42/penalties', body: {client_timestamp: stamp}, timestamp: 0, unanswered: true},
        ])
        await undoReceipt()
        expect(offlineQueue.remove).not.toHaveBeenCalled()
        expect(toastError).toHaveBeenCalledWith(expect.objectContaining({name: 'SentUnansweredError'}))
        expect(events.some(e => e.kind === 'undo')).toBe(false)
    })

    it('does not claim to have taken back what it cannot find', async () => {
        await bookOffline()
        await undoReceipt()
        expect(api.deletePenalty).not.toHaveBeenCalled()
        expect(toastError).toHaveBeenCalledWith(new Error('capture.undoNotFound'))
        expect(events.some(e => e.kind === 'undo')).toBe(false)
    })

    it('says so when a queued entry was sent before it could be removed', async () => {
        evening.penalty_log = [{
            id: -3000000011, player_id: 11, player_name: 'Hansi', penalty_type_name: 'Gosse', icon: '🚫',
            amount: 1, unit_amount: 0.1, mode: 'count', game_id: null, client_timestamp: Date.now(),
        }]
        cancelPendingItem.mockRejectedValue(new Error('sync.notPending'))
        open()
        await tap(screen.getByRole('button', {name: /capture\.remove: Hansi, Gosse/}))
        expect(toastError).toHaveBeenCalledWith(new Error('sync.notPending'))
        expect(events.some(e => e.kind === 'undo')).toBe(false)
    })

    it('offers a tray again to the person whose hand-out was taken back', async () => {
        open()
        await tap(board().getByRole('switch', {name: 'capture.several'}))
        await tap(penalty('Gosse'))
        await tap(person('Hansi'))
        await tap(person('Hansi'))  // has it already
        expect(api.addPenalty).toHaveBeenCalledTimes(1)
        await undoReceipt()
        await tap(person('Hansi'))
        expect(api.addPenalty).toHaveBeenCalledTimes(2)
    })

    it('closes without asking once the collected penalties have been handed out', async () => {
        open()
        await tap(board().getByRole('switch', {name: 'capture.several'}))
        await tap(penalty('Gosse'))
        await tap(person('Hansi'))
        await tap(screen.getByRole('button', {name: 'action.close'}))
        expect(onClose).toHaveBeenCalled()
    })

    it('books a drink round for everyone who was not tapped away', async () => {
        open()
        await tap(board().getByRole('button', {name: /capture\.beerRound/}))
        expect(screen.getByText('2 capture.drinkOf 2')).toBeInTheDocument()
        await tap(person('Hansi'))
        await tap(screen.getByRole('button', {name: 'capture.bookRound'}))
        expect(api.addDrinkRound).toHaveBeenCalledWith(42, expect.objectContaining({drink_type: 'beer', participant_ids: [10]}))
        expect(board().getByRole('region', {name: 'capture.penalties'})).toBeInTheDocument()
    })

    it('removes a fresh entry with one tap but asks for an older one', async () => {
        const entry = {player_id: 11, player_name: 'Hansi', icon: '🚫', amount: 1, unit_amount: 0.1, mode: 'count', game_id: null}
        evening.penalty_log = [
            {...entry, id: 1, penalty_type_name: 'Gosse', client_timestamp: Date.now() - 1000},
            {...entry, id: 2, penalty_type_name: 'Bande', client_timestamp: Date.now() - 600_000},
            // from a device whose clock runs ahead
            {...entry, id: 3, player_id: 10, penalty_type_name: 'Bande', client_timestamp: Date.now() + 600_000},
        ]
        open()
        await tap(screen.getByRole('button', {name: /capture\.remove: Admin, Bande/}))
        expect(api.deletePenalty).not.toHaveBeenCalled()
        await tap(screen.getByRole('button', {name: /capture\.remove: Hansi, Gosse/}))
        expect(api.deletePenalty).toHaveBeenLastCalledWith(42, 1)
        await tap(screen.getByRole('button', {name: /capture\.remove: Hansi, Bande/}))
        expect(api.deletePenalty).toHaveBeenCalledTimes(1)
        await tap(screen.getByRole('button', {name: 'capture.confirmDelete'}))
        expect(api.deletePenalty).toHaveBeenLastCalledWith(42, 2)
    })

    it('takes game results from its own number pad', async () => {
        evening.games = [{
            id: 3, name: 'Hausnummer', status: 'running', winner_type: 'individual', turn_mode: null,
            loser_penalty: 1, per_point_penalty: 0, started_at: '2026-01-10T20:00:00', throws: [], is_deleted: false,
        }]
        open()
        await tap(screen.getByRole('button', {name: /quickEntry\.finishGame/}))
        const panel = within(screen.getByTestId('finish-panel'))
        expect(panel.queryByRole('spinbutton')).not.toBeInTheDocument()
        await tap(panel.getAllByRole('button', {name: 'Hansi'})[0])
        for (const key of ['4', '2', 'score.next', '7']) await tap(panel.getByRole('button', {name: key}))
        await tap(panel.getByRole('button', {name: /game\.finish/}))
        expect(api.finishGame).toHaveBeenCalledWith(42, 3, expect.objectContaining({
            winner_ref: 'p:11', scores: {'p:11': 42, 'p:10': 7},
        }))
    })

    it('shows the evening total beside the island', () => {
        evening.penalty_log = [{
            id: 1, player_id: 11, player_name: 'Hansi', penalty_type_name: 'Gosse', icon: '🚫',
            amount: 3, unit_amount: 0.1, mode: 'count', game_id: null, client_timestamp: 1,
        }]
        open()
        expect(screen.getByTestId('capture-total').textContent).toContain('0,30')
    })

    it('selects a whole team via one-tap chip and books a penalty to all its members (R67)', async () => {
        evening.teams = [{id: 5, name: 'Bahn 1'}] as never
        evening.players[0].team_id = 5
        evening.players[1].team_id = 5
        open()

        const teamChip = screen.getByTestId('quick-select-team-5')
        await tap(teamChip)
        expect(teamChip).toHaveAttribute('aria-pressed', 'true')

        await tap(penalty('Gosse'))
        expect(api.addPenalty).toHaveBeenCalledWith(42, expect.objectContaining({
            player_ids: [10, 11],
            penalty_type_name: 'Gosse',
        }))

        // Releasing/tapping the team again leaves single-select off ("several" stays unchecked)
        await tap(teamChip)
        expect(teamChip).toHaveAttribute('aria-pressed', 'false')
        expect(screen.getByRole('switch', {name: 'capture.several'})).not.toBeChecked()
    })

    it('shows the active thrower chip in CaptureBoard when throw tracking is enabled and supports tray delivery (R67)', async () => {
        throwTrackingMock.mockReturnValue(true)
        evening.teams = [{id: 5, name: 'Bahn 1'}] as never
        evening.players[0].team_id = 5
        evening.players[1].team_id = 5
        evening.games = [{
            id: 3, name: 'Hauptspiel', status: 'running', winner_type: 'individual', turn_mode: 'alternating',
            is_opener: false, loser_penalty: 0, per_point_penalty: 0, throws: [], active_player_id: 11,
        }]
        open()

        const currentChip = screen.getByTestId('quick-select-current')
        expect(currentChip).toHaveTextContent('Hansi')
        await tap(currentChip)
        expect(currentChip).toHaveAttribute('aria-pressed', 'true')

        // Partial team selection: only Hansi (11) selected out of [10, 11] -> team chip has aria-pressed=false and partial styling
        const teamChip = screen.getByTestId('quick-select-team-5')
        expect(teamChip).toHaveAttribute('aria-pressed', 'false')
        expect(teamChip.className).toContain('bg-accent-tint')

        // Release selection, collect tray in Several mode, and hand it to Team 5 -> team chip shows delivered checkmark
        await tap(currentChip)
        await tap(screen.getByRole('switch', {name: 'capture.several'}))
        await tap(penalty('Gosse'))
        await tap(teamChip)
        expect(teamChip).toHaveTextContent('✓')
    })
})

describe('quick entry — receipts', () => {
    const receipts = () => events.filter(e => e.undo)

    it('stays small while booking and sums up once after the pause', async () => {
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await wait(HOLD_MS - 500)
        await tap(penalty('Gosse'))
        await wait(HOLD_MS - 500)
        await tap(penalty('Bande'))
        expect(events.map(e => [e.icon, !!e.undo])).toEqual([['🚫', false], ['🚫', false], ['💥', false]])
        await wait(HOLD_MS + 10)
        expect(receipts()).toHaveLength(1)
        expect(last()).toMatchObject({kind: 'penalty', title: '3 capture.penalties', subtitle: 'Hansi'})
        expect(last().badge).toContain('0,70')
        await undoReceipt()
        expect(vi.mocked(api.deletePenalty).mock.calls.map(c => c[1]).sort()).toEqual([101, 102, 103])
    })

    it('names one kind of penalty with its number and everybody who got it', async () => {
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await tap(person('Admin'))
        await tap(penalty('Gosse'))
        await wait(HOLD_MS + 10)
        expect(last()).toMatchObject({title: 'Gosse ×2', subtitle: 'Hansi, Admin', icon: '🚫'})
    })

    it('sums up although the person was tapped off before the pause ended', async () => {
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await tap(person('Hansi'))
        expect(receipts()).toHaveLength(0)
        await wait(HOLD_MS + 10)
        expect(receipts()).toHaveLength(1)
    })

    it('sums up when the screen closes before the pause ends', async () => {
        const page = open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await act(async () => { page.unmount() })
        expect(receipts()).toHaveLength(1)
    })

    it('leaves out what was taken back in between', async () => {
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await tap(penalty('Bande'))
        evening.penalty_log = []
        await wait(HOLD_MS + 10)
        await undoReceipt()
        const before = events.length
        await wait(HOLD_MS * 2)
        // Nothing left to sum up, and no second receipt
        expect(events.slice(before).filter(e => e.undo)).toHaveLength(0)
    })

    it('leaves a booking the server refused out of the sum', async () => {
        vi.mocked(api.addPenalty).mockRejectedValueOnce(new Error('nein'))
        open()
        await tap(person('Hansi'))
        await tap(penalty('Bande'))
        await tap(penalty('Gosse'))
        await wait(HOLD_MS + 10)
        expect(last()).toMatchObject({title: 'Gosse', subtitle: 'Hansi'})
        expect(last().badge).toContain('0,10')
    })

    it('shows no sum when everything was refused', async () => {
        vi.mocked(api.addPenalty).mockRejectedValue(new Error('nein'))
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await wait(HOLD_MS + 10)
        expect(receipts()).toHaveLength(0)
    })

    it('corrects the sum when a booking is refused after it was shown', async () => {
        let refuse!: (reason: unknown) => void
        vi.mocked(api.addPenalty).mockReturnValueOnce(new Promise((_, r) => { refuse = r }) as never)
        open()
        await tap(person('Hansi'))
        await tap(penalty('Bande'))
        await tap(penalty('Gosse'))
        await wait(HOLD_MS + 10)
        expect(last().badge).toContain('0,60')
        await act(async () => { refuse(new Error('nein')) })
        expect(last()).toMatchObject({title: 'Gosse'})
        expect(last().badge).toContain('0,10')
        expect(receipts()).toHaveLength(2)
    })

    it('says so when the only booking is refused after the sum was shown', async () => {
        let refuse!: (reason: unknown) => void
        vi.mocked(api.addPenalty).mockReturnValueOnce(new Promise((_, r) => { refuse = r }) as never)
        open()
        await tap(person('Hansi'))
        await tap(penalty('Bande'))
        await wait(HOLD_MS + 10)
        await act(async () => { refuse(new Error('nein')) })
        expect(last()).toMatchObject({kind: 'undo', title: 'capture.lost'})
    })

    it('names only who still has the penalty after one entry was removed', async () => {
        let id = 200
        vi.mocked(api.addPenalty).mockImplementation((_, body) =>
            Promise.resolve((body.player_ids ?? []).map(() => ({id: ++id}))) as never)
        const page = open()
        await tap(board().getByRole('switch', {name: 'capture.several'}))
        await tap(person('Hansi'))
        await tap(person('Admin'))
        await tap(penalty('Bande'))
        evening.penalty_log = [{
            id: 202, player_id: 10, player_name: 'Admin', penalty_type_name: 'Bande', icon: '💥',
            amount: 1, unit_amount: 0.5, mode: 'count', game_id: null, client_timestamp: Date.now(),
        }]
        await page.rerender()
        await tap(screen.getByRole('button', {name: /capture\.remove: Admin, Bande/}))
        await wait(HOLD_MS + 10)
        expect(last()).toMatchObject({title: 'Bande', subtitle: 'Hansi'})
        expect(last().badge).toContain('0,50')
    })

    it('starts the pause over when a drink round is booked', async () => {
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await tap(board().getByRole('button', {name: /capture\.beerRound/}))
        await wait(HOLD_MS - 1000)
        await tap(screen.getByRole('button', {name: 'capture.bookRound'}))
        await wait(HOLD_MS - 1000)
        expect(last()).toMatchObject({kind: 'drink'})
        await wait(1100)
        expect(last()).toMatchObject({kind: 'penalty', title: 'Gosse'})
    })

    it('runs one countdown only once a penalty is booked to the selected person, not before', async () => {
        open()
        const bar = () => screen.getByTestId('hold-bar')
        expect(screen.getAllByTestId('hold-bar')).toHaveLength(1)
        expect(bar()).toBeEmptyDOMElement()
        await tap(board().getByRole('switch', {name: 'capture.several'}))
        await tap(person('Hansi'))
        await tap(person('Admin'))
        // No penalty selected yet: timer does not start while scrolling for a penalty
        expect(bar()).toBeEmptyDOMElement()
        await wait(HOLD_MS + 10)
        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'true')
        expect(person('Admin')).toHaveAttribute('aria-pressed', 'true')

        await tap(penalty('Gosse'))
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(1)
        await wait(HOLD_MS + 10)
        expect(bar()).toBeEmptyDOMElement()
        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'false')

        // Penalties-first leaves nobody selected ("Bereit"): the bar must stay empty even while
        // the island still waits before summarising
        await tap(board().getByRole('switch', {name: 'capture.several'}))
        await tap(penalty('Gosse'))
        await tap(person('Hansi'))
        expect(bar()).toBeEmptyDOMElement()
        await wait(HOLD_MS + 10)
        expect(last()).toMatchObject({kind: 'penalty', title: 'Gosse', subtitle: 'Hansi'})
    })

    it('does not release a newly selected person before their first penalty when an earlier receipt summarises', async () => {
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await tap(person('Admin'))
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(0)

        await wait(HOLD_MS + 10)
        expect(last()).toMatchObject({kind: 'penalty', title: 'Gosse', subtitle: 'Hansi'})
        expect(person('Admin')).toHaveAttribute('aria-pressed', 'true')
    })

    it('cancels the running selection and takes back its penalties', async () => {
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await tap(penalty('Bande'))
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(1)
        await tap(within(screen.getByTestId('capture-status')).getByRole('button', {name: 'action.cancel'}))
        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'false')
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(0)
        expect(vi.mocked(api.deletePenalty).mock.calls.map(c => c[1]).sort()).toEqual([101, 102])
        const before = events.length
        await wait(HOLD_MS + 10)
        expect(events.slice(before).filter(e => e.undo)).toHaveLength(0)
    })

    it('clears history and pending summary when removing one chip then undoing from island', async () => {
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await tap(penalty('Bande'))
        await tap(within(screen.getByTestId('capture-status')).getByRole('button', {name: 'capture.remove: Gosse'}))
        expect(vi.mocked(api.deletePenalty)).toHaveBeenCalledExactlyOnceWith(42, 101)
        await wait(HOLD_MS + 10)
        expect(last()).toMatchObject({kind: 'penalty', title: 'Bande', subtitle: 'Hansi'})
        await undoReceipt()
        expect(vi.mocked(api.deletePenalty).mock.calls.map(c => c[1]).sort()).toEqual([101, 102])
        const before = events.length
        await wait(HOLD_MS * 2)
        expect(events.slice(before).filter(e => e.undo)).toHaveLength(0)
    })

    it('clears history when removing an offline-queued overlay entry (id < 0)', async () => {
        vi.mocked(api.addPenalty).mockResolvedValue(null as never)
        const page = open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        const ts = vi.mocked(api.addPenalty).mock.calls[0][1].client_timestamp
        evening.penalty_log = [{
            id: -9001, player_id: 11, player_name: 'Hansi', penalty_type_name: 'Gosse', icon: '🚫',
            amount: 1, unit_amount: 0.1, mode: 'count', game_id: null, client_timestamp: ts,
        }]
        await page.rerender()
        await tap(within(screen.getByTestId('capture-status')).getByRole('button', {name: 'capture.remove: Gosse'}))
        expect(cancelPendingItem).toHaveBeenCalledWith(-9001, 'penalty')
        evening.penalty_log = []
        await page.rerender()
        expect(within(screen.getByTestId('capture-status')).queryByRole('button', {name: /capture\.remove/})).not.toBeInTheDocument()
    })

    it('confirms the active selection immediately with Done without waiting for the timer', async () => {
        open()
        await tap(board().getByRole('switch', {name: 'capture.several'}))
        await tap(person('Hansi'))
        await tap(person('Admin'))
        await tap(penalty('Gosse'))
        await tap(penalty('Bande'))
        expect(receipts()).toHaveLength(0)
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(1)

        await tap(within(screen.getByTestId('capture-status')).getByRole('button', {name: 'action.done'}))

        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'false')
        expect(person('Admin')).toHaveAttribute('aria-pressed', 'false')
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(0)
        expect(api.deletePenalty).not.toHaveBeenCalled()
        expect(receipts()).toHaveLength(1)
        expect(last()).toMatchObject({kind: 'penalty', title: '4 capture.penalties', subtitle: 'Hansi, Admin'})

        const before = events.length
        await wait(HOLD_MS * 2)
        expect(events.slice(before).filter(e => e.undo)).toHaveLength(0)
    })

    it('releases an empty selection immediately with Done without emitting a receipt', async () => {
        open()
        await tap(person('Hansi'))
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(0)

        await tap(within(screen.getByTestId('capture-status')).getByRole('button', {name: 'action.done'}))

        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'false')
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(0)
        expect(events).toHaveLength(0)
    })

    it('switches from Discard to Done once a collected tray was handed out in Several mode', async () => {
        open()
        await tap(board().getByRole('switch', {name: 'capture.several'}))
        await tap(penalty('Gosse'))
        const status = within(screen.getByTestId('capture-status'))
        expect(status.getByRole('button', {name: 'capture.discard'})).toBeInTheDocument()

        await tap(person('Hansi'))
        expect(status.queryByRole('button', {name: 'capture.discard'})).not.toBeInTheDocument()
        await tap(status.getByRole('button', {name: 'action.done'}))

        expect(receipts()).toHaveLength(1)
        expect(last()).toMatchObject({kind: 'penalty', title: 'Gosse', subtitle: 'Hansi'})
        // Next penalty starts a fresh collection rather than adding to the finished tray
        await tap(penalty('Bande'))
        expect(status.getByText('Bande')).toBeInTheDocument()
        expect(status.queryByText('Gosse')).not.toBeInTheDocument()
    })

    it('books a custom penalty directly inside quick entry with undo and template saving', async () => {
        useAppStore.setState({
            user: {id: 1, role: 'admin', ui_design: 'new', regular_member_id: 1} as never,
        })
        vi.mocked(api.addPenalty).mockResolvedValueOnce([{id: 501}] as never)
        vi.mocked(api.createPenaltyType).mockResolvedValueOnce({
            id: 99, icon: '⚠️', name: 'Zu spät', default_amount: 2.5, sort_order: 99, mode: 'euro', sound_key: null,
        } as never)
        open()

        // Pre-select a player, then tap "Eigene oder Betrag"
        await tap(person('Hansi'))
        await tap(board().getByRole('button', {name: /capture\.custom/}))

        const sheet = screen.getByRole('dialog')
        expect(within(sheet).getByRole('button', {name: /Hansi/})).toHaveClass('active')

        fireEvent.change(within(sheet).getByPlaceholderText('penalty.namePlaceholder'), {target: {value: 'Zu spät'}})
        fireEvent.change(within(sheet).getByPlaceholderText('0.00'), {target: {value: '2,50'}})
        await tap(within(sheet).getByRole('button', {name: /penalty\.saveAsTemplate/}))
        await act(async () => {
            fireEvent.submit(within(sheet).getByRole('button', {name: 'penalty.confirm'}).closest('form')!)
        })

        expect(api.addPenalty).toHaveBeenCalledWith(42, expect.objectContaining({
            player_ids: [11],
            penalty_type_name: 'Zu spät',
            amount: 2.5,
            mode: 'euro',
        }))
        expect(api.createPenaltyType).toHaveBeenCalledWith({
            icon: '⚠️',
            name: 'Zu spät',
            default_amount: 2.5,
        })
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(last()).toMatchObject({kind: 'penalty', title: 'Zu spät', subtitle: 'Hansi'})

        // Island undo deletes the newly booked custom penalty
        await undoReceipt()
        expect(api.deletePenalty).toHaveBeenCalledWith(42, 501)
    })

    it('keeps custom penalty sheet open when booking fails', async () => {
        vi.mocked(api.addPenalty).mockRejectedValueOnce(new Error('server error'))
        open()
        await tap(person('Hansi'))
        await tap(board().getByRole('button', {name: /capture\.custom/}))

        const sheet = screen.getByRole('dialog')
        fireEvent.change(within(sheet).getByPlaceholderText('penalty.namePlaceholder'), {target: {value: 'Sonderfall'}})
        fireEvent.change(within(sheet).getByPlaceholderText('0.00'), {target: {value: '3,00'}})
        await act(async () => {
            fireEvent.submit(within(sheet).getByRole('button', {name: 'penalty.confirm'}).closest('form')!)
        })

        expect(toastError).toHaveBeenCalled()
        expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('closes sheet and shows receipt when booking succeeds even if saving template fails', async () => {
        useAppStore.setState({
            user: {id: 1, role: 'admin', ui_design: 'new', regular_member_id: 1} as never,
        })
        vi.mocked(api.addPenalty).mockResolvedValueOnce([{id: 502}] as never)
        vi.mocked(api.createPenaltyType).mockRejectedValueOnce(new Error('network error'))
        open()

        await tap(person('Hansi'))
        await tap(board().getByRole('button', {name: /capture\.custom/}))
        const sheet = screen.getByRole('dialog')
        fireEvent.change(within(sheet).getByPlaceholderText('penalty.namePlaceholder'), {target: {value: 'Fehlversuch'}})
        fireEvent.change(within(sheet).getByPlaceholderText('0.00'), {target: {value: '4,00'}})
        await tap(within(sheet).getByRole('button', {name: /penalty\.saveAsTemplate/}))
        await act(async () => {
            fireEvent.submit(within(sheet).getByRole('button', {name: 'penalty.confirm'}).closest('form')!)
        })

        expect(api.addPenalty).toHaveBeenCalledTimes(1)
        expect(toastError).toHaveBeenCalled()
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(last()).toMatchObject({kind: 'penalty', title: 'Fehlversuch', subtitle: 'Hansi'})
    })

    it('queues custom penalty offline, undoes it from the queue, and supports count mode + non-admin guard', async () => {
        useAppStore.setState({
            user: {id: 2, role: 'member', ui_design: 'new', regular_member_id: 2} as never,
        })
        vi.mocked(api.addPenalty).mockResolvedValue(null as never)
        open()

        await tap(person('Hansi'))
        await tap(board().getByRole('button', {name: /capture\.custom/}))
        const sheet = screen.getByRole('dialog')
        // Non-admins do not see "Save as template"
        expect(within(sheet).queryByRole('button', {name: /penalty\.saveAsTemplate/})).not.toBeInTheDocument()

        // Switch to count mode; typing 0 disables submit, 3 submits with count badge
        await tap(within(sheet).getByRole('button', {name: 'penalty.mode.count'}))
        fireEvent.change(within(sheet).getByPlaceholderText('penalty.namePlaceholder'), {target: {value: 'Klingel'}})
        const countInput = within(sheet).getByPlaceholderText('1')
        fireEvent.change(countInput, {target: {value: '0'}})
        expect(within(sheet).getByRole('button', {name: 'penalty.confirm'})).toBeDisabled()

        fireEvent.change(countInput, {target: {value: '3'}})
        await act(async () => {
            fireEvent.submit(within(sheet).getByRole('button', {name: 'penalty.confirm'}).closest('form')!)
        })

        expect(api.addPenalty).toHaveBeenCalledWith(42, expect.objectContaining({
            player_ids: [11],
            penalty_type_name: 'Klingel',
            amount: 3,
            mode: 'count',
        }))
        expect(last()).toMatchObject({kind: 'penalty', title: 'Klingel ×3', badge: '3×'})

        const stamp = vi.mocked(api.addPenalty).mock.calls[0][1].client_timestamp
        vi.mocked(offlineQueue.getAll).mockResolvedValue([
            {id: 19, method: 'POST', path: '/evening/42/penalties', body: {client_timestamp: stamp}, timestamp: 0},
        ])
        await undoReceipt()
        expect(offlineQueue.remove).toHaveBeenCalledExactlyOnceWith(19)
        expect(api.deletePenalty).not.toHaveBeenCalled()
    })

    it('does not announce "taken back" when undoing an in-flight booking that the server rejects (#47)', async () => {
        let rejectPenalty!: (reason: unknown) => void
        vi.mocked(api.addPenalty).mockReturnValueOnce(new Promise((_, r) => { rejectPenalty = r }) as never)
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await wait(HOLD_MS + 10)
        const undoPromise = undoReceipt()
        await act(async () => { rejectPenalty(new Error('rejected')) })
        await undoPromise
        expect(events.some(e => e.kind === 'undo' && e.title === 'capture.undone')).toBe(false)

        let rejectDrink!: (reason: unknown) => void
        vi.mocked(api.addDrinkRound).mockReturnValueOnce(new Promise((_, r) => { rejectDrink = r }) as never)
        await tap(board().getByRole('button', {name: /capture\.beerRound/}))
        await tap(screen.getByRole('button', {name: 'capture.bookRound'}))
        const drinkUndo = undoReceipt()
        await act(async () => { rejectDrink(new Error('rejected drink')) })
        await drinkUndo
        expect(events.some(e => e.kind === 'undo' && e.title === 'capture.undone')).toBe(false)
    })
})

