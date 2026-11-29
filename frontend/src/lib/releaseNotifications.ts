import {api, authState} from '@/api/client'
import {useNotificationStore} from '@/store/notifications'

/**
 * Mark release/update notifications as read locally and on the server when the
 * member views or dismisses the release notes / update activity in the island.
 */
export async function markUpdateNotificationsRead(): Promise<void> {
    useNotificationStore.getState().markUpdateNotificationsRead()
    if (authState.isLoggedIn() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        try {
            await api.markNotificationsRead({category: 'app_updates'})
        } catch {
            // Best effort — never block the caller or trigger an app-update reload race
        }
    }
}
