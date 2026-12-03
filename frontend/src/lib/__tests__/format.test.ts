import {describe, expect, it} from 'vitest'
import {euro} from '../format'

const plain = (s: string) => s.replace(/\s/g, ' ')

describe('euro', () => {
    it('writes a negative amount with a real minus sign', () => {
        expect(plain(euro(-7.5))).toBe('\u22127,50 €')
    })
    it('writes positive amounts and missing ones', () => {
        expect(plain(euro(1234.5))).toBe('1.234,50 €')
        expect(plain(euro(null))).toBe('0,00 €')
    })
})
