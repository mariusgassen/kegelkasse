import {describe, expect, it} from 'vitest'
import {pastHolderLabel, pastHoldersValid} from '../pins'

const t = ((key: string) => key) as Parameters<typeof pastHolderLabel>[1]
const holder = (over = {}) => ({regular_member_id: null, name: 'Heinz', from: null, to: null, ...over})

describe('pastHolderLabel', () => {
    it('says only what is known', () => {
        expect(pastHolderLabel(holder(), t)).toBe('Heinz')
        expect(pastHolderLabel(holder({to: '2020-01-03'}), t)).toBe('Heinz (pin.until 03.01.2020)')
    })
})

describe('pastHoldersValid', () => {
    it('needs a name and dates in order, none in the future', () => {
        const ok = (over = {}) => pastHoldersValid([holder(over)], '2026-12-27')
        expect(ok()).toBe(true)
        expect(ok({name: ' '})).toBe(false)
        expect(ok({name: '', regular_member_id: 3})).toBe(true)
        expect(ok({from: '2026-02-01', to: '2026-01-01'})).toBe(false)
        expect(ok({to: '2027-01-01'})).toBe(false)
    })
})
