import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {watchEvening} from '../eveningStream'

const token = vi.fn((): string | null => 'tok')
vi.mock('@/api/client.ts', () => ({authState: {getToken: () => token()}}))

class FakeSource {
    static all: FakeSource[] = []
    onopen: (() => void) | null = null
    onmessage: ((e: {data: string}) => void) | null = null
    onerror: (() => void) | null = null
    close = vi.fn()
    url: string
    constructor(url: string) {
        this.url = url
        FakeSource.all.push(this)
    }
}

const client = {invalidateQueries: vi.fn()}
const last = () => FakeSource.all[FakeSource.all.length - 1]

beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('EventSource', FakeSource)
    FakeSource.all = []
    client.invalidateQueries.mockClear()
    token.mockReturnValue('tok')
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('watchEvening', () => {
    it('shares one connection per evening and refetches once per change', () => {
        const stops = [watchEvening(7, client), watchEvening(7, client), watchEvening(7, client)]
        expect(FakeSource.all).toHaveLength(1)
        last().onmessage!({data: 'updated'})
        expect(client.invalidateQueries).toHaveBeenCalledTimes(2)
        expect(client.invalidateQueries).toHaveBeenNthCalledWith(1, {queryKey: ['evening', 7]})
        expect(client.invalidateQueries).toHaveBeenNthCalledWith(2, {queryKey: ['king-prediction', 'evening', 7]})
        stops[0]()
        stops[1]()
        expect(last().close).not.toHaveBeenCalled()
        stops[2]()
        expect(last().close).toHaveBeenCalled()
        watchEvening(7, client)()
        expect(FakeSource.all).toHaveLength(2)
    })

    it('keeps different evenings apart', () => {
        const stops = [watchEvening(1, client), watchEvening(2, client)]
        expect(FakeSource.all.map(s => s.url)).toEqual([
            '/api/v1/evening/1/events?token=tok', '/api/v1/evening/2/events?token=tok',
        ])
        stops.forEach(stop => stop())
    })

    it('reconnects with the current token after an error, and not once nobody watches', () => {
        const stop = watchEvening(3, client)
        token.mockReturnValue('fresh')
        last().onerror!()
        vi.advanceTimersByTime(1000)
        expect(last().url).toContain('token=fresh')
        last().onerror!()
        stop()
        vi.advanceTimersByTime(60_000)
        expect(FakeSource.all).toHaveLength(2)
    })

    it('refetches after an interruption, but not on the first connection', () => {
        const stop = watchEvening(5, client)
        last().onopen!()
        expect(client.invalidateQueries).not.toHaveBeenCalled()
        last().onerror!()
        vi.advanceTimersByTime(1000)
        last().onopen!()
        expect(client.invalidateQueries).toHaveBeenCalledWith({queryKey: ['evening', 5]})
        expect(client.invalidateQueries).toHaveBeenCalledTimes(2)
        stop()
    })

    it('waits for a token and connects as soon as there is one', () => {
        token.mockReturnValue(null)
        const stop = watchEvening(4, client)
        expect(FakeSource.all).toHaveLength(0)
        vi.advanceTimersByTime(60_000)
        token.mockReturnValue('tok')
        vi.advanceTimersByTime(2000)
        expect(FakeSource.all).toHaveLength(1)
        stop()
    })

    // Signed out while the connection was down: whoever stays or joins gets updates again
    it('recovers when the token was gone during a reconnect', () => {
        const first = watchEvening(6, client)
        token.mockReturnValue(null)
        last().onerror!()
        vi.advanceTimersByTime(5_000)
        token.mockReturnValue('again')
        const second = watchEvening(6, client)
        vi.advanceTimersByTime(60_000)
        expect(last().url).toContain('token=again')
        first()
        second()
    })
})
