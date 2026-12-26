/** The service worker's push handler: the number on the app icon while the app is closed. */
import 'fake-indexeddb/auto'
import {afterAll, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest'
import {persistTokenForSW} from '@/lib/tokenStore'
import {pendingUnreadCount, storeUnreadCount, takeMissedPushes} from '@/lib/pushInbox'

vi.mock('workbox-core', () => ({clientsClaim: vi.fn()}))
vi.mock('workbox-precaching', () => ({
    cleanupOutdatedCaches: vi.fn(), createHandlerBoundToURL: vi.fn(), precacheAndRoute: vi.fn(),
}))
vi.mock('workbox-routing', () => ({NavigationRoute: class {}, registerRoute: vi.fn()}))
vi.mock('workbox-strategies', () => ({CacheFirst: class {}, NetworkFirst: class {}}))
vi.mock('workbox-expiration', () => ({ExpirationPlugin: class {}}))

const showNotification = vi.fn().mockResolvedValue(undefined)
const matchAll = vi.fn()
const setAppBadge = vi.fn()
let onPush: (event: unknown) => void

async function push(title: string) {
    let done: Promise<unknown> = Promise.resolve()
    onPush({data: {json: () => ({title, body: 'B', url: '/'})}, waitUntil: (p: Promise<unknown>) => { done = p }})
    await done
}

beforeAll(async () => {
    // Reproduce an install whose page opened the database first, which left it without stores.
    await new Promise<void>((resolve) => {
        const req = indexedDB.open('kegelkasse_notifications', 1)
        req.onsuccess = () => { req.result.close(); resolve() }
    })
    vi.stubGlobal('__BUILD_HASH__', 'test')
    vi.stubGlobal('clients', {matchAll})
    vi.stubGlobal('registration', {showNotification})
    const listen = vi.spyOn(self, 'addEventListener').mockImplementation(() => undefined)
    await import('@/sw')
    onPush = listen.mock.calls.find(([type]) => (type as string) === 'push')![1] as unknown as typeof onPush
    listen.mockRestore()
})

afterAll(() => {
    vi.unstubAllGlobals()
    delete (navigator as Partial<Navigator>).setAppBadge
})

beforeEach(async () => {
    vi.clearAllMocks()
    matchAll.mockResolvedValue([])
    setAppBadge.mockResolvedValue(undefined)
    Object.assign(navigator, {setAppBadge})
    await persistTokenForSW('jwt')
    await takeMissedPushes()
    await storeUnreadCount(0)
})

describe('push while the app is closed', () => {
    it('adds to the older unread ones', async () => {
        await storeUnreadCount(3)
        await push('first')
        expect(setAppBadge).toHaveBeenLastCalledWith(4)
        await push('second')
        expect(setAppBadge).toHaveBeenLastCalledWith(5)
        expect(showNotification).toHaveBeenCalledTimes(2)
    })

    it('does not count or keep a push for an account that signed out', async () => {
        await persistTokenForSW(null)
        await push('for the previous account')
        expect(setAppBadge).not.toHaveBeenCalled()
        expect(await pendingUnreadCount()).toBe(0)
        expect(showNotification).toHaveBeenCalled()
    })

    it('still shows the notification when the badge is unsupported or refused', async () => {
        setAppBadge.mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
        await push('refused')
        delete (navigator as Partial<Navigator>).setAppBadge
        await push('unsupported')
        expect(showNotification).toHaveBeenCalledTimes(2)
        expect(await pendingUnreadCount()).toBe(2)
    })

    it('tells open windows only after the push is stored and counted', async () => {
        const postMessage = vi.fn()
        matchAll.mockResolvedValue([{postMessage}])
        await push('open')
        expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({type: 'push-received', title: 'open'}))
        expect(setAppBadge.mock.invocationCallOrder[0]).toBeLessThan(postMessage.mock.invocationCallOrder[0])
    })
})
