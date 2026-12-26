import {beforeEach, describe, expect, it} from 'vitest'
import {
    dismissGettingStarted, gettingStartedSteps, isGettingStartedDismissed, isNewcomer,
} from '../gettingStarted'

beforeEach(() => localStorage.clear())

describe('getting started', () => {
    it('lists only the steps that apply', () => {
        expect(gettingStartedSteps({install: null, push: false, passkey: true, photo: false, rsvp: null}))
            .toEqual([{id: 'push', done: false}, {id: 'passkey', done: true}, {id: 'photo', done: false}])
    })

    it('counts someone as new for 30 days', () => {
        const now = Date.parse('2026-03-01T12:00:00Z')
        expect(isNewcomer({created_at: '2026-02-20T12:00:00+00:00'}, now)).toBe(true)
        expect(isNewcomer({created_at: '2026-01-20T12:00:00+00:00'}, now)).toBe(false)
        expect(isNewcomer({}, now)).toBe(false)
        expect(isNewcomer(null, now)).toBe(false)
    })

    it('remembers a dismissal per person', () => {
        dismissGettingStarted(1)
        expect(isGettingStartedDismissed(1)).toBe(true)
        expect(isGettingStartedDismissed(2)).toBe(false)
    })
})
