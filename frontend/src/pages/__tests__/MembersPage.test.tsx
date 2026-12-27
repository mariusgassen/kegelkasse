import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// ── mocks ────────────────────────────────────────────────────────────────────

vi.mock('@/i18n', () => ({ useT: () => (key: string) => key }))

vi.mock('@/hooks/useEvening.ts', () => ({
    useActiveEvening: vi.fn(() => ({
        evening: null, isLoading: false, invalidate: vi.fn(), activeEveningId: null, isPending: false,
    })),
}))

vi.mock('@/hooks/useOnline.ts', () => ({
    useOnline: vi.fn(() => true),
}))

vi.mock('@/utils/hashParams.ts', () => ({
    getHashParams: () => new URLSearchParams(''),
    clearHashParams: vi.fn(),
}))

vi.mock('@/store/app.ts', () => ({
    isAdmin: vi.fn(() => false),
    isTreasurer: vi.fn(() => false),
    useAppStore: vi.fn(() => ({
        user: null,
        regularMembers: [],
        setRegularMembers: vi.fn(),
        setUser: vi.fn(),
    })),
}))

vi.mock('@/api/client.ts', () => ({
    api: {
        listPins: vi.fn().mockResolvedValue([]),
        getMembers: vi.fn().mockResolvedValue([]),
        listRegularMembers: vi.fn().mockResolvedValue([]),
        createRegularMember: vi.fn(),
        updateRegularMember: vi.fn(),
        createMemberInvite: vi.fn(),
        createResetToken: vi.fn(),
        linkUserToRoster: vi.fn(),
        mergeRegularMembers: vi.fn(),
        addPlayer: vi.fn(),
        updateMemberRole: vi.fn(),
        updateMemberRoles: vi.fn(),
        deactivateMember: vi.fn(),
        reactivateMember: vi.fn(),
        reactivateRegularMember: vi.fn(),
        deactivateRegularMember: vi.fn(),
        purgePenaltiesSinceDeactivation: vi.fn(),
        createInvite: vi.fn(),
        getMemberBalances: vi.fn().mockResolvedValue([]),
        getGuestBalances: vi.fn().mockResolvedValue([]),
        getExpenses: vi.fn().mockResolvedValue([]),
        createMemberPayment: vi.fn().mockResolvedValue(undefined),
        settleAccount: vi.fn(),
    },
}))

vi.mock('@/utils/error.ts', () => ({
    toastError: vi.fn(),
}))

vi.mock('@/utils/share.ts', () => ({
    shareOrCopy: vi.fn(() => Promise.resolve(false)),
}))

vi.mock('@/components/ui/Toast.tsx', () => ({
    showToast: vi.fn(),
}))

vi.mock('@/components/ui/Sheet.tsx', () => ({
    Sheet: ({ open, children, title, onClose, onSubmit }: any) =>
        open ? (
            <div data-testid="sheet">
                <div data-testid="sheet-title">{title}</div>
                <button onClick={onClose}>close-sheet</button>
                {onSubmit && <button onClick={onSubmit}>submit-sheet</button>}
                {children}
            </div>
        ) : null,
}))

vi.mock('@/components/ui/OfflineNotice.tsx', () => ({
    OfflineNotice: () => null,
}))

// ── helpers ───────────────────────────────────────────────────────────────────

const REGULAR_MEMBERS = [
    { id: 1, name: 'Hans Müller', nickname: 'Hansi', is_guest: false, is_active: true },
    { id: 2, name: 'Franz Schmidt', nickname: null, is_guest: false, is_active: true },
    { id: 3, name: 'Gast Franz', nickname: null, is_guest: true, is_active: true },
]

// An unlinked member (not tied to any app user)
const MEMBERS_WITH_UNLINKED = [
    ...REGULAR_MEMBERS,
    { id: 4, name: 'Unlinked Klaus', nickname: 'Klauschen', is_guest: false, is_active: true, deactivated_at: null },
]

// An unlinked member who has already left (deactivated)
const MEMBERS_WITH_DEACTIVATED = [
    ...REGULAR_MEMBERS,
    { id: 4, name: 'Unlinked Klaus', nickname: 'Klauschen', is_guest: false, is_active: true, deactivated_at: '2026-01-01T00:00:00+00:00' },
]

const APP_USERS = [
    { id: 10, name: 'Admin User', role: 'admin', username: 'admin', regular_member_id: 1, is_active: true, avatar: null },
    { id: 11, name: 'Franz Schmidt', role: 'member', username: 'franz', regular_member_id: 2, is_active: true, avatar: null },
]

const APP_USERS_WITH_INACTIVE = [
    ...APP_USERS,
    { id: 12, name: 'Inactive Pete', role: 'member', username: null, regular_member_id: null, is_active: false, avatar: null },
]

// App user with no linked roster member
const APP_USERS_UNLINKED = [
    { id: 10, name: 'Admin User', role: 'admin', username: 'admin', regular_member_id: 1, is_active: true, avatar: null },
    { id: 13, name: 'No Roster User', role: 'member', username: null, regular_member_id: null, is_active: true, avatar: null },
]

function wrapper({ children }: { children: React.ReactNode }) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

async function renderMembersPage() {
    const { MembersPage } = await import('../MembersPage')
    return render(<MembersPage />, { wrapper })
}

// Row actions are now behind a tap-to-open action sheet (icon + label list)
// instead of inline per-row buttons — this opens that sheet for a given
// member/user display name and returns it.
async function openRowActions(name: string) {
    await screen.findByLabelText(`member.actionsFor ${name}`)
    // Re-query right before clicking — a pending query (pins/appUsers) can settle and
    // re-render between the await above and this line, replacing the DOM node found by
    // findByLabelText; clicking a stale, detached reference silently does nothing.
    fireEvent.click(screen.getByLabelText(`member.actionsFor ${name}`))
    await waitFor(() => screen.getByTestId('sheet'))
    return screen.getByTestId('sheet')
}

/** What concerns the whole club sits behind the menu beside the search. */
async function openClubMenu() {
    await screen.findByLabelText('member.actionsFor Hansi')
    fireEvent.click(screen.getByRole('button', { name: 'member.manage' }))
}

async function chooseInMenu(label: string | RegExp) {
    await openClubMenu()
    fireEvent.click(await screen.findByText(label))
}

async function setupAdmin(members = REGULAR_MEMBERS) {
    const { isAdmin, useAppStore } = await import('@/store/app.ts')
    const { api } = await import('@/api/client.ts')
    vi.mocked(isAdmin).mockReturnValue(true)
    vi.mocked(api.listPins).mockResolvedValue([] as any)
    vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
    vi.mocked(useAppStore).mockReturnValue({
        user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
        regularMembers: members,
        setRegularMembers: vi.fn(),
    } as any)
}

async function setupMember(members = REGULAR_MEMBERS) {
    const { isAdmin, useAppStore } = await import('@/store/app.ts')
    const { api } = await import('@/api/client.ts')
    vi.mocked(isAdmin).mockReturnValue(false)
    vi.mocked(api.listPins).mockResolvedValue([] as any)
    vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
    vi.mocked(useAppStore).mockReturnValue({
        user: { id: 11, role: 'member', email: 'f@b.de', name: 'Franz Schmidt', username: 'franz', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 2 },
        regularMembers: members,
        setRegularMembers: vi.fn(),
    } as any)
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('MembersPage — display', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('says so when every member has app access', async () => {
        await setupAdmin()
        await renderMembersPage()
        // Everybody is linked to an app user; the guest has a section of their own
        expect(await screen.findByText('member.allWithApp')).toBeInTheDocument()
    })

    it('renders Ich badge for current user in app users', async () => {
        await setupAdmin()
        await renderMembersPage()
        await waitFor(() => {
            expect(screen.getByText('common.me')).toBeInTheDocument()
        })
    })

    it('shows search input', async () => {
        await setupAdmin()
        await renderMembersPage()
        await waitFor(() => {
            expect(screen.getByPlaceholderText('member.search')).toBeInTheDocument()
        })
    })

    it('shows the add button for admin', async () => {
        await setupAdmin()
        await renderMembersPage()
        expect(await screen.findByRole('button', { name: 'member.add' })).toBeInTheDocument()
    })

    it('shows guest section for guest members', async () => {
        await setupAdmin()
        await renderMembersPage()
        await waitFor(() => {
            expect(screen.getByText('player.knownGuests')).toBeInTheDocument()
        })
    })

    it('shows guest member name', async () => {
        await setupAdmin()
        await renderMembersPage()
        await waitFor(() => {
            expect(screen.getByText('Gast Franz')).toBeInTheDocument()
        })
    })
})

