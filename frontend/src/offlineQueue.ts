/**
 * IndexedDB-based queue for offline mutations.
 * All evening-session write operations (penalties, drinks, games, players, highlights, …)
 * plus a handful of lightweight user-preference updates are queued when the device is offline.
 * On reconnect, the queue is flushed by replaying each request in timestamp order.
 */

const DB_NAME = 'kegelkasse_offline'
const STORE = 'queue'
const DB_VERSION = 1

export interface QueuedRequest {
    id?: number
    method: string
    path: string
    body: unknown
    timestamp: number
    /**
     * If this request creates a new resource, `tempId` is the negative
     * placeholder ID that was returned to the UI while offline.  The flush
     * logic replaces every occurrence of this value (in subsequent paths and
     * bodies) with the real server-assigned ID once the request is replayed.
     */
    tempId?: number
    /** Sent, but no answer came in time: the server may already have it. */
    unanswered?: boolean
    /** Account and club that created this entry; prevents replaying under another user on a shared device. */
    userId?: number
    clubId?: number
}

export interface EnqueueMeta {
    unanswered?: boolean
    userId?: number
    clubId?: number
}

function openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION)
        req.onupgradeneeded = () => {
            req.result.createObjectStore(STORE, {keyPath: 'id', autoIncrement: true})
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
    })
}

export const offlineQueue = {
    async enqueue(method: string, path: string, body: unknown, tempId?: number, meta?: EnqueueMeta): Promise<void> {
        // Request persistent storage on first enqueue so iOS/Safari doesn't evict the queue
        navigator.storage?.persist?.().catch(() => {})
        const db = await openDb()
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite')
            const record: Omit<QueuedRequest, 'id'> = {method, path, body, timestamp: Date.now()}
            if (tempId !== undefined) record.tempId = tempId
            if (meta?.unanswered) record.unanswered = true
            if (meta?.userId != null) record.userId = meta.userId
            if (meta?.clubId != null) record.clubId = meta.clubId
            tx.objectStore(STORE).add(record)
            tx.oncomplete = () => { db.close(); resolve() }
            tx.onerror = () => { db.close(); reject(tx.error) }
        })
    },

    async getAll(): Promise<QueuedRequest[]> {
        const db = await openDb()
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readonly')
            const req = tx.objectStore(STORE).getAll()
            req.onsuccess = () => { db.close(); resolve(req.result as QueuedRequest[]) }
            req.onerror = () => { db.close(); reject(req.error) }
        })
    },

    /**
     * Takes one player out of a queued booking, dropping the request once nobody is left. It keeps its
     * place in the replay order. Reading and writing happen in one transaction: two quick cancels
     * cannot overwrite each other, and a request the sync has just sent cannot be written back.
     * Resolves to false when the player is no longer waiting in that request.
     */
    async removePlayer(id: number, playerId: number): Promise<boolean> {
        const db = await openDb()
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite')
            const store = tx.objectStore(STORE)
            const req = store.get(id)
            let found = false
            req.onsuccess = () => {
                const item = req.result as QueuedRequest | undefined
                if (!item) return
                const body = item.body as {player_ids?: number[]}
                found = (body.player_ids ?? []).includes(playerId)
                if (!found) return
                const others = (body.player_ids ?? []).filter(p => p !== playerId)
                if (others.length) store.put({...item, body: {...body, player_ids: others}})
                else store.delete(id)
            }
            tx.oncomplete = () => { db.close(); resolve(found) }
            tx.onerror = () => { db.close(); reject(tx.error) }
        })
    },

    async markUnanswered(id: number): Promise<void> {
        const db = await openDb()
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite')
            const store = tx.objectStore(STORE)
            const req = store.get(id)
            req.onsuccess = () => {
                const item = req.result as QueuedRequest | undefined
                if (item) store.put({...item, unanswered: true})
            }
            tx.oncomplete = () => { db.close(); resolve() }
            tx.onerror = () => { db.close(); reject(tx.error) }
        })
    },

    async remove(id: number): Promise<void> {
        const db = await openDb()
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite')
            tx.objectStore(STORE).delete(id)
            tx.oncomplete = () => { db.close(); resolve() }
            tx.onerror = () => { db.close(); reject(tx.error) }
        })
    },

    async count(): Promise<number> {
        const db = await openDb()
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readonly')
            const req = tx.objectStore(STORE).count()
            req.onsuccess = () => { db.close(); resolve(req.result) }
            req.onerror = () => { db.close(); reject(req.error) }
        })
    },

    async clear(): Promise<void> {
        const db = await openDb()
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite')
            tx.objectStore(STORE).clear()
            tx.oncomplete = () => { db.close(); resolve() }
            tx.onerror = () => { db.close(); reject(tx.error) }
        })
    },
}

