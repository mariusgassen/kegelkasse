import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {api} from '@/api/client'
import {pushOwner, rememberPushOwner} from '@/lib/pushDevice'
import {subscribeThisDevice, syncPushOwner} from '@/lib/pushSubscribe'
import {useAppStore} from '@/store/app'
import type {User} from '@/types'

const unsubscribe = vi.fn().mockResolvedValue(true)
const sub = {
    endpoint: 'https://push.test/1',
    toJSON: () => ({endpoint: 'https://push.test/1', keys: {p256dh: 'p', auth: 'a'}}),
    unsubscribe,
}
let current: typeof sub | null

beforeEach(() => {
    localStorage.clear()
    unsubscribe.mockClear()
    current = sub
    const reg = {pushManager: {getSubscription: async () => current, subscribe: async () => sub}}
    Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true, value: {getRegistration: async () => reg, ready: Promise.resolve(reg)},
    })
    vi.spyOn(api, 'subscribeToPush').mockResolvedValue({ok: true})
})

afterEach(() => {
    delete (navigator as unknown as {serviceWorker?: unknown}).serviceWorker
    useAppStore.setState({user: null})
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('syncPushOwner', () => {
    it('registers the member\'s own device again after signing back in', async () => {
        rememberPushOwner(1)
        await syncPushOwner(1)
        expect(api.subscribeToPush).toHaveBeenCalledWith({endpoint: sub.endpoint, p256dh: 'p', auth: 'a'})
        expect(unsubscribe).not.toHaveBeenCalled()
    })

    it('ends a subscription another member set up on this device', async () => {
        rememberPushOwner(1)
        await syncPushOwner(2)
        expect(unsubscribe).toHaveBeenCalled()
        expect(api.subscribeToPush).not.toHaveBeenCalled()
    })

    it('hands a subscription without a known owner to the signed-in member', async () => {
        await syncPushOwner(2)
        expect(api.subscribeToPush).toHaveBeenCalled()
        expect(pushOwner()).toBe(2)
    })

    it('never switches push on by itself', async () => {
        current = null
        await syncPushOwner(1)
        expect(api.subscribeToPush).not.toHaveBeenCalled()
        expect(pushOwner()).toBeNull()
    })

    it('stays silent offline and without push support', async () => {
        vi.mocked(api.subscribeToPush).mockRejectedValue(new Error('offline'))
        await expect(syncPushOwner(1)).resolves.toBeUndefined()
        expect(pushOwner()).toBeNull()
        delete (navigator as unknown as {serviceWorker?: unknown}).serviceWorker
        await expect(syncPushOwner(1)).resolves.toBeUndefined()
    })
})

it('subscribeThisDevice remembers who switched push on', async () => {
    vi.stubGlobal('Notification', {requestPermission: async () => 'granted'})
    vi.spyOn(api, 'getVapidPublicKey').mockResolvedValue({public_key: 'AAAA'})
    useAppStore.setState({user: {id: 7} as User})
    expect(await subscribeThisDevice()).toBe('granted')
    expect(pushOwner()).toBe(7)
})