describe('MembersPage — search', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('filters app users by search query', async () => {
        await setupAdmin()
        await renderMembersPage()
        await waitFor(() => screen.getByPlaceholderText('member.search'))

        fireEvent.change(screen.getByPlaceholderText('member.search'), {
            target: { value: 'Franz' },
        })
        // Franz Schmidt should still be visible, Admin User should be filtered out
        await waitFor(() => {
            expect(screen.getByText('Franz Schmidt')).toBeInTheDocument()
        })
    })
})

describe('MembersPage — add member', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('opens add member sheet when button clicked', async () => {
        await setupAdmin()
        await renderMembersPage()
        fireEvent.click(await screen.findByRole('button', { name: 'member.add' }))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('calls api.createRegularMember when form is submitted', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createRegularMember).mockResolvedValueOnce({
            id: 99, name: 'New Member', nickname: null, is_guest: false, is_active: true,
        } as any)
        await renderMembersPage()
        fireEvent.click(await screen.findByRole('button', { name: 'member.add' }))
        await waitFor(() => screen.getByTestId('sheet'))

        // Fill name (textboxes[0] is the search bar, textboxes[1] is the name input in the sheet)
        const textboxes = screen.getAllByRole('textbox')
        fireEvent.change(textboxes[1], { target: { value: 'New Member' } })

        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createRegularMember).toHaveBeenCalledWith(
                expect.objectContaining({ name: 'New Member' })
            )
        })
    })

    it('closes sheet when cancel is clicked', async () => {
        await setupAdmin()
        await renderMembersPage()
        fireEvent.click(await screen.findByRole('button', { name: 'member.add' }))
        await waitFor(() => screen.getByTestId('sheet'))

        fireEvent.click(screen.getByText('close-sheet'))
        await waitFor(() => {
            expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
        })
    })
})

describe('MembersPage — app user section', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('shows member.noAppUsers when no app users', async () => {
        await setupAdmin([])
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMembers).mockResolvedValue([] as any)
        await renderMembersPage()
        await waitFor(() => {
            expect(screen.getByText('member.noAppUsers')).toBeInTheDocument()
        })
    })
})

describe('MembersPage — edit member from app user row', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('opens edit sheet when edit action clicked on app user row', async () => {
        await setupAdmin()
        await renderMembersPage()
        // Admin User (self) → linked to Hansi, shown first
        const actionSheet = await openRowActions('Hansi')
        fireEvent.click(within(actionSheet).getByText('action.edit'))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('shows member name in edit sheet', async () => {
        await setupAdmin()
        await renderMembersPage()
        const actionSheet = await openRowActions('Hansi')
        fireEvent.click(within(actionSheet).getByText('action.edit'))
        await waitFor(() => {
            expect(screen.getByTestId('sheet-title')).toBeInTheDocument()
        })
    })

    it('calls api.updateRegularMember on submit', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateRegularMember).mockResolvedValueOnce({ id: 1, name: 'Hansi Updated', nickname: 'Hansi', is_guest: false } as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Hansi')
        fireEvent.click(within(actionSheet).getByText('action.edit'))
        await waitFor(() => screen.getByTestId('sheet'))
        // Change the name field
        const inputs = screen.getAllByRole('textbox')
        const nameInput = inputs.find(i => (i as HTMLInputElement).value === 'Hans Müller')
        if (nameInput) fireEvent.change(nameInput, { target: { value: 'Hans Updated' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateRegularMember).toHaveBeenCalledWith(1, expect.objectContaining({ name: expect.any(String) }))
        })
    })
})

describe('MembersPage — contact email', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('lets an admin see, change and clear the address', async () => {
        await setupAdmin([{...REGULAR_MEMBERS[0], email: 'hans@example.com'}, ...REGULAR_MEMBERS.slice(1)] as typeof REGULAR_MEMBERS)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateRegularMember).mockResolvedValueOnce({ id: 1, name: 'Hans Müller' } as any)
        await renderMembersPage()
        fireEvent.click(within(await openRowActions('Hansi')).getByText('action.edit'))
        await waitFor(() => screen.getByTestId('sheet'))
        const input = screen.getByPlaceholderText('name@example.com') as HTMLInputElement
        expect(input.value).toBe('hans@example.com')
        fireEvent.change(input, { target: { value: '' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateRegularMember).toHaveBeenCalledWith(1, expect.objectContaining({ email: '' }))
        })
    })

    it('does not offer the field to members and never sends an address', async () => {
        await setupMember()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateRegularMember).mockResolvedValueOnce({ id: 1, name: 'Hans Müller' } as any)
        await renderMembersPage()
        fireEvent.click(within(await openRowActions('Hansi')).getByText('action.edit'))
        await waitFor(() => screen.getByTestId('sheet'))
        expect(screen.queryByPlaceholderText('name@example.com')).not.toBeInTheDocument()
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.updateRegularMember).toHaveBeenCalled())
        expect(vi.mocked(api.updateRegularMember).mock.calls[0][1]).not.toHaveProperty('email')
    })
})

describe('MembersPage — unlinked roster member', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    async function setupWithUnlinked() {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: MEMBERS_WITH_UNLINKED,
            setRegularMembers: vi.fn(),
        } as any)
    }

    it('shows unlinked roster member in roster section', async () => {
        await setupWithUnlinked()
        await renderMembersPage()
        await waitFor(() => {
            expect(screen.getByText('Klauschen')).toBeInTheDocument()
        })
    })

    it('shows an edit action for unlinked roster member', async () => {
        await setupWithUnlinked()
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        expect(within(actionSheet).getByText('action.edit')).toBeInTheDocument()
    })

    it('settles the account when degrade action clicked on roster member (via confirmation sheet)', async () => {
        await setupWithUnlinked()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.settleAccount).mockResolvedValueOnce(undefined as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheet).getByText('member.action.leave'))
        await screen.findByText('member.leaveEven')
        fireEvent.click(screen.getByText('member.leaveConfirm'))
        await waitFor(() => {
            expect(api.settleAccount).toHaveBeenCalledWith(4, { left_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), payout: 0 })
        })
    })

    it('settles a debt on exit without paying anything out', async () => {
        await setupWithUnlinked()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.settleAccount).mockResolvedValueOnce(undefined as any)
        vi.mocked(api.getMemberBalances).mockResolvedValueOnce([
            { regular_member_id: 4, name: 'Klauschen', nickname: null, payments_total: 3.5, penalty_total: 183.46, balance: -179.96 },
        ] as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheet).getByText('member.action.leave'))
        fireEvent.click(await screen.findByText('member.settleNow'))
        expect(screen.getByText('member.settleDebtHint')).toBeInTheDocument()
        fireEvent.click(screen.getByText('member.leaveConfirm'))
        await waitFor(() => {
            expect(api.settleAccount).toHaveBeenCalledWith(4, { left_on: expect.any(String), payout: 0 })
        })
        // The write-off is booked with it, in one step on the server
        expect(api.createMemberPayment).not.toHaveBeenCalled()
    })

    it('prefills the payout with real credit only', async () => {
        await setupWithUnlinked()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberBalances).mockResolvedValueOnce([
            { regular_member_id: 4, name: 'Klauschen', nickname: null, payments_total: 50, penalty_total: 20, balance: 30 },
        ] as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheet).getByText('member.action.leave'))
        fireEvent.click(await screen.findByText('member.settleNow'))
        const input = screen.getByPlaceholderText('0,00') as HTMLInputElement
        await waitFor(() => expect(input.value).toBe('30.00'))
    })

    it('calls api.deactivateRegularMember with today prefilled as the date', async () => {
        await setupWithUnlinked()
        const { api } = await import('@/api/client.ts')
        const { todayDateInput } = await import('@/lib/datetime.ts')
        vi.mocked(api.deactivateRegularMember).mockResolvedValueOnce({ id: 4 } as any)
        vi.mocked(api.getMemberBalances).mockResolvedValueOnce([{ regular_member_id: 4, balance: -5 }] as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheet).getByText('member.action.leave'))
        await screen.findByText('member.settleLaterHint')
        const dateInput = screen.getByLabelText('member.membershipTo') as HTMLInputElement
        expect(dateInput.value).toBe(todayDateInput())
        fireEvent.click(screen.getByText('member.leaveConfirm'))
        await waitFor(() => {
            expect(api.deactivateRegularMember).toHaveBeenCalledWith(4, todayDateInput())
        })
    })

    it('backdates the deactivation when the date is changed to the past', async () => {
        await setupWithUnlinked()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deactivateRegularMember).mockResolvedValueOnce({ id: 4 } as any)
        vi.mocked(api.getMemberBalances).mockResolvedValueOnce([{ regular_member_id: 4, balance: -5 }] as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheet).getByText('member.action.leave'))
        await screen.findByText('member.settleLaterHint')
        const dateInput = screen.getByLabelText('member.membershipTo') as HTMLInputElement
        fireEvent.change(dateInput, { target: { value: '2025-01-15' } })
        fireEvent.click(screen.getByText('member.leaveConfirm'))
        await waitFor(() => {
            expect(api.deactivateRegularMember).toHaveBeenCalledWith(4, '2025-01-15')
        })
    })
})

