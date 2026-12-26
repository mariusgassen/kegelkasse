import {isAdmin, isTreasurer} from '@/store/app.ts'
import type {RegularMember, User} from '@/types.ts'

/** Kassenwart or operator; the club admin stands in while nobody is Kassenwart. The backend applies the same rule. */
export function canManageTreasury(user: User | null, members: Pick<RegularMember, 'is_treasurer'>[]): boolean {
    return isTreasurer(user) || (isAdmin(user) && !members.some(m => m.is_treasurer))
}
