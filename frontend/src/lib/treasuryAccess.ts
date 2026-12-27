import {isAdmin, isTreasurer} from '@/store/app.ts'
import type {RegularMember, User} from '@/types.ts'

/** The Kassenwart and the club's admins run the treasury. The backend applies the same rule. */
export function canManageTreasury(user: User | null): boolean {
    return isTreasurer(user) || isAdmin(user)
}

/** Whoever presents the year review: the Kassenwart, or an admin while there is none. It would spoil it for others. */
export function canPrepareYearReview(user: User | null, members: Pick<RegularMember, 'is_treasurer'>[]): boolean {
    return isTreasurer(user) || (isAdmin(user) && !members.some(m => m.is_treasurer))
}
