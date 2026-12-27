import {describe, it, expect} from 'vitest'
import {fill, maxAbs, runningBalance} from '@/lib/treasuryBars.ts'

describe('scales', () => {
    it('maxAbs ignores sign', () => {
        expect(maxAbs([3, -7, 5])).toBe(7)
        expect(maxAbs([])).toBe(0)
    })
})

describe('fill', () => {
    it('replaces every placeholder occurrence', () => {
        expect(fill('{a} und {b}, {a}', {a: 1, b: 'x'})).toBe('1 und x, 1')
    })
})

describe('runningBalance', () => {
    it('accumulates deltas oldest first, starting from zero', () => {
        expect(runningBalance([{ts: 3, delta: -5}, {ts: 1, delta: 10}])).toEqual([
            {ts: 1, balance: 0}, {ts: 1, balance: 10}, {ts: 3, balance: 5},
        ])
    })
    it('is empty without events', () => {
        expect(runningBalance([])).toEqual([])
    })
})
