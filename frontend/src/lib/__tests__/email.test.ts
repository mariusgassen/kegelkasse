import {describe, expect, it} from 'vitest'
import {isPlaceholderEmail, realEmail} from '../email'

describe('email helpers', () => {
    it('recognises generated placeholder addresses, case-insensitively', () => {
        expect(isPlaceholderEmail('member_ab12@kegelkasse.internal')).toBe(true)
        expect(isPlaceholderEmail('Member_AB12@Kegelkasse.Internal')).toBe(true)
        expect(isPlaceholderEmail('anna@example.com')).toBe(false)
        expect(isPlaceholderEmail(null)).toBe(false)
    })

    it('returns only real addresses', () => {
        expect(realEmail('anna@example.com')).toBe('anna@example.com')
        expect(realEmail('member_ab12@kegelkasse.internal')).toBe('')
        expect(realEmail(undefined)).toBe('')
    })
})
