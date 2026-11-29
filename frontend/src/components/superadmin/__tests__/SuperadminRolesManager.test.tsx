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
vi.mock('@/api/client', () => ({
    api: {
        superadminListUsers: (...a: unknown[]) => listMock(...a),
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
})