describe('MembersPage — deactivated roster member', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    async function setupWithDeactivated() {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: MEMBERS_WITH_DEACTIVATED,
            setRegularMembers: vi.fn(),
        } as any)
    }

    it('shows the deactivated-since meta line', async () => {
        await setupWithDeactivated()
        await renderMembersPage()
        await waitFor(() => {
            expect(screen.getByText('member.leftUnsettled')).toBeInTheDocument()
        })
    })

    it('offers reactivate and purge-penalties instead of deactivate/invite', async () => {
        await setupWithDeactivated()
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        expect(within(actionSheet).getByText('member.action.undoLeave')).toBeInTheDocument()
        expect(within(actionSheet).getByText('member.action.purgePenalties')).toBeInTheDocument()
        expect(within(actionSheet).queryByText('member.action.leave')).not.toBeInTheDocument()
        expect(within(actionSheet).queryByText('member.action.createInvite')).not.toBeInTheDocument()
    })

    it('calls api.reactivateRegularMember directly (no confirmation sheet) on undo-deactivate', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.reactivateRegularMember).mockResolvedValueOnce(undefined as any)
        await setupWithDeactivated()
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheet).getByText('member.action.undoLeave'))
        await waitFor(() => {
            expect(api.reactivateRegularMember).toHaveBeenCalledWith(4)
        })
    })

    it('settles the account of somebody who already left without asking for the day again', async () => {
        await setupWithDeactivated()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.settleAccount).mockResolvedValueOnce(undefined as any)
        vi.mocked(api.getMemberBalances).mockResolvedValueOnce([{ regular_member_id: 4, balance: 12.5 }] as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheet).getByText('member.action.settle'))
        await screen.findByText('member.settleCreditHint')
        expect(screen.queryByLabelText('member.membershipTo')).not.toBeInTheDocument()
        expect(screen.queryByText('member.settleLater')).not.toBeInTheDocument()
        fireEvent.click(screen.getByText('member.action.settle'))
        await waitFor(() => expect(api.settleAccount).toHaveBeenCalledWith(4, { left_on: undefined, payout: 12.5 }))
        expect(api.deactivateRegularMember).not.toHaveBeenCalled()
    })

    it.each([['treasurer', true], ['member', false]])('offers settling to a %s who is no admin: %s', async (role, offered) => {
        await setupWithDeactivated()
        const { isAdmin, isTreasurer } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(isTreasurer).mockReturnValue(role === 'treasurer')
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        expect(within(actionSheet).queryByText('member.action.settle') !== null).toBe(offered)
        expect(within(actionSheet).queryByText('member.action.undoLeave')).not.toBeInTheDocument()
    })

    it('does not settle an account whose balance is unknown', async () => {
        await setupWithDeactivated()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberBalances).mockRejectedValueOnce(new Error('offline'))
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheet).getByText('member.action.settle'))
        await screen.findByText('member.leaveBalanceFailed')
        expect(screen.getByText('member.action.settle')).toBeDisabled()
    })

    it('calls api.purgePenaltiesSinceDeactivation and toasts the removed count on confirm', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast.tsx')
        vi.mocked(api.purgePenaltiesSinceDeactivation).mockResolvedValueOnce({ ok: true, removed: 3 })
        await setupWithDeactivated()
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheet).getByText('member.action.purgePenalties'))
        await waitFor(() => screen.getByText('member.purgePenaltiesConfirm'))
        fireEvent.click(screen.getByText(/member\.action\.purgePenalties/))
        await waitFor(() => {
            expect(api.purgePenaltiesSinceDeactivation).toHaveBeenCalledWith(4)
            expect(showToast).toHaveBeenCalledWith('member.purgePenaltiesResult')
        })
    })
})

describe('MembersPage — unlinked app user', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    async function setupWithUnlinkedUser() {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS_UNLINKED as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: REGULAR_MEMBERS,
            setRegularMembers: vi.fn(),
        } as any)
    }

    it('shows member.noRosterEntry for unlinked app user', async () => {
        await setupWithUnlinkedUser()
        await renderMembersPage()
        await waitFor(() => {
            expect(screen.getByText('member.noRosterEntry')).toBeInTheDocument()
        })
    })

    it('shows the link action for unlinked app user', async () => {
        await setupWithUnlinkedUser()
        await renderMembersPage()
        const actionSheet = await openRowActions('No Roster User')
        expect(within(actionSheet).getByText('member.action.linkToRoster')).toBeInTheDocument()
    })

    it('opens link sheet when the link action clicked', async () => {
        await setupWithUnlinkedUser()
        await renderMembersPage()
        const actionSheet = await openRowActions('No Roster User')
        fireEvent.click(within(actionSheet).getByText('member.action.linkToRoster'))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })
})

describe('MembersPage — inactive users', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    async function setupWithInactive() {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS_WITH_INACTIVE as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: REGULAR_MEMBERS,
            setRegularMembers: vi.fn(),
        } as any)
    }

    it('shows inactive user count in the menu', async () => {
        await setupWithInactive()
        await renderMembersPage()
        await openClubMenu()
        expect(await screen.findByText('+ 1 member.showInactive')).toBeInTheDocument()
    })

    it('reveals inactive users on toggle click', async () => {
        await setupWithInactive()
        await renderMembersPage()
        await chooseInMenu(/member\.showInactive/)
        await waitFor(() => {
            expect(screen.getByText('Inactive Pete')).toBeInTheDocument()
        })
    })

    it('calls api.reactivateMember when reactivate clicked', async () => {
        await setupWithInactive()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.reactivateMember).mockResolvedValueOnce(undefined as any)
        await renderMembersPage()
        await chooseInMenu(/member\.showInactive/)
        await waitFor(() => screen.getByText('member.unlockAccess'))
        fireEvent.click(screen.getByText('member.unlockAccess'))
        await waitFor(() => {
            expect(api.reactivateMember).toHaveBeenCalledWith(12)
        })
    })
})

describe('MembersPage — role management and deactivate', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('offers manageRoles and omits legacy makeAdmin/removeAdmin quick toggle', async () => {
        await setupAdmin()
        await renderMembersPage()
        const actionSheet = await openRowActions('Franz Schmidt')
        expect(within(actionSheet).getByText('member.action.manageRoles')).toBeInTheDocument()
        expect(within(actionSheet).queryByText('member.action.makeAdmin')).not.toBeInTheDocument()
        expect(within(actionSheet).queryByText('member.action.removeAdmin')).not.toBeInTheDocument()
    })

    it('prevents removing admin from the only active admin in the per-user role sheet', async () => {
        await setupAdmin()
        await renderMembersPage()
        const actionSheet = await openRowActions('Hansi')
        fireEvent.click(within(actionSheet).getByText('member.action.manageRoles'))
        const roleSheet = await screen.findByTestId('sheet')
        expect(within(roleSheet).getByText('member.roles.lastAdminHint')).toBeInTheDocument()
        const adminBtn = within(roleSheet).getByText('role.admin').closest('button')!
        expect(adminBtn).toBeDisabled()
    })

    it('calls api.deactivateMember when deactivate action clicked on other user', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deactivateMember).mockResolvedValueOnce(undefined as any)
        await renderMembersPage()
        // Deactivate action is only offered for non-self users — Franz Schmidt (id=11)
        const actionSheet = await openRowActions('Franz Schmidt')
        fireEvent.click(within(actionSheet).getByText('member.action.lockAccess'))
        expect(api.deactivateMember).not.toHaveBeenCalled()
        fireEvent.click(await screen.findByText('member.lockConfirm'))
        await waitFor(() => {
            expect(api.deactivateMember).toHaveBeenCalledWith(11)
        })
    })
})

// ── additional coverage tests ──────────────────────────────────────────────────