/**
 * Returns true if this mutation can be safely queued offline and replayed later.
 *
 * Covered:
 *  - Starting an evening from a schedule or a trip (temp ID assigned, replayed first on flush)
 *  - Creating a guest RegularMember (temp ID, body-replaced on flush)
 *  - Adding a guest to a scheduled evening
 *  - All sub-resources of an active evening (penalties, drinks, games, players,
 *    highlights, teams, throws, active-player)
 *  - Schedule RSVP (add / remove) and answers to trips
 *  - Light user-preference updates
 *
 * Auth, financial, reporting, and superadmin endpoints are excluded because
 * they need real response values or must not be replayed blindly.
 */
export function isQueuableMutation(method: string, path: string): boolean {
    if (method === 'GET') return false
    // King predictions lock when the opener starts; queuing offline could falsely show saved and reject with 409 on replay.
    if (/^\/evening\/-?\d+\/king-prediction$/.test(path)) return false
    return (
        // Create an ad-hoc evening (creates temp evening ID)
        (method === 'POST' && /^\/evening$/.test(path)) ||
        // Start the evening of a date or a trip (creates temp evening ID)
        /^\/(schedule|committee\/trips)\/\d+\/start$/.test(path) ||
        // Create a guest member (creates temp member ID)
        /^\/club\/regular-members$/.test(path) ||
        // Add / remove guests from a scheduled evening
        /^\/schedule\/\d+\/guests/.test(path) ||
        // All sub-resources of an active evening (positive or negative/temp ID)
        /^\/evening\/-?\d+\//.test(path) ||
        // PATCH on the evening itself (venue, note, …)
        /^\/evening\/-?\d+$/.test(path) ||
        // Schedule RSVP (add / remove)
        /^\/schedule\/\d+\/rsvp/.test(path) ||
        // Answer to a trip
        /^\/committee\/trips\/\d+\/rsvp/.test(path) ||
        // Mark push notifications read
        /^\/push\/notifications\/read$/.test(path) ||
        // Light user preferences
        /^\/auth\/locale$/.test(path) ||
        /^\/push\/preferences$/.test(path)
    )
}

/** Custom event dispatched after the queue is flushed so pages can refresh. */
export const SYNC_FLUSHED_EVENT = 'kegelkasse:sync-flushed'

/**
 * Categories used for grouping queued requests in the UI.
 * Each QueuedRequest maps to exactly one category.
 */
export type QueueCategory =
    | 'evening'
    | 'penalty'
    | 'drink'
    | 'game'
    | 'player'
    | 'highlight'
    | 'team'
    | 'rsvp'
    | 'member'
    | 'other'

/** Classify a single queued request into a display category. */
export function categorizeRequest(req: QueuedRequest): QueueCategory {
    const {method, path} = req
    if (method === 'POST' && /^\/evening$/.test(path)) return 'evening'
    if (/^\/(schedule|committee\/trips)\/\d+\/start$/.test(path)) return 'evening'
    if (/^\/club\/regular-members$/.test(path)) return 'member'
    if (/^\/(schedule|committee\/trips)\/\d+\/rsvp/.test(path)) return 'rsvp'
    if (/^\/schedule\/\d+\/guests/.test(path)) return 'member'
    if (/^\/evening\/-?\d+\/penalties/.test(path)) return 'penalty'
    if (/^\/evening\/-?\d+\/drinks/.test(path)) return 'drink'
    if (/^\/evening\/-?\d+\/games/.test(path)) return 'game'
    if (/^\/evening\/-?\d+\/players/.test(path)) return 'player'
    if (/^\/evening\/-?\d+\/highlights/.test(path)) return 'highlight'
    if (/^\/evening\/-?\d+\/teams/.test(path)) return 'team'
    if (/^\/evening\/-?\d+$/.test(path)) return 'evening'
    return 'other'
}

/** Returns a map of category → count for all queued requests. */
export async function groupQueuedRequests(): Promise<Partial<Record<QueueCategory, number>>> {
    const all = await offlineQueue.getAll()
    const groups: Partial<Record<QueueCategory, number>> = {}
    for (const req of all) {
        const cat = categorizeRequest(req)
        groups[cat] = (groups[cat] ?? 0) + 1
    }
    return groups
}
