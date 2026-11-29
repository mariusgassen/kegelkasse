import {describe, expect, it} from 'vitest'
import {groupByMonth, monthKey} from '../monthGroups'

describe('groupByMonth', () => {
    it('makes one group per month and keeps the order', () => {
        const groups = groupByMonth(
            ['2026-03-20', '2026-03-02', '2026-02-11', '2025-02-01'].map(date => ({date})), e => e.date)
        expect(groups.map(g => [g.key, g.items.length])).toEqual([['2026-2', 2], ['2026-1', 1], ['2025-1', 1]])
        expect(groups[0].items.map(e => e.date)).toEqual(['2026-03-20', '2026-03-02'])
        expect(groups[0].key).toBe(monthKey(groups[0].date))
    })

    it('has no groups for an empty list', () => {
        expect(groupByMonth([], () => null)).toEqual([])
    })
})
