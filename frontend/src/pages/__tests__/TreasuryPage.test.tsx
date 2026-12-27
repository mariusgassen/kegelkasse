import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/i18n', () => ({ useT: () => (key: string) => key }))

vi.mock('@/hooks/usePage.ts', () => ({
    useHashTab: vi.fn(() => ['overview', vi.fn()]),
    clearAuthParams: vi.fn(),
}))

vi.mock('@/store/app.ts', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/store/app.ts')>()
    return {
        ...actual,
        useAppStore: vi.fn((sel: any) => sel({ user: { }, regularMembers: [] })),
        isAdmin: vi.fn(() => false),
    }
})

vi.mock('@/api/client.ts', () => ({
    api: {
        getClub: vi.fn(),
        getMyPaymentRequests: vi.fn(),
        getPaymentRequests: vi.fn(),
        getMemberBalances: vi.fn(),
        getGuestBalances: vi.fn(),
        getExpenses: vi.fn(),
        listTrips: vi.fn().mockResolvedValue([]),
        getAllPayments: vi.fn(),
        getMemberPayments: vi.fn(),
        getMemberPenalties: vi.fn(),
        getTreasuryDebtTimeline: vi.fn(),
        createMemberPayment: vi.fn(),
        updateMemberPayment: vi.fn(),
        deleteMemberPayment: vi.fn(),
        createExpense: vi.fn(),
        updateExpense: vi.fn(),
        deleteExpense: vi.fn(),
        createPaymentRequest: vi.fn(),
        confirmPaymentRequest: vi.fn(),
        rejectPaymentRequest: vi.fn(),
        downloadReport: vi.fn(),
        remindDebtors: vi.fn(),
        getReminderSettings: vi.fn(),
        updateReminderSettings: vi.fn(),
        settleAccount: vi.fn(),
        listRegularMembers: vi.fn(),
        getAiStatus: vi.fn().mockResolvedValue({ enabled: false }),
        uploadReceipt: vi.fn(),
        removeReceipt: vi.fn(),
        listReceipts: vi.fn(),
        getReceiptFile: vi.fn(),
        listTreasuryAudits: vi.fn().mockResolvedValue({can_create: true, can_sign: false, audits: []}),
    },
}))

vi.mock('@/utils/parse.ts', () => ({ parseAmount: (s: string) => parseFloat(String(s).replace(',', '.')) || 0 }))
vi.mock('@/components/ui/ModeToggle.tsx', () => ({
    ModeToggle: ({ value, onChange, options }: any) => (
        <div>
            {options?.map((o: any) => (
                <button key={o.value} onClick={() => onChange(o.value)}>{o.label}</button>
            ))}
        </div>
    ),
}))

vi.mock('@/utils/error.ts', () => ({ toastError: vi.fn() }))
vi.mock('@/utils/hashParams.ts', () => ({
    getHashParams: vi.fn(() => new URLSearchParams('')),
    clearHashParams: vi.fn(),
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
vi.mock('@/components/ui/Toast.tsx', () => ({ showToast: vi.fn() }))

// ── fixtures ──────────────────────────────────────────────────────────────────

const ADMIN_USER = {
    id: 1, role: 'admin', email: 'admin@test.de', name: 'Admin',
    username: null, club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1 as const,
}

const MEMBER_USER = {
    id: 2, role: 'member', email: 'member@test.de', name: 'Hans',
    username: null, club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 5 as const,
}

const BALANCES = [
    { regular_member_id: 1, name: 'Admin', nickname: null, balance: 10.00, payments_total: 10.00, penalty_total: 0 },
    { regular_member_id: 5, name: 'Hans', nickname: 'Hansi', balance: -5.50, payments_total: 0, penalty_total: 5.50 },
    { regular_member_id: 6, name: 'Franz', nickname: null, balance: 0.00, payments_total: 0, penalty_total: 0 },
]

const REGULAR_MEMBERS = [
    { id: 1, name: 'Admin', nickname: null, is_guest: false, is_deleted: false },
    { id: 5, name: 'Hans', nickname: 'Hansi', is_guest: false, is_deleted: false },
]

const EXPENSES = [
    { id: 1, amount: 20.00, description: 'Getränke', note: 'Getränke', date: null, created_at: '2026-01-10T10:00:00', updated_at: null, created_by: 1 },
]

const PAYMENTS = [
    { id: 10, regular_member_id: 1, member_name: 'Admin', amount: 15.00, note: 'Einzahlung', created_at: '2026-01-12T09:00:00', updated_at: null },
    { id: 11, regular_member_id: 5, member_name: 'Hans', amount: -5.50, note: null, created_at: '2026-01-05T08:00:00', updated_at: null },
]

// ── helpers ───────────────────────────────────────────────────────────────────

function makeWrapper() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return function Wrapper({ children }: { children: React.ReactNode }) {
        return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    }
}

async function renderTreasuryPage() {
    const { TreasuryPage } = await import('../TreasuryPage')
    return render(<TreasuryPage />, { wrapper: makeWrapper() })
}

async function setupDefaultMocks() {
    const { api } = await import('@/api/client.ts')
    vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
    vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
    vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
    vi.mocked(api.getMemberBalances).mockResolvedValue([] as any)
    vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
    vi.mocked(api.getExpenses).mockResolvedValue([] as any)
    vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
    vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
    vi.mocked(api.getMemberPenalties).mockResolvedValue([] as any)
    vi.mocked(api.getTreasuryDebtTimeline).mockResolvedValue([] as any)
}

async function setupWithData() {
    const { api } = await import('@/api/client.ts')
    vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
    vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
    vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
    vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
    vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
    vi.mocked(api.getExpenses).mockResolvedValue(EXPENSES as any)
    vi.mocked(api.getAllPayments).mockResolvedValue(PAYMENTS as any)
    vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
    vi.mocked(api.getMemberPenalties).mockResolvedValue([] as any)
    vi.mocked(api.getTreasuryDebtTimeline).mockResolvedValue([] as any)
}

async function setupAsAdmin() {
    const { isAdmin, useAppStore } = await import('@/store/app.ts')
    vi.mocked(isAdmin).mockReturnValue(true)
    vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
        user: ADMIN_USER,
        regularMembers: REGULAR_MEMBERS,
    }))
}

async function setupAsMember() {
    const { isAdmin, useAppStore } = await import('@/store/app.ts')
    vi.mocked(isAdmin).mockReturnValue(false)
    vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
        user: MEMBER_USER,
        regularMembers: REGULAR_MEMBERS,
    }))
}

// ── tests ─────────────────────────────────────────────────────────────────────

async function clickMenuAction(label: string, index = 0) {
    fireEvent.click(screen.getAllByLabelText(/^action\.more/)[index])
    await waitFor(() => screen.getByText(label))
    fireEvent.click(screen.getByText(label))
}

describe('TreasuryPage — overview tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['overview', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { }, regularMembers: [] }))
    })

    it('shows the overview, accounts, bookings and more tabs', async () => {
        await setupDefaultMocks()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText('treasury.tab.overview')).toBeInTheDocument()
            expect(screen.getByText('treasury.tab.more')).toBeInTheDocument()
            expect(screen.getByText('treasury.tab.accounts')).toBeInTheDocument()
            expect(screen.getByText('treasury.tab.bookings')).toBeInTheDocument()
        })
    })

    it('shows cashOnHand label on overview tab', async () => {
        await setupDefaultMocks()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getAllByText(/treasury\.cashOnHand/)[0]).toBeInTheDocument()
        })
    })

    it('shows open debts and credit summary', async () => {
        await setupWithData()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getAllByText('treasury.openLabel')[0]).toBeInTheDocument()
            expect(screen.getAllByText('treasury.creditLabel')[0]).toBeInTheDocument()
            expect(screen.getByTestId('glance-amount-credit')).toHaveTextContent('−10,00 €')
        })
    })

    it('shows debtors list on overview tab', async () => {
        await setupWithData()
        await renderTreasuryPage()
        // Hansi has -5.50 balance (debtor)
        await waitFor(() => {
            expect(screen.getByText(/Hansi|Hans/)).toBeInTheDocument()
        })
    })
})

describe('TreasuryPage — balance-history chart x-axis labels', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['analysis', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { }, regularMembers: [] }))
    })

    it('renders only one date label even when two bookings share the same calendar day', async () => {
        // Two payments on the same calendar day (1st of the current month, different times) —
        // with <=6 points, labelEvery is 1, so both would render a "DD.MM." label pre-fix.
        const now = new Date()
        const morning = new Date(now.getFullYear(), now.getMonth(), 1, 9, 0, 0)
        const afternoon = new Date(now.getFullYear(), now.getMonth(), 1, 15, 0, 0)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([
            { id: 20, regular_member_id: 1, member_name: 'Admin', amount: 10.00, note: null, created_at: morning.toISOString() },
            { id: 21, regular_member_id: 5, member_name: 'Hans', amount: -3.00, note: null, created_at: afternoon.toISOString() },
        ] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)

        const { container } = await renderTreasuryPage()
        await waitFor(() => {
            const dateLabels = Array.from(container.querySelectorAll('svg text'))
                .map(el => el.textContent)
                .filter((txt): txt is string => !!txt && /^\d{2}\.\d{2}\.$/.test(txt))
            expect(dateLabels.length).toBeGreaterThan(0)
            expect(new Set(dateLabels).size).toBe(dateLabels.length)
        })
    })
})

describe('TreasuryPage — accounts tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['accounts', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { }, regularMembers: [] }))
    })

    it('shows member accounts search input', async () => {
        await setupDefaultMocks()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByPlaceholderText('treasury.accounts.search')).toBeInTheDocument()
        })
    })

    it('shows member list with balances on accounts tab', async () => {
        await setupWithData()
        await renderTreasuryPage()
        await waitFor(() => {
            // Should show Hansi (nickname takes priority over name)
            expect(screen.getByText('Hansi')).toBeInTheDocument()
        })
    })

    it('shows Ich badge for current user', async () => {
        await setupWithData()
        await setupAsMember()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText('common.me')).toBeInTheDocument()
        })
    })

    it('admin sees payment button for members', async () => {
        await setupWithData()
        await setupAsAdmin()
        await renderTreasuryPage()
        await waitFor(() => {
            // Admin should see some action button (+ payment)
            expect(screen.getByText('Hansi')).toBeInTheDocument()
        })
    })

    it('filters members by search input', async () => {
        await setupWithData()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText('Hansi')).toBeInTheDocument()
        })
        const searchInput = screen.getByPlaceholderText('treasury.accounts.search')
        fireEvent.change(searchInput, { target: { value: 'Admin' } })
        await waitFor(() => {
            // 'Admin' member should still be shown
            expect(screen.getByText('Admin')).toBeInTheDocument()
            // 'Hansi' member should not be shown after filtering for 'Admin'
            expect(screen.queryByText('Hansi')).not.toBeInTheDocument()
        })
    })

    it('clear (✕) button resets a search left over from a deep link (e.g. Global Search)', async () => {
        await setupWithData()
        await renderTreasuryPage()
        await waitFor(() => expect(screen.getByText('Hansi')).toBeInTheDocument())
        const searchInput = screen.getByPlaceholderText('treasury.accounts.search') as HTMLInputElement
        fireEvent.change(searchInput, { target: { value: 'Admin' } })
        await waitFor(() => expect(screen.queryByText('Hansi')).not.toBeInTheDocument())

        fireEvent.click(screen.getByLabelText('action.clear'))

        expect(searchInput.value).toBe('')
        await waitFor(() => expect(screen.getByText('Hansi')).toBeInTheDocument())
    })
})

