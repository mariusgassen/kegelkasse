import {useEffect, useRef} from 'react'
import {authState} from '@/api/client'
import {syncAppBadge} from '@/lib/appBadge'
import {takeMissedPushes} from '@/lib/pushInbox'
import {isAlreadySeenRelease} from '@/lib/releaseNotifications'
import {unreadCount, useNotificationStore} from '@/store/notifications'

/**
 * Keeps the number on the app icon equal to the bell, picks up pushes that arrived while the app
 * was closed or in the background, and drops everything once nobody is signed in.
 */
export function useAppBadge(userId: number | undefined): void {
    const {notifications, addNotification, clearAll} = useNotificationStore()
    const unread = userId == null ? 0 : unreadCount(notifications)
    const unreadRef = useRef(unread)

    useEffect(() => {
        unreadRef.current = unread
        void syncAppBadge(unread)
    }, [unread])

    // The next account on a shared device must not inherit this one's notifications.
    useEffect(() => {
        if (userId != null || authState.isLoggedIn()) return
        clearAll()
        void takeMissedPushes()
    }, [userId, clearAll])

    useEffect(() => {
        if (userId == null) return
        let active = true
        async function pickUp() {
            const pushes = await takeMissedPushes()
            if (!active) return
            for (const {receivedAt, ...push} of pushes) {
                const item = {...push, url: push.url ?? '/'}
                if (!isAlreadySeenRelease(item)) addNotification({...item, serverCreatedAt: receivedAt})
            }
            // The worker counted these pushes; if none was new to the bell, no render corrects the icon.
            await syncAppBadge(unreadRef.current)
        }
        const onVisible = () => { if (document.visibilityState === 'visible') void pickUp() }
        // Live pushes are stored too: empty the store, or they would come back as unread later.
        const onMessage = (event: MessageEvent) => { if (event.data?.type === 'push-received') void pickUp() }

        void pickUp()
        document.addEventListener('visibilitychange', onVisible)
        navigator.serviceWorker?.addEventListener('message', onMessage)
        return () => {
            active = false
            document.removeEventListener('visibilitychange', onVisible)
            navigator.serviceWorker?.removeEventListener('message', onMessage)
        }
    }, [userId, addNotification])
}
