import {api} from '@/api/client'
import {currentPushSubscription, pushOwner, rememberPushOwner} from '@/lib/pushDevice'
import {useAppStore} from '@/store/app'

/** True when this browser can do Web Push at all (iOS only inside an installed PWA). */
export function pushSupported(): boolean {
    return typeof window !== 'undefined' && 'PushManager' in window && 'serviceWorker' in navigator
        && 'Notification' in window
}

/**
 * Ask for notification permission, subscribe this device and register it with the server.
 * Returns 'granted' on success, 'denied' when the user (or browser) refused.
 * Must be called from a user gesture (iOS refuses the permission prompt otherwise).
 */
export async function subscribeThisDevice(): Promise<'granted' | 'denied'> {
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return 'denied'
    const reg = await navigator.serviceWorker.ready
    const {public_key} = await api.getVapidPublicKey()
    const padding = '='.repeat((4 - public_key.length % 4) % 4)
    const base64 = (public_key + padding).replace(/-/g, '+').replace(/_/g, '/')
    const raw = atob(base64)
    const key = Uint8Array.from([...raw].map(c => c.charCodeAt(0)))
    const sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key})
    await registerSubscription(sub)
    const userId = useAppStore.getState().user?.id
    if (userId != null) rememberPushOwner(userId)
    return 'granted'
}

async function registerSubscription(sub: PushSubscription): Promise<void> {
    const subJson = sub.toJSON()
    await api.subscribeToPush({
        endpoint: subJson.endpoint!,
        p256dh: subJson.keys!.p256dh,
        auth: subJson.keys!.auth,
    })
}

/**
 * Line this device's push subscription up with the signed-in member. Their own one is registered
 * again, since signing out removes it from the server. One set up by another member is ended, so
 * that member's notifications stop arriving here. Without a known owner (set up before owners were
 * remembered) it goes to the signed-in member, whose profile already shows push as switched on.
 */
export async function syncPushOwner(userId: number): Promise<void> {
    try {
        const sub = await currentPushSubscription()
        if (!sub) return
        const owner = pushOwner()
        if (owner !== null && owner !== userId) {
            await sub.unsubscribe()
            return
        }
        await registerSubscription(sub)
        rememberPushOwner(userId)
    } catch { /* offline: the next app start tries again */ }
}
