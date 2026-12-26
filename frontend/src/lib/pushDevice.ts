/**
 * The push subscription belongs to the browser, not to an account. Remember which member it was
 * set up for, so the next account on a shared device does not take over their notifications.
 */
const OWNER_KEY = 'kegelkasse-push-owner'

/** This browser's push subscription, or null (also when push is unsupported or fails). */
export async function currentPushSubscription(): Promise<PushSubscription | null> {
    try {
        const reg = await navigator.serviceWorker?.getRegistration()
        return await reg?.pushManager?.getSubscription() ?? null
    } catch {
        return null
    }
}

export function pushOwner(): number | null {
    try {
        return Number(localStorage.getItem(OWNER_KEY)) || null
    } catch {
        return null
    }
}

export function rememberPushOwner(userId: number): void {
    try { localStorage.setItem(OWNER_KEY, String(userId)) } catch { /* storage unavailable */ }
}
