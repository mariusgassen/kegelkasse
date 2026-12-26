import {describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen} from '@testing-library/react'
import {SeriesFields, SeriesRule} from '../SeriesFields'

const START = '2027-01-08' // second Friday

describe('SeriesFields', () => {
    it('names the rules after the first date and reports changes', () => {
        const onChange = vi.fn()
        render(<SeriesFields start={START} value={{repeat: 'month_nth', until: ''}} onChange={onChange}/>)
        expect(screen.getByLabelText('Wiederholung')).toHaveDisplayValue('Jeden 2. Freitag im Monat')
        fireEvent.change(screen.getByLabelText('Wiederholung'), {target: {value: 'week2'}})
        expect(onChange).toHaveBeenLastCalledWith({repeat: 'week2', until: ''})
        fireEvent.change(screen.getByLabelText('Bis (optional)'), {target: {value: '2027-06-30'}})
        expect(onChange).toHaveBeenLastCalledWith({repeat: 'month_nth', until: '2027-06-30'})
    })
})

describe('SeriesRule', () => {
    it('describes the series of a date', () => {
        render(<SeriesRule series={{id: 1, repeat: 'month_last', start_date: '2027-01-29', until: null,
            time: '20:00', venue: null, note: null, guest_requests_enabled: true}}/>)
        expect(screen.getByText('Jeden letzten Freitag im Monat')).toBeInTheDocument()
    })
})
