import {describe, expect, it} from 'vitest'
import {AA_TEXT, contrastRatio} from '../contrast'
import {MATERIAL, wrappedPaint} from '../wrappedPaint'

describe('wrappedPaint', () => {
    it.each([
        [undefined, undefined], ['#e8a020', '#6b7c5a'], ['#ffffff', '#ffffff'], ['#000000', '#000000'],
        ['#1d3f8f', '#ffe600'], ['#c8102e', '#f5f5f5'], ['#808080', '#808080'],
    ])('stays readable with %s and %s', (primary_color, secondary_color) => {
        const paint = wrappedPaint({primary_color, secondary_color})
        // Mid greys reach 4.5 with neither dark nor light text; large text needs 3
        expect(contrastRatio(paint.tones.accent.ink, paint.accent)).toBeGreaterThanOrEqual(3)
        expect(contrastRatio(paint.tones.cloth.ink, paint.cloth)).toBeGreaterThanOrEqual(AA_TEXT)
        expect(contrastRatio(paint.chalk, MATERIAL.slate)).toBeGreaterThanOrEqual(AA_TEXT)
        expect(contrastRatio(paint.onAccent, paint.accentHi)).toBeGreaterThanOrEqual(contrastRatio(paint.onAccent, paint.accent) - .01)
    })
})
