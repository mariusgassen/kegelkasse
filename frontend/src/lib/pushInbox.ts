/**
 * What the page and the service worker share about notifications: pushes the page has not picked up
 * yet, and how many the bell counted as unread when the page last ran. Together they are the
 * number the bell will show, so the worker knows it without asking the server.
 */

const DB_NAME = 'kegelkasse_notifications'
// v2 adds `badge` and repairs databases the page had opened first, which left them without `missed`.
const DB_VERSION = 2
const MISSED = 'missed'
const BADGE = 'badge'
const UNREAD_KEY = 'unread'
/** The bell keeps at most this many notifications. */
export const MAX_NOTIFICATIONS = 50

export interface MissedPush {
    title: string
    body: string
    url: string
    tag?: string
    category?: string
    receivedAt: string
}

function openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION)
        req.onupgradeneeded = () => {
            const db = req.result
            if (!db.objectStoreNames.contains(MISSED)) db.createObjectStore(MISSED, {autoIncrement: true})
            if (!db.objectStoreNames.contains(BADGE)) db.createObjectStore(BADGE)
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
    })
}

/** Run `work` in one transaction and resolve with what it returns, read after the commit. */
async function transact<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction) => () => T): Promise<T> {
    const db = await openDb()
    try {
        const tx = db.transaction([MISSED, BADGE], mode)
        const result = work(tx)
        await new Promise<void>((resolve, reject) => {
            tx.oncomplete = () => resolve()
            tx.onerror = () => reject(tx.error)
            tx.onabort = () => reject(tx.error)
        })
        return result()
    } finally {
        db.close()
    }
}

/** Keep a push for the page to pick up. Best effort: the server's notification log is the fallback. */
export async function storeMissedPush(push: Omit<MissedPush, 'receivedAt'>): Promise<void> {
    try {
        await transact('readwrite', (tx) => {
            tx.objectStore(MISSED).add({...push, receivedAt: new Date().toISOString()})
            return () => undefined
        })
    } catch { /* storage unavailable */ }
}

/** Hand over all waiting pushes and empty the store. */
export async function takeMissedPushes(): Promise<MissedPush[]> {
    try {
        return await transact('readwrite', (tx) => {
            const all = tx.objectStore(MISSED).getAll()
            tx.objectStore(MISSED).clear()
            return () => all.result as MissedPush[]
        })
    } catch {
        return []
    }
}

/** Remember the bell's unread count for the service worker. */
export async function storeUnreadCount(count: number): Promise<void> {
    try {
        await transact('readwrite', (tx) => {
            tx.objectStore(BADGE).put(count, UNREAD_KEY)
            return () => undefined
        })
    } catch { /* storage unavailable */ }
}

/** The number the bell will show once the page picks up the waiting pushes; null if unknown. */
export async function pendingUnreadCount(): Promise<number | null> {
    try {
        return await transact('readonly', (tx) => {
            const unread = tx.objectStore(BADGE).get(UNREAD_KEY)
            const missed = tx.objectStore(MISSED).count()
            return () => Math.min(((unread.result as number | undefined) ?? 0) + missed.result, MAX_NOTIFICATIONS)
        })
    } catch {
        return null
    }
}