describe('MembersPage — guest members actions', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('does not show a delete button for guest members — they stay in club history', async () => {
        await setupAdmin()
        await renderMembersPage()
        await waitFor(() => screen.getByText('Gast Franz'))
        const guestRow = screen.getByText('Gast Franz').closest('.kce-card') as HTMLElement
        expect(within(guestRow).queryByText('✕')).not.toBeInTheDocument()
        expect(within(guestRow).queryByTitle('member.action.leave')).not.toBeInTheDocument()
    })

    it('opens promote confirmation sheet with prefilled pro-rata entry fee from club treasury (excl. member credit)', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberBalances).mockResolvedValueOnce([
            { regular_member_id: 1, name: 'Hans Müller', nickname: 'Hansi', payments_total: 100, penalty_total: 40, balance: 60 },
            { regular_member_id: 2, name: 'Franz Schmidt', nickname: null, payments_total: 20, penalty_total: 60, balance: -40 },
        ] as any)
        vi.mocked(api.getExpenses).mockResolvedValueOnce([{ id: 1, amount: 20, description: 'Bahn' }] as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Gast Franz')
        fireEvent.click(within(actionSheet).getByText('member.reactivateRoster'))
        await waitFor(() => screen.getByText('member.promoteConfirm'))
        // paidIn = 120, credit = 60, expenses = 20 → cashOnHand = 40, outstanding = 40 → projected = 80; x = 2 → 40.00 entry fee
        const input = screen.getByPlaceholderText('0,00') as HTMLInputElement
        await waitFor(() => expect(input.value).toBe('40.00'))
    })

    it('calls api.reactivateRegularMember and logs entry fee debt on confirm', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberBalances).mockResolvedValueOnce([
            { regular_member_id: 1, name: 'Hans Müller', nickname: 'Hansi', payments_total: 100, penalty_total: 100, balance: 0 },
        ] as any)
        vi.mocked(api.reactivateRegularMember).mockResolvedValueOnce(undefined as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Gast Franz')
        fireEvent.click(within(actionSheet).getByText('member.reactivateRoster'))
        await waitFor(() => screen.getByText('member.promoteConfirm'))
        const input = screen.getByPlaceholderText('0,00') as HTMLInputElement
        await waitFor(() => expect(input.value).toBe('100.00'))
        fireEvent.click(screen.getByText(/member\.reactivateRoster/))
        await waitFor(() => {
            expect(api.reactivateRegularMember).toHaveBeenCalledWith(3, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/))
            expect(api.createMemberPayment).toHaveBeenCalledWith({
                regular_member_id: 3,
                amount: -100,
                note: 'member.entryFeeNote',
                as_club_income: true,
            })
        })
    })

    it('excludes the promoted guest\'s own debt but keeps their paid-in cash, other guests and other income in the entry fee', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberBalances).mockResolvedValueOnce([
            { regular_member_id: 1, name: 'Hans Müller', nickname: 'Hansi', payments_total: 100, penalty_total: 100, balance: 0 },
            { regular_member_id: 2, name: 'Franz Schmidt', nickname: null, payments_total: 50, penalty_total: 50, balance: 0 },
        ] as any)
        // Gast Franz (id=3) paid 20 (stays in till) and owes 30 (excluded!); another guest (id=9) owes 20 (included).
        vi.mocked(api.getGuestBalances).mockResolvedValueOnce([
            { regular_member_id: 3, name: 'Gast Franz', nickname: null, payments_total: 20, penalty_total: 50, balance: -30 },
            { regular_member_id: 9, name: 'Anderer Gast', nickname: null, payments_total: 0, penalty_total: 20, balance: -20 },
        ] as any)
        // Negative expense = +30 other income.
        vi.mocked(api.getExpenses).mockResolvedValueOnce([
            { id: 1, amount: -30, description: 'Zuschuss' },
        ] as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Gast Franz')
        fireEvent.click(within(actionSheet).getByText('member.reactivateRoster'))
        await waitFor(() => screen.getByText('member.promoteConfirm'))
        // cashOnHand = 150 + 20 (Gast Franz paid) + 30 (other income) = 200; other guest outstanding = 20 → projected = 220; x = 2 → 110.00
        const input = screen.getByPlaceholderText('0,00') as HTMLInputElement
        await waitFor(() => expect(input.value).toBe('110.00'))
    })

    it('does not log an entry fee when amount is cleared before confirming', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberBalances).mockResolvedValueOnce([
            { regular_member_id: 1, name: 'Hans Müller', nickname: 'Hansi', payments_total: 100, penalty_total: 100, balance: 0 },
        ] as any)
        vi.mocked(api.reactivateRegularMember).mockResolvedValueOnce(undefined as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Gast Franz')
        fireEvent.click(within(actionSheet).getByText('member.reactivateRoster'))
        await waitFor(() => screen.getByText('member.promoteConfirm'))
        const input = screen.getByPlaceholderText('0,00') as HTMLInputElement
        await waitFor(() => expect(input.value).toBe('100.00'))
        fireEvent.change(input, { target: { value: '' } })
        fireEvent.click(screen.getByText(/member\.reactivateRoster/))
        await waitFor(() => {
            expect(api.reactivateRegularMember).toHaveBeenCalledWith(3, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/))
        })
        expect(api.createMemberPayment).not.toHaveBeenCalled()
    })

    it('lets an admin set a custom join date when promoting a guest', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberBalances).mockResolvedValueOnce([
            { regular_member_id: 1, name: 'Hans Müller', nickname: 'Hansi', payments_total: 100, penalty_total: 100, balance: 0 },
        ] as any)
        vi.mocked(api.reactivateRegularMember).mockResolvedValueOnce(undefined as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Gast Franz')
        fireEvent.click(within(actionSheet).getByText('member.reactivateRoster'))
        await waitFor(() => screen.getByText('member.promoteConfirm'))
        const dateInput = screen.getByLabelText('member.joinDateLabel') as HTMLInputElement
        fireEvent.change(dateInput, { target: { value: '2025-06-01' } })
        fireEvent.click(screen.getByText(/member\.reactivateRoster/))
        await waitFor(() => {
            expect(api.reactivateRegularMember).toHaveBeenCalledWith(3, '2025-06-01')
        })
    })

    it('corrects known memberships but does not add new ones', async () => {
        await setupAdmin([
            ...REGULAR_MEMBERS.filter(m => m.id !== 2),
            { id: 2, name: 'Franz Schmidt', nickname: null, is_guest: false, is_active: true,
                memberships: [{ from: null, to: '2023-05-01' }, { from: '2024-01-01', to: null }] },
        ] as any)
        const { api } = await import('@/api/client.ts')
        await renderMembersPage()
        vi.mocked(api.updateRegularMember).mockResolvedValueOnce({} as any)
        const memberSheet = await openRowActions('Franz Schmidt')
        fireEvent.click(within(memberSheet).getByText('action.edit'))
        const since = await screen.findByLabelText('member.joinDateLabel')
        expect(screen.getAllByLabelText('member.membershipTo')).toHaveLength(1)
        fireEvent.change(since, { target: { value: '2023-01-01' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        expect(screen.getByRole('alert')).toHaveTextContent('member.membershipsInvalid')
        expect(api.updateRegularMember).not.toHaveBeenCalled()
        fireEvent.change(since, { target: { value: '2024-03-15' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateRegularMember).toHaveBeenCalledWith(2, expect.objectContaining({
                memberships: [{ from: null, to: '2023-05-01' }, { from: '2024-03-15', to: null }],
            }))
        })
    })

    it('shows no membership on somebody who was only ever a guest', async () => {
        await setupAdmin([
            ...REGULAR_MEMBERS.filter(m => m.id !== 3),
            { id: 3, name: 'Gast Franz', nickname: null, is_guest: true, is_active: true, memberships: [] },
        ] as any)
        await renderMembersPage()
        fireEvent.click(within(await openRowActions('Gast Franz')).getByText('action.edit'))
        await screen.findByText('member.email')
        expect(screen.queryByText('member.memberships')).not.toBeInTheDocument()
    })

    it('lets members with app access leave the club, but not the admin themselves', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deactivateRegularMember).mockResolvedValueOnce(undefined as any)
        vi.mocked(api.getMemberBalances).mockResolvedValueOnce([{ regular_member_id: 2, balance: -5 }] as any)
        await renderMembersPage()
        const own = await openRowActions('Hansi')
        expect(within(own).queryByText('member.action.leave')).not.toBeInTheDocument()
        const sheet = await openRowActions('Franz Schmidt')
        fireEvent.click(within(sheet).getByText('member.action.leave'))
        fireEvent.change(await screen.findByLabelText('member.membershipTo'), { target: { value: '2025-03-01' } })
        await screen.findByText('member.settleLaterHint')
        fireEvent.click(screen.getByText('member.leaveConfirm'))
        await waitFor(() => expect(api.deactivateRegularMember).toHaveBeenCalledWith(2, '2025-03-01'))
        await waitFor(() => expect(api.getMembers).toHaveBeenCalledTimes(2))
    })

    it('keeps the stored membership when an unrelated field is edited', async () => {
        await setupAdmin([
            ...REGULAR_MEMBERS.filter(m => m.id !== 2),
            { id: 2, name: 'Franz Schmidt', nickname: null, is_guest: false, is_active: true, memberships: [{ from: '2024-05-01', to: null }] },
        ] as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateRegularMember).mockResolvedValueOnce({} as any)
        await renderMembersPage()
        const memberSheet = await openRowActions('Franz Schmidt')
        fireEvent.click(within(memberSheet).getByText('action.edit'))
        const dateInput = await waitFor(() => screen.getByLabelText('member.joinDateLabel') as HTMLInputElement)
        expect(dateInput.value).toBe('2024-05-01')
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.updateRegularMember).toHaveBeenCalled())
        expect(vi.mocked(api.updateRegularMember).mock.calls[0][1]).not.toHaveProperty('memberships')
    })

    it('asks for the day when a former member comes back', async () => {
        await setupAdmin([
            ...REGULAR_MEMBERS.filter(m => m.id !== 3),
            { id: 3, name: 'Gast Franz', nickname: null, is_guest: true, is_active: true, deactivated_at: '2025-01-01T00:00:00+00:00',
                memberships: [{ from: null, to: '2025-01-01' }] },
        ] as any)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberBalances).mockResolvedValueOnce([] as any)
        vi.mocked(api.reactivateRegularMember).mockResolvedValueOnce(undefined as any)
        await renderMembersPage()
        expect(await screen.findByText(/member\.formerMember member\.membershipUntil 01\.01\.2025/)).toBeInTheDocument()
        const actionSheet = await openRowActions('Gast Franz')
        fireEvent.click(within(actionSheet).getByText('member.rejoin'))
        const back = await screen.findByLabelText('member.rejoinDateLabel')
        fireEvent.change(back, { target: { value: '' } })
        expect(screen.getByText('member.rejoin')).toBeDisabled()
        fireEvent.change(back, { target: { value: '2025-06-01' } })
        fireEvent.click(screen.getByText('member.rejoin'))
        await waitFor(() => expect(api.reactivateRegularMember).toHaveBeenCalledWith(3, '2025-06-01'))
    })
})

