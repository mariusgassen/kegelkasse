import {useT} from '@/i18n'
import type {ScheduledEvening} from '@/types.ts'

/** How many come to a date: everyone together, members and guests apart, and who declined. */
export function AttendanceCounts({se, className = ''}: { se: ScheduledEvening; className?: string }) {
    const t = useT()
    const guests = se.guests.length
    const count = (key: Parameters<typeof t>[0], n: number) => t(key).replace('{n}', String(n))
    // `attending_count` holds members only: who has not declined counts as coming
    return (
        <p className={`flex flex-wrap gap-x-3 text-sm ${className}`}>
            <span className="font-bold text-ink">{count('schedule.totalCount', se.attending_count + guests)}</span>
            <span className="text-positive-fg">{count('schedule.attendingCount', se.attending_count)}</span>
            <span className="text-muted">{count(guests === 1 ? 'schedule.guestCountOne' : 'schedule.guestCount', guests)}</span>
            <span className={se.absent_count > 0 ? 'text-danger-fg' : 'text-muted'}>
                {count('schedule.absentCount', se.absent_count)}
            </span>
        </p>
    )
}
