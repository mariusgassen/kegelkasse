import {useQuery} from '@tanstack/react-query'
import {api, HttpError} from '@/api/client'
import {useAppStore} from '@/store/app'
import {isPasskeySupported} from '@/lib/webauthn'

const PASSKEY_POST_LOGIN_KEY = 'kce_passkey_post_login_pending'

export function passkeyPromptDoneKey(userId: number): string {
    return `kce_passkey_prompt_done_${userId}`
}

export function passkeyCardDismissedKey(userId: number): string {
    return `kce_passkey_card_dismissed_${userId}`
}

/** Remember in this tab that the user just signed in with password/invite (not a passkey). */
export function markPasswordLoginForPasskeyPrompt(): void {
    try {
        sessionStorage.setItem(PASSKEY_POST_LOGIN_KEY, 'true')
    } catch {
        // Ignore unavailable sessionStorage (e.g. restricted storage contexts).
    }
}

export function clearPasswordLoginForPasskeyPrompt(): void {
    try {
        sessionStorage.removeItem(PASSKEY_POST_LOGIN_KEY)
    } catch {
        // Ignore unavailable sessionStorage.
    }
}

export function hasPasswordLoginForPasskeyPrompt(): boolean {
    try {
        return sessionStorage.getItem(PASSKEY_POST_LOGIN_KEY) === 'true'
    } catch {
        return false
    }
}

export function isPasskeyPromptDone(userId: number): boolean {
    try {
        return localStorage.getItem(passkeyPromptDoneKey(userId)) === 'true'
    } catch {
        return false
    }
}

export function markPasskeyPromptDone(userId: number): void {
    try {
        localStorage.setItem(passkeyPromptDoneKey(userId), 'true')
    } catch {
        // Ignore unavailable localStorage.
    }
    clearPasswordLoginForPasskeyPrompt()
}

export function isPasskeyCardDismissed(userId: number): boolean {
    try {
        return localStorage.getItem(passkeyCardDismissedKey(userId)) === 'true'
    } catch {
        return false
    }
}

export function markPasskeyCardDismissed(userId: number): void {
    try {
        localStorage.setItem(passkeyCardDismissedKey(userId), 'true')
    } catch {
        // Ignore unavailable localStorage.
    }
}

export function isPasskeyReauthRequired(err: unknown): boolean {
    return err instanceof HttpError && err.status === 403 && err.message === 'reauth_required'
}

export function isPasskeyWrongPassword(err: unknown): boolean {
    return err instanceof HttpError && err.status === 403 && err.message === 'invalid_password'
}

export interface PasskeyPromptBlockState {
    notifPromptPhase: 'pending' | 'open' | 'done'
    profileOpen: boolean
    notifOpen: boolean
    searchOpen: boolean
    bowlingOpen: boolean
    page: string
}

/** Prevents the post-login passkey sheet from stacking on top of other prompts, overlays, or profile settings. */
export function isPasskeyPromptBlocked(state: PasskeyPromptBlockState): boolean {
    return state.notifPromptPhase !== 'done'
        || state.profileOpen
        || state.notifOpen
        || state.searchOpen
        || state.bowlingOpen
        || state.page === 'profile'
}

/** Shared per-user passkeys query; keyed by `userId` and refetched on mount so user switches never read stale data. */
export function usePasskeysQuery(enabled = true) {
    const supported = isPasskeySupported()
    const userId = useAppStore(s => s.user?.id ?? null)
    return useQuery({
        queryKey: ['passkeys', userId],
        queryFn: () => api.listPasskeys(),
        enabled: enabled && supported,
        staleTime: 30_000,
        refetchOnMount: 'always',
    })
}