describe('MembersPage — member search edge cases', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('shows all users when search cleared', async () => {
        await setupAdmin()
        await renderMembersPage()
        await waitFor(() => screen.getByPlaceholderText('member.search'))
        const searchInput = screen.getByPlaceholderText('member.search')
        fireEvent.change(searchInput, { target: { value: 'Franz' } })
        await waitFor(() => expect(screen.getByText('Franz Schmidt')).toBeInTheDocument())
        fireEvent.change(searchInput, { target: { value: '' } })
        await waitFor(() => {
            expect(screen.getByText('Admin User')).toBeInTheDocument()
            expect(screen.getByText('Franz Schmidt')).toBeInTheDocument()
        })
    })

    it('shows nickname in search results', async () => {
        await setupAdmin(REGULAR_MEMBERS)
        await renderMembersPage()
        await waitFor(() => screen.getByPlaceholderText('member.search'))
        // Search for nickname 'Hansi'
        fireEvent.change(screen.getByPlaceholderText('member.search'), { target: { value: 'Hansi' } })
        await waitFor(() => {
            expect(screen.getByText('Hansi')).toBeInTheDocument()
        })
    })

    it('clear (✕) button resets a search left over from a deep link (e.g. Global Search)', async () => {
        await setupAdmin(REGULAR_MEMBERS)
        await renderMembersPage()
        await waitFor(() => screen.getByPlaceholderText('member.search'))
        const searchInput = screen.getByPlaceholderText('member.search') as HTMLInputElement
        fireEvent.change(searchInput, { target: { value: 'Hansi' } })
        await waitFor(() => expect(screen.getByText('Hansi')).toBeInTheDocument())

        fireEvent.click(screen.getByLabelText('action.clear'))

        expect(searchInput.value).toBe('')
        await waitFor(() => expect(screen.getByText('Admin User')).toBeInTheDocument())
    })
})

// ── new coverage tests ────────────────────────────────────────────────────────

describe('MembersPage — reset password sheet', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('opens reset sheet when the reset action clicked', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createResetToken).mockResolvedValueOnce({ reset_url: '/auth/reset?token=abc', username: 'admin' } as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Hansi')
        fireEvent.click(within(actionSheet).getByText('auth.reset.createLink'))
        await waitFor(() => {
            expect(api.createResetToken).toHaveBeenCalled()
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('calls api.createResetToken with correct user id', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createResetToken).mockResolvedValueOnce({ reset_url: '/auth/reset?token=xyz', username: 'franz' } as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Franz Schmidt')
        fireEvent.click(within(actionSheet).getByText('auth.reset.createLink'))
        await waitFor(() => {
            expect(api.createResetToken).toHaveBeenCalledWith(11)
        })
    })
})

describe('MembersPage — roster member invite', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    async function setupWithUnlinkedMember() {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: MEMBERS_WITH_UNLINKED,
            setRegularMembers: vi.fn(),
        } as any)
    }

    it('opens invite sheet when the invite action clicked on roster member', async () => {
        await setupWithUnlinkedMember()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createMemberInvite).mockResolvedValueOnce({
            invite_url: '/auth/register?token=tok', member_name: 'Klauschen',
        } as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheet).getByText('member.action.createInvite'))
        await waitFor(() => {
            expect(api.createMemberInvite).toHaveBeenCalledWith(4)
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })
})

describe('MembersPage — general invite button', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('calls api.createInvite when the invitation is chosen in the menu', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createInvite).mockResolvedValueOnce({
            invite_url: '/auth/register?token=gen', token: 'gen',
        } as any)
        await renderMembersPage()
        await chooseInMenu('club.tab.invites')
        await waitFor(() => {
            expect(api.createInvite).toHaveBeenCalled()
        })
    })

    it('shows invite URL in sheet after general invite creation', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createInvite).mockResolvedValueOnce({
            invite_url: '/auth/register?token=mytoken', token: 'mytoken',
        } as any)
        await renderMembersPage()
        await chooseInMenu('club.tab.invites')
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })
})

describe('MembersPage — pin icons display', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('shows pin icon next to member with a pin', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        // Member id=1 (Hansi) has a pin
        vi.mocked(api.listPins).mockResolvedValue([
            { id: 7, name: 'Goldnadel', icon: '🏅', holder_regular_member_id: 1 },
        ] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: REGULAR_MEMBERS,
            setRegularMembers: vi.fn(),
        } as any)
        await renderMembersPage()
        await waitFor(() => {
            expect(screen.getAllByLabelText('Goldnadel').length).toBeGreaterThan(0)
        })
    })
})

describe('MembersPage — link sheet with available members', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('calls api.linkUserToRoster when a roster member is clicked in link sheet', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        // User with no linked roster member
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS_UNLINKED as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: REGULAR_MEMBERS,
            setRegularMembers: vi.fn(),
        } as any)
        vi.mocked(api.linkUserToRoster).mockResolvedValueOnce(undefined as any)
        vi.mocked(api.listRegularMembers).mockResolvedValueOnce(REGULAR_MEMBERS as any)

        await renderMembersPage()
        const actionSheetEl = await openRowActions('No Roster User')
        fireEvent.click(within(actionSheetEl).getByText('member.action.linkToRoster'))
        await waitFor(() => screen.getByTestId('sheet'))

        // Inside link sheet, unlinked members from REGULAR_MEMBERS that are not linked to anyone
        // Gast Franz (id=3) is not linked; Hans (id=1) and Franz (id=2) are linked to app users
        // With APP_USERS_UNLINKED: user 10 has regular_member_id=1, user 13 has null
        // So linkedMemberIds = {1}, available = members not in {1} = Franz(2) + Gast(3)
        await waitFor(() => screen.getByTestId('sheet'))
        const linkSheet = screen.getByTestId('sheet')
        await waitFor(() => {
            expect(within(linkSheet).getByText('Franz Schmidt')).toBeInTheDocument()
        })
        fireEvent.click(within(linkSheet).getByText('Franz Schmidt'))
        await waitFor(() => {
            expect(api.linkUserToRoster).toHaveBeenCalledWith(13, 2)
        })
    })
})

