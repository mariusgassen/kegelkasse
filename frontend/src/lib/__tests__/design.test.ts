import {describe, expect, it} from 'vitest'
import {applyUiDesign, getUiDesign} from '../design'

describe('getUiDesign', () => {
    it.each([null, undefined, {}, {ui_design: 'new' as const}])('is new by default for %o', user => {
        expect(getUiDesign(user)).toBe('new')
    })

    it('uses the classic legacy view only when explicitly chosen', () => {
        expect(getUiDesign({ui_design: 'classic'})).toBe('classic')
    })
})

describe('applyUiDesign', () => {
    it('marks the element the new styles are scoped to', () => {
        const el = document.createElement('div')
        applyUiDesign('new', el)
        expect(el.dataset.design).toBe('new')
        applyUiDesign('classic', el)
        expect(el.dataset.design).toBe('classic')
    })
})
