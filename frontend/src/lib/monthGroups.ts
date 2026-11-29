/** The key a month goes by (local time), as used by the treasury's month figures. */
export const monthKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}`

export interface MonthGroup<T> {
    key: string
    /** The date of the group's first entry, for the heading. */
    date: Date
    items: T[]
}

/** Splits a list that is already sorted by date into one group per month, keeping its order. */
export function groupByMonth<T>(items: T[], dateOf: (item: T) => string | null): MonthGroup<T>[] {
    const groups: MonthGroup<T>[] = []
    for (const item of items) {
        const date = new Date(dateOf(item) ?? '')
        const key = monthKey(date)
        const last = groups[groups.length - 1]
        if (last?.key === key) last.items.push(item)
        else groups.push({key, date, items: [item]})
    }
    return groups
}