describe('TreasuryPage — bookings tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['bookings', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { }, regularMembers: [] }))
    })

    it('shows bookings search input', async () => {
        await setupDefaultMocks()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByPlaceholderText('treasury.bookings.search')).toBeInTheDocument()
        })
    })

    it('shows expense entries in bookings', async () => {
        await setupWithData()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText('Getränke')).toBeInTheDocument()
        })
    })

    it('folds older months and opens them on tap', async () => {
        const { api } = await import('@/api/client.ts')
        await setupWithData()
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([
            { id: 1, amount: 5, description: 'Neu', date: '2026-03-10', created_at: '2026-03-10T10:00:00', updated_at: null },
            { id: 2, amount: 7, description: 'Alt', date: '2026-01-10', created_at: '2026-01-10T10:00:00', updated_at: null },
        ] as any)
        await renderTreasuryPage()
        await waitFor(() => expect(screen.getByText('Neu')).toBeInTheDocument())
        expect(screen.queryByText('Alt')).not.toBeInTheDocument()
        const seps = screen.getAllByTestId('booking-month-sep')
        fireEvent.click(seps[seps.length - 1])
        expect(await screen.findByText('Alt')).toBeInTheDocument()
    })

    it('shows a month separator with in/out sums and closing balance', async () => {
        await setupWithData()
        await renderTreasuryPage()
        await waitFor(() => {
            const seps = screen.getAllByTestId('booking-month-sep')
            expect(seps.length).toBeGreaterThan(0)
            expect(seps[0]).toHaveTextContent('treasury.bookings.monthClosing')
            expect(screen.getByText(/treasury\.bookings\.netAssets/)).toBeInTheDocument()
        })
    })

    it('shows member payment entries in bookings', async () => {
        await setupWithData()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText(/· Einzahlung/)).toBeInTheDocument()
        })
    })

    it('clear (✕) button resets a search left over from a deep link (e.g. Global Search)', async () => {
        await setupWithData()
        await renderTreasuryPage()
        await waitFor(() => expect(screen.getByText(/· Einzahlung/)).toBeInTheDocument())
        const searchInput = screen.getByPlaceholderText('treasury.bookings.search') as HTMLInputElement
        fireEvent.change(searchInput, { target: { value: 'Getränke' } })
        await waitFor(() => expect(screen.queryByText(/· Einzahlung/)).not.toBeInTheDocument())

        fireEvent.click(screen.getByLabelText('action.clear'))

        expect(searchInput.value).toBe('')
        await waitFor(() => expect(screen.getByText(/· Einzahlung/)).toBeInTheDocument())
    })

    it('admin sees add booking button', async () => {
        await setupDefaultMocks()
        await setupAsAdmin()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText(/treasury\.booking\.add/)).toBeInTheDocument()
        })
    })

    it('non-admin does not see add booking button', async () => {
        await setupDefaultMocks()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.queryByText(/treasury\.booking\.add/)).not.toBeInTheDocument()
        })
    })
})

describe('TreasuryPage — bookings deep-link (?q=)', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { }, regularMembers: [] }))
    })

    it('switches to the bookings tab and pre-fills the search from ?q= (used by GlobalSearch)', async () => {
        const setTabMock = vi.fn()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['bookings', setTabMock] as any)
        const hashParamsMod = await import('@/utils/hashParams.ts')
        const params = new URLSearchParams()
        params.set('q', 'Getränke')
        vi.mocked(hashParamsMod.getHashParams).mockReturnValueOnce(params)

        await setupWithData()
        await renderTreasuryPage()

        await waitFor(() => expect(setTabMock).toHaveBeenCalledWith('bookings'))
        await waitFor(() => {
            expect((screen.getByPlaceholderText('treasury.bookings.search') as HTMLInputElement).value).toBe('Getränke')
        })
        expect(hashParamsMod.clearHashParams).toHaveBeenCalled()
    })

    it('does nothing when there is no q param', async () => {
        const setTabMock = vi.fn()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['overview', setTabMock] as any)

        await setupDefaultMocks()
        await renderTreasuryPage()

        expect(setTabMock).not.toHaveBeenCalled()
    })
})

describe('TreasuryPage — my balance section', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['overview', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { }, regularMembers: [] }))
    })

    it('shows Ich badge for current user in debtors list', async () => {
        await setupWithData()
        await setupAsMember()
        await renderTreasuryPage()
        await waitFor(() => {
            // Hansi (member_id=5) has -5.50 balance — debtor — shows Ich badge
            expect(screen.getByText('common.me')).toBeInTheDocument()
        })
    })

    it('shows profile.reportPayment button when paypal configured and member has debt', async () => {
        // Override club mock to include paypal handle
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: { paypal_me: 'myhandle' } } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
        await setupAsMember()
        await renderTreasuryPage()
        await waitFor(() => {
            // paypal configured + member has debt → shows reportPayment button
            expect(screen.getByText('profile.reportPayment')).toBeInTheDocument()
        })
    })

    it('opens the own booking history with month separators from Mein Konto', async () => {
        const { api } = await import('@/api/client.ts')
        await setupWithData()
        vi.mocked(api.getMemberPayments).mockResolvedValue([
            { id: 1, amount: 10, note: 'Einzahlung', created_at: '2026-02-05T10:00:00', updated_at: null, date: null },
        ] as any)
        vi.mocked(api.getMemberPenalties).mockResolvedValue([] as any)
        await setupAsMember()
        await renderTreasuryPage()
        fireEvent.click(await screen.findByRole('button', { name: /treasury\.my\.title/ }))
        const header = screen.getByText('treasury.my.history')
        fireEvent.click(header)
        expect(await screen.findByTestId('statement-month-sep')).toBeInTheDocument()
        expect(screen.getByText('Einzahlung')).toBeInTheDocument()
    })
})

describe('TreasuryPage — overview clarity sections', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['overview', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { }, regularMembers: [] }))
    })

    it('shows money-flow breakdown rows under the cash hero', async () => {
        await setupWithData()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText(/treasury\.flow\.paidIn/)).toBeInTheDocument()
            expect(screen.getByText(/treasury\.flow\.expenses/)).toBeInTheDocument()
            // Hansi owes 5.50 → outstanding row is visible and adds to Kassenstand
            expect(screen.getByText(/treasury\.flow\.outstanding/)).toBeInTheDocument()
        })
    })

    it('hides outstanding row when nobody owes anything', async () => {
        await setupDefaultMocks()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText(/treasury\.flow\.paidIn/)).toBeInTheDocument()
        })
        expect(screen.queryByText(/treasury\.flow\.outstanding/)).not.toBeInTheDocument()
    })

    it('shows the My-account card with debt state for the current member', async () => {
        await setupWithData()
        await setupAsMember()
        await renderTreasuryPage()
        await waitFor(() => {
            // Hansi (regular_member_id=5) has −5.50 → owes
            expect(screen.getByRole('button', { name: /treasury\.my\.title/ })).toHaveTextContent('−5,50 €')
        })
    })

    it('shows credit state in the My-account card for a member with surplus', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue([
            { regular_member_id: 5, name: 'Hans', nickname: 'Hansi', balance: 7.00, payments_total: 12.00, penalty_total: 5.00 },
        ] as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
        await setupAsMember()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByRole('button', { name: /treasury\.my\.title/ })).toHaveTextContent('+7,00 €')
        })
    })

    it('does not show the My-account card without a linked member', async () => {
        await setupWithData()
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText(/treasury\.flow\.paidIn/)).toBeInTheDocument()
        })
        expect(screen.queryByText(/treasury\.my\.title/)).not.toBeInTheDocument()
    })

    it('renders paid-share progress bar for a debtor with partial payments', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue([
            { regular_member_id: 5, name: 'Hans', nickname: 'Hansi', balance: -5.00, payments_total: 5.00, penalty_total: 10.00 },
        ] as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
        const { container } = await renderTreasuryPage()
        await waitFor(() => screen.getByText('Hansi'))
        // 5 of 10 € penalties paid → a 50%-wide bar
        await waitFor(() => expect(container.querySelector('div[style*="width: 50%"]')).not.toBeNull())
    })
})

describe('TreasuryPage — booking sheet', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['bookings', vi.fn()] as any)
        await setupAsAdmin()
        await setupDefaultMocks()
    })

    it('opens booking sheet when + treasury.booking.add clicked', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('shows booking sheet title via testid', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => {
            expect(screen.getByTestId('sheet-title')).toBeInTheDocument()
        })
    })

    it('shows income/expense type selector in booking sheet', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => {
            expect(screen.getByText(/treasury\.booking\.expense/)).toBeInTheDocument()
        })
    })

    it('closes booking sheet when cancel clicked', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('close-sheet'))
        await waitFor(() => {
            expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
        })
    })

    it('shows amount and note inputs in booking sheet', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => {
            // booking sheet has description and amount inputs
            expect(screen.getByPlaceholderText(/treasury\.expense\.descPlaceholder/)).toBeInTheDocument()
        })
    })
})

describe('TreasuryPage — payment requests', () => {
    const PENDING_REQUESTS = [
        { id: 1, regular_member_id: 5, member_name: 'Hans', nickname: 'Hansi',
          amount: 5.50, note: 'Überweisung', status: 'pending', created_at: '2026-01-15T10:00:00' },
    ]

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['treasurer', vi.fn()] as any)
        await setupAsAdmin()
    })

    it('shows pending payment requests', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue(PENDING_REQUESTS as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText('paymentRequest.reports')).toBeInTheDocument()
        })
    })

    it('shows confirm button for pending request', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue(PENDING_REQUESTS as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText('paymentRequest.confirmPayment')).toBeInTheDocument()
        })
    })

    it('calls api.confirmPaymentRequest when confirm clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue(PENDING_REQUESTS as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
        vi.mocked(api.confirmPaymentRequest).mockResolvedValueOnce(undefined as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('paymentRequest.confirmPayment'))
        fireEvent.click(screen.getByText('paymentRequest.confirmPayment'))
        await waitFor(() => {
            expect(api.confirmPaymentRequest).toHaveBeenCalledWith(1)
        })
    })

    it('calls api.rejectPaymentRequest when reject clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue(PENDING_REQUESTS as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
        vi.mocked(api.rejectPaymentRequest).mockResolvedValueOnce(undefined as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('paymentRequest.reject'))
        fireEvent.click(screen.getByText('paymentRequest.reject'))
        await waitFor(() => {
            expect(api.rejectPaymentRequest).toHaveBeenCalledWith(1)
        })
    })
})

describe('TreasuryPage — accounts tab payment actions', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['accounts', vi.fn()] as any)
        await setupAsAdmin()
        await setupWithData()
    })

    it('shows member list in accounts tab', async () => {
        await renderTreasuryPage()
        await waitFor(() => {
            // Should show Hansi (has debt) in accounts tab
            expect(screen.getByText('Hansi')).toBeInTheDocument()
        })
    })

    it('shows record payment button after expanding member row', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberPayments).mockResolvedValue([])
        await renderTreasuryPage()
        // Click on a member row to expand it
        await waitFor(() => screen.getByText('Hansi'))
        fireEvent.click(screen.getByText('Hansi'))
        await waitFor(() => {
            expect(screen.getByText(/treasury\.payment\.record/)).toBeInTheDocument()
        })
    })

    it('opens payment sheet after expanding member and clicking record', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberPayments).mockResolvedValue([])
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('Hansi'))
        fireEvent.click(screen.getByText('Hansi'))
        await waitFor(() => screen.getByText(/treasury\.payment\.record/))
        fireEvent.click(screen.getByText(/treasury\.payment\.record/))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })
})

describe('TreasuryPage — bookings delete', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['bookings', vi.fn()] as any)
        await setupAsAdmin()
        await setupWithData()
    })

    it('shows delete button for expense in bookings', async () => {
        await renderTreasuryPage()
        await waitFor(() => {
            // Expense 'Getränke' should be shown — use regex since div also has badge span
            expect(screen.getByText(/Getränke/)).toBeInTheDocument()
        })
        // Row actions live in the ⋮ menu for admin
        expect(screen.getAllByLabelText(/^action\.more/).length).toBeGreaterThan(0)
    })

    it('calls api.deleteExpense when expense ✕ clicked and confirmed', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deleteExpense).mockResolvedValueOnce(undefined as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/Getränke/))
        // Merged order: payment(2026-01-12), expense(2026-01-10), payment(2026-01-05)
        // So expense is at index 1
        await clickMenuAction('action.delete', 1)
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('action.delete'))
        await waitFor(() => {
            expect(api.deleteExpense).toHaveBeenCalledWith(1, undefined)
        })
    })

    it('passes a typed reason through to api.deleteExpense', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deleteExpense).mockResolvedValueOnce(undefined as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/Getränke/))
        await clickMenuAction('action.delete', 1)
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.change(screen.getByPlaceholderText('treasury.expense.deleteReasonPlaceholder'), {
            target: {value: 'Doppelt erfasst'},
        })
        fireEvent.click(screen.getByText('action.delete'))
        await waitFor(() => {
            expect(api.deleteExpense).toHaveBeenCalledWith(1, 'Doppelt erfasst')
        })
    })
})

