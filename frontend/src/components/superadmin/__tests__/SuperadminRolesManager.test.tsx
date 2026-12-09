import {beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {SuperadminRolesManager} from '../SuperadminRolesManager'
import {useAppStore} from '@/store/app'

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
        useAppStore.setState({user: null})
        listMock.mockResolvedValue(USERS)
        guestsMock.mockResolvedValue([])
        setRolesMock.mockResolvedValue({role: 'admin', roles: ['admin', 'treasurer', 'committee']})
    })

    it('renders cards in classic design with valid theme token classes', async () => {
        useAppStore.setState({user: {id: 1, ui_design: 'classic'} as never})
        const {unmount} = renderMgr()
        try {
            const row = (await screen.findByText('Max Admin')).closest('.kce-card')
            expect(row).not.toBeNull()
            const adminBtn = screen.getAllByRole('button', {name: 'role.admin'})[0]
            expect(adminBtn.className).toContain('bg-accent-tint')
            expect(adminBtn.className).not.toContain('bg-warn-tint')
            const treasurerBtn = screen.getAllByRole('button', {name: 'role.treasurer'})[0]
            expect(treasurerBtn.className).toContain('bg-positive-tint')
            expect(treasurerBtn.className).not.toContain('bg-ok-tint')
        } finally {
            unmount()
            useAppStore.setState({user: null})
        }
    })

    it('renders flat hairline rows without kce-card in the new design and toggles a role', async () => {
        useAppStore.setState({user: {id: 1, ui_design: 'new'} as never})
        const {unmount} = renderMgr()
        try {
            const nameEl = await screen.findByText('Max Admin')
            expect(nameEl.closest('.kce-card')).toBeNull()
            const container = nameEl.closest('.border-b')
            expect(container).not.toBeNull()
            fireEvent.click(screen.getAllByRole('button', {name: 'role.committee'})[0])
            await waitFor(() => expect(setRolesMock).toHaveBeenCalledWith(1, ['admin', 'treasurer', 'committee']))
        } finally {
            unmount()
            useAppStore.setState({user: null})
        }
    })

    it('groups people and guests by club, guests with their address, placeholder addresses hidden', async () => {
        listMock.mockResolvedValue([
            ...USERS,
            {id: 3, name: 'Eva Zwei', email: 'member_ab12@kegelkasse.internal', club_id: 2, club_name: 'AC 2', role: 'member', roles: ['member'], is_active: true},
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
        expect(screen.queryByText(/kegelkasse\.internal/)).not.toBeInTheDocument()
    })

    it('finds guests by search and offers no role buttons for them', async () => {
        guestsMock.mockResolvedValue([{id: 10, name: 'Anna Gast', nickname: null, email: 'anna@example.com', club_id: 1, club_name: 'KC 1'}])
        renderMgr()
        await screen.findByText('Anna Gast')
        fireEvent.change(screen.getByPlaceholderText('superadmin.roles.search'), {target: {value: 'anna@'}})
        expect(screen.getByText('Anna Gast')).toBeInTheDocument()
        expect(screen.queryByText('Max Admin')).not.toBeInTheDocument()
        expect(screen.queryAllByRole('button', {name: 'role.admin'})).toHaveLength(0)
    })
})
