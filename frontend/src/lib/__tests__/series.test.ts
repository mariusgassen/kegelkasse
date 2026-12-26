import {describe, it, expect} from 'vitest'
import {effectiveRepeat, nthWeekday, repeatOptions} from '../series'

describe('repeatOptions', () => {
    it('offers the nth weekday for the 2nd Friday', () => {
        expect(nthWeekday('2027-01-08')).toBe(2)
        expect(repeatOptions('2027-01-08')).toEqual(['week1', 'week2', 'week4', 'month_nth'])
    })
    it('offers nth and last when the 4th weekday is also the last', () => {
        expect(repeatOptions('2027-02-26')).toEqual(['week1', 'week2', 'week4', 'month_nth', 'month_last'])
    })
    it('offers only the last weekday for a 5th one, also across the year boundary', () => {
        expect(repeatOptions('2027-01-29')).not.toContain('month_nth')
        expect(repeatOptions('2026-12-31')).toEqual(['week1', 'week2', 'week4', 'month_last'])
    })
})

describe('effectiveRepeat', () => {
    it('keeps a fitting rule and otherwise falls back to the monthly one', () => {
        expect(effectiveRepeat('2027-01-29', 'week2')).toBe('week2')
        expect(effectiveRepeat('2027-01-29', 'month_nth')).toBe('month_last')
        expect(effectiveRepeat('2027-01-08', 'month_last')).toBe('month_nth')
    })
})
