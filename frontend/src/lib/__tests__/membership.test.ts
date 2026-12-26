import {describe, expect, it} from 'vitest'
import {formatMemberships, membershipsValid} from '../membership'

const spell = (from: string | null, to: string | null) => ({from, to})
const TODAY = '2026-12-26'

describe('membershipsValid', () => {
    it.each([
        [[spell(null, null)], true, true],
        [[spell(null, '2024-01-01'), spell('2025-01-01', null)], true, true],
        [[spell(null, '2024-01-01'), spell(null, null)], true, false],
        [[spell(null, null), spell('2025-01-01', null)], true, false],
        [[spell('2024-01-01', '2025-01-01')], true, false],
        [[], true, false],
        [[], false, true],
        [[spell(null, '2025-01-01')], false, true],
        [[spell('2025-01-01', null)], false, false],
        [[spell('2025-01-01', '2024-01-01')], false, false],
        [[spell(null, '2027-01-01')], false, false],
        [[spell(null, '2025-01-01'), spell('2024-06-01', '2025-06-01')], false, false],
    ])('%j, member today: %s → %s', (spells, current, valid) => {
        expect(membershipsValid(spells, current, TODAY)).toBe(valid)
    })
})

describe('formatMemberships', () => {
    it('writes one part per spell and nothing without dates', () => {
        const spells = [spell(null, '2023-01-01'), spell('2024-01-01', '2024-06-01'), spell('2025-01-01', null)]
        expect(formatMemberships(spells, 'seit', 'bis')).toBe('bis 01.01.2023, 01.01.2024 – 01.06.2024, seit 01.01.2025')
        expect(formatMemberships([spell(null, null)], 'seit', 'bis')).toBe('')
    })
})
