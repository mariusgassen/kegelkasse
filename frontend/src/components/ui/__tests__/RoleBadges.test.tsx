import {describe, expect, it, vi} from 'vitest'
import {render} from '@testing-library/react'
import {RoleBadges} from '../MemberBadges'
import type {UserRole} from '@/types'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))

const labels = (roles: UserRole[], inClub: boolean) => {
    const {container} = render(<RoleBadges roles={roles} inClub={inClub}/>)
    return [...container.querySelectorAll('[class^="role-badge"]')].map(el => el.textContent)
}

describe('RoleBadges', () => {
    it('labels everybody in a club as a member, after their other roles', () => {
        expect(labels(['admin', 'treasurer'], true)).toEqual(['role.admin', 'role.treasurer', 'role.member'])
    })

    it('shows the member label once for plain members', () => {
        expect(labels(['member'], true)).toEqual(['role.member'])
        expect(labels([], false)).toEqual(['role.member'])
    })

    it('leaves it out for an operator without a club', () => {
        expect(labels(['superadmin'], false)).toEqual(['role.superadmin'])
    })
})
