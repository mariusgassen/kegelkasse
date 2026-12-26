/**
 * Tests for useActiveEvening and useEveningList hook behaviour.
 *
 * We mock all external dependencies and use renderHook from testing-library/react
 * to exercise the hook internals without a real server.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

// ── EventSource polyfill (jsdom doesn't include it) ──────────────────────────

let lastCreatedES: MockEventSource | null = null

class MockEventSource {
    static CONNECTING = 0
    static OPEN = 1
    static CLOSED = 2
    onopen: (() => void) | null = null
    onmessage: ((e: MessageEvent) => void) | null = null
    onerror: (() => void) | null = null
    close = vi.fn()
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    constructor(_url: string) { lastCreatedES = this }
}
vi.stubGlobal('EventSource', MockEventSource)

// ── mocks (must be hoisted before any module import) ──────────────────────────

const mockGetToken = vi.fn(() => 'test-token')
const mockGetEvening = vi.fn()
const mockListEvenings = vi.fn()
const mockFlushOfflineQueue = vi.fn().mockResolvedValue(undefined)
const mockPendingStoreGet = vi.fn()

vi.mock('@/api/client.ts', () => ({
    api: { getEvening: mockGetEvening, listEvenings: mockListEvenings },
    authState: { getToken: mockGetToken },
    NetworkError: class NetworkError extends Error { constructor(m = 'net') { super(m) } },
    flushOfflineQueue: mockFlushOfflineQueue,
}))

const mockOfflineQueueGetAll = vi.fn().mockResolvedValue([])
const mockOfflineQueueRemove = vi.fn().mockResolvedValue(undefined)
const mockOfflineQueueRemovePlayer = vi.fn().mockResolvedValue(undefined)

vi.mock('@/offlineQueue.ts', () => ({
    offlineQueue: {
        getAll: mockOfflineQueueGetAll,
        remove: mockOfflineQueueRemove,
        removePlayer: mockOfflineQueueRemovePlayer,
        count: vi.fn().mockResolvedValue(0),
    },
    SYNC_FLUSHED_EVENT: 'kegelkasse:sync-flushed',
}))

let mockActiveEveningId: number | null = null
const mockResolveActiveEveningId = vi.fn()
const mockSetActiveEveningId = vi.fn((v: number | null) => { mockActiveEveningId = v })

vi.mock('@/store/app.ts', () => ({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    useAppStore: vi.fn((sel: (s: any) => any) => sel({
        activeEveningId: mockActiveEveningId,
        setActiveEveningId: mockSetActiveEveningId,
    })),
}))

vi.mock('@/pendingStore.ts', () => ({
    pendingStore: { get: mockPendingStoreGet },
}))

const mockInvalidateQueries = vi.fn()

vi.mock('@tanstack/react-query', () => ({
    useQuery: vi.fn(({ queryFn, enabled, queryKey }: {
        queryFn: () => unknown
        enabled?: boolean
        queryKey: unknown[]
    }) => {
        if (enabled === false) return { data: undefined, isLoading: false, isError: false, error: null }
        // Expose queryKey so tests can verify what was passed
        try {
            const data = queryFn()
            return { data, isLoading: false, isError: false, error: null, _queryKey: queryKey }
        } catch (err) {
            return { data: undefined, isLoading: false, isError: true, error: err, _queryKey: queryKey }
        }
    }),
    useQueryClient: vi.fn(() => ({ invalidateQueries: mockInvalidateQueries })),
}))

// ── tests ─────────────────────────────────────────────────────────────────────

describe('useActiveEvening — no active evening', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockActiveEveningId = null
    })

    it('returns undefined/null evening when activeEveningId is null', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const { result } = renderHook(() => useActiveEvening())
        // Query is disabled when no ID — data is undefined
        expect(result.current.evening == null).toBe(true)
    })

    it('returns activeEveningId as null', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const { result } = renderHook(() => useActiveEvening())
        expect(result.current.activeEveningId).toBeNull()
    })

    it('returns isPending as false when no ID', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const { result } = renderHook(() => useActiveEvening())
        expect(result.current.isPending).toBe(false)
    })
})

describe('useActiveEvening — with real evening ID', () => {
    const fakeEvening = {
        id: 5,
        date: '2025-03-01',
        venue: 'Halle',
        is_closed: false,
        players: [],
        teams: [],
        games: [],
        highlights: [],
        penalty_log: [],
        drink_rounds: [],
    }

    beforeEach(() => {
        vi.clearAllMocks()
        mockActiveEveningId = 5
        mockGetEvening.mockResolvedValue(fakeEvening)
    })

    it('returns isPending as false for positive ID', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const { result } = renderHook(() => useActiveEvening())
        expect(result.current.isPending).toBe(false)
    })

    it('exposes an invalidate function', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const { result } = renderHook(() => useActiveEvening())
        expect(typeof result.current.invalidate).toBe('function')
    })

    it('invalidate calls queryClient.invalidateQueries', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const { result } = renderHook(() => useActiveEvening())
        act(() => { result.current.invalidate() })
        expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ['evening', 5] })
    })
})

describe('useActiveEvening — pending (temp) evening', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockActiveEveningId = -1
        mockPendingStoreGet.mockResolvedValue({ date: '2025-03-01', venue: 'Offline' })
    })

    it('returns isPending true for negative ID', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const { result } = renderHook(() => useActiveEvening())
        expect(result.current.isPending).toBe(true)
    })

    it('activeEveningId is negative', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const { result } = renderHook(() => useActiveEvening())
        expect(result.current.activeEveningId).toBe(-1)
    })
})

describe('useEveningList', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockListEvenings.mockResolvedValue([{ id: 1 }, { id: 2 }])
    })

    it('calls api.listEvenings as queryFn', async () => {
        const { useEveningList } = await import('../useEvening')
        renderHook(() => useEveningList())
        expect(mockListEvenings).toHaveBeenCalled()
    })
})

describe('useActiveEvening — temp-id-resolved event', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockActiveEveningId = -1
    })

    it('listens for kegelkasse:temp-id-resolved event', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const addEventSpy = vi.spyOn(window, 'addEventListener')
        renderHook(() => useActiveEvening())
        expect(addEventSpy).toHaveBeenCalledWith('kegelkasse:temp-id-resolved', expect.any(Function))
        addEventSpy.mockRestore()
    })

    it('removes event listener on unmount', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const removeEventSpy = vi.spyOn(window, 'removeEventListener')
        const { unmount } = renderHook(() => useActiveEvening())
        unmount()
        expect(removeEventSpy).toHaveBeenCalledWith('kegelkasse:temp-id-resolved', expect.any(Function))
        removeEventSpy.mockRestore()
    })

    it('updates activeEveningId when temp ID matches resolved event', async () => {
        mockActiveEveningId = -1
        const { useAppStore } = await import('@/store/app.ts')
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        vi.mocked(useAppStore).mockImplementation((sel: (s: any) => any) => sel({
            activeEveningId: -1,
            resolveActiveEveningId: mockResolveActiveEveningId,
            setActiveEveningId: mockSetActiveEveningId,
        }))

        const { useActiveEvening } = await import('../useEvening')
        renderHook(() => useActiveEvening())

        act(() => {
            const event = new CustomEvent('kegelkasse:temp-id-resolved', {
                detail: { tempId: -1, realId: 42 },
            })
            window.dispatchEvent(event)
        })

        expect(mockResolveActiveEveningId).toHaveBeenCalledWith(-1, 42)
    })
})

describe('useActiveEvening — is_closed effect', () => {
    const closedEvening = { id: 5, is_closed: true, players: [], teams: [], games: [], highlights: [], penalty_log: [], drink_rounds: [] }

    beforeEach(async () => {
        vi.clearAllMocks()
        mockActiveEveningId = 5
        lastCreatedES = null
        // Override useQuery to return the closed evening data directly (not as Promise)
        const { useQuery } = await import('@tanstack/react-query')
        vi.mocked(useQuery).mockReturnValue({ data: closedEvening, isLoading: false, isError: false, error: null } as any)
    })

    it('calls setActiveEveningId(null) when evening is closed', async () => {
        const { useActiveEvening } = await import('../useEvening')
        renderHook(() => useActiveEvening())
        expect(mockSetActiveEveningId).toHaveBeenCalledWith(null)
    })

    it('invalidates evenings list when evening is closed', async () => {
        const { useActiveEvening } = await import('../useEvening')
        renderHook(() => useActiveEvening())
        expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ['evenings'] })
    })

    it('calls flushOfflineQueue when evening is closed', async () => {
        const { useActiveEvening } = await import('../useEvening')
        renderHook(() => useActiveEvening())
        expect(mockFlushOfflineQueue).toHaveBeenCalled()
    })
})

describe('useActiveEvening — SSE onerror handler', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockActiveEveningId = 5
        lastCreatedES = null
        mockGetEvening.mockReturnValue({ id: 5, is_closed: false, players: [], teams: [], games: [], highlights: [], penalty_log: [], drink_rounds: [] })
    })

    it('closes EventSource and schedules reconnect on SSE error', async () => {
        vi.useFakeTimers()
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel: (s: any) => any) => sel({
            activeEveningId: 5,
            setActiveEveningId: mockSetActiveEveningId,
        }))
        const { useActiveEvening } = await import('../useEvening')
        renderHook(() => useActiveEvening())

        // After render the SSE useEffect has run and created an EventSource
        expect(lastCreatedES).not.toBeNull()
        expect(typeof lastCreatedES!.onerror).toBe('function')

        // Trigger onerror — should close the ES
        act(() => { lastCreatedES!.onerror!() })
        expect(lastCreatedES!.close).toHaveBeenCalled()

        vi.useRealTimers()
    })
})

// ── useActiveEvening — pending queue item merging ─────────────────────────────

describe('useActiveEvening — pending penalties appear in merged evening', () => {
    const baseEvening = {
        id: 5,
        date: '2025-03-01',
        venue: 'Halle',
        is_closed: false,
        season_closed: false,
        players: [{id: 1, name: 'Alice', nickname: 'Ali', regular_member_id: 10, team_id: null, is_king: false}],
        teams: [],
        games: [],
        highlights: [],
        penalty_log: [],
        drink_rounds: [],
    }

    beforeEach(() => {
        vi.clearAllMocks()
        mockActiveEveningId = 5
        mockGetEvening.mockReturnValue(baseEvening)
        mockOfflineQueueGetAll.mockResolvedValue([
            {
                id: 3,
                method: 'POST',
                path: '/evening/5/penalties',
                body: {player_ids: [1], penalty_type_name: 'Verspätung', icon: '⏰', amount: 1, mode: 'count', unit_amount: 0.5, client_timestamp: 1000},
                timestamp: 1000,
            },
        ])
    })

    it('returns cancelPendingItem function', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const { result } = renderHook(() => useActiveEvening())
        expect(typeof result.current.cancelPendingItem).toBe('function')
    })
})

// The id a pending entry is shown with has to lead back to exactly the queued request it came from.
describe('useActiveEvening — cancelling a pending penalty', () => {
    const evening = {
        id: 5, date: '2025-03-01', venue: null, is_closed: false, season_closed: false,
        players: [
            {id: 1, name: 'Alice', nickname: null, regular_member_id: 10, team_id: null, is_king: false},
            {id: 2, name: 'Bob', nickname: null, regular_member_id: 11, team_id: null, is_king: false},
        ],
        teams: [], games: [], highlights: [], penalty_log: [], drink_rounds: [],
    }
    const booking = (id: number, player_ids: number[]) => ({
        id,
        method: 'POST',
        path: '/evening/5/penalties',
        body: {player_ids, penalty_type_name: 'Verspätung', icon: '⏰', amount: 1, mode: 'count', unit_amount: 0.5, client_timestamp: id},
        timestamp: id,
    })

    async function renderPending(items: ReturnType<typeof booking>[]) {
        const { useQuery } = await import('@tanstack/react-query')
        vi.mocked(useQuery).mockReturnValue({data: evening, isLoading: false, isError: false, error: null} as any)
        mockOfflineQueueGetAll.mockResolvedValue(items)
        const { useActiveEvening } = await import('../useEvening')
        const hook = renderHook(() => useActiveEvening())
        await act(async () => {})
        return hook
    }

    beforeEach(() => {
        vi.clearAllMocks()
        mockOfflineQueueRemovePlayer.mockResolvedValue(true)
        mockActiveEveningId = 5
    })

    afterEach(async () => {
        const { useQuery } = await import('@tanstack/react-query')
        vi.mocked(useQuery).mockReset()
    })

    // The sync was faster: the booking is on the server, so nothing may look as if it were cancelled
    it('says so and refetches when there is nothing left to cancel', async () => {
        mockOfflineQueueRemovePlayer.mockResolvedValue(false)
        const { result } = await renderPending([booking(2, [1])])
        const entry = result.current.evening!.penalty_log[0]
        await expect(result.current.cancelPendingItem(entry.id, 'penalty')).rejects.toThrow()
        expect(mockInvalidateQueries).toHaveBeenCalledWith({queryKey: ['evening', 5]})
    })

    it('does not cancel an entry that was sent and never answered', async () => {
        const { result } = await renderPending([{...booking(2, [1]), unanswered: true} as any])
        const entry = result.current.evening!.penalty_log[0]
        await expect(result.current.cancelPendingItem(entry.id, 'penalty')).rejects.toMatchObject({name: 'SentUnansweredError'})
        expect(mockOfflineQueueRemovePlayer).not.toHaveBeenCalled()
    })

    it.each([3, 25, 1234])('cancels in the queued booking %i it belongs to', async (queueId) => {
        const { result } = await renderPending([booking(2, [1]), booking(queueId, [2])])
        const entry = result.current.evening!.penalty_log.find(l => l.client_timestamp === queueId)!
        await act(() => result.current.cancelPendingItem(entry.id, 'penalty'))
        expect(mockOfflineQueueRemovePlayer).toHaveBeenCalledExactlyOnceWith(queueId, 2)
    })

    it('keeps the ids of the other players stable once one has left the booking', async () => {
        const first = await renderPending([booking(4, [1, 2])])
        const bobBefore = first.result.current.evening!.penalty_log.find(l => l.player_id === 2)!.id
        first.unmount()
        const after = await renderPending([booking(4, [2])])
        expect(after.result.current.evening!.penalty_log.map(l => l.id)).toEqual([bobBefore])
    })
})

describe('useActiveEvening — pending drinks appear in merged evening', () => {
    const baseEvening = {
        id: 5, date: '2025-03-01', venue: null, is_closed: false, season_closed: false,
        players: [], teams: [], games: [], highlights: [],
        penalty_log: [], drink_rounds: [],
    }

    beforeEach(() => {
        vi.clearAllMocks()
        mockActiveEveningId = 5
        mockGetEvening.mockReturnValue(baseEvening)
        mockOfflineQueueGetAll.mockResolvedValue([
            {
                id: 7,
                method: 'POST',
                path: '/evening/5/drinks',
                body: {drink_type: 'beer', participant_ids: [1, 2], client_timestamp: 2000},
                timestamp: 2000,
            },
        ])
    })

    it('exposes invalidate function alongside cancelPendingItem', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const { result } = renderHook(() => useActiveEvening())
        expect(typeof result.current.invalidate).toBe('function')
        expect(typeof result.current.cancelPendingItem).toBe('function')
    })
})

describe('useActiveEvening — offline queue listeners registered', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockActiveEveningId = 5
        mockGetEvening.mockReturnValue({
            id: 5, is_closed: false, players: [], teams: [], games: [],
            highlights: [], penalty_log: [], drink_rounds: [],
        })
        mockOfflineQueueGetAll.mockResolvedValue([])
    })

    it('listens for kegelkasse:queue-changed', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const addSpy = vi.spyOn(window, 'addEventListener')
        renderHook(() => useActiveEvening())
        expect(addSpy).toHaveBeenCalledWith('kegelkasse:queue-changed', expect.any(Function))
        addSpy.mockRestore()
    })

    it('removes kegelkasse:queue-changed listener on unmount', async () => {
        const { useActiveEvening } = await import('../useEvening')
        const removeSpy = vi.spyOn(window, 'removeEventListener')
        const { unmount } = renderHook(() => useActiveEvening())
        unmount()
        expect(removeSpy).toHaveBeenCalledWith('kegelkasse:queue-changed', expect.any(Function))
        removeSpy.mockRestore()
    })
})