describe('MembersPage — merge sheet', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('opens merge sheet when merge is chosen on roster member', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: MEMBERS_WITH_UNLINKED,
            setRegularMembers: vi.fn(),
        } as any)
        await renderMembersPage()
        const actionSheetEl = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheetEl).getByText('member.action.merge'))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('calls api.mergeRegularMembers when a keep target is clicked', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: MEMBERS_WITH_UNLINKED,
            setRegularMembers: vi.fn(),
        } as any)
        vi.mocked(api.mergeRegularMembers).mockResolvedValueOnce(undefined as any)
        vi.mocked(api.listRegularMembers).mockResolvedValueOnce(REGULAR_MEMBERS as any)

        await renderMembersPage()
        // Klaus (id=4) is the only unlinked roster member
        const actionSheetEl = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheetEl).getByText('member.action.merge'))
        await waitFor(() => screen.getByTestId('sheet'))

        // Inside merge sheet, regularMembers excluding mergeDiscard (Klaus=4) are shown
        // Hans(1), Franz(2) are shown; Gast(3) is is_guest but still in regularMembers
        // Click Hans Müller (nickname: Hansi)
        const mergeSheet = screen.getByTestId('sheet')
        await waitFor(() => {
            expect(within(mergeSheet).getByText('Hansi')).toBeInTheDocument()
        })
        fireEvent.click(within(mergeSheet).getByText('Hansi'))
        await waitFor(() => {
            expect(api.mergeRegularMembers).toHaveBeenCalledWith(4, 1)
        })
    })
})

describe('MembersPage — guest merge', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    // Two guest entries (e.g. form-registered vs. manually created) plus the regulars —
    // the duplicate-guest case this action exists for.
    const GUESTS_FOR_MERGE = [
        ...REGULAR_MEMBERS,
        { id: 5, name: 'Gustav Gast', nickname: null, is_guest: true, is_active: true },
    ]

    it('offers merging on guest rows for admins and merges into another guest, offering only guests', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: GUESTS_FOR_MERGE,
            setRegularMembers: vi.fn(),
        } as any)
        vi.mocked(api.mergeRegularMembers).mockResolvedValueOnce(undefined as any)
        vi.mocked(api.listRegularMembers).mockResolvedValueOnce(GUESTS_FOR_MERGE as any)

        await renderMembersPage()
        const actionSheetEl = await openRowActions('Gustav Gast')
        fireEvent.click(within(actionSheetEl).getByText('member.action.merge'))
        const mergeSheet = await screen.findByTestId('sheet')
        // Merging a guest only offers the other known guests as keep entries —
        // Stammspieler (Hansi, Franz Schmidt) stay out of the list.
        await waitFor(() => expect(within(mergeSheet).getByText('Gast Franz')).toBeInTheDocument())
        expect(within(mergeSheet).queryByText('Hansi')).not.toBeInTheDocument()
        expect(within(mergeSheet).queryByText('Franz Schmidt')).not.toBeInTheDocument()
        fireEvent.click(within(mergeSheet).getByText('Gast Franz'))
        await waitFor(() => {
            expect(api.mergeRegularMembers).toHaveBeenCalledWith(5, 3)
        })
    })

    it('does not offer merging on guest rows for non-admins', async () => {
        await setupMember(GUESTS_FOR_MERGE)
        await renderMembersPage()
        const actionSheetEl = await openRowActions('Gustav Gast')
        expect(within(actionSheetEl).queryByText('member.action.merge')).not.toBeInTheDocument()
    })

    it('renders evening counts on guest cards and in merge sheet', async () => {
        const guestsWithCounts = [
            ...REGULAR_MEMBERS,
            { id: 5, name: 'Gustav Empty', nickname: null, is_guest: true, is_active: true, evening_count: 0 },
            { id: 6, name: 'Gustav Veteran', nickname: null, is_guest: true, is_active: true, evening_count: 3 },
        ]
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: guestsWithCounts,
            setRegularMembers: vi.fn(),
        } as any)

        await renderMembersPage()
        // Check guest cards show evening count
        await waitFor(() => {
            expect(screen.getAllByText('member.eveningCountNone').length).toBeGreaterThan(0)
            expect(screen.getByText('member.eveningCountPlural')).toBeInTheDocument()
        })

        // Open merge sheet on empty guest
        const actionSheetEl = await openRowActions('Gustav Empty')
        fireEvent.click(within(actionSheetEl).getByText('member.action.merge'))
        const mergeSheet = await screen.findByTestId('sheet')

        // Merge sheet should show candidate with its evening count
        await waitFor(() => {
            expect(within(mergeSheet).getByText('Gustav Veteran')).toBeInTheDocument()
            expect(within(mergeSheet).getByText('member.eveningCountPlural')).toBeInTheDocument()
        })
    })
})

describe('MembersPage — inactive toggle details', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    async function setupWithInactive() {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS_WITH_INACTIVE as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: REGULAR_MEMBERS,
            setRegularMembers: vi.fn(),
        } as any)
    }

    it('hides inactive users by default', async () => {
        await setupWithInactive()
        await renderMembersPage()
        await screen.findByLabelText('member.actionsFor Hansi')
        expect(screen.queryByText('Inactive Pete')).not.toBeInTheDocument()
    })

    it('toggle text changes to hideInactive after revealing', async () => {
        await setupWithInactive()
        await renderMembersPage()
        await chooseInMenu(/member\.showInactive/)
        await openClubMenu()
        expect(screen.getByText('member.hideInactive')).toBeInTheDocument()
    })

    it('clicking toggle again hides inactive users', async () => {
        await setupWithInactive()
        await renderMembersPage()
        await chooseInMenu(/member\.showInactive/)
        await waitFor(() => screen.getByText('Inactive Pete'))
        await chooseInMenu('member.hideInactive')
        await waitFor(() => {
            expect(screen.queryByText('Inactive Pete')).not.toBeInTheDocument()
        })
    })
})

// ── invite sheet URL display ────────────────────────────────────────────────
describe('MembersPage — invite sheet URL display', () => {
    async function setupWithUnlinked() {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', regular_member_id: 1 },
            regularMembers: MEMBERS_WITH_UNLINKED,
            setRegularMembers: vi.fn(),
        } as any)
    }

    it('shows invite URL in member invite sheet', async () => {
        await setupWithUnlinked()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createMemberInvite).mockResolvedValueOnce({
            invite_url: '/invite/abc123', member_name: 'Klauschen'
        } as any)
        await renderMembersPage()
        const actionSheetEl = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheetEl).getByText('member.action.createInvite'))
        await waitFor(() => screen.getByText(/invite\/abc123/))
        expect(screen.getByText(/invite\/abc123/)).toBeInTheDocument()
    })

    it('shows copy button in invite sheet', async () => {
        await setupWithUnlinked()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createMemberInvite).mockResolvedValueOnce({
            invite_url: '/invite/xyz789', member_name: 'Klauschen'
        } as any)
        await renderMembersPage()
        const actionSheetEl = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheetEl).getByText('member.action.createInvite'))
        await waitFor(() => screen.getByText(/club\.invite\.copy/))
        expect(screen.getByText(/club\.invite\.copy/)).toBeInTheDocument()
    })
})

// ── reset sheet URL display ────────────────────────────────────────────────
describe('MembersPage — reset sheet URL display', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
    })

    it('shows reset URL in reset sheet', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createResetToken).mockResolvedValueOnce({ reset_url: '/reset/token123' } as any)
        await renderMembersPage()
        const actionSheetEl = await openRowActions('Hansi')
        fireEvent.click(within(actionSheetEl).getByText('auth.reset.createLink'))
        await waitFor(() => screen.getByText(/reset\/token123/))
        expect(screen.getByText(/reset\/token123/)).toBeInTheDocument()
    })
})

// ── addToEvening button ─────────────────────────────────────────────────────
describe('MembersPage — addToEvening button', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
    })

    it('shows add to evening action when an evening is active and open', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { id: 42, is_closed: false, players: [] },
            isLoading: false, invalidate: vi.fn(), activeEveningId: 42, isPending: false,
        } as any)
        await setupAdmin()
        await renderMembersPage()
        // Default roster is fully linked to app users — only the guest row offers add-to-evening
        const actionSheet = await openRowActions('Gast Franz')
        expect(within(actionSheet).getByText(/member\.addToEvening/)).toBeInTheDocument()
    })

    it('calls api.addPlayer when add to evening action clicked', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: { id: 42, is_closed: false, players: [] },
            isLoading: false, invalidate: vi.fn(), activeEveningId: 42, isPending: false,
        } as any)
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.addPlayer).mockResolvedValueOnce(undefined as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Gast Franz')
        fireEvent.click(within(actionSheet).getByText(/member\.addToEvening/))
        await waitFor(() => expect(api.addPlayer).toHaveBeenCalledWith(42, expect.any(Object)))
    })
})