describe('TreasuryPage — bookings edit', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['bookings', vi.fn()] as any)
        await setupAsAdmin()
        await setupWithData()
    })

    it('shows edit buttons for admin in bookings', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/Getränke/))
        // Merged order: payment(2026-01-12), expense(2026-01-10), payment(2026-01-05)
        expect(screen.getAllByLabelText(/^action\.more/).length).toBe(3)
    })

    it('non-admin does not see edit buttons', async () => {
        await setupAsMember()
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/Getränke/))
        expect(screen.queryByLabelText(/^action\.more/)).not.toBeInTheDocument()
    })

    it('opens prefilled edit sheet for an expense and calls api.updateExpense on submit', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateExpense).mockResolvedValueOnce({ id: 1 } as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/Getränke/))
        await clickMenuAction('action.edit', 1) // expense row
        await waitFor(() => screen.getByTestId('sheet'))
        // Prefilled with current values
        expect(screen.getByDisplayValue('20.00')).toBeInTheDocument()
        expect(screen.getByDisplayValue('Getränke')).toBeInTheDocument()
        // Change amount and save
        fireEvent.change(screen.getByDisplayValue('20.00'), { target: { value: '25,00' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateExpense).toHaveBeenCalledWith(1, {
                amount: 25, description: 'Getränke', date: '2026-01-10', trip_id: null, category: null,
            })
        })
    })

    it('prefills trip, category and receipt of the expense linked to a payment', async () => {
        const { api } = await import('@/api/client.ts')
        const receipt = { id: 7, content_type: 'application/pdf', file_name: 'a.pdf', uploaded_at: null, uploaded_by_name: 'Admin', can_view: true }
        vi.mocked(api.getExpenses).mockResolvedValue([{ ...EXPENSES[0], id: 2, trip_id: 3, category: 'material', receipt }] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([{ ...PAYMENTS[0], club_expense: true, expense_id: 2 }] as any)
        vi.mocked(api.updateMemberPayment).mockResolvedValueOnce({ id: 10, expense_id: 2 } as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/Getränke/))
        await clickMenuAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        expect(screen.getByText('receipt.stored')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'treasury.category.material' })).toHaveAttribute('aria-pressed', 'true')
        fireEvent.click(screen.getByText('receipt.remove'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.removeReceipt).toHaveBeenCalledWith(2))
        expect(api.updateMemberPayment).toHaveBeenCalledWith(10, expect.objectContaining({ as_club_expense: true, trip_id: 3, category: 'material' }))
    })

    it('leaves trip and category alone when the linked expense is unknown', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getAllPayments).mockResolvedValue([{ ...PAYMENTS[0], club_expense: true }] as any)
        vi.mocked(api.updateMemberPayment).mockResolvedValueOnce({ id: 10 } as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/Getränke/))
        await clickMenuAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.updateMemberPayment).toHaveBeenCalled())
        const sent = vi.mocked(api.updateMemberPayment).mock.calls[0][1]
        expect(sent.trip_id).toBeUndefined()
        expect(sent.category).toBeUndefined()
    })

    it('opens prefilled edit sheet for a payment and calls api.updateMemberPayment on submit', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateMemberPayment).mockResolvedValueOnce({ id: 10 } as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/Getränke/))
        await clickMenuAction('action.edit', 0) // newest payment row (id 10, +15.00)
        await waitFor(() => screen.getByTestId('sheet'))
        expect(screen.getByDisplayValue('15.00')).toBeInTheDocument()
        fireEvent.change(screen.getByDisplayValue('15.00'), { target: { value: '10,00' } })
        fireEvent.change(screen.getByDisplayValue('Einzahlung'), { target: { value: 'Korrigiert' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateMemberPayment).toHaveBeenCalledWith(10, { amount: 10, note: 'Korrigiert', date: '2026-01-12', as_club_expense: false, trip_id: undefined })
        })
    })

    it('lets a deposit be turned into a Vereinsausgabe while editing', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateMemberPayment).mockResolvedValueOnce({ id: 10 } as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/Getränke/))
        await clickMenuAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByLabelText(/treasury.booking.asExpense/))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateMemberPayment).toHaveBeenCalledWith(10, expect.objectContaining({ as_club_expense: true }))
        })
    })

    it('sends a negative amount when withdrawal direction is selected', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateMemberPayment).mockResolvedValueOnce({ id: 10 } as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/Getränke/))
        await clickMenuAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        // Flip direction to withdrawal via the mocked ModeToggle option button
        fireEvent.click(screen.getByText('treasury.payment.withdrawal'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateMemberPayment).toHaveBeenCalledWith(10, { amount: -15, note: 'Einzahlung', date: '2026-01-12', as_club_expense: false, trip_id: undefined })
        })
    })
})

// ── additional coverage tests ──────────────────────────────────────────────────

describe('TreasuryPage — expense submit', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['bookings', vi.fn()] as any)
        await setupAsAdmin()
        await setupDefaultMocks()
    })

    async function fillExpense() {
        await renderTreasuryPage()
        fireEvent.click(await screen.findByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.change(screen.getAllByPlaceholderText('0,00')[0], { target: { value: '48' } })
        fireEvent.change(screen.getByPlaceholderText(/treasury\.expense\.descPlaceholder/), { target: { value: 'Bahn' } })
    }

    it('books the expense with its category, then uploads the receipt', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createExpense).mockResolvedValueOnce({ id: 101 } as any)
        vi.mocked(api.uploadReceipt).mockResolvedValueOnce({ id: 1 } as any)
        await fillExpense()
        fireEvent.click(screen.getByText('treasury.category.lane'))
        const file = new File(['x'], 'bon.pdf', { type: 'application/pdf' })
        fireEvent.change(screen.getByTestId('receipt-input'), { target: { files: [file] } })
        expect(api.uploadReceipt).not.toHaveBeenCalled()
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.uploadReceipt).toHaveBeenCalledWith(101, file))
        expect(api.createExpense).toHaveBeenCalledWith(expect.objectContaining({ amount: 48, category: 'lane' }))
    })

    it('has no category for income', async () => {
        await fillExpense()
        fireEvent.click(screen.getByText('treasury.category.lane'))
        fireEvent.click(screen.getByText('treasury.booking.income'))
        expect(screen.queryByTestId('expense-category')).not.toBeInTheDocument()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createExpense).mockResolvedValueOnce({ id: 101 } as any)
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.createExpense).toHaveBeenCalledWith(expect.objectContaining({ amount: -48, category: undefined })))
    })

    it('says so when only the receipt could not be saved', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast.tsx')
        vi.mocked(api.createExpense).mockResolvedValueOnce({ id: 101 } as any)
        vi.mocked(api.uploadReceipt).mockRejectedValueOnce(new Error('offline'))
        await fillExpense()
        fireEvent.change(screen.getByTestId('receipt-input'), { target: { files: [new File(['x'], 'b.pdf', { type: 'application/pdf' })] } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(showToast).toHaveBeenCalledWith('receipt.saveFailed', 'error'))
        expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
    })

    it('links a club expense to the chosen Kegelfahrt', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listTrips).mockResolvedValue([{ id: 3, date: '2026-09-01T00:00', end_date: null, destination: 'Winterberg' }] as any)
        vi.mocked(api.createExpense).mockResolvedValueOnce({ id: 101 } as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.change(screen.getAllByPlaceholderText('0,00')[0], { target: { value: '90' } })
        fireEvent.change(screen.getByPlaceholderText(/treasury\.expense\.descPlaceholder/), { target: { value: 'Bus' } })
        fireEvent.click(await screen.findByTestId('booking-trip-link'))
        fireEvent.change(await screen.findByLabelText('treasury.booking.trip'), { target: { value: '3' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.createExpense).toHaveBeenCalledWith(expect.objectContaining({ amount: 90, trip_id: 3 })))
    })

    it('calls api.createExpense on expense form submit', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createExpense).mockResolvedValueOnce({ id: 100, amount: 15.00, description: 'Test', note: 'Test', date: null, created_at: '2026-01-15T00:00:00', created_by: 1 } as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        // Fill amount — actual placeholder is "0,00" (German notation)
        const amountInputs = screen.getAllByPlaceholderText('0,00')
        fireEvent.change(amountInputs[0], { target: { value: '15,00' } })
        // Fill description
        const descInput = screen.getByPlaceholderText(/treasury\.expense\.descPlaceholder/)
        fireEvent.change(descInput, { target: { value: 'Test Ausgabe' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createExpense).toHaveBeenCalled()
        })
    })
})

describe('TreasuryPage — payment creation via accounts tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['accounts', vi.fn()] as any)
        await setupAsAdmin()
        await setupWithData()
    })

    it('calls api.createMemberPayment when payment form submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberPayments).mockResolvedValue([])
        vi.mocked(api.createMemberPayment).mockResolvedValueOnce({ id: 999, regular_member_id: 5, member_name: 'Hans', amount: 5.50, note: 'Test', created_at: '2026-01-16T00:00:00' } as any)
        await renderTreasuryPage()
        // Expand member row
        await waitFor(() => screen.getByText('Hansi'))
        fireEvent.click(screen.getByText('Hansi'))
        await waitFor(() => screen.getByText(/treasury\.payment\.record/))
        // The "record payment" button in the row opens the payment sheet
        const recordBtns = screen.getAllByText(/treasury\.payment\.record/)
        fireEvent.click(recordBtns[0])
        await waitFor(() => screen.getByTestId('sheet'))
        // Fill in amount (placeholder is "0,00") before submitting
        const amountInput = screen.getByPlaceholderText('0,00')
        fireEvent.change(amountInput, { target: { value: '5,50' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createMemberPayment).toHaveBeenCalled()
        })
    })
})

describe('TreasuryPage — member payment delete', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['accounts', vi.fn()] as any)
        await setupAsAdmin()
        await setupWithData()
    })

    it('shows individual member payments when row expanded', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberPayments).mockResolvedValue([
            { id: 50, regular_member_id: 5, member_name: 'Hans', amount: 5.00, note: 'Bareinzahlung', created_at: '2026-01-10T12:00:00' },
        ] as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('Hansi'))
        fireEvent.click(screen.getByText('Hansi'))
        await waitFor(() => {
            expect(screen.getByText('Bareinzahlung')).toBeInTheDocument()
        })
    })

    it('shows one summed penalty line per evening alongside payments', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberPayments).mockResolvedValue([
            { id: 50, amount: 5.00, note: 'Bareinzahlung', created_at: '2026-01-10T12:00:00', updated_at: null, date: null },
        ] as any)
        vi.mocked(api.getMemberPenalties).mockResolvedValue([
            { id: 1, amount: 1.00, icon: '🍺', penalty_type_name: 'Pudel', evening_id: 7, evening_date: '2026-01-05T20:00:00', is_absence: false, created_at: '2026-01-05T20:30:00' },
            { id: 2, amount: 2.50, icon: '🎳', penalty_type_name: 'Kranz', evening_id: 7, evening_date: '2026-01-05T20:00:00', is_absence: false, created_at: '2026-01-05T21:00:00' },
            { id: 3, amount: 2.00, icon: '🚪', penalty_type_name: 'Abwesend', evening_id: 8, evening_date: '2026-01-19T20:00:00', is_absence: true, created_at: '2026-01-19T23:00:00' },
        ] as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('Hansi'))
        fireEvent.click(screen.getByText('Hansi'))
        await waitFor(() => expect(screen.getAllByTestId('statement-evening')).toHaveLength(2))
        const rows = screen.getAllByTestId('statement-evening')
        // newest first: absence evening (19.01.), then the played evening (05.01.)
        expect(rows[0].textContent).toContain('treasury.statement.absence')
        expect(rows[0].textContent).toContain('−2,00')
        expect(rows[1].textContent).toContain('treasury.statement.evening')
        expect(rows[1].textContent).toContain('−3,50')
        expect(screen.queryByText('Pudel')).not.toBeInTheDocument()
        expect(screen.getByText('Bareinzahlung')).toBeInTheDocument()
    })
})

describe('TreasuryPage — guest balances tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['accounts', vi.fn()] as any)
        await setupAsAdmin()
    })

    it('shows guest balances when guests have debt', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([])
        vi.mocked(api.getPaymentRequests).mockResolvedValue([])
        vi.mocked(api.getMemberBalances).mockResolvedValue([])
        vi.mocked(api.getGuestBalances).mockResolvedValue([
            { regular_member_id: 99, name: 'Gast Peter', nickname: null, balance: -3.00, payments_total: 0, penalty_total: 3.00 },
        ] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([])
        vi.mocked(api.getAllPayments).mockResolvedValue([])
        vi.mocked(api.getMemberPayments).mockResolvedValue([])
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText('Gast Peter')).toBeInTheDocument()
        })
    })
})

describe('TreasuryPage — accounts tab layout', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['accounts', vi.fn()] as any)
        await setupAsAdmin()
        await setupDefaultMocks()
    })

    it('shows accounts search input on accounts tab', async () => {
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByPlaceholderText('treasury.accounts.search')).toBeInTheDocument()
        })
    })

    it('shows empty state when no member balances exist', async () => {
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText('treasury.noData')).toBeInTheDocument()
        })
    })
})

