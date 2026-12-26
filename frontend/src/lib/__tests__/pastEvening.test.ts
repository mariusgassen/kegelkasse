import {describe, expect, it} from 'vitest'
import {lateEntryTime} from '../pastEvening'

const at = (iso: string) => new Date(iso).getTime()

describe('lateEntryTime', () => {
    it('is the last minute of the evening', () => {
        expect(lateEntryTime({date: '2026-03-10T19:00:00Z', ended_at: '2026-03-10T23:10:30Z'}))
            .toBe(at('2026-03-10T23:09:30Z'))
    })

    it.each([
        ['has no end', null],
        ['was entered and ended days later', '2026-03-14T12:00:00Z'],
    ])('is the start of an evening that %s', (_, ended_at) => {
        expect(lateEntryTime({date: '2026-03-10T19:00:00Z', ended_at})).toBe(at('2026-03-10T19:00:00Z'))
    })
})
