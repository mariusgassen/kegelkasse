import {api, authState} from '@/api/client'
import {compareVersions} from '@/lib/changelog'
import {extractReleaseVersion, isUpdateNotification, useNotificationStore} from '@/store/notifications'
import {useWhatsNewStore} from '@/store/whatsNew'
import type {NotificationItem} from '@/types'

/** True for a release announcement whose version the member has already opened the notes for. */
export function isAlreadySeenRelease(item: Pick<NotificationItem, 'title' | 'url' | 'tag' | 'category'>): boolean {
    if (!isUpdateNotification(item)) return false
    const lastSeen = useWhatsNewStore.getState().lastSeen
    const version = extractReleaseVersion(item.title)
    return Boolean(lastSeen && version && compareVersions(version, lastSeen) <= 0)
}

/**
 * Mark release/update notifications as read locally and on the server when the
 * member views or dismisses the release notes / update activity in the island.
 */
export async function markUpdateNotificationsRead(options?: {noQueue?: boolean}): Promise<void> {
    useNotificationStore.getState().markUpdateNotificationsRead()
    if (authState.isLoggedIn()) {
        if (options?.noQueue && typeof navigator !== 'undefined' && navigator.onLine === false) return
        try {
            await (options?.noQueue
                ? api.markNotificationsRead({category: 'app_updates'}, {noQueue: true})
                : api.markNotificationsRead({category: 'app_updates'}))
        } catch {
            // Best effort — never block the caller or trigger an app-update reload race
        }
    }
}
