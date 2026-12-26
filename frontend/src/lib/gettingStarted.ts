import type {User} from '@/types'

/** How long after an account was created the start page offers the getting-started list. */
export const NEWCOMER_DAYS = 30

export type GettingStartedStepId = 'install' | 'push' | 'passkey' | 'photo' | 'rsvp'

export interface GettingStartedStep {
    id: GettingStartedStepId
    done: boolean
}

/** What is known about the member and this device. `null`: does not apply here. */
export type GettingStartedFacts = Record<GettingStartedStepId, boolean | null>

const ORDER: GettingStartedStepId[] = ['rsvp', 'install', 'push', 'passkey', 'photo']

export function gettingStartedSteps(facts: GettingStartedFacts): GettingStartedStep[] {
    return ORDER.flatMap(id => {
        const done = facts[id]
        return done === null ? [] : [{id, done}]
    })
}

export function isNewcomer(user: Pick<User, 'created_at'> | null, now = Date.now()): boolean {
    const created = user?.created_at ? Date.parse(user.created_at) : NaN
    return now - created < NEWCOMER_DAYS * 86_400_000
}

const dismissedKey = (userId: number) => `kce_getting_started_dismissed_${userId}`

export function isGettingStartedDismissed(userId: number): boolean {
    try {
        return localStorage.getItem(dismissedKey(userId)) === 'true'
    } catch {
        return false
    }
}

export function dismissGettingStarted(userId: number): void {
    try {
        localStorage.setItem(dismissedKey(userId), 'true')
    } catch {
        // Ignore unavailable localStorage.
    }
}