describe('TreasuryPage — accounts tab totals & share chart', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['accounts', vi.fn()] as any)
        await setupAsAdmin()
        await setupWithData()
    })

    // BALANCES: Admin +10 (credit), Hans/Hansi -5.50 (debt), Franz 0 (settled)

    it('shows total open and total paid across all accounts', async () => {
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText('treasury.accounts.totalOpen')).toBeInTheDocument()
            expect(screen.getByText('treasury.accounts.totalPaid')).toBeInTheDocument()
            expect(screen.getByText('5,50 €')).toBeInTheDocument() // total outstanding (Hansi only)
            expect(screen.getByText('10,00 €')).toBeInTheDocument() // total paid in (Admin's deposit)
        })
    })

    it('shows how much of what was paid is credit', async () => {
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText(/treasury\.creditLabel.*10,00/)).toBeInTheDocument()
        })
    })

    it('keeps the per-player share chart collapsed until tapped', async () => {
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText(/treasury\.accounts\.shareChart/)).toBeInTheDocument()
        })
        // Chart-specific "paid / total penalty" row for Hansi is not rendered while collapsed
        expect(screen.queryByText('0,00 € / 5,50 €')).not.toBeInTheDocument()

        fireEvent.click(screen.getByText(/treasury\.accounts\.shareChart/))

        await waitFor(() => {
            expect(screen.getByText('0,00 € / 5,50 €')).toBeInTheDocument()
        })
    })
})

describe('TreasuryPage — glance vs. analysis split', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['overview', vi.fn()] as any)
        await setupAsAdmin()
        await setupWithData()
    })

    it('keeps the player filter and the history graph off the glance level', async () => {
        const { container } = await renderTreasuryPage()
        await waitFor(() => expect(screen.getByTestId('glance-amount-paidIn')).toBeInTheDocument())

        // Filter + simulation are admin power tools — Analyse only
        expect(screen.queryByTestId('balance-filter')).not.toBeInTheDocument()
        // The history chart lives there too, so the glance carries no SVG plot
        expect(container.querySelector('svg [role="button"]')).toBeNull()
    })

    it('states the money flow on the glance without the itemised breakdown rows', async () => {
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByTestId('glance-amount-paidIn')).toHaveTextContent('+10,00 €')
            expect(screen.getByTestId('glance-amount-outstanding')).toHaveTextContent('5,50 €')
            // CountUp tweens the first real value in; on a loaded CI runner its landing timer can
            // fire later than waitFor's default 1s.
        }, {timeout: 4000})
        // The expandable per-booking rows are the Analyse tab's job
        expect(screen.queryByTestId('flow-amount-paidIn')).not.toBeInTheDocument()
    })

    it('keeps the glance figures unfiltered — the debtor list shows the whole club', async () => {
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByText('treasury.openLabel')).toBeInTheDocument()
            expect(screen.getByText('−5,50 €')).toBeInTheDocument()
        })
    })
})

describe('TreasuryPage — analysis tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['analysis', vi.fn()] as any)
        await setupAsAdmin()
        await setupWithData()
    })

    it('renders the filter, the itemised money flow and the history graph', async () => {
        await renderTreasuryPage()
        await waitFor(() => {
            expect(screen.getByTestId('balance-filter')).toBeInTheDocument()
            expect(screen.getByTestId('flow-amount-paidIn')).toHaveTextContent('+10,00 €')
            expect(screen.getByText(/treasury\.history\.heading/)).toBeInTheDocument()
        })
    })

    it('expands a flow row into the bookings behind it', async () => {
        await renderTreasuryPage()
        await waitFor(() => expect(screen.getByTestId('flow-amount-paidIn')).toBeInTheDocument())

        // Collapsed: the contributing member is not listed yet
        expect(screen.queryByText('Getränke')).not.toBeInTheDocument()

        fireEvent.click(screen.getByText(/treasury\.flow\.expenses/))
        await waitFor(() => expect(screen.getByText('Getränke')).toBeInTheDocument())
    })

    it('shows the club cash figure the flow rows add up to', async () => {
        await renderTreasuryPage()
        // paid-in 10,00 − credit 10,00 − expenses 20,00 + outstanding 5,50 = −14,50 €
        await waitFor(() => expect(screen.getByTestId('analysis-cash')).toHaveTextContent('−14,50 €'))
    })
})

describe('TreasuryPage — balance filter by players (analysis tab)', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['analysis', vi.fn()] as any)
        await setupAsAdmin()
        await setupWithData()
    })

    // BALANCES: Admin +10 (paid 10), Hansi -5.50 (paid 0, penalties 5.50), Franz 0.
    // → paid-in 10,00 €, outstanding 5,50 €. The filter scopes the Analyse tab's own
    // figures; the Übersicht keeps showing the club's real numbers regardless.

    it('shows the member chips right away — no collapse to tap through', async () => {
        await renderTreasuryPage()
        await waitFor(() => {
            expect(within(screen.getByTestId('balance-filter')).getByText('Hansi')).toBeInTheDocument()
        })
    })

    it('shows an active-count badge and a clear button once a member is selected', async () => {
        await renderTreasuryPage()
        const scope = within(screen.getByTestId('balance-filter'))
        expect(scope.queryByTestId('balance-filter-active')).not.toBeInTheDocument()
        expect(scope.queryByTestId('balance-filter-clear')).not.toBeInTheDocument()

        await waitFor(() => expect(scope.getByText('Hansi')).toBeInTheDocument())
        fireEvent.click(scope.getByText('Hansi'))

        await waitFor(() => expect(scope.getByTestId('balance-filter-active')).toHaveTextContent('1'))
        expect(scope.getByTestId('balance-filter-clear')).toBeInTheDocument()
    })

    it('clear button resets the filter back to the full figures', async () => {
        await renderTreasuryPage()
        const scope = within(screen.getByTestId('balance-filter'))
        await waitFor(() => expect(scope.getByText('Hansi')).toBeInTheDocument())

        fireEvent.click(scope.getByText('Hansi'))
        await waitFor(() => expect(screen.queryByTestId('flow-amount-outstanding')).not.toBeInTheDocument())

        fireEvent.click(scope.getByTestId('balance-filter-clear'))
        await waitFor(() => {
            expect(screen.getByTestId('flow-amount-outstanding')).toHaveTextContent('5,50 €')
            expect(scope.queryByTestId('balance-filter-active')).not.toBeInTheDocument()
        })
    })

    it('does not show the option checkboxes until a member is selected', async () => {
        await renderTreasuryPage()
        const scope = within(screen.getByTestId('balance-filter'))
        await waitFor(() => expect(scope.getByText('Hansi')).toBeInTheDocument())
        expect(scope.queryByTestId('balance-filter-options')).not.toBeInTheDocument()
    })

    it('write-off (always on) drops a selected debtor\'s outstanding balance', async () => {
        await renderTreasuryPage()
        await waitFor(() => expect(screen.getByTestId('flow-amount-outstanding')).toHaveTextContent('5,50 €'))

        const scope = within(screen.getByTestId('balance-filter'))
        fireEvent.click(scope.getByText('Hansi'))

        // Nothing outstanding left → the whole row drops out of the flow breakdown
        await waitFor(() => expect(screen.queryByTestId('flow-amount-outstanding')).not.toBeInTheDocument())
    })

    it('only-selected restricts the figures to just the selected member', async () => {
        await renderTreasuryPage()
        await waitFor(() => expect(screen.getByTestId('flow-amount-paidIn')).toHaveTextContent('+10,00 €'))

        const scope = within(screen.getByTestId('balance-filter'))
        fireEvent.click(scope.getByText('Hansi'))
        await waitFor(() => expect(scope.getByText('treasury.balanceFilter.simHeading')).toBeInTheDocument())
        fireEvent.click(scope.getByText('treasury.balanceFilter.simHeading'))
        await waitFor(() => expect(scope.getByTestId('balance-opt-only')).toBeInTheDocument())
        fireEvent.click(scope.getByTestId('balance-opt-only'))

        // Only Hansi is in scope: their debt stays (only-mode writes nothing off), but
        // the till-wide Admin deposit drops out of paid-in.
        await waitFor(() => expect(screen.getByTestId('flow-amount-paidIn')).toHaveTextContent('+0,00 €'))
        expect(screen.getByTestId('flow-amount-outstanding')).toHaveTextContent('5,50 €')
    })

    it('deselecting a member reverts the figures to the full totals', async () => {
        await renderTreasuryPage()
        const scope = within(screen.getByTestId('balance-filter'))
        await waitFor(() => expect(scope.getByText('Hansi')).toBeInTheDocument())

        fireEvent.click(scope.getByText('Hansi'))
        await waitFor(() => expect(screen.queryByTestId('flow-amount-outstanding')).not.toBeInTheDocument())

        fireEvent.click(scope.getByText('Hansi'))
        await waitFor(() => expect(screen.getByTestId('flow-amount-outstanding')).toHaveTextContent('5,50 €'))
    })

    it('write-off leaves the paid-in figure unaffected (money already received stays real)', async () => {
        await renderTreasuryPage()
        await waitFor(() => expect(screen.getByTestId('flow-amount-paidIn')).toHaveTextContent('+10,00 €'))

        const scope = within(screen.getByTestId('balance-filter'))
        fireEvent.click(scope.getByText('Hansi'))

        await waitFor(() => expect(screen.queryByTestId('flow-amount-outstanding')).not.toBeInTheDocument())
        expect(screen.getByTestId('flow-amount-paidIn')).toHaveTextContent('+10,00 €')
    })

    it('refund option removes the selected member\'s already-paid money from paid-in', async () => {
        const { api } = await import('@/api/client.ts')
        // Hansi paid 8 (in credit), so refunding removes it from the till's paid-in figure.
        vi.mocked(api.getMemberBalances).mockResolvedValue([
            { regular_member_id: 5, name: 'Hans', nickname: 'Hansi', balance: 3.00, payments_total: 8.00, penalty_total: 5.00 },
            { regular_member_id: 6, name: 'Franz', nickname: null, balance: 0.00, payments_total: 0, penalty_total: 0 },
        ] as any)
        await renderTreasuryPage()
        await waitFor(() => expect(screen.getByTestId('flow-amount-paidIn')).toHaveTextContent('+8,00 €'))

        const scope = within(screen.getByTestId('balance-filter'))
        await waitFor(() => expect(scope.getByText('Hansi')).toBeInTheDocument())
        fireEvent.click(scope.getByText('Hansi'))
        fireEvent.click(scope.getByText('treasury.balanceFilter.simHeading'))
        fireEvent.click(scope.getByTestId('balance-opt-refund'))

        await waitFor(() => expect(screen.getByTestId('flow-amount-paidIn')).toHaveTextContent('+0,00 €'))
    })

    it('settle-share option shows the selected member\'s 1/n share (other income − expenses)', async () => {
        const { api } = await import('@/api/client.ts')
        // expensesGross 12, otherIncome 30 → per-member share over 3 members = (30 − 12)/3 = 6.
        vi.mocked(api.getExpenses).mockResolvedValue([
            { id: 1, amount: 12.00, description: 'Ausgabe', note: null, date: null, created_at: '2026-01-10T10:00:00', updated_at: null, created_by: 1 },
            { id: 2, amount: -30.00, description: 'Zuschuss', note: null, date: null, created_at: '2026-01-11T10:00:00', updated_at: null, created_by: 1 },
        ] as any)
        await renderTreasuryPage()
        const scope = within(screen.getByTestId('balance-filter'))
        await waitFor(() => expect(scope.getByText('Hansi')).toBeInTheDocument())
        fireEvent.click(scope.getByText('Hansi'))
        fireEvent.click(scope.getByText('treasury.balanceFilter.simHeading'))
        fireEvent.click(scope.getByTestId('balance-opt-share'))

        // A positive share is a payout — the row shows it leaving the till.
        await waitFor(() => expect(screen.getByTestId('flow-amount-share')).toHaveTextContent('−6,00 €'))
    })
})

describe('TreasuryPage — balance-history chart point clustering', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['analysis', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { }, regularMembers: [] }))
    })

    async function setupSameDayPayments() {
        const now = new Date()
        const morning = new Date(now.getFullYear(), now.getMonth(), 1, 9, 0, 0)
        const afternoon = new Date(now.getFullYear(), now.getMonth(), 1, 15, 0, 0)
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([
            { id: 30, regular_member_id: 1, member_name: 'Admin', amount: 10.00, note: null, created_at: morning.toISOString() },
            { id: 31, regular_member_id: 5, member_name: 'Hans', amount: 5.00, note: null, created_at: afternoon.toISOString() },
        ] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
    }

    it('collapses two same-day bookings into a single clickable marker', async () => {
        await setupSameDayPayments()
        const { container } = await renderTreasuryPage()
        await waitFor(() => {
            expect(container.querySelectorAll('svg [role="button"]').length).toBeGreaterThan(0)
        })
        expect(container.querySelectorAll('svg [role="button"]').length).toBe(1)
    })

    it('shows every clustered entry in the details view when the marker is clicked', async () => {
        await setupSameDayPayments()
        const { container } = await renderTreasuryPage()
        await waitFor(() => expect(container.querySelectorAll('svg [role="button"]').length).toBe(1))

        fireEvent.click(container.querySelector('svg [role="button"]')!)

        await waitFor(() => {
            const detail = within(screen.getByTestId('history-detail'))
            expect(detail.getByText('Admin')).toBeInTheDocument()
            expect(detail.getByText('Hans')).toBeInTheDocument()
        })
    })
})

