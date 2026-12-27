import type {PastPinHolder} from '@/types.ts'
import type {useT} from '@/i18n'
import {formatMemberships} from '@/lib/membership.ts'

/** When somebody had a pin, as far as it is known. */
export function heldPeriod(h: Pick<PastPinHolder, 'from' | 'to'>, t: ReturnType<typeof useT>): string {
    return formatMemberships([h], t('pin.holderSince'), t('pin.until'))
}

/** "Tina (09.01.2025 – 10.01.2026)", without what is not known. */
export function pastHolderLabel(h: Pick<PastPinHolder, 'name' | 'from' | 'to'>, t: ReturnType<typeof useT>): string {
    const period = heldPeriod(h, t)
    return period ? `${h.name} (${period})` : h.name
}

/** Whether the entries can be saved, by the server's rules. */
export function pastHoldersValid(holders: PastPinHolder[], today: string): boolean {
    return holders.every(({regular_member_id, name, from, to}) =>
        (regular_member_id !== null || !!name.trim()) && (!from || from <= today) && (!to || to <= today) && (!from || !to || from <= to))
}
