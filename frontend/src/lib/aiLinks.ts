import {router} from '@/router'
import type {AiLink} from '@/types.ts'
import {openExternal} from '@/lib/externalLink'
import {detectStandalone} from '@/hooks/usePwaInstall'

/** Window event that opens the profile: a sheet in the classic look, a page in the new one. */
export const OPEN_PROFILE_EVENT = 'kegelkasse:open-profile'

export type OpenProfileDetail = { tab?: 'season' | 'settings' | 'notifications' }

/**
 * Follow a link from an AI search answer: in-app targets navigate the router, the profile
 * opens the profile, docs open the documentation in a new tab (served by the backend
 * at /docs, outside the SPA). Returns true when the app navigated, so callers can close
 * the sheet they live in.
 */
export function followAiLink(link: AiLink): boolean {
    if (link.kind === 'docs') {
        openExternal(link.url, detectStandalone())
        return false
    }
    if (link.kind === 'profile') {
        window.dispatchEvent(new CustomEvent<OpenProfileDetail>(OPEN_PROFILE_EVENT, {detail: {tab: link.tab}}))
        return true
    }
    router.navigate({to: link.to, search: link.search} as never).catch(() => {})
    return true
}