describe('TreasuryPage — balance-history chart debt points & scroll', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['analysis', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { }, regularMembers: [] }))
    })

    async function setupDebtTimeline(checkpoints: { ts: string; total_debt: number }[]) {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
        vi.mocked(api.getTreasuryDebtTimeline).mockResolvedValue(checkpoints as any)
    }

    // The club-wide "incl. debt" overlay points used to be non-clickable; they now open a detail
    // that names the debt kind and shows the change in outstanding debt.
    it('renders clickable debt-overlay markers and shows the debt kind in the detail', async () => {
        const now = new Date()
        const day = (h: number) => new Date(now.getFullYear(), now.getMonth(), 2, h, 0, 0).toISOString()
        // Two checkpoints on the same calendar day → one overlay cluster (2 entries).
        await setupDebtTimeline([
            { ts: day(9), total_debt: 20 },
            { ts: day(15), total_debt: 50 },
        ])
        const { container } = await renderTreasuryPage()
        await waitFor(() => {
            expect(container.querySelectorAll('svg [role="button"]').length).toBe(1)
        })

        fireEvent.click(container.querySelector('svg [role="button"]')!)

        await waitFor(() => {
            const detail = within(screen.getByTestId('history-detail'))
            // Two debt rows, each labelled with the debt kind (i18n key in tests) and its delta.
            expect(detail.getAllByText('treasury.history.kindDebt').length).toBe(2)
            expect(detail.getByText('20,00 €')).toBeInTheDocument()
            expect(detail.getByText('30,00 €')).toBeInTheDocument()
        })
    })

    it('labels a club-scope debt point with the attributed member name', async () => {
        const now = new Date()
        const day = (h: number) => new Date(now.getFullYear(), now.getMonth(), 4, h, 0, 0).toISOString()
        await setupDebtTimeline([
            { ts: day(9), total_debt: 20, member_name: 'Anna' } as any,
            { ts: day(15), total_debt: 50, member_name: 'Ben' } as any,
        ])
        const { container } = await renderTreasuryPage()
        await waitFor(() => expect(container.querySelectorAll('svg [role="button"]').length).toBe(1))

        fireEvent.click(container.querySelector('svg [role="button"]')!)

        await waitFor(() => {
            const detail = within(screen.getByTestId('history-detail'))
            expect(detail.getByText('Anna')).toBeInTheDocument()
            expect(detail.getByText('Ben')).toBeInTheDocument()
        })
    })

    it('makes the detail list scrollable when a cluster has many entries', async () => {
        const now = new Date()
        const checkpoints = Array.from({ length: 12 }, (_, i) => ({
            ts: new Date(now.getFullYear(), now.getMonth(), 3, 8 + i, 0, 0).toISOString(),
            total_debt: (i + 1) * 5,
        }))
        await setupDebtTimeline(checkpoints)
        const { container } = await renderTreasuryPage()
        await waitFor(() => expect(container.querySelectorAll('svg [role="button"]').length).toBe(1))

        fireEvent.click(container.querySelector('svg [role="button"]')!)

        await waitFor(() => {
            const detail = screen.getByTestId('history-detail')
            expect(detail.className).toContain('overflow-y-auto')
            expect(detail.className).toContain('max-h-40')
        })
    })
})

describe('TreasuryPage — balance-history chart member three-line view', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['analysis', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { }, regularMembers: [] }))
    })

    it('draws a third penalties line with its own legend in the member scope', async () => {
        const now = new Date()
        const day = (n: number, h: number) => new Date(now.getFullYear(), now.getMonth(), n, h, 0, 0).toISOString()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([
            { id: 40, amount: 12.0, note: null, created_at: day(2, 9), updated_at: null, date: null },
        ] as any)
        vi.mocked(api.getMemberPenalties).mockResolvedValue([
            { id: 50, amount: 5.0, icon: '⏰', penalty_type_name: 'Verspätet', evening_id: 1, evening_date: null, is_absence: false, created_at: day(3, 9) },
        ] as any)

        const { getByText, getAllByText } = await renderTreasuryPage()

        // Switch the graph scope from Kasse (club) to Mitglied (member).
        await waitFor(() => expect(getByText('treasury.history.scopeMember')).toBeInTheDocument())
        fireEvent.click(getByText('treasury.history.scopeMember'))

        // The member view carries three legend entries: paid in, penalties, balance.
        await waitFor(() => {
            expect(getAllByText('treasury.history.actualMember').length).toBeGreaterThan(0)
            expect(getAllByText('treasury.history.penaltiesMember').length).toBeGreaterThan(0)
            expect(getAllByText('treasury.history.virtualMember').length).toBeGreaterThan(0)
        })
    })
})

// ── additional coverage: booking sheet member picker (lines 1010-1013) ────────

describe('TreasuryPage — booking sheet member picker', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['bookings', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        // Provide regular members so member picker shows buttons
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: ADMIN_USER,
            regularMembers: REGULAR_MEMBERS,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        // Balances must include the regular_member_ids that match REGULAR_MEMBERS
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
    })

    it('shows member picker buttons in booking sheet', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        // Should show the Club button and Hansi (from BALANCES + REGULAR_MEMBERS)
        expect(screen.getByText(/treasury\.booking\.club/)).toBeInTheDocument()
        // 'Hansi' is the nickname for regular_member_id=5
        expect(screen.getByText('Hansi')).toBeInTheDocument()
    })

    it('clicking member in picker switches direction label to deposit/withdrawal', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        // Click member button to select a member as booking target
        fireEvent.click(screen.getByText('Hansi'))
        // ModeToggle receives member-specific options: deposit / withdrawal
        expect(screen.getByText(/treasury\.payment\.deposit/)).toBeInTheDocument()
        expect(screen.getByText(/treasury\.payment\.withdrawal/)).toBeInTheDocument()
    })

    it('clicking club button restores expense/income direction labels', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        // First click Hansi to go to member mode
        fireEvent.click(screen.getByText('Hansi'))
        // Then click Club to go back
        // There may be two elements matching treasury.booking.club (sheet title + button)
        const clubBtns = screen.getAllByText(/treasury\.booking\.club/)
        fireEvent.click(clubBtns[clubBtns.length - 1])
        // Should show expense / income options again
        expect(screen.getByText(/treasury\.booking\.expense/)).toBeInTheDocument()
        expect(screen.getByText(/treasury\.booking\.income/)).toBeInTheDocument()
    })

    it('submits member payment when member selected in booking sheet', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createMemberPayment).mockResolvedValueOnce({ id: 200, regular_member_id: 5, member_name: 'Hans', amount: 10, note: null, created_at: null } as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        // Select Hansi as booking target
        fireEvent.click(screen.getByText('Hansi'))
        // Fill amount
        const amountInputs = screen.getAllByPlaceholderText('0,00')
        fireEvent.change(amountInputs[0], { target: { value: '10,00' } })
        // Submit
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createMemberPayment).toHaveBeenCalled()
        })
    })

    it('offers "book as club expense" for member deposits and sends the flag', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createMemberPayment).mockResolvedValueOnce({ id: 201, amount: 30, note: 'Bahn', created_at: null, date: null } as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        expect(screen.queryByText('treasury.booking.asExpense')).not.toBeInTheDocument()
        fireEvent.click(screen.getByText('Hansi'))
        fireEvent.click(screen.getByLabelText(/treasury\.booking\.asExpense/))
        fireEvent.change(screen.getAllByPlaceholderText('0,00')[0], { target: { value: '30,00' } })
        fireEvent.change(screen.getByPlaceholderText('treasury.payment.notePlaceholder'), { target: { value: 'Bahn' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createMemberPayment).toHaveBeenCalledWith(expect.objectContaining({ amount: 30, note: 'Bahn', as_club_expense: true }))
        })
    })
})

// ── additional coverage: booking sheet date input (line 1058) ──────────────────

describe('TreasuryPage — booking sheet date input for club expense', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['bookings', vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(true)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: ADMIN_USER,
            regularMembers: REGULAR_MEMBERS,
        }))
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue([] as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
    })

    it('shows date input when club is selected as booking target', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        // Club is default target → date input should be visible
        const dateLabel = screen.getByText('treasury.expense.date')
        expect(dateLabel).toBeInTheDocument()
        // The date input element
        const dateInput = screen.getByDisplayValue(/^\d{4}-\d{2}-\d{2}$/)
        expect(dateInput).toBeInTheDocument()
    })

    it('date input stays visible when a member is selected as booking target', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        // Select Hansi (member) — date input can still be used to backdate the payment
        fireEvent.click(screen.getByText('Hansi'))
        expect(screen.getByText('treasury.expense.date')).toBeInTheDocument()
    })

    it('passes the custom date to api.createExpense when date changed', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createExpense).mockResolvedValueOnce({ id: 101, amount: 20, description: 'Test', note: 'Test', date: '2026-03-15', created_at: null, created_by: 1 } as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        // Change date
        const dateInput = screen.getByDisplayValue(/^\d{4}-\d{2}-\d{2}$/)
        fireEvent.change(dateInput, { target: { value: '2026-03-15' } })
        // Fill amount and description
        const amountInput = screen.getAllByPlaceholderText('0,00')[0]
        fireEvent.change(amountInput, { target: { value: '20,00' } })
        const descInput = screen.getByPlaceholderText(/treasury\.expense\.descPlaceholder/)
        fireEvent.change(descInput, { target: { value: 'Custom Date Expense' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createExpense).toHaveBeenCalledWith(expect.objectContaining({
                date: '2026-03-15',
                description: 'Custom Date Expense',
            }))
        })
    })
})

// ── additional coverage: payment sheet ModeToggle + note input (lines 960-970, 984) ──

describe('TreasuryPage — payment sheet interaction', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['accounts', vi.fn()] as any)
        await setupAsAdmin()
        await setupWithData()
    })

    it('switches payment mode to withdrawal when ModeToggle onChange fires', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberPayments).mockResolvedValue([])
        await renderTreasuryPage()
        // Open payment sheet via member row
        await waitFor(() => screen.getByText('Hansi'))
        fireEvent.click(screen.getByText('Hansi'))
        await waitFor(() => screen.getByText(/treasury\.payment\.record/))
        const recordBtns = screen.getAllByText(/treasury\.payment\.record/)
        fireEvent.click(recordBtns[0])
        await waitFor(() => screen.getByTestId('sheet'))
        // Click the withdrawal ModeToggle option
        const withdrawalBtn = screen.getByText(/treasury\.payment\.withdrawal/)
        fireEvent.click(withdrawalBtn)
        // Mode has switched — withdrawal label is still visible
        expect(screen.getByText(/treasury\.payment\.withdrawal/)).toBeInTheDocument()
    })

    it('updates payment note input onChange', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberPayments).mockResolvedValue([])
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('Hansi'))
        fireEvent.click(screen.getByText('Hansi'))
        await waitFor(() => screen.getByText(/treasury\.payment\.record/))
        const recordBtns = screen.getAllByText(/treasury\.payment\.record/)
        fireEvent.click(recordBtns[0])
        await waitFor(() => screen.getByTestId('sheet'))
        // Fill payment note
        const noteInput = screen.getByPlaceholderText('treasury.payment.notePlaceholder')
        fireEvent.change(noteInput, { target: { value: 'Test Notiz' } })
        expect(noteInput).toHaveValue('Test Notiz')
    })
})

// ── additional coverage: booking direction ModeToggle onChange (line 1030) ──────

describe('TreasuryPage — booking direction toggle via ModeToggle', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['bookings', vi.fn()] as any)
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue([] as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
    })

    it('calls setBookingDirection via ModeToggle onChange in booking sheet', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        // Default is club booking → shows income/expense options
        // Click the income option via the ModeToggle
        const incomeBtn = screen.getByText(/treasury\.booking\.income/)
        fireEvent.click(incomeBtn)
        // Direction is now 'in' — income label still visible
        expect(screen.getByText(/treasury\.booking\.income/)).toBeInTheDocument()
    })
})