// ── deactivate/reactivate member ───────────────────────────────────────────
describe('MembersPage — deactivate member', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPins).mockResolvedValue([] as any)
    })

    it('calls api.deactivateMember when deactivate button clicked', async () => {
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: null, isLoading: false, invalidate: vi.fn(), activeEveningId: null, isPending: false,
        } as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', regular_member_id: 1 },
            regularMembers: REGULAR_MEMBERS,
            setRegularMembers: vi.fn(),
        } as any)
        vi.mocked(api.deactivateMember).mockResolvedValueOnce(undefined as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
        await renderMembersPage()
        // The deactivate action is offered for non-self users — Franz Schmidt (id=11)
        const actionSheet = await openRowActions('Franz Schmidt')
        fireEvent.click(within(actionSheet).getByText('member.action.lockAccess'))
        expect(api.deactivateMember).not.toHaveBeenCalled()
        fireEvent.click(await screen.findByText('member.lockConfirm'))
        await waitFor(() => expect(api.deactivateMember).toHaveBeenCalled())
    })
})

// ── error handlers ───────────────────────────────────────────────────────────
describe('MembersPage — error handlers', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useActiveEvening } = await import('@/hooks/useEvening.ts')
        vi.mocked(useActiveEvening).mockReturnValue({
            evening: null, isLoading: false, invalidate: vi.fn(), activeEveningId: null, isPending: false,
        } as any)
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listRegularMembers).mockResolvedValue(REGULAR_MEMBERS as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
    })

    it('calls toastError when save (create) fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.createRegularMember).mockRejectedValueOnce(new Error('create fail'))
        await renderMembersPage()
        // The "+ member.add" button opens the create sheet
        await waitFor(() => screen.getByRole('button', { name: 'member.add' }))
        fireEvent.click(screen.getByRole('button', { name: 'member.add' }))
        await waitFor(() => screen.getByTestId('sheet'))
        // Use within to find the name input inside the sheet (not the search input)
        const sheet = screen.getByTestId('sheet')
        const nameInput = within(sheet).getAllByRole('textbox')[0]
        fireEvent.change(nameInput, { target: { value: 'Test Member' } })
        fireEvent.click(within(sheet).getByText('submit-sheet'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })

    it('calls toastError when remove (degrade to guest) fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.listRegularMembers).mockResolvedValue(MEMBERS_WITH_UNLINKED as any)
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: MEMBERS_WITH_UNLINKED,
            setRegularMembers: vi.fn(),
        } as any)
        vi.mocked(api.settleAccount).mockRejectedValueOnce(new Error('delete fail'))
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheet).getByText('member.action.leave'))
        await screen.findByText('member.leaveEven')
        fireEvent.click(screen.getByText('member.leaveConfirm'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })

    it('calls toastError when openReset (createResetToken) fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.createResetToken).mockRejectedValueOnce(new Error('reset fail'))
        await renderMembersPage()
        const actionSheet = await openRowActions('Hansi')
        fireEvent.click(within(actionSheet).getByText('auth.reset.createLink'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })

    it('calls toastError when openInvite (createMemberInvite) fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.createMemberInvite).mockRejectedValueOnce(new Error('invite fail'))
        // Use MEMBERS_WITH_UNLINKED so unlinkedRoster has member 4 (Unlinked Klaus)
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', regular_member_id: 1 },
            regularMembers: MEMBERS_WITH_UNLINKED,
            setRegularMembers: vi.fn(),
        } as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Klauschen')
        fireEvent.click(within(actionSheet).getByText('member.action.createInvite'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })

    it('calls toastError when handleDeactivate fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.deactivateMember).mockRejectedValueOnce(new Error('deactivate fail'))
        await renderMembersPage()
        const actionSheet = await openRowActions('Franz Schmidt')
        fireEvent.click(within(actionSheet).getByText('member.action.lockAccess'))
        expect(api.deactivateMember).not.toHaveBeenCalled()
        fireEvent.click(await screen.findByText('member.lockConfirm'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
    })

    it('calls toastError when handleLink fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.linkUserToRoster).mockRejectedValueOnce(new Error('link fail'))
        // Set up with unlinked user
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', regular_member_id: 1 },
            regularMembers: MEMBERS_WITH_UNLINKED,
            setRegularMembers: vi.fn(),
        } as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS_UNLINKED as any)
        vi.mocked(api.listRegularMembers).mockResolvedValue(MEMBERS_WITH_UNLINKED as any)
        await renderMembersPage()
        // Link action for user without roster link
        const actionSheet = await openRowActions('No Roster User')
        fireEvent.click(within(actionSheet).getByText('member.action.linkToRoster'))
        await waitFor(() => screen.getByTestId('sheet'))
        // Click any available member chip in the sheet
        const sheetEl = screen.getByTestId('sheet')
        const memberBtns = within(sheetEl).getAllByRole('button').filter(b =>
            !['close-sheet', 'submit-sheet'].includes(b.textContent ?? '')
        )
        if (memberBtns[0]) {
            fireEvent.click(memberBtns[0])
            await waitFor(() => expect(toastError).toHaveBeenCalled())
        }
    })
})

describe('MembersPage — invite sheet copy and share buttons', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        // Mock clipboard
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: vi.fn().mockResolvedValue(undefined) },
            writable: true,
            configurable: true,
        })
    })

    async function openInviteSheet() {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: REGULAR_MEMBERS,
            setRegularMembers: vi.fn(),
        } as any)
        vi.mocked(api.createInvite).mockResolvedValueOnce({
            invite_url: '/auth/register?token=tok123', token: 'tok123',
        } as any)
        await renderMembersPage()
        await chooseInMenu('club.tab.invites')
        await waitFor(() => screen.getByTestId('sheet'))
    }

    it('calls navigator.clipboard.writeText when copy button clicked in invite sheet', async () => {
        await openInviteSheet()
        fireEvent.click(screen.getByText('club.invite.copy'))
        expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
            expect.stringContaining('/auth/register?token=tok123')
        )
    })

    it('calls shareOrCopy when share button clicked in invite sheet', async () => {
        const { shareOrCopy } = await import('@/utils/share.ts')
        await openInviteSheet()
        fireEvent.click(screen.getByText(/share\.button/))
        await waitFor(() => {
            expect(shareOrCopy).toHaveBeenCalledWith(
                expect.stringContaining('/auth/register?token=tok123'),
                expect.any(String),
            )
        })
    })
})

describe('MembersPage — reset sheet copy and share buttons', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: vi.fn().mockResolvedValue(undefined) },
            writable: true,
            configurable: true,
        })
    })

    async function openResetSheet() {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        const { api } = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockResolvedValue(APP_USERS as any)
        vi.mocked(useAppStore).mockReturnValue({
            user: { id: 10, role: 'admin', email: 'a@b.de', name: 'Admin User', username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 },
            regularMembers: REGULAR_MEMBERS,
            setRegularMembers: vi.fn(),
        } as any)
        vi.mocked(api.createResetToken).mockResolvedValueOnce({ reset_url: '/auth/reset?token=rst' } as any)
        await renderMembersPage()
        const actionSheet = await openRowActions('Hansi')
        fireEvent.click(within(actionSheet).getByText('auth.reset.createLink'))
        await waitFor(() => screen.getByTestId('sheet'))
    }

    it('calls navigator.clipboard.writeText when copy button clicked in reset sheet', async () => {
        await openResetSheet()
        fireEvent.click(screen.getByText('club.invite.copy'))
        expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
            expect.stringContaining('/auth/reset?token=rst')
        )
    })

    it('calls shareOrCopy when share button clicked in reset sheet', async () => {
        const { shareOrCopy } = await import('@/utils/share.ts')
        await openResetSheet()
        fireEvent.click(screen.getByText(/share\.button/))
        await waitFor(() => {
            expect(shareOrCopy).toHaveBeenCalledWith(
                expect.stringContaining('/auth/reset?token=rst'),
                expect.any(String),
            )
        })
    })
})

