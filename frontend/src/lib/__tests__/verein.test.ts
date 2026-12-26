import {describe, expect, it} from 'vitest'
import {
    eveningsInYear, memberCounts, missingStock, newestPost, newestStickerPlace, pendingConfirmations, vereinArea,
    vereinAreas,
} from '../verein'

const user = (roles: string[]) => ({id: 1, role: 'member', roles} as never)

describe('vereinAreas', () => {
    it('lists the areas in their fixed order, without the administration for members', () => {
        expect(vereinAreas(user(['member'])).map(a => a.id))
            .toEqual(['committee', 'members', 'stats', 'stickers', 'documents', 'zeugwart'])
        expect(vereinAreas(null).map(a => a.id)).not.toContain('club')
    })

    it.each(['admin', 'it_admin', 'treasurer', 'superadmin'])('ends with the administration for %s', role => {
        expect(vereinAreas({id: 1, role, roles: ['member', role]} as never).slice(-1)[0].id).toBe('club')
    })

    it('knows the area of a page, also of one the user does not see', () => {
        expect(vereinArea('club')?.labelKey).toBe('nav.manage')
        expect(vereinArea('verein')).toBeUndefined()
        expect(vereinArea('treasury')).toBeUndefined()
    })
})

describe('overview lines', () => {
    it('takes the newest post by last change, whatever its kind', () => {
        const a = {title: 'Aushang', created_at: '2026-01-01T10:00:00Z', updated_at: '2026-03-01T10:00:00Z'}
        const trip = {destination: 'Winterberg', created_at: '2026-02-01T10:00:00Z'}
        const poll = {title: 'Welcher Tag?', created_at: '2026-02-15T10:00:00Z', updated_at: null}
        expect(newestPost([a] as never, [trip] as never, [poll] as never)).toBe('Aushang')
        expect(newestPost([], [trip] as never, [poll] as never)).toBe('Welcher Tag?')
        expect(newestPost([], [], [])).toBeNull()
    })

    it('takes the sticker posted last, not the one stuck last', () => {
        expect(newestStickerPlace([
            {place_name: 'Hamburg', created_at: '2026-05-01T10:00:00Z', stuck_on: '2020-01-01'},
            {place_name: 'Köln', created_at: '2026-04-01T10:00:00Z', stuck_on: '2026-04-01'},
        ] as never)).toBe('Hamburg')
        expect(newestStickerPlace([])).toBeNull()
    })

    it('counts current members and guests separately', () => {
        expect(memberCounts([
            {is_active: true, is_guest: false, deactivated_at: null},
            {is_active: true, is_guest: true, deactivated_at: null},
            {is_active: false, is_guest: false, deactivated_at: null},
            {is_active: true, is_guest: false, deactivated_at: '2026-01-01'},
        ] as never)).toEqual({active: 1, guests: 1})
    })

    it('counts the evenings of one year', () => {
        expect(eveningsInYear([{date: '2026-02-01T19:00'}, {date: '2025-12-01T19:00'}] as never, 2026)).toBe(1)
    })

    it('counts only open requests to this user without an answer', () => {
        const open = {status: 'open', is_recipient: true, my_response: null}
        expect(pendingConfirmations([
            open, {...open, my_response: 'agreed'}, {...open, is_recipient: false}, {...open, status: 'closed'},
        ] as never)).toBe(1)
    })

    it('names what is missing, the biggest gap first', () => {
        expect(missingStock([
            {name: 'Nadeln', missing: 2}, {name: 'Shirts', missing: 5}, {name: 'Aufkleber', missing: 0},
        ] as never)).toEqual(['Shirts', 'Nadeln'])
    })
})
