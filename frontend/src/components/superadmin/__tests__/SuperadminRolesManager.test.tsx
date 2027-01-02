import {beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {SuperadminRolesManager} from '../SuperadminRolesManager'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
vi.mock('@/components/ui/Toast', () => ({showToast: vi.fn()}))
vi.mock('@/utils/error', () => ({toastError: vi.fn()}))

const listMock = vi.fn()
const setRolesMock = vi.fn()
const guestsMock = vi.fn()
vi.mock('@/api/client', () => ({
    api: {
        superadminListUsers: (...a: unknown[]) => listMock(...a),
        superadminListGuests: (...a: unknown[]) => guestsMock(...a),
        superadminSetUserRoles: (...a: unknown[]) => setRolesMock(...a),
    },
}))

const USERS = [
    {id: 1, name: 'Max Admin', email: 'max@club.de', club_id: 1, club_name: 'KC 1', role: 'admin', roles: ['admin', 'treasurer'], is_active: true},
    {id: 2, name: 'Tom Gast', email: 'tom@club.de', club_id: 1, club_name: 'KC 1', role: 'member', roles: ['member'], is_active: true},
]

function renderMgr() {
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
    return render(
        <QueryClientProvider client={qc}>
            <SuperadminRolesManager/>
        </QueryClientProvider>,
    )
}

describe('SuperadminRolesManager', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        listMock.mockResolvedValue(USERS)
        guestsMock.mockResolvedValue([])
        setRolesMock.mockResolvedValue({role: 'admin', roles: ['admin', 'treasurer', 'committee']})
    })

    it('shows the held roles as labels, and "member" for everybody in a club', async () => {
        listMock.mockResolvedValue([
            ...USERS,
            {id: 3, name: 'Ole Operator', email: null, club_id: null, club_name: null, role: 'superadmin', roles: ['superadmin'], is_active: true},
        ])
        renderMgr()
        const max = (await screen.findByText('Max Admin')).closest('button')!
        expect(max).toHaveTextContent('role.admin')
        expect(max).toHaveTextContent('role.treasurer')
        expect(max).toHaveTextContent('role.member')
        expect(max).not.toHaveTextContent('role.committee')
        expect(screen.getByText('Tom Gast').closest('button')).toHaveTextContent('role.member')
        const operator = screen.getByText('Ole Operator').closest('button')
        expect(operator).toHaveTextContent('role.superadmin')
        expect(operator).not.toHaveTextContent('role.member')
    })

    it('toggles a role in the sheet and protects the last club admin', async () => {
        renderMgr()
        fireEvent.click(await screen.findByText('Max Admin'))
        expect(screen.getByRole('switch', {name: 'role.treasurer'})).toBeChecked()
        expect(screen.getByRole('switch', {name: 'role.admin'})).toBeDisabled()
        expect(screen.getByText('member.roles.lastAdminHint')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('switch', {name: 'role.committee'}))
        await waitFor(() => expect(setRolesMock).toHaveBeenCalledWith(1, ['admin', 'treasurer', 'committee']))
        await waitFor(() => expect(screen.getByRole('switch', {name: 'role.committee'})).toBeChecked())
    })

    it('groups people and guests by club, guests with their address', async () => {
        listMock.mockResolvedValue([
            ...USERS,
            {id: 3, name: 'Eva Zwei', email: null, club_id: 2, club_name: 'AC 2', role: 'member', roles: ['member'], is_active: true},
        ])
        guestsMock.mockResolvedValue([
            {id: 10, name: 'Anna Gast', nickname: 'Anna', email: 'anna@example.com', club_id: 2, club_name: 'AC 2'},
            {id: 11, name: 'Ben Gast', nickname: null, email: null, club_id: 1, club_name: 'KC 1'},
        ])
        renderMgr()
        const sections = await screen.findAllByRole('region')
        // clubs alphabetically: AC 2 before KC 1
        expect(sections.map(sec => sec.getAttribute('aria-label'))).toEqual(['AC 2', 'KC 1'])
        expect(sections[0]).toHaveTextContent('Eva Zwei')
        expect(sections[0]).toHaveTextContent('Anna')
        expect(sections[0]).toHaveTextContent('anna@example.com')
        expect(sections[0]).toHaveTextContent('superadmin.roles.guest')
        expect(sections[1]).toHaveTextContent('Max Admin')
        expect(sections[1]).toHaveTextContent('Ben Gast')
        expect(screen.getAllByText('superadmin.roles.noEmail').length).toBeGreaterThan(0)
    })

    it('finds guests by search and offers no role sheet for them', async () => {
        guestsMock.mockResolvedValue([{id: 10, name: 'Anna Gast', nickname: null, email: 'anna@example.com', club_id: 1, club_name: 'KC 1'}])
        renderMgr()
        await screen.findByText('Anna Gast')
        fireEvent.change(screen.getByPlaceholderText('superadmin.roles.search'), {target: {value: 'anna@'}})
        expect(screen.getByText('Anna Gast')).toBeInTheDocument()
        expect(screen.queryByText('Max Admin')).not.toBeInTheDocument()
        expect(screen.getByText('Anna Gast').closest('button')).toBeNull()
    })
})
