import type {QueryClient} from '@tanstack/react-query'
import {authState} from '@/api/client.ts'

type Invalidates = Pick<QueryClient, 'invalidateQueries'>

interface Stream {
    users: number
    close: () => void
}

const streams = new Map<number, Stream>()
const TOKEN_WAIT_MS = 2000

/**
 * Opens the live connection of an evening: the evening is refetched as soon as the server reports a
 * change. Reconnects with exponential backoff (1s → 2s → 4s … at most 30s), so nobody has to reload
 * after a network hiccup or a server restart.
 */
function open(eveningId: number, queryClient: Invalidates): Stream {
    let closed = false
    let backoff = 1000
    let source: EventSource | null = null
    let interrupted = false
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null

    function retry() {
        if (closed) return
        reconnectTimer = setTimeout(() => {
            backoff = Math.min(backoff * 2, 30_000)
            connect()
        }, backoff)
    }

    function refetch() {
        queryClient.invalidateQueries({queryKey: ['evening', eveningId]})
        queryClient.invalidateQueries({queryKey: ['king-prediction', 'evening', eveningId]})
    }

    function connect() {
        if (closed) return
        // Read on every attempt: the token may have been renewed since the last one. Without one
        // (signed out for a moment) the stream keeps looking, so it is back right after signing in
        const token = authState.getToken()
        if (!token) {
            reconnectTimer = setTimeout(connect, TOKEN_WAIT_MS)
            return
        }
        const es = new EventSource(`/api/v1/evening/${eveningId}/events?token=${encodeURIComponent(token)}`)
        source = es
        es.onopen = () => {
            backoff = 1000
            // Changes made while the connection was down were never announced here
            if (interrupted) refetch()
            interrupted = false
        }
        es.onmessage = e => {
            if (e.data === 'updated') refetch()
        }
        es.onerror = () => {
            interrupted = true
            es.close()
            retry()
        }
    }

    connect()

    return {
        users: 0,
        close: () => {
            closed = true
            if (reconnectTimer) clearTimeout(reconnectTimer)
            source?.close()
        },
    }
}

/**
 * Keeps an evening live while the caller needs it. All callers share one connection per evening —
 * several of them are on screen at once, and a browser only allows a few connections per server.
 * Returns the function that ends this caller's interest.
 */
export function watchEvening(eveningId: number, queryClient: Invalidates): () => void {
    let stream = streams.get(eveningId)
    if (!stream) {
        stream = open(eveningId, queryClient)
        streams.set(eveningId, stream)
    }
    stream.users++
    const joined = stream
    return () => {
        if (--joined.users > 0) return
        joined.close()
        streams.delete(eveningId)
    }
}
