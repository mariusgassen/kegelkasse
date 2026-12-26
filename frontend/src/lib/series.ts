/**
 * Repeat rules of a recurring evening. The backend (services/evening_series.py) creates the dates;
 * here is only what the form needs to offer the rules that fit the first date.
 */

export type SeriesRepeat = 'week1' | 'week2' | 'week4' | 'month_nth' | 'month_last'

// UTC, so daylight-saving changes cannot shift a day
const parse = (day: string) => new Date(`${day}T00:00:00Z`)

/** Which weekday of the month the day is: 1 = first, 2 = second, … 5. */
export function nthWeekday(day: string): number {
    return Math.ceil(parse(day).getUTCDate() / 7)
}

function isLastWeekday(day: string): boolean {
    const d = parse(day)
    const nextWeek = new Date(d)
    nextWeek.setUTCDate(d.getUTCDate() + 7)
    return nextWeek.getUTCMonth() !== d.getUTCMonth()
}

/** Rules that fit the first date. A 5th weekday does not exist in every month, so it only offers "last". */
export function repeatOptions(start: string): SeriesRepeat[] {
    const options: SeriesRepeat[] = ['week1', 'week2', 'week4']
    if (nthWeekday(start) <= 4) options.push('month_nth')
    if (isLastWeekday(start)) options.push('month_last')
    return options
}

/** The chosen rule, or the matching monthly one when a new first date no longer allows it. */
export function effectiveRepeat(start: string, repeat: SeriesRepeat): SeriesRepeat {
    const options = repeatOptions(start)
    return options.includes(repeat) ? repeat : options[options.length - 1]
}