// ── downloadReport button ──────────────────────────────────────────────────────
describe('TreasuryPage — downloadReport', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['treasurer', vi.fn()] as any)
        await setupAsAdmin()
        await setupDefaultMocks()
    })

    it('shows export button for admin', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/report\.export/))
        expect(screen.getByText(/report\.export/)).toBeInTheDocument()
    })

    it('calls api.downloadReport when export button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.downloadReport).mockResolvedValueOnce(undefined as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/report\.export/))
        fireEvent.click(screen.getByText(/report\.export/))
        await waitFor(() => screen.getByText('submit-sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.downloadReport).toHaveBeenCalled())
    })

    it('shows year select for admin', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/report\.export/))
        fireEvent.click(screen.getByText(/report\.export/))
        await waitFor(() => screen.getByText(/report\.yearAll/))
        expect(screen.getByText(/report\.yearAll/)).toBeInTheDocument()
    })
})

// ── remindDebtors button ───────────────────────────────────────────────────────
describe('TreasuryPage — remindDebtors button', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['treasurer', vi.fn()] as any)
        await setupAsAdmin()
    })

    it('shows remind debtors button when debtors exist', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue([
            { regular_member_id: 5, name: 'Hans', nickname: null, balance: -5.00, payments_total: 0, penalty_total: 5.00 }
        ] as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.remindDebtors/))
        expect(screen.getByText(/treasury\.remindDebtors/)).toBeInTheDocument()
    })

    it('calls api.remindDebtors when remind button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue([
            { regular_member_id: 5, name: 'Hans', nickname: null, balance: -5.00, payments_total: 0, penalty_total: 5.00 }
        ] as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
        vi.mocked(api.remindDebtors).mockResolvedValueOnce(undefined as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.remindDebtors/))
        fireEvent.click(screen.getByText(/treasury\.remindDebtors/))
        await waitFor(() => expect(api.remindDebtors).toHaveBeenCalled())
    })
})

// ── settle payment button ──────────────────────────────────────────────────────
describe('TreasuryPage — settle payment (Kassenwart tab)', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['treasurer', vi.fn()] as any)
        await setupAsAdmin()
    })

    it('offers settling in the menu next to the debtor name', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue([
            { regular_member_id: 5, name: 'Hans', nickname: 'Hansi', balance: -5.00, payments_total: 0, penalty_total: 5.00 }
        ] as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
        await renderTreasuryPage()
        fireEvent.click(await screen.findByLabelText('action.more: Hansi'))
        expect(await screen.findByText('treasury.payment.settle')).toBeInTheDocument()
    })
})

// ── Error handling tests ───────────────────────────────────────────────────────

describe('TreasuryPage — error handlers', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['treasurer', vi.fn()] as any)
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue(EXPENSES as any)
        vi.mocked(api.getAllPayments).mockResolvedValue(PAYMENTS as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
    })

    it('calls toastError when downloadReport fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.downloadReport).mockRejectedValueOnce(new Error('export failed'))
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('report.export'))
        fireEvent.click(screen.getByText('report.export'))
        await waitFor(() => screen.getByText('submit-sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })

    it('calls toastError when remindDebtors fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.getMemberBalances).mockResolvedValue([
            { regular_member_id: 5, name: 'Hans', nickname: 'Hansi', balance: -5.00, payments_total: 0, penalty_total: 5.00 }
        ] as any)
        vi.mocked(api.remindDebtors).mockRejectedValueOnce(new Error('remind failed'))
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('treasury.remindDebtors'))
        fireEvent.click(screen.getByText('treasury.remindDebtors'))
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })

    it('changes exportYear select value', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('report.export'))
        fireEvent.click(screen.getByText('report.export'))
        await waitFor(() => screen.getAllByRole('combobox').length > 0)
        const yearSelect = screen.getAllByRole('combobox')[0] as HTMLSelectElement
        const currentYear = new Date().getFullYear()
        fireEvent.change(yearSelect, { target: { value: String(currentYear) } })
        expect(yearSelect.value).toBe(String(currentYear))
    })

    it('year select only lists years with bookings, not a hardcoded range', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('report.export'))
        fireEvent.click(screen.getByText('report.export'))
        await waitFor(() => screen.getAllByRole('combobox').length > 0)
        const yearSelect = screen.getAllByRole('combobox')[0] as HTMLSelectElement
        const optionValues = Array.from(yearSelect.options).map(o => o.value)
        // EXPENSES + PAYMENTS fixtures are all dated 2026 — only that year (plus the "all" option) should appear.
        expect(optionValues).toEqual(['', '2026'])
    })

    it('changes exportFormat select value', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('report.export'))
        fireEvent.click(screen.getByText('report.export'))
        await waitFor(() => screen.getAllByRole('combobox').length > 0)
        const selects = screen.getAllByRole('combobox')
        const formatSelect = selects[1] as HTMLSelectElement
        fireEvent.change(formatSelect, { target: { value: 'pdf' } })
        expect(formatSelect.value).toBe('pdf')
    })
})

describe('TreasuryPage — confirmPaymentRequest error', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['treasurer', vi.fn()] as any)
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([
            { id: 10, regular_member_id: 5, member_name: 'Hans', amount: 5.00, status: 'pending', created_at: '2026-01-01' }
        ] as any)
    })

    it('calls toastError when confirmPaymentRequest fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.confirmPaymentRequest).mockRejectedValueOnce(new Error('confirm failed'))
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('paymentRequest.confirmPayment'))
        fireEvent.click(screen.getByText('paymentRequest.confirmPayment'))
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })

    it('calls toastError when rejectPaymentRequest fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.rejectPaymentRequest).mockRejectedValueOnce(new Error('reject failed'))
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('paymentRequest.reject'))
        fireEvent.click(screen.getByText('paymentRequest.reject'))
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })
})

describe('TreasuryPage — deletePayment error', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['accounts', vi.fn()] as any)
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([
            { id: 20, amount: 10.00, note: 'Test Payment', created_at: '2026-01-01T00:00:00' }
        ] as any)
    })

    it('calls toastError when deleteMemberPayment fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.deleteMemberPayment).mockRejectedValueOnce(new Error('delete failed'))
        await renderTreasuryPage()
        // Expand Admin member row to show payments
        await waitFor(() => screen.getByText('Admin'))
        fireEvent.click(screen.getByText('Admin'))
        await waitFor(() => screen.getByText('Test Payment'))
        await clickMenuAction('action.delete', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('action.delete'))
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })
})

describe('TreasuryPage — submitPayment error', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['treasurer', vi.fn()] as any)
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
    })

    it('calls toastError when createMemberPayment fails in payment sheet', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.createMemberPayment).mockRejectedValueOnce(new Error('payment failed'))
        await renderTreasuryPage()
        // Hansi has negative balance (-5.50) → shows in debtors section with settle in its menu (Kassenwart tab)
        await screen.findByLabelText('action.more: Hansi')
        await clickMenuAction('treasury.payment.settle')
        await waitFor(() => screen.getByTestId('sheet'))
        // Amount is pre-filled with abs(balance), just submit
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })
})

describe('TreasuryPage — bookingSheet submitBooking error', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['bookings', vi.fn()] as any)
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue(BALANCES as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([] as any)
        vi.mocked(api.getExpenses).mockResolvedValue(EXPENSES as any)
        vi.mocked(api.getAllPayments).mockResolvedValue(PAYMENTS as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
    })

    it('calls toastError when createExpense fails in booking sheet', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.createExpense).mockRejectedValueOnce(new Error('expense failed'))
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/treasury\.booking\.add/))
        fireEvent.click(screen.getByText(/treasury\.booking\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        // Fill amount (placeholder "0,00") and note (required for club expense)
        fireEvent.change(screen.getByPlaceholderText('0,00'), { target: { value: '25.00' } })
        fireEvent.change(screen.getByPlaceholderText('treasury.expense.descPlaceholder'), { target: { value: 'Test Expense' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })

    it('shows filteredBookings search and filters entries', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('Getränke'))
        const searchInput = screen.getByPlaceholderText(/treasury\.bookings\.search/)
        fireEvent.change(searchInput, { target: { value: 'Admin' } })
        await waitFor(() => {
            expect(screen.getByText('Admin')).toBeInTheDocument()
        })
    })
})

describe('TreasuryPage — delete payment in bookings tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['bookings', vi.fn()] as any)
        await setupAsAdmin()
        await setupWithData()
    })

    it('calls api.deleteMemberPayment when payment ✕ clicked in bookings and confirmed', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deleteMemberPayment).mockResolvedValueOnce(undefined as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/· Einzahlung/))
        // Sorted by date desc: payment(2026-01-12), expense(2026-01-10), payment(2026-01-05)
        // deleteBtns[0] is payment id=10
        await clickMenuAction('action.delete', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('action.delete'))
        await waitFor(() => {
            expect(api.deleteMemberPayment).toHaveBeenCalledWith(10, undefined)
        })
    })

    it('passes a typed reason through to api.deleteMemberPayment', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deleteMemberPayment).mockResolvedValueOnce(undefined as any)
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/· Einzahlung/))
        await clickMenuAction('action.delete', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.change(screen.getByPlaceholderText('treasury.payment.deleteReasonPlaceholder'), {
            target: {value: 'Tippfehler'},
        })
        fireEvent.click(screen.getByText('action.delete'))
        await waitFor(() => {
            expect(api.deleteMemberPayment).toHaveBeenCalledWith(10, 'Tippfehler')
        })
    })
})

describe('TreasuryPage — guest accounts settle button', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['accounts', vi.fn()] as any)
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
        vi.mocked(api.getMyPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([] as any)
        vi.mocked(api.getMemberBalances).mockResolvedValue([] as any)
        vi.mocked(api.getGuestBalances).mockResolvedValue([
            { regular_member_id: 99, name: 'Gast Peter', nickname: null, balance: -3.00, payments_total: 0, penalty_total: 3.00 },
        ] as any)
        vi.mocked(api.getExpenses).mockResolvedValue([] as any)
        vi.mocked(api.getAllPayments).mockResolvedValue([] as any)
        vi.mocked(api.getMemberPayments).mockResolvedValue([] as any)
    })

    it('opens payment sheet when guest settle button clicked', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('Gast Peter'))
        await clickMenuAction('treasury.payment.settle')
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('closes payment sheet when onClose clicked', async () => {
        await renderTreasuryPage()
        await waitFor(() => screen.getByText('Gast Peter'))
        await clickMenuAction('treasury.payment.settle')
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('close-sheet'))
        await waitFor(() => {
            expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
        })
    })
})

describe('TreasuryPage — delete confirmation sheets', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['bookings', vi.fn()] as any)
        await setupAsAdmin()
        await setupWithData()
    })

    it('clicking expense ✕ opens the confirm sheet without calling deleteExpense', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/Getränke/))
        await clickMenuAction('action.delete', 1)
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
        expect(api.deleteExpense).not.toHaveBeenCalled()
    })

    it('clicking payment ✕ opens the confirm sheet without calling deleteMemberPayment', async () => {
        const { api } = await import('@/api/client.ts')
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/· Einzahlung/))
        await clickMenuAction('action.delete', 0)
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
        expect(api.deleteMemberPayment).not.toHaveBeenCalled()
    })

    it('confirming expense deletion calls deleteExpense once and disables the confirm button while in flight', async () => {
        const { api } = await import('@/api/client.ts')
        let resolveDelete: (() => void) | undefined
        vi.mocked(api.deleteExpense).mockImplementation(
            () => new Promise(resolve => { resolveDelete = () => resolve(undefined as any) }) as any
        )
        await renderTreasuryPage()
        await waitFor(() => screen.getByText(/Getränke/))
        await clickMenuAction('action.delete', 1)
        await waitFor(() => screen.getByTestId('sheet'))
        const confirmBtn = screen.getByText('action.delete') as HTMLButtonElement
        fireEvent.click(confirmBtn)
        await waitFor(() => {
            expect(confirmBtn).toBeDisabled()
        })
        expect(api.deleteExpense).toHaveBeenCalledTimes(1)
        resolveDelete?.()
    })
})

