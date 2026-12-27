import {describe, it, expect} from 'vitest'
import {treasurySummary} from '@/lib/treasurySummary.ts'
import {
    debtTiles, eveningBars, flowTarget, formatTimeAxisTick, nearestTimeIndex,
    paidOpenSplit, resolveTimeClickIndex, sankeyGraph, timeAxisTicks, zeroSplitOffset,
} from '@/lib/treasuryCharts.ts'

const bal = (id: number, penalty: number, paid: number, name = `M${id}`) => ({
    regular_member_id: id, name, nickname: null, penalty_total: penalty, payments_total: paid, balance: paid - penalty,
})

describe('debtTiles', () => {
    it('keeps only debtors, largest first, and flags the own account', () => {
        const tiles = debtTiles([bal(1, 10, 10), bal(2, 40, 0), bal(3, 20, 0)], 3)
        expect(tiles.map(t => t.id)).toEqual([2, 3])
        expect(tiles[1].isMe).toBe(true)
        expect(tiles[0].isMe).toBe(false)
    })
    it('prefers the nickname', () => {
        const tiles = debtTiles([{...bal(1, 5, 0), nickname: 'Pudel'}])
        expect(tiles[0].name).toBe('Pudel')
    })
})

describe('eveningBars', () => {
    it('sorts chronologically and rounds', () => {
        const bars = eveningBars([
            {id: 2, date: '2026-03-10T20:00:00', penalty_total: 12.345},
            {id: 1, date: '2026-02-03T20:00:00', penalty_total: 5},
        ])
        expect(bars.map(b => b.id)).toEqual([1, 2])
        expect(bars[1].penalty_total).toBe(12.35)
        expect(bars[0].label).toBe('03.02.')
    })
})

describe('sankeyGraph', () => {
    it('routes paid in and open debt to expenses and cash', () => {
        const s = treasurySummary([bal(1, 100, 60)], [], [{amount: 20}])
        const g = sankeyGraph(s)
        const keyOf = (i: number) => g.nodes[i].key
        const flow = g.links.map(l => `${keyOf(l.source)}>${keyOf(l.target)}:${l.value}`).sort()
        expect(flow).toEqual(['outstanding>cash:40', 'paidIn>cash:40', 'paidIn>expenses:20'])
    })
    it('lets other income cover expenses beyond paid in', () => {
        const s = treasurySummary([bal(1, 5, 5)], [], [{amount: 8}, {amount: -10}])
        const g = sankeyGraph(s)
        const keyOf = (i: number) => g.nodes[i].key
        const flow = g.links.map(l => `${keyOf(l.source)}>${keyOf(l.target)}`)
        expect(flow).toContain('otherIncome>expenses')
    })
    it('is empty without money', () => {
        expect(sankeyGraph(treasurySummary([], [], [])).links).toEqual([])
    })
    it('routes prepaid member credit out of paidIn separately from expenses and cash', () => {
        const s = treasurySummary([bal(1, 40, 100)], [], [{amount: 10}])
        const g = sankeyGraph(s)
        const keyOf = (i: number) => g.nodes[i].key
        const flow = g.links.map(l => `${keyOf(l.source)}>${keyOf(l.target)}:${l.value}`).sort()
        expect(flow).toEqual(['paidIn>cash:30', 'paidIn>credit:60', 'paidIn>expenses:10'])
    })
})

describe('paidOpenSplit', () => {
    it('counts only penalty-covered payments as paid', () => {
        expect(paidOpenSplit([bal(1, 100, 60), bal(2, 50, 80), bal(3, 0, 20)])).toEqual({paid: 110, open: 40})
    })
})

describe('flowTarget', () => {
    it('maps flows to the matching Kasse tab', () => {
        expect(flowTarget('paidIn')).toEqual({tab: 'bookings'})
        expect(flowTarget('expenses')).toEqual({tab: 'bookings'})
        expect(flowTarget('credit')).toEqual({tab: 'accounts'})
        expect(flowTarget('outstanding')).toEqual({tab: 'accounts'})
        expect(flowTarget('cash')).toBeNull()
    })})

describe('zeroSplitOffset', () => {
    it('returns solid positive/danger tokens when values stay on one side of zero', () => {
        expect(zeroSplitOffset([0, 10, 25])).toEqual({mixed: false, offset: 0, solidColor: 'var(--positive-fg)'})
        expect(zeroSplitOffset([0, -10, -25])).toEqual({mixed: false, offset: 0, solidColor: 'var(--danger-fg)'})
        expect(zeroSplitOffset([])).toEqual({mixed: false, offset: 0, solidColor: 'var(--positive-fg)'})
    })
    it('returns the exact zero-crossing gradient offset when values span positive and negative', () => {
        const res = zeroSplitOffset([-20, 60])
        expect(res.mixed).toBe(true)
        expect(res.offset).toBeCloseTo(0.75, 4)
    })
})

describe('timeAxisTicks / formatTimeAxisTick', () => {
    it('picks at most max evenly spaced ticks and deduplicates identical formatted dates', () => {
        const jan1 = new Date(2026, 0, 1, 10).getTime()
        const jan1Eve = new Date(2026, 0, 1, 22).getTime()
        const feb1 = new Date(2026, 1, 1, 10).getTime()
        const mar1 = new Date(2026, 2, 1, 10).getTime()

        expect(timeAxisTicks([jan1, jan1Eve], 3)).toEqual([jan1])
        expect(timeAxisTicks([jan1, feb1, mar1], 3)).toHaveLength(3)
        expect(timeAxisTicks(Array.from({length: 20}, (_, i) => jan1 + i * 86_400_000), 3)).toHaveLength(3)
    })
    it('includes year only when range crosses calendar years', () => {
        const d1 = new Date(2026, 0, 5).getTime()
        const d2 = new Date(2026, 2, 5).getTime()
        const d3 = new Date(2027, 0, 5).getTime()
        expect(formatTimeAxisTick(d1, d1, d2)).toBe('05.01.')
        expect(formatTimeAxisTick(d1, d1, d3)).toBe('05.01.26')
    })
})

describe('nearestTimeIndex / resolveTimeClickIndex', () => {
    it('picks nearest timestamp and prefers real entry over duplicate baseline ts', () => {
        expect(nearestTimeIndex([100, 100, 200, 300], 0)).toBe(1)
        expect(nearestTimeIndex([100, 100, 200, 300], 0.52)).toBe(2)
        expect(nearestTimeIndex([100, 100, 200, 300], 1)).toBe(3)
        expect(nearestTimeIndex([], 0.5)).toBe(-1)
    })
    it('resolves via activeTooltipIndex first, then activeLabel, then pointer coordinate', () => {
        const ts = [100, 200, 300]
        expect(resolveTimeClickIndex(ts, {activeTooltipIndex: '1'}, null, {left: 16, right: 16})).toBe(1)
        expect(resolveTimeClickIndex(ts, {activeTooltipIndex: null, activeLabel: 300}, null, {left: 16, right: 16})).toBe(2)
        const fakeEvt = {
            clientX: 166,
            currentTarget: {getBoundingClientRect: () => ({left: 0, width: 332})},
        }
        expect(resolveTimeClickIndex(ts, {activeTooltipIndex: null}, fakeEvt, {left: 16, right: 16})).toBe(1)
    })
})


