import {describe, expect, it, vi} from 'vitest'
import {render, screen} from '@testing-library/react'
import {AttendanceCounts} from '../AttendanceCounts'

const TEXTS: Record<string, string> = {
    'schedule.totalCount': '{n} insgesamt', 'schedule.attendingCount': '{n} dabei',
    'schedule.guestCountOne': '{n} Gast', 'schedule.guestCount': '{n} Gäste', 'schedule.absentCount': '{n} abgesagt',
}
vi.mock('@/i18n', () => ({useT: () => (key: string) => TEXTS[key] ?? key}))

const date = (guests: number) => ({
    attending_count: 7, absent_count: 2,
    guests: Array.from({length: guests}, (_, id) => ({id, name: `G${id}`, regular_member_id: null})),
}) as any

describe('AttendanceCounts', () => {
    it('adds the guests to the members who come', () => {
        render(<AttendanceCounts se={date(3)}/>)
        expect(screen.getByText('10 insgesamt')).toBeInTheDocument()
        expect(screen.getByText('7 dabei')).toBeInTheDocument()
        expect(screen.getByText('3 Gäste')).toBeInTheDocument()
        expect(screen.getByText('2 abgesagt')).toBeInTheDocument()
    })

    it('names a single guest in the singular', () => {
        render(<AttendanceCounts se={date(1)}/>)
        expect(screen.getByText('1 Gast')).toBeInTheDocument()
        expect(screen.getByText('8 insgesamt')).toBeInTheDocument()
    })

    it('says so when no guest comes', () => {
        render(<AttendanceCounts se={date(0)}/>)
        expect(screen.getByText('0 Gäste')).toBeInTheDocument()
        expect(screen.getByText('7 insgesamt')).toBeInTheDocument()
    })
})