describe('TreasuryPage — bars next to the numbers', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({ user: { }, regularMembers: [] }))
    })

    async function onTab(tab: string) {
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue([tab, vi.fn()] as any)
    }

    it('shows the cash flow under the overview numbers', async () => {
        await onTab('overview')
        await setupWithData()
        await renderTreasuryPage()
        expect(await screen.findByTestId('cash-flow')).toBeInTheDocument()
    })

    it('shows a paid-vs-open bar under the account totals', async () => {
        await onTab('accounts')
        await setupWithData()
        await renderTreasuryPage()
        expect(await screen.findByTestId('accounts-total-bar')).toBeInTheDocument()
    })

    it('shows in/out bars under each Kassenbuch month', async () => {
        await onTab('bookings')
        await setupWithData()
        await renderTreasuryPage()
        await waitFor(() => expect(screen.getAllByTestId('booking-month-bars').length).toBeGreaterThan(0))
    })

    it('draws a small balance line in Mein Konto once there is history', async () => {
        await onTab('overview')
        await setupWithData()
        await setupAsMember()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberPayments).mockResolvedValue([
            { id: 1, amount: 10, note: null, created_at: '2026-02-05T10:00:00', updated_at: null, date: null },
        ] as any)
        vi.mocked(api.getMemberPenalties).mockResolvedValue([
            { id: 1, amount: 4, icon: '🍺', penalty_type_name: 'Pudel', evening_id: 7, evening_date: '2026-01-05T20:00:00', is_absence: false, created_at: '2026-01-05T20:30:00' },
        ] as any)
        await renderTreasuryPage()
        fireEvent.click(await screen.findByRole('button', { name: /treasury\.my\.title/ }))
        expect(await screen.findByTestId('my-balance-sparkline')).toBeInTheDocument()
    })

    it('scales evening rows in the account history to the biggest evening', async () => {
        await onTab('accounts')
        await setupAsAdmin()
        await setupWithData()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getMemberPenalties).mockResolvedValue([
            { id: 1, amount: 4, icon: '🍺', penalty_type_name: 'Pudel', evening_id: 7, evening_date: '2026-01-05T20:00:00', is_absence: false, created_at: '2026-01-05T20:30:00' },
            { id: 2, amount: 2, icon: '🍺', penalty_type_name: 'Pudel', evening_id: 8, evening_date: '2026-01-06T20:00:00', is_absence: false, created_at: '2026-01-06T20:30:00' },
        ] as any)
        const { container } = await renderTreasuryPage()
        await waitFor(() => screen.getByText('Hansi'))
        fireEvent.click(screen.getByText('Hansi'))
        await waitFor(() => expect(screen.getAllByTestId('statement-evening-bar')).toHaveLength(2))
        await waitFor(() => expect(container.querySelector('[data-testid="statement-evening-bar"] [style*="width: 50%"]')).not.toBeNull())
    })
})

