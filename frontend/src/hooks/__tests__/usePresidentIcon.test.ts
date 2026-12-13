import {describe, expect, it} from 'vitest'
import {DEFAULT_PRESIDENT_ICON, presidentIcon} from '../usePresidentIcon'
import type {ClubPin} from '@/types'

const pin = (over: Partial<ClubPin>): ClubPin => ({
    id: 1, name: 'Pin', icon: '📌', holder_regular_member_id: null, holder_name: null, assigned_at: null, ...over,
} as ClubPin)

describe('presidentIcon', () => {
    it('uses the icon of the president pin', () => {
        expect(presidentIcon([pin({id: 1, icon: '📌'}), pin({id: 2, icon: '🎩', is_president_pin: true})])).toBe('🎩')
    })

    it('falls back to the default without a president pin', () => {
        expect(presidentIcon([pin({icon: '📌'})])).toBe(DEFAULT_PRESIDENT_ICON)
        expect(presidentIcon([])).toBe(DEFAULT_PRESIDENT_ICON)
    })
})