describe('MembersPage — member add sheet nickname input', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupAdmin()
    })

    it('updates nickname input when changed in add sheet', async () => {
        await renderMembersPage()
        await waitFor(() => screen.getByRole('button', { name: 'member.add' }))
        fireEvent.click(screen.getByRole('button', { name: 'member.add' }))
        await waitFor(() => screen.getByTestId('sheet'))
        // Find the nickname input by its placeholder
        const nicknameInput = screen.getByPlaceholderText('z.B. Kapitän, Aufschläger…') as HTMLInputElement
        fireEvent.change(nicknameInput, { target: { value: 'Bobo' } })
        expect(nicknameInput.value).toBe('Bobo')
    })
})

describe('MembersPage — club role assignment menu', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
    })

    it('opens role assignment menu with the 5 club roles (no it_admin or superadmin) and toggles a role', async () => {
        await setupAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateMemberRoles).mockResolvedValueOnce({ id: 11, role: 'committee', roles: ['committee'] } as any)
        await renderMembersPage()

        await chooseInMenu('member.roles.menu')
        const sheet = await screen.findByTestId('sheet')

        // Check all 5 club roles are present, while platform roles (it_admin, superadmin) are not
        expect(within(sheet).getByRole('tab', { name: /role\.admin/ })).toBeInTheDocument()
        expect(within(sheet).getByRole('tab', { name: /role\.treasurer/ })).toBeInTheDocument()
        expect(within(sheet).getByRole('tab', { name: /role\.auditor/ })).toBeInTheDocument()
        expect(within(sheet).getByRole('tab', { name: /role\.committee/ })).toBeInTheDocument()
        expect(within(sheet).getByRole('tab', { name: /role\.zeugwart/ })).toBeInTheDocument()
        expect(within(sheet).queryByRole('tab', { name: /role\.it_admin/ })).not.toBeInTheDocument()
        expect(within(sheet).queryByRole('tab', { name: /role\.superadmin/ })).not.toBeInTheDocument()

        // Admin tab disables removing the last active admin and displays hint
        expect(within(sheet).getByText(/member\.roles\.lastAdminHint/)).toBeInTheDocument()
        expect(within(sheet).getByText('Hansi').closest('button')).toBeDisabled()
        expect(within(sheet).getByText('Franz Schmidt').closest('button')).not.toBeDisabled()

        // Switch to committee tab and assign Franz Schmidt
        fireEvent.click(within(sheet).getByRole('tab', { name: /role\.committee/ }))
        expect(within(sheet).getByText('member.roles.desc.committee')).toBeInTheDocument()
        fireEvent.click(within(sheet).getByText('Franz Schmidt'))

        await waitFor(() => {
            expect(api.updateMemberRoles).toHaveBeenCalledWith(11, ['committee'])
        })
    })
})

describe('MembersPage — lists and club menu', () => {
    beforeEach(() => vi.clearAllMocks())

    async function open({admin = true, accounts = Promise.resolve(APP_USERS_WITH_INACTIVE) as Promise<unknown>} = {}) {
        const {isAdmin, useAppStore} = await import('@/store/app.ts')
        const {api} = await import('@/api/client.ts')
        vi.mocked(isAdmin).mockReturnValue(admin)
        vi.mocked(api.listPins).mockResolvedValue([] as any)
        vi.mocked(api.getMembers).mockReturnValue(accounts as any)
        const store = {
            user: {id: 10, role: admin ? 'admin' : 'member', name: 'Admin User', regular_member_id: 1},
            regularMembers: MEMBERS_WITH_UNLINKED, setRegularMembers: vi.fn(), setUser: vi.fn(),
        }
        vi.mocked(useAppStore).mockImplementation(((sel?: any) => sel ? sel(store) : store) as any)
        await renderMembersPage()
        await screen.findByLabelText('member.actionsFor Gast Franz')
        return api
    }
    const loaded = () => screen.findByLabelText('member.actionsFor Hansi')
    const menu = () => screen.getByRole('button', {name: 'member.manage'})

    it('lists nobody as without app access while the accounts load', async () => {
        await open({accounts: new Promise(() => {})})
        expect(screen.queryByLabelText('member.actionsFor Hansi')).not.toBeInTheDocument()
        expect(screen.queryByLabelText('member.actionsFor Klauschen')).not.toBeInTheDocument()
        const heading = screen.getByRole('heading', {name: 'member.withoutApp'})
        expect(heading.parentElement?.textContent).toBe('member.withoutApp')
        expect(screen.getAllByRole('status').length).toBe(2)
    })

    it('calls the list by its neutral name when the accounts cannot be loaded', async () => {
        await open({accounts: Promise.reject(new Error('offline'))})
        expect(await screen.findByRole('heading', {name: 'member.roster'})).toBeInTheDocument()
        expect(screen.queryByText('member.withoutApp')).not.toBeInTheDocument()
        expect(screen.getByLabelText('member.actionsFor Klauschen')).toBeInTheDocument()
    })

    it('counts each list', async () => {
        await open()
        await loaded()
        const count = (name: string) => screen.getByRole('heading', {name}).parentElement?.textContent
        expect(count('member.appUsers')).toBe('member.appUsers2')
        expect(count('member.withoutApp')).toBe('member.withoutApp1')
        expect(count('player.knownGuests')).toBe('player.knownGuests1')
    })

    it('opens the roles and the invitation from the menu', async () => {
        const api = await open()
        await loaded()
        fireEvent.click(menu())
        fireEvent.click(screen.getByText('member.roles.menu'))
        expect(screen.getByTestId('sheet-title').textContent).toContain('member.roles')
        fireEvent.click(screen.getByText('close-sheet'))
        vi.mocked(api.createInvite).mockResolvedValue({invite_url: '/join?token=abc'} as any)
        fireEvent.click(menu())
        fireEvent.click(screen.getByText('club.tab.invites'))
        await waitFor(() => expect(api.createInvite).toHaveBeenCalled())
        expect(await screen.findByText(/join\?token=abc/)).toBeInTheDocument()
    })

    it('does not offer inviting while offline', async () => {
        const {useOnline} = await import('@/hooks/useOnline.ts')
        vi.mocked(useOnline).mockReturnValue(false)
        try {
            await open()
            await loaded()
            fireEvent.click(menu())
            expect(screen.getByText('club.tab.invites').closest('button')).toBeDisabled()
        } finally {
            vi.mocked(useOnline).mockReturnValue(true)
        }
    })

    it('keeps what concerns the whole club behind one menu', async () => {
        const api = await open()
        await loaded()
        expect(screen.queryByText('Inactive Pete')).not.toBeInTheDocument()
        fireEvent.click(menu())
        expect(screen.getByText('member.roles.menu')).toBeInTheDocument()
        expect(screen.getByText('club.tab.invites')).toBeInTheDocument()
        fireEvent.click(screen.getByText('+ 1 member.showInactive'))
        expect(screen.getByText('Inactive Pete')).toBeInTheDocument()
        vi.mocked(api.reactivateMember).mockResolvedValue({} as any)
        fireEvent.click(screen.getByRole('button', {name: 'member.unlockAccess'}))
        await waitFor(() => expect(api.reactivateMember).toHaveBeenCalledWith(12))
    })

    it('adds a member with the button beside the search', async () => {
        await open()
        fireEvent.click(screen.getByRole('button', {name: 'member.add'}))
        expect(screen.getByTestId('sheet')).toBeInTheDocument()
    })

    it('gives members the lists only', async () => {
        await open({admin: false})
        expect(screen.queryByRole('button', {name: 'member.add'})).not.toBeInTheDocument()
        expect(screen.queryByRole('button', {name: 'member.manage'})).not.toBeInTheDocument()
    })

    it('heads the three lists and does not call every guest a guest again', async () => {
        await open()
        await loaded()
        for (const name of ['member.appUsers', 'member.withoutApp', 'player.knownGuests']) {
            expect(screen.getByRole('heading', {name})).toBeInTheDocument()
        }
        expect(screen.queryByText('member.guestLabel')).not.toBeInTheDocument()
        expect(screen.getByLabelText('member.actionsFor Klauschen')).toBeInTheDocument()
    })

    it('says a search found nobody', async () => {
        await open()
        await loaded()
        fireEvent.change(screen.getByPlaceholderText('member.search'), {target: {value: 'zzz'}})
        // Both lists of members; the guests' section disappears
        expect(screen.getAllByText('search.noResults')).toHaveLength(2)
        expect(screen.queryByText('member.none')).not.toBeInTheDocument()
        expect(screen.queryByText('member.allWithApp')).not.toBeInTheDocument()
    })
})