describe('TreasuryPage — layout and actions', () => {
    const REQUEST = {id: 3, regular_member_id: 5, member_name: 'Hans', amount: 10, note: 'PayPal', status: 'pending', created_at: '2026-01-12T09:00:00', resolved_at: null}
    const GUEST = {regular_member_id: 9, name: 'Gunda', nickname: null, balance: -2, payments_total: 0, penalty_total: 2}
    const setTab = vi.fn()

    async function open({tab = 'overview', admin = true, data = (_api: any) => {}} = {}) {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue([tab, setTab] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(admin)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: admin ? ADMIN_USER : MEMBER_USER, regularMembers: REGULAR_MEMBERS,
        }))
        await setupWithData()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getGuestBalances).mockResolvedValue([GUEST] as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue((admin ? [REQUEST] : []) as any)
        vi.mocked(api.confirmPaymentRequest).mockResolvedValue({} as any)
        vi.mocked(api.remindDebtors).mockResolvedValue({} as any)
        data(api)
        const view = await renderTreasuryPage()
        if (tab === 'overview') await waitFor(() => expect(screen.getByText('Gunda')).toBeInTheDocument())
        return view
    }

    const debtorRow = () => screen.getByText('Hansi').closest('button')

    it('shows the flow as ledger lines below the cash figure', async () => {
        await open()
        expect(screen.getByTestId('glance-amount-expenses').textContent).toContain('−')
        expect(screen.getByTestId('glance-amount-outstanding')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'treasury.flow.details' }))
        expect(setTab).toHaveBeenCalledWith('analysis')
    })

    it.each([true, false])('is the same overview to read for everybody (treasurer: %s)', async admin => {
        await open({admin})
        for (const name of ['report.export', 'treasury.remindDebtors', 'paymentRequest.confirmPayment']) {
            expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
        }
        expect(screen.queryByLabelText('action.more: Gunda')).not.toBeInTheDocument()
        expect(screen.getByText('treasury.position').compareDocumentPosition(screen.getByText('treasury.cashOnHand'))
            & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('opens the account when a person is tapped', async () => {
        await open()
        const { api } = await import('@/api/client.ts')
        fireEvent.click(debtorRow()!)
        expect(setTab).toHaveBeenCalledWith('accounts')
        expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
        await waitFor(() => expect(api.getMemberPayments).toHaveBeenCalledWith(5))
    })

    it('unfolds share, trend and history below my account', async () => {
        await open()
        expect(screen.queryByTestId('my-history')).not.toBeInTheDocument()
        const mine = screen.getByRole('button', { name: /treasury\.my\.title/ })
        fireEvent.click(mine)
        expect(mine).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByTestId('my-history')).toBeInTheDocument()
        fireEvent.click(mine)
        expect(screen.queryByTestId('my-history')).not.toBeInTheDocument()
    })

    it('never shows another account inside my history', async () => {
        const view = await open()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        const { TreasuryPage } = await import('../TreasuryPage')
        const show = (tab: string) => {
            vi.mocked(useHashTab).mockReturnValue([tab, setTab] as any)
            view.rerender(<TreasuryPage />)
        }
        fireEvent.click(screen.getByRole('button', { name: /treasury\.my\.title/ }))
        const history = () => within(screen.getByTestId('my-history')).getByRole('button', { name: /treasury\.my\.history/ })
        fireEvent.click(history())
        expect(history()).toHaveAttribute('aria-expanded', 'true')
        show('accounts')
        fireEvent.click(screen.getByText('Hansi'))
        show('overview')
        expect(history()).toHaveAttribute('aria-expanded', 'false')
    })

    it('has four tabs, with the evaluations behind "more"', async () => {
        await open()
        expect(screen.queryByText('treasury.tab.analysis')).not.toBeInTheDocument()
        expect(screen.queryByText('treasury.tab.audit')).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'treasury.tab.more' }))
        expect(setTab).toHaveBeenCalledWith('analysis')
    })

    it('switches between the evaluations inside "more"', async () => {
        await open({tab: 'charts'})
        expect(screen.getByRole('button', { name: 'treasury.tab.more' })).toHaveAttribute('aria-current', 'page')
        const group = within(screen.getByRole('group', { name: 'treasury.tab.more' }))
        expect(group.getByRole('button', { name: 'treasury.tab.charts' })).toHaveAttribute('aria-pressed', 'true')
        fireEvent.click(group.getByRole('button', { name: 'treasury.tab.audit' }))
        expect(setTab).toHaveBeenCalledWith('audit')
    })

    it('shows placeholders, not an empty till, while the figures load', async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['overview', setTab] as any)
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({
            user: ADMIN_USER, regularMembers: REGULAR_MEMBERS,
        }))
        await setupWithData()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getExpenses).mockReturnValue(new Promise(() => {}) as any)
        await renderTreasuryPage()
        expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true')
        expect(screen.queryByTestId('cash-flow')).not.toBeInTheDocument()
    })

    const HISTORY = {
        payments: [{id: 10, amount: 3, note: 'Bar', created_at: '2026-02-05T10:00:00', updated_at: null, date: null}],
        penalties: [{id: 1, amount: 4, icon: '🍺', penalty_type_name: 'Pudel', evening_id: 7, evening_date: '2026-01-05T20:00:00', is_absence: false, created_at: '2026-01-05T20:30:00'}],
    }
    const withHistory = (api: any) => {
        api.getMemberPayments.mockResolvedValue(HISTORY.payments)
        api.getMemberPenalties.mockResolvedValue(HISTORY.penalties)
    }
    const accountRow = (name: string) => screen.getByText(name, {selector: 'span.truncate'}).closest('button')!

    it('sums up the accounts and says nothing when no payment waits', async () => {
        await open({tab: 'accounts', admin: false})
        await waitFor(() => expect(accountRow('Hansi')).toBeInTheDocument())
        expect(screen.getByTestId('accounts-total-bar')).toBeInTheDocument()
        expect(screen.getByText('treasury.accounts.totalOpen')).toBeInTheDocument()
        expect(screen.queryByText('paymentRequest.none')).not.toBeInTheDocument()
    })

    it('unfolds an account with the treasurer actions above its history', async () => {
        await open({tab: 'accounts', data: withHistory})
        await waitFor(() => expect(accountRow('Hansi')).toBeInTheDocument())
        fireEvent.click(accountRow('Hansi'))
        expect(accountRow('Hansi')).toHaveAttribute('aria-expanded', 'true')
        const settle = screen.getByRole('button', {name: 'treasury.payment.settle'})
        // Newest month open, the older one folded
        const months = await screen.findAllByTestId('statement-month-sep')
        expect(months.map(m => m.getAttribute('aria-expanded'))).toEqual(['true', 'false'])
        expect(settle.compareDocumentPosition(months[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(screen.getByText('Bar')).toBeInTheDocument()
        expect(screen.queryByTestId('statement-evening')).not.toBeInTheDocument()
        fireEvent.click(months[1])
        expect(screen.getByTestId('statement-evening')).toBeInTheDocument()
        fireEvent.click(screen.getByLabelText(/^action\.more: Bar,/))
        fireEvent.click(screen.getByText('action.edit'))
        expect(screen.getByTestId('sheet-title').textContent).toContain('treasury.booking.edit')
    })

    it('opens the payment sheet from an unfolded account', async () => {
        await open({tab: 'accounts'})
        await waitFor(() => expect(accountRow('Hansi')).toBeInTheDocument())
        fireEvent.click(accountRow('Hansi'))
        fireEvent.click(screen.getByRole('button', {name: 'treasury.payment.record'}))
        expect(screen.getByTestId('sheet-title').textContent).toContain('Hansi')
    })

    it('shows members the history only', async () => {
        await open({tab: 'accounts', admin: false, data: withHistory})
        await waitFor(() => expect(accountRow('Hansi')).toBeInTheDocument())
        fireEvent.click(accountRow('Hansi'))
        await screen.findByText('Bar')
        expect(screen.queryByRole('button', {name: 'treasury.payment.record'})).not.toBeInTheDocument()
        expect(screen.queryByLabelText(/^action\.more: Bar,/)).not.toBeInTheDocument()
        expect(screen.queryByLabelText('action.more: Gunda')).not.toBeInTheDocument()
    })

    it('offers paying on my own account when I owe something', async () => {
        await open({tab: 'accounts', admin: false,
            data: api => api.getClub.mockResolvedValue({id: 1, name: 'TestClub', settings: {paypal_me: 'verein'}})})
        await waitFor(() => expect(accountRow('Hansi')).toBeInTheDocument())
        fireEvent.click(accountRow('Hansi'))
        expect(await screen.findByRole('link', {name: 'profile.payNow'})).toHaveAttribute('href', 'https://paypal.me/verein/5.50EUR')
    })

    it('offers the GiroCode without PayPal when the club has a bank account', async () => {
        await open({tab: 'accounts', admin: false,
            data: api => api.getClub.mockResolvedValue({id: 1, name: 'TestClub',
                settings: {bank_iban: 'DE89370400440532013000', bank_account_holder: 'Kegelclub'}})})
        await waitFor(() => expect(accountRow('Hansi')).toBeInTheDocument())
        fireEvent.click(accountRow('Hansi'))
        expect(await screen.findByRole('button', {name: 'giro.pay'})).toBeInTheDocument()
        expect(screen.queryByRole('link', {name: 'profile.payNow'})).not.toBeInTheDocument()
        expect(screen.getByRole('button', {name: /profile\.reportPayment/})).toBeInTheDocument()
    })

    it('offers settling and transferring a guest on the accounts tab', async () => {
        await open({tab: 'accounts'})
        fireEvent.click(await screen.findByLabelText('action.more: Gunda'))
        fireEvent.click(screen.getByText('treasury.transfer.button'))
        expect(screen.getByTestId('sheet-title').textContent).toContain('treasury.transfer')
    })

    it('narrows the accounts by name', async () => {
        await open({tab: 'accounts'})
        await waitFor(() => expect(accountRow('Hansi')).toBeInTheDocument())
        fireEvent.change(screen.getByPlaceholderText('treasury.accounts.search'), {target: {value: 'zzz'}})
        expect(screen.getByText('search.noResults')).toBeInTheDocument()
        expect(screen.queryByText('treasury.noData')).not.toBeInTheDocument()
    })

    it('says a cash book search found nothing instead of "no bookings"', async () => {
        await open({tab: 'bookings'})
        await screen.findByText('Getränke')
        fireEvent.change(screen.getByPlaceholderText('treasury.bookings.search'), {target: {value: 'zzz'}})
        expect(screen.getByText('search.noResults')).toBeInTheDocument()
        expect(screen.queryByText('treasury.payment.noHistory')).not.toBeInTheDocument()
    })

    it('still says there are no bookings when none exist', async () => {
        await open({tab: 'bookings', data: api => {
            api.getExpenses.mockResolvedValue([])
            api.getAllPayments.mockResolvedValue([])
        }})
        expect(await screen.findByText('treasury.payment.noHistory')).toBeInTheDocument()
    })

    const twoMonths = (api: any) => api.getAllPayments.mockResolvedValue([
        ...PAYMENTS,
        {id: 12, regular_member_id: 6, member_name: 'Franz', amount: 7, note: 'Altlast', created_at: '2025-11-05T08:00:00', updated_at: '2025-11-06T08:00:00'},
    ])

    it('lists the cash book by month with signed amounts', async () => {
        await open({tab: 'bookings', data: twoMonths})
        await screen.findByText('Getränke')
        expect(screen.getByText('treasury.booking.club')).toBeInTheDocument()
        // In the line, not only in the month's heading
        const line = (title: string) => screen.getByText(title, {selector: 'span.truncate'}).closest('.border-b')!.textContent
        expect(line('Getränke')).toMatch(/−20,00/)
        expect(line('Admin')).toMatch(/\+15,00/)
        const months = screen.getAllByTestId('booking-month-sep')
        expect(months.map(m => m.getAttribute('aria-expanded'))).toEqual(['true', 'false'])
        expect(screen.queryByText('Franz')).not.toBeInTheDocument()
        fireEvent.click(months[1])
        expect(screen.getByText('Franz')).toBeInTheDocument()
        expect(screen.getByText(/Altlast.*treasury\.booking\.edited/)).toBeInTheDocument()
    })

    it('shows search hits from folded months', async () => {
        await open({tab: 'bookings', data: twoMonths})
        await screen.findByText('Getränke')
        fireEvent.change(screen.getByPlaceholderText('treasury.bookings.search'), {target: {value: 'Altlast'}})
        expect(screen.getByText('Franz')).toBeInTheDocument()
        expect(screen.getByTestId('booking-month-sep')).toHaveAttribute('aria-expanded', 'true')
        expect(screen.queryByText('Getränke')).not.toBeInTheDocument()
    })

    it('lets the treasurer add, edit and delete bookings', async () => {
        await open({tab: 'bookings'})
        await screen.findByText('Getränke')
        fireEvent.click(screen.getByRole('button', {name: 'treasury.booking.add'}))
        expect(screen.getByTestId('sheet-title').textContent).toContain('treasury.booking.add')
        expect(screen.getByRole('button', {name: /treasury\.booking\.club/})).toHaveClass('chip', 'active')
        fireEvent.click(screen.getByText('close-sheet'))
        fireEvent.click(screen.getByLabelText(/^action\.more: Getränke,/))
        fireEvent.click(screen.getByText('action.edit'))
        expect(screen.getByDisplayValue('20.00')).toBeInTheDocument()
        fireEvent.click(screen.getByText('close-sheet'))
        fireEvent.click(screen.getByLabelText(/^action\.more: Getränke,/))
        fireEvent.click(screen.getByText('action.delete'))
        expect(screen.getByTestId('sheet-title').textContent).toContain('treasury.expense.deleteConfirm')
    })

    it('lets members only read the cash book', async () => {
        await open({tab: 'bookings', admin: false})
        await screen.findByText('Getränke')
        expect(screen.queryByRole('button', {name: 'treasury.booking.add'})).not.toBeInTheDocument()
        expect(screen.queryByLabelText(/^action\.more: Getränke,/)).not.toBeInTheDocument()
    })

    const line = (title: string) => screen.getByText(title, {selector: 'span.truncate'}).closest('.border-b')!

    it('shows money coming in from a negative expense, and a write-off as no money', async () => {
        await open({tab: 'bookings', data: api => {
            api.getExpenses.mockResolvedValue([{id: 2, amount: -30, description: 'Spende', date: null, created_at: '2026-01-11T10:00:00', updated_at: null}])
            api.getAllPayments.mockResolvedValue([
                {id: 13, regular_member_id: 6, member_name: 'Franz', amount: 4, note: null, is_writeoff: true, created_at: '2026-01-05T08:00:00', updated_at: null},
            ])
        }})
        await screen.findByText('Spende')
        expect(line('Spende').querySelector('.text-positive-fg')?.textContent).toMatch(/^\+30,00/)
        expect(line('Franz').textContent).toContain('treasury.payment.writeoff')
        expect(line('Franz').querySelector('span.text-muted')).not.toBeNull()
        expect(line('Franz').querySelector('.text-positive-fg')).toBeNull()
    })

    it('fills in what is owed when settling, for members and guests', async () => {
        await open({tab: 'accounts'})
        await waitFor(() => expect(accountRow('Hansi')).toBeInTheDocument())
        fireEvent.click(accountRow('Hansi'))
        fireEvent.click(screen.getByRole('button', {name: 'treasury.payment.settle'}))
        expect(screen.getByDisplayValue('5.50')).toBeInTheDocument()
        fireEvent.click(screen.getByText('close-sheet'))
        fireEvent.click(accountRow('Hansi'))
        fireEvent.click(screen.getByLabelText('action.more: Gunda'))
        fireEvent.click(screen.getByText('treasury.payment.settle'))
        expect(screen.getByDisplayValue('2.00')).toBeInTheDocument()
    })

    it('never shows a negative zero', async () => {
        await open({tab: 'accounts', data: api => {
            api.getMemberBalances.mockResolvedValue([{regular_member_id: 6, name: 'Franz', nickname: null, balance: -0.004, payments_total: 0, penalty_total: 0}])
            api.getMemberPayments.mockResolvedValue([{id: 10, amount: 3, note: 'Bar', created_at: '2026-02-05T10:00:00', updated_at: null, date: null}])
        }})
        await waitFor(() => expect(accountRow('Franz')).toBeInTheDocument())
        fireEvent.click(accountRow('Franz'))
        await screen.findByText('Bar')
        expect(document.body.textContent).not.toMatch(/-0,00/)
    })
})

describe('TreasuryPage — Kassenwart tab', () => {
    const REQUEST = {id: 3, regular_member_id: 5, member_name: 'Hans', amount: 10, note: null, status: 'pending', created_at: null, resolved_at: null}
    const setTab = vi.fn()

    async function open({admin = true, members = REGULAR_MEMBERS as any[], tab = 'treasurer', user = (admin ? ADMIN_USER : MEMBER_USER) as any, guests = [] as any[]} = {}) {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue([tab, setTab] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(admin)
        vi.mocked(useAppStore).mockImplementation((sel: any) => sel({user, regularMembers: members}))
        await setupWithData()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getGuestBalances).mockResolvedValue(guests as any)
        vi.mocked(api.getPaymentRequests).mockResolvedValue([REQUEST] as any)
        await renderTreasuryPage()
        return api
    }

    it('gathers requests, booking, open amounts and the audit for whoever runs the till', async () => {
        const api = await open()
        fireEvent.click(await screen.findByRole('button', { name: 'paymentRequest.confirmPayment' }))
        await waitFor(() => expect(api.confirmPaymentRequest).toHaveBeenCalledWith(3))
        expect(screen.getByRole('button', { name: 'role.treasurer (1)' })).toBeInTheDocument()
        fireEvent.click(await screen.findByRole('button', { name: 'audit.empty' }))
        expect(setTab).toHaveBeenCalledWith('audit')
    })

    it.each([['Hansi', 5], ['Gunda', 9], ['Franz', 6]])('opens the account of %s to look at, without booking', async (name, id) => {
        const api = await open({
            guests: [{regular_member_id: 9, name: 'Gunda', nickname: null, balance: -2, payments_total: 0, penalty_total: 2}],
            members: [...REGULAR_MEMBERS, {id: 6, name: 'Franz', nickname: null, is_guest: false, deactivated_at: '2026-03-01T00:00:00'}],
        })
        fireEvent.click((await screen.findByText(name)).closest('button')!)
        expect(setTab).toHaveBeenCalledWith('accounts')
        expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
        await waitFor(() => expect(api.getMemberPayments).toHaveBeenCalledWith(id))
    })

    it('settles a debtor from the row menu', async () => {
        await open()
        await screen.findByLabelText('action.more: Hansi')
        await clickMenuAction('treasury.payment.settle')
        expect(screen.getByTestId('sheet')).toBeInTheDocument()
        expect(screen.getByDisplayValue('5.50')).toBeInTheDocument()
    })

    it('settles a guest or hands the costs to a member from the row menu', async () => {
        await open({guests: [{regular_member_id: 9, name: 'Gunda', nickname: null, balance: -2, payments_total: 0, penalty_total: 2}]})
        fireEvent.click(await screen.findByLabelText('action.more: Gunda'))
        expect(await screen.findByText('treasury.payment.settle', {selector: ':not(.sr-only)'})).toBeInTheDocument()
        fireEvent.click(screen.getByText('treasury.transfer.button'))
        await waitFor(() => expect(screen.getByTestId('sheet-title').textContent).toContain('treasury.transfer'))
    })

    it('links the payment details for admins', async () => {
        await open()
        const { router } = await import('@/router')
        const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(undefined)
        fireEvent.click(await screen.findByRole('button', { name: 'PayPal & IBAN' }))
        expect(navigate).toHaveBeenCalledWith({to: '/club', search: {tab: 'settings', section: 'operations', anchor: 'club-settings-payments'}})
        navigate.mockRestore()
    })

    it('lets a Kassenwart without the admin role set the reminders, but not the payment details', async () => {
        const api = await open({admin: false, user: {...MEMBER_USER, roles: ['treasurer']}})
        vi.mocked(api.getReminderSettings).mockResolvedValue({
            debt_weekly: {enabled: false, weekday: 1, min_debt: 5},
            debt_day_of: {enabled: false},
            payment_request_nudge: {enabled: true, days_pending: 3},
            auto_report: {enabled: false, days_before: 1},
        } as any)
        vi.mocked(api.updateReminderSettings).mockResolvedValue({ok: true})
        fireEvent.click(await screen.findByRole('button', { name: 'reminders.title' }))
        expect(screen.queryByText('PayPal & IBAN')).not.toBeInTheDocument()

        fireEvent.click(await screen.findByRole('switch', { name: 'reminders.debt_weekly' }))
        fireEvent.change(screen.getByLabelText('reminders.min_debt'), { target: { value: '10' } })
        expect(screen.getByLabelText('reminders.days_pending')).toHaveValue(3)
        expect(screen.queryByText('reminders.auto_report')).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'action.save' }))
        await waitFor(() => expect(api.updateReminderSettings).toHaveBeenCalledWith(
            {debt_weekly: {enabled: true, weekday: 1, min_debt: 10}}))
        await waitFor(() => expect(screen.queryByTestId('sheet')).not.toBeInTheDocument())
    })

    it('gives an admin the same rights beside a Kassenwart', async () => {
        await open({members: [...REGULAR_MEMBERS, {id: 7, name: 'Karl', nickname: 'Kalle', is_treasurer: true}]})
        for (const name of ['paymentRequest.confirmPayment', 'treasury.booking.add', 'treasury.remindDebtors']) {
            expect(await screen.findByRole('button', { name })).toBeInTheDocument()
        }
    })

    it('settles the account of whoever left, right there', async () => {
        const api = await open({members: [...REGULAR_MEMBERS, {id: 6, name: 'Franz', nickname: null, is_guest: false, deactivated_at: '2026-03-01T00:00:00'}]})
        const { useAppStore } = await import('@/store/app.ts')
        const setRegularMembers = vi.fn()
        useAppStore.getState = () => ({setRegularMembers}) as any
        vi.mocked(api.settleAccount).mockResolvedValue(undefined as any)
        vi.mocked(api.listRegularMembers).mockResolvedValue(REGULAR_MEMBERS as any)
        fireEvent.click(await screen.findByLabelText('action.more: Franz'))
        fireEvent.click(await screen.findByText('member.action.settle'))
        await screen.findByText('member.leaveEven')
        fireEvent.click(screen.getByText('member.action.settle'))
        await waitFor(() => expect(api.settleAccount).toHaveBeenCalledWith(6, {left_on: undefined, payout: 0}))
        await waitFor(() => expect(setRegularMembers).toHaveBeenCalledWith(REGULAR_MEMBERS))
    })

    it('stays hidden from members', async () => {
        const api = await open({admin: false})
        expect(await screen.findByTestId('cash-flow')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /role\.treasurer/ })).not.toBeInTheDocument()
        expect(api.getPaymentRequests).not.toHaveBeenCalled()
    })
})
