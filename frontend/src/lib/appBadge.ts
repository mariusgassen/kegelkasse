import {pendingUnreadCount, storeUnreadCount} from './pushInbox'

/**
 * Put the number on the app icon, or remove it for 0. Works in the page and in the service worker.
 * Browsers without the Badging API, or a refusal (iOS without notification permission), change nothing.
 */
async function showBadge(count: number): Promise<void> {
    try {
        if (count > 0) await navigator.setAppBadge?.(count)
        else await navigator.clearAppBadge?.()
    } catch { /* not allowed on this device */ }
}

/** Page: show the bell's unread count on the icon and remember it for the service worker. */
export async function syncAppBadge(unread: number): Promise<void> {
    await Promise.all([showBadge(unread), storeUnreadCount(unread)])
}

/** Service worker: refresh the icon after a push was stored. */
export async function updateBadgeAfterPush(): Promise<void> {
    const count = await pendingUnreadCount()
    if (count !== null) await showBadge(count)
}
