import type {Membership} from '@/types.ts'

const day = (iso: string) => iso.split('-').reverse().join('.')

/** "seit 01.04.2024", "bis 30.09.2025" or "01.04.2024 – 30.09.2025", spell by spell. Empty if there is no date. */
export function formatMemberships(spells: Membership[] | undefined, since: string, until: string): string {
    return (spells ?? []).map(({from, to}) =>
        from && to ? `${day(from)} – ${day(to)}` : from ? `${since} ${day(from)}` : to ? `${until} ${day(to)}` : '',
    ).filter(Boolean).join(', ')
}

/**
 * Whether the spells fit together, by the server's rules. Only the first one may start open (a member since before
 * the app) and, for a `current` member, only the last one ends open.
 */
export function membershipsValid(spells: Membership[], current: boolean, today: string): boolean {
    if (current && spells.length === 0) return false
    return spells.every(({from, to}, i) => {
        const before = spells[i - 1]?.to
        if (i > 0 && (!from || !before || from < before)) return false
        if (current && i === spells.length - 1) return !to
        return !!to && to <= today && (!from || from < to)
    })
}
