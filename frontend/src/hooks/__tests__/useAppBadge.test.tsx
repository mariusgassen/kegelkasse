import 'fake-indexeddb/auto'
import {act, renderHook, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {authState} from '@/api/client'
import {useAppBadge} from '@/hooks/useAppBadge'
import {pendingUnreadCount, storeMissedPush, storeUnreadCount, takeMissedPushes} from '@/lib/pushInbox'
import {unreadCount, useNotificationStore} from '@/store/notifications'

const setAppBadge = vi.fn()
const clearAppBadge = vi.fn()
/** What the icon shows after the calls so far. */
let icon: number

function add(title: string) {
    useNotificationStore.getState().addNotification({title, body: 'B', url: '/'})
}

const bell = () => unreadCount(useNotificationStore.getState().notifications)

beforeEach(async () => {
    icon = 0
    setAppBadge.mockReset().mockImplementation(async (n: number) => { icon = n })
    clearAppBadge.mockReset().mockImplementation(async () => { icon = 0 })
    Object.assign(navigator, {setAppBadge, clearAppBadge})
    useNotificationStore.setState({notifications: []})
    await takeMissedPushes()
    await storeUnreadCount(0)
})

afterEach(() => {
    delete (navigator as Partial<Navigator>).setAppBadge
    delete (navigator as Partial<Navigator>).clearAppBadge
    delete (navigator as unknown as {serviceWorker?: unknown}).serviceWorker
    authState.clearSession()
    vi.restoreAllMocks()
})

describe('useAppBadge', () => {
    it('sets, updates and clears the icon together with the bell', async () => {
        add('one')
        renderHook(() => useAppBadge(1))
        await waitFor(() => expect(icon).toBe(1))
        act(() => add('two'))
        await waitFor(() => expect(icon).toBe(2))
        act(() => useNotificationStore.getState().markAllRead())
        await waitFor(() => expect(icon).toBe(0))
        expect(clearAppBadge).toHaveBeenCalled()
    })

    it('clears the icon after "clear all"', async () => {
        add('one')
        renderHook(() => useAppBadge(1))
        await waitFor(() => expect(icon).toBe(1))
        act(() => useNotificationStore.getState().clearAll())
        await waitFor(() => expect(icon).toBe(0))
    })

    it('shows the exact number beyond 9', async () => {
        for (let i = 0; i < 12; i++) add(`n${i}`)
        renderHook(() => useAppBadge(1))
        await waitFor(() => expect(icon).toBe(12))
    })

    it('leaves nothing of the previous account after signing out', async () => {
        add('one')
        const {rerender} = renderHook(({id}: {id?: number}) => useAppBadge(id), {initialProps: {id: 1} as {id?: number}})
        await waitFor(() => expect(icon).toBe(1))
        await storeMissedPush({title: 'late', body: '', url: '/'})

        rerender({id: undefined})
        await waitFor(() => expect(icon).toBe(0))
        await waitFor(async () => expect(await pendingUnreadCount()).toBe(0))

        rerender({id: 2})
        await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
        expect(bell()).toBe(0)
        expect(icon).toBe(0)
    })

    it('clears the icon as soon as the session is dropped, before the UI signs out', async () => {
        add('one')
        renderHook(() => useAppBadge(1))
        await waitFor(() => expect(icon).toBe(1))
        authState.clearSession()
        await waitFor(() => expect(icon).toBe(0))
    })

    it('picks up pushes that arrived while the app was closed or in the background', async () => {
        await storeMissedPush({title: 'closed', body: '', url: '/'})
        renderHook(() => useAppBadge(1))
        await waitFor(() => expect(icon).toBe(1))

        await storeMissedPush({title: 'background', body: '', url: '/'})
        act(() => { document.dispatchEvent(new Event('visibilitychange')) })
        await waitFor(() => expect(icon).toBe(2))
        expect(bell()).toBe(2)
        expect(await pendingUnreadCount()).toBe(2)
    })

    it('corrects the icon when a push is not new to the bell, and never brings it back as unread', async () => {
        const worker = new EventTarget()
        Object.defineProperty(navigator, 'serviceWorker', {value: worker, configurable: true})
        renderHook(() => useAppBadge(1))
        act(() => add('live'))
        await waitFor(() => expect(icon).toBe(1))

        await storeMissedPush({title: 'live', body: 'B', url: '/'})
        icon = 2 // counted by the service worker
        act(() => { worker.dispatchEvent(new MessageEvent('message', {data: {type: 'push-received'}})) })
        await waitFor(() => expect(icon).toBe(1))
        expect(bell()).toBe(1)
        expect(await takeMissedPushes()).toEqual([])
    })

    it('works without the Badging API', async () => {
        delete (navigator as Partial<Navigator>).setAppBadge
        delete (navigator as Partial<Navigator>).clearAppBadge
        renderHook(() => useAppBadge(1))
        act(() => add('one'))
        await waitFor(async () => expect(await pendingUnreadCount()).toBe(1))
    })

    it('stays silent when the device refuses the badge', async () => {
        const error = vi.spyOn(console, 'error')
        setAppBadge.mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
        clearAppBadge.mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
        renderHook(() => useAppBadge(1))
        act(() => add('one'))
        await waitFor(() => expect(setAppBadge).toHaveBeenCalledWith(1))
        await waitFor(async () => expect(await pendingUnreadCount()).toBe(1))
        expect(error).not.toHaveBeenCalled()
    })
})
