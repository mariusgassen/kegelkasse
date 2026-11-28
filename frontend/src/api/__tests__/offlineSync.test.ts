/** The sync against a queue that behaves like the real one, with a server that misbehaves. */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import type {QueuedRequest} from '@/offlineQueue'

let queue: QueuedRequest[] = []
let nextId = 0

vi.mock('@/offlineQueue', () => ({
    offlineQueue: {
        getAll: vi.fn(async () => queue.map(item => ({...item}))),
        remove: vi.fn(async (id: number) => { queue = queue.filter(item => item.id !== id) }),
        markUnanswered: vi.fn(async (id: number) => {
            queue = queue.map(item => item.id === id ? {...item, unanswered: true} : item)
        }),
        enqueue: vi.fn(async (method: string, path: string, body: unknown, tempId?: number) => {
            queue.push({id: ++nextId, method, path, body, timestamp: nextId, tempId})
        }),
    },
    isQueuableMutation: (method: string, path: string) => method !== 'GET' && path.startsWith('/evening/'),
}))
vi.mock('@/pendingStore', () => ({pendingStore: {save: vi.fn(), remove: vi.fn(() => Promise.resolve()), get: vi.fn()}}))
vi.mock('@/lib/tokenStore', () => ({persistTokenForSW: vi.fn()}))

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()
const answer = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}})
const sentTo = () => fetchMock.mock.calls.map(([url]) => url.replace(/^.*\/api\/v1/, ''))

function queued(path: string, method = 'POST', body: unknown = {}, tempId?: number) {
    queue.push({id: ++nextId, method, path, body, timestamp: nextId, tempId})
}

/** A server that never answers; the request fails only if it is aborted. */
const silent = (_: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
})

beforeEach(async () => {
    queue = []
    nextId = 0
    localStorage.clear()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('navigator', {onLine: true})
    const {authState} = await import('../client')
    authState.setToken('tok')
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('sync — a booking made while it runs', () => {
    it('is queued when the connection drops, and sent in a further round', async () => {
        const {api, flushOfflineQueue} = await import('../client')
        let release!: (r: Response) => void
        fetchMock.mockReturnValueOnce(new Promise<Response>(resolve => { release = resolve }))
            .mockRejectedValueOnce(new TypeError('network'))
            .mockResolvedValue(answer([{id: 2}]))
        queued('/evening/5/penalties')
        const sync = flushOfflineQueue()
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
        // the sync is running: this one must not be lost with an error
        await expect(api.addPenalty(5, {client_timestamp: 7} as never)).resolves.toBeNull()
        release(answer([{id: 1}]))
        await expect(sync).resolves.toEqual({applied: 2, errors: 0})
        expect(queue).toEqual([])
    })
})

describe('sync — a server that does not answer', () => {
    it.each([
        '/evening/5/penalties', '/evening/5/drinks', '/evening/5/games', '/evening/5/games/3/finish',
    ])('gives up on %s after the time limit and keeps everything', async path => {
        vi.useFakeTimers()
        const {flushOfflineQueue, REPLAY_TIMEOUT_MS} = await import('../client')
        fetchMock.mockImplementation(silent)
        queued(path)
        queued('/evening/5/drinks')
        const sync = flushOfflineQueue()
        await vi.advanceTimersByTimeAsync(REPLAY_TIMEOUT_MS)
        await expect(sync).resolves.toEqual({applied: 0, errors: 0})
        expect(queue).toHaveLength(2)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        // the server may have the first one; the second was never sent
        expect(queue.map(item => !!item.unanswered)).toEqual([true, false])
    })

    // The browser stays "online" through this, so nothing else would start the next sync
    it('tries again by itself a little later', async () => {
        vi.useFakeTimers()
        const {flushOfflineQueue, SYNC_RETRY_MS, SYNC_FINISHED_EVENT} = await import('../client')
        const finished = vi.fn()
        window.addEventListener(SYNC_FINISHED_EVENT, finished)
        fetchMock.mockResolvedValueOnce(answer({}, 503)).mockResolvedValue(answer([{id: 1}]))
        queued('/evening/5/penalties')
        await flushOfflineQueue()
        expect(finished).toHaveBeenCalledTimes(1)
        expect(queue).toHaveLength(1)
        await vi.advanceTimersByTimeAsync(SYNC_RETRY_MS)
        expect(queue).toEqual([])
        window.removeEventListener(SYNC_FINISHED_EVENT, finished)
    })

    it('keeps waiting for a request the server could apply twice', async () => {
        vi.useFakeTimers()
        const {flushOfflineQueue, REPLAY_TIMEOUT_MS} = await import('../client')
        let release!: (r: Response) => void
        fetchMock.mockReturnValue(new Promise<Response>(resolve => { release = resolve }))
        queued('/evening/5/highlights')
        let done = false
        const sync = flushOfflineQueue().then(() => { done = true })
        await vi.advanceTimersByTimeAsync(REPLAY_TIMEOUT_MS * 3)
        expect(done).toBe(false)
        expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(false)
        release(answer({id: 1}))
        await sync
    })
})

describe('sync — answers that say "not now"', () => {
    // a proxy may answer after the server has applied the request: only a recognisable one waits
    it.each([502, 504])('drops a request the server could apply twice after HTTP %i', async status => {
        const {flushOfflineQueue} = await import('../client')
        fetchMock.mockResolvedValue(answer({}, status))
        queued('/evening/5/highlights')
        await expect(flushOfflineQueue()).resolves.toEqual({applied: 0, errors: 1})
        expect(queue).toEqual([])
    })

    it.each([408, 429, 502, 503, 504])('keeps the booking after HTTP %i', async status => {
        const {flushOfflineQueue} = await import('../client')
        fetchMock.mockResolvedValue(answer({}, status))
        queued('/evening/5/penalties')
        await expect(flushOfflineQueue()).resolves.toEqual({applied: 0, errors: 0})
        expect(queue).toHaveLength(1)
    })

    it('still discards what the server refuses', async () => {
        const {flushOfflineQueue} = await import('../client')
        fetchMock.mockResolvedValue(answer({detail: 'gone'}, 404))
        queued('/evening/5/penalties')
        await expect(flushOfflineQueue()).resolves.toEqual({applied: 0, errors: 1})
        expect(queue).toEqual([])
    })
})

describe('sync — temporary ids', () => {
    it('remembers a resolved id when it breaks off, for the next sync', async () => {
        const {flushOfflineQueue} = await import('../client')
        queued('/evening/5/games', 'POST', {}, -999)
        queued('/evening/5/games/-999/start')
        fetchMock.mockResolvedValueOnce(answer({id: 31})).mockRejectedValueOnce(new TypeError('network'))
        await flushOfflineQueue()
        fetchMock.mockResolvedValue(answer({ok: true}))
        await flushOfflineQueue()
        expect(sentTo()).toEqual(['/evening/5/games', '/evening/5/games/31/start', '/evening/5/games/31/start'])
        // nothing left that could need it
        expect(localStorage.getItem('kegelkasse_temp_ids')).toBeNull()
    })
})
