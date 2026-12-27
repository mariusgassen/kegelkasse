import {clubEventsFromBookings, monthlyStatements} from '@/lib/balanceHistory.ts'
import {lazy, Suspense, useEffect, useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {isAdmin, isAuditor, isTreasurer, useAppStore} from '@/store/app.ts'
import {canManageTreasury} from '@/lib/treasuryAccess.ts'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {ModeToggle} from '@/components/ui/ModeToggle.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {ExpandableCard} from '@/components/ui/ExpandableCard.tsx'
import {MeBadge} from '@/components/ui/MemberBadges.tsx'
import {TreasuryAudit} from '@/components/treasury/TreasuryAudit.tsx'
import {SkeletonChart} from '@/components/ui/Skeleton.tsx'
import {TreasuryAnalysis} from '@/components/treasury/TreasuryAnalysis.tsx'
import {GiroCodeButton} from '@/components/treasury/GiroCodeButton.tsx'
import {MyBalanceSparkline} from '@/components/treasury/MyBalanceSparkline.tsx'
// Recharts is ~90 KB gz — only fetched when the Diagramme tab is opened.
const TreasuryCharts = lazy(() => import('@/components/treasury/TreasuryCharts.tsx').then(m => ({default: m.TreasuryCharts})))
import {toastError} from '@/utils/error.ts'
import {showToast} from '@/components/ui/Toast.tsx'
import {parseAmount} from '@/utils/parse.ts'
import {useHashTab} from '@/hooks/usePage.ts'
import {useDeepLinkVersion} from '@/hooks/useDeepLink.ts'
import {getHashParams, clearHashParams} from '@/utils/hashParams.ts'
import {cashPaidIn, paidShare, treasurySummary} from '@/lib/treasurySummary.ts'
import {fill, maxAbs} from '@/lib/treasuryBars.ts'
import {ProportionBar} from '@/components/ui/ProportionBar.tsx'
import {clubBankAccount} from '@/lib/girocode.ts'
import {todayDateInput} from '@/lib/datetime.ts'
import {buildAccountStatement, statementMonths} from '@/lib/accountStatement.ts'
import type {ClubTrip, ExpenseCategory} from '@/types.ts'
import {OverviewNew} from '@/components/treasury/OverviewNew.tsx'
import {TreasuryFlow} from '@/components/treasury/TreasuryFlow.tsx'
import {AccountsNew} from '@/components/treasury/AccountsNew.tsx'
import {BookingsNew, type BookingLine} from '@/components/treasury/BookingsNew.tsx'
import {CategoryField, ReceiptField} from '@/components/treasury/ReceiptField.tsx'
import {ReceiptSheet, type ReceiptTarget} from '@/components/treasury/ReceiptSheet.tsx'
import {useReceiptDraft} from '@/hooks/useReceiptDraft.ts'
import {TreasurerDesk} from '@/components/treasury/TreasurerDesk.tsx'
import {StatementNew} from '@/components/treasury/StatementNew.tsx'
import {monthKey as monthKeyOf} from '@/lib/monthGroups.ts'
import {Tabs} from '@/components/ui/Tabs'
import {Button} from '@/components/ui/Button.tsx'
import {
    fe, PaidShareBar, TripPicker,
    type Balance, type BookingEntry, type EditTarget, type Expense, type MemberPayment, type Payment,
} from '@/components/treasury/treasuryShared.tsx'

export function TreasuryPage() {
    const t = useT()
    const qc = useQueryClient()
    const user = useAppStore(s => s.user)
    const regularMembers = useAppStore(s => s.regularMembers)
    const admin = canManageTreasury(user, regularMembers)
    // Admins keep an eye on the Kassenwart's page even where they may not book themselves
    const seesDesk = isAdmin(user) || isTreasurer(user)

    // Übersicht is the glance level (one card per core question); Analyse is the drill-in
    // destination that owns the player filter, the itemized money flow and the history graph.
    const [openTab, setTab] = useHashTab<'overview' | 'treasurer' | 'analysis' | 'charts' | 'accounts' | 'bookings' | 'audit'>('overview', ['overview', 'treasurer', 'analysis', 'charts', 'accounts', 'bookings', 'audit'])
    const tab = openTab === 'treasurer' && !seesDesk ? 'overview' : openTab
    const [showExportSheet, setShowExportSheet] = useState(false)

    // Club data (for PayPal handle and bank account)
    const {data: club} = useQuery({
        queryKey: ['club'],
        queryFn: api.getClub,
        staleTime: 1000 * 60,
    })

    // My pending payment requests (for own payment section)
    const {data: myPaymentRequests = [], refetch: refetchMyPaymentRequests} = useQuery({
        queryKey: ['my-payment-requests'],
        queryFn: api.getMyPaymentRequests,
        enabled: !!user?.regular_member_id,
        staleTime: 1000 * 30,
    })

    // Balances — always loaded (used in overview + accounts tabs)
    const {data: balances = [], refetch: refetchBalances, isLoading: balancesLoading} = useQuery({
        queryKey: ['member-balances'],
        queryFn: api.getMemberBalances,
        staleTime: 1000 * 30,
    })

    // Guest balances — always loaded
    const {data: guestBalances = [], refetch: refetchGuestBalances} = useQuery({
        queryKey: ['guest-balances'],
        queryFn: api.getGuestBalances,
        staleTime: 1000 * 30,
    })

    // Expenses — loaded for bookings tab + overview
    const {data: trips = []} = useQuery({
        queryKey: ['committee-trips'],
        queryFn: api.listTrips,
        staleTime: 1000 * 60,
    })
    const tripName = (id: number | null | undefined) => (trips as ClubTrip[]).find(tr => tr.id === id)?.destination
    const {data: expenses = [], refetch: refetchExpenses, isLoading: expensesLoading} = useQuery({
        queryKey: ['club-expenses'],
        queryFn: api.getExpenses,
        staleTime: 1000 * 30,
    })

    // All payments — bookings tab list + the year pickers of overview and export sheet. The Analyse tab
    // loads the same query key itself (react-query serves it from cache either way).
    const {data: allPayments = [], refetch: refetchAllPayments, isLoading: allPaymentsLoading} = useQuery({
        queryKey: ['all-payments'],
        queryFn: api.getAllPayments,
        enabled: tab === 'overview' || tab === 'bookings' || showExportSheet,
        staleTime: 1000 * 30,
    })

    // Per-member payments — loaded when a member is expanded in accounts tab
    const [accountSearch, setAccountSearch] = useState('')
    const [bookingSearch, setBookingSearch] = useState('')
    const [expandedMember, setExpandedMember] = useState<number | null>(null)
    const [showMyHistory, setShowMyHistory] = useState(false)
    const [showMyAccount, setShowMyAccount] = useState(false)
    const [deepLinkRid, setDeepLinkRid] = useState<number | null>(null)

    // Deep-link: ?memberName=X pre-fills search; ?rid=N opens payment-request confirm sheet;
    // ?q=X pre-fills the bookings search (used by GlobalSearch for a specific payment/expense)
    function handleDeepLink() {
        const params = getHashParams()
        const memberName = params.get('memberName')
        const memberId = params.get('member')
        const rid = params.get('rid')
        const bookingQuery = params.get('q')
        if (memberName || memberId || rid || bookingQuery) {
            if (memberName) {
                setBookingSearch(memberName)
                setAccountSearch(memberName)
            }
            if (memberId) setExpandedMember(parseInt(memberId, 10))
            if (rid) {
                setTab('treasurer' as Parameters<typeof setTab>[0])
                setDeepLinkRid(parseInt(rid, 10))
            }
            if (bookingQuery) {
                setTab('bookings' as Parameters<typeof setTab>[0])
                setBookingSearch(bookingQuery)
            }
            clearHashParams()
        }
    }
    const deepLinkVersion = useDeepLinkVersion()
    useEffect(() => {
        handleDeepLink()
    }, [deepLinkVersion]) // eslint-disable-line react-hooks/exhaustive-deps
    const {data: memberPayments = [], isLoading: memberPaymentsLoading} = useQuery({
        queryKey: ['member-payments', expandedMember],
        queryFn: () => expandedMember ? api.getMemberPayments(expandedMember) : null,
        enabled: !!expandedMember,
        staleTime: 1000 * 30,
    })
    const {data: memberPenalties = [], isLoading: memberPenaltiesLoading} = useQuery({
        queryKey: ['member-penalties', expandedMember],
        queryFn: () => expandedMember ? api.getMemberPenalties(expandedMember) : null,
        enabled: !!expandedMember,
        staleTime: 1000 * 30,
    })
    const accountStatement = buildAccountStatement(
        (memberPayments ?? []) as MemberPayment[],
        memberPenalties ?? [],
    )

    // Payment sheet (for members and guests)
    const [reportingMyPayment, setReportingMyPayment] = useState(false)
    const [myPaymentAmount, setMyPaymentAmount] = useState('')

    const [paymentTarget, setPaymentTarget] = useState<{ id: number; name: string } | null>(null)
    const [paymentMode, setPaymentMode] = useState<'deposit' | 'withdrawal'>('deposit')
    const [paymentAmount, setPaymentAmount] = useState('')
    const [paymentNote, setPaymentNote] = useState('')
    const [saving, setSaving] = useState(false)
    const [remindingDebtors, setRemindingDebtors] = useState(false)

    const [exportYear, setExportYear] = useState<number | null>(null)
    const [exportFormat, setExportFormat] = useState<'xlsx' | 'pdf'>('xlsx')
    const [exporting, setExporting] = useState(false)
    const bookingYears = Array.from(new Set(
        [
            ...(allPayments as Payment[]).map(p => p.date ?? p.created_at),
            ...(expenses as Expense[]).map(e => e.date ?? e.created_at),
        ]
            .filter((d): d is string => !!d)
            .map(d => new Date(d).getFullYear())
    )).sort((a, b) => b - a)

    async function downloadReport() {
        setExporting(true)
        try {
            await api.downloadReport(exportYear ?? undefined, exportFormat)
            showToast(t('report.downloaded'))
            setShowExportSheet(false)
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setExporting(false)
        }
    }

    function openPaymentSheet(id: number, name: string, prefillAmount?: number) {
        setPaymentTarget({id, name})
        setPaymentMode('deposit')
        setPaymentAmount(prefillAmount ? prefillAmount.toFixed(2) : '')
        setPaymentNote('')
    }

    async function submitPayment() {
        if (!paymentTarget) return
        const abs = parseAmount(paymentAmount)
        if (!abs || abs <= 0) return
        const amount = paymentMode === 'deposit' ? abs : -abs
        setSaving(true)
        try {
            await api.createMemberPayment({
                regular_member_id: paymentTarget.id,
                amount,
                note: paymentNote || undefined,
            })
            refetchBalances()
            refetchGuestBalances()
            qc.invalidateQueries({queryKey: ['member-payments', paymentTarget.id]})
            qc.invalidateQueries({queryKey: ['all-payments']})
            setPaymentTarget(null)
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    const [confirmDeletePayment, setConfirmDeletePayment] = useState<{ id: number; memberId: number } | null>(null)
    const [deletingPaymentId, setDeletingPaymentId] = useState<number | null>(null)
    const [deletePaymentReason, setDeletePaymentReason] = useState('')

    async function deletePayment(pid: number, reason: string) {
        setDeletingPaymentId(pid)
        try {
            await api.deleteMemberPayment(pid, reason || undefined)
            refetchBalances()
            refetchGuestBalances()
            // A linked expense or the other half of a transfer goes with it
            refetchExpenses()
            qc.invalidateQueries({queryKey: ['member-payments']})
            qc.invalidateQueries({queryKey: ['all-payments']})
            refetchAllPayments()
            setConfirmDeletePayment(null)
            setDeletePaymentReason('')
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setDeletingPaymentId(null)
        }
    }

    // Payment requests (Kassenwart and admins)
    const {data: paymentRequests = [], refetch: refetchPaymentRequests} = useQuery({
        queryKey: ['payment-requests'],
        queryFn: api.getPaymentRequests,
        enabled: seesDesk,
        staleTime: 1000 * 30,
    })

    async function confirmRequest(rid: number, mid: number) {
        try {
            await api.confirmPaymentRequest(rid)
            refetchPaymentRequests()
            refetchBalances()
            refetchGuestBalances()
            qc.invalidateQueries({queryKey: ['member-payments', mid]})
            qc.invalidateQueries({queryKey: ['all-payments']})
            qc.invalidateQueries({queryKey: ['my-payment-requests']})
            qc.invalidateQueries({queryKey: ['my-balance']})
        } catch (e: unknown) { toastError(e) }
    }

    async function rejectRequest(rid: number) {
        try {
            await api.rejectPaymentRequest(rid)
            refetchPaymentRequests()
            qc.invalidateQueries({queryKey: ['my-payment-requests']})
        } catch (e: unknown) { toastError(e) }
    }

    // Expense operations
    const [confirmDeleteExpense, setConfirmDeleteExpense] = useState<number | null>(null)
    const [deletingExpenseId, setDeletingExpenseId] = useState<number | null>(null)
    const [deleteExpenseReason, setDeleteExpenseReason] = useState('')

    async function deleteExpense(eid: number, reason: string) {
        setDeletingExpenseId(eid)
        try {
            await api.deleteExpense(eid, reason || undefined)
            refetchExpenses()
            qc.invalidateQueries({queryKey: ['member-payments']})
            qc.invalidateQueries({queryKey: ['all-payments']})
            refetchBalances()
            refetchGuestBalances()
            setConfirmDeleteExpense(null)
            setDeleteExpenseReason('')
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setDeletingExpenseId(null)
        }
    }

    // Edit booking sheet — shared by member payments and club expenses
    const [editTarget, setEditTarget] = useState<EditTarget | null>(null)
    const [editDirection, setEditDirection] = useState<'in' | 'out'>('in')
    const [editAmount, setEditAmount] = useState('')
    const [editNote, setEditNote] = useState('')
    const [editDate, setEditDate] = useState('')
    const [editTrip, setEditTrip] = useState<number | null>(null)
    const [editAsExpense, setEditAsExpense] = useState(false)
    const [editPayCanExpense, setEditPayCanExpense] = useState(true)
    const [editCategory, setEditCategory] = useState<ExpenseCategory | null>(null)
    const [savingEdit, setSavingEdit] = useState(false)
    // The linked expense is not at hand: leave its trip and category alone instead of clearing them
    const [editLinkUnknown, setEditLinkUnknown] = useState(false)
    const [receiptTarget, setReceiptTarget] = useState<ReceiptTarget | null>(null)
    const editReceipt = useReceiptDraft({
        values: {amount: editAmount, date: editDate, description: editNote, category: editCategory},
        onFill: v => {
            if (v.amount !== undefined) setEditAmount(v.amount)
            if (v.date !== undefined) setEditDate(v.date)
            if (v.description !== undefined) setEditNote(v.description)
            if (v.category !== undefined) setEditCategory(v.category)
        },
    })

    function openEditPayment(p: { id: number; amount: number; note: string | null; created_at: string | null; date: string | null; club_expense?: boolean; expense_id?: number | null; is_writeoff?: boolean }, memberId: number, label: string) {
        setEditTarget({kind: 'payment', id: p.id, memberId, label})
        setEditDirection(p.amount >= 0 ? 'in' : 'out')
        setEditAmount(Math.abs(p.amount).toFixed(2))
        setEditNote(p.note ?? '')
        setEditDate(p.date ?? (p.created_at ? p.created_at.slice(0, 10) : ''))
        setEditAsExpense(!!p.club_expense && p.amount > 0)
        setEditPayCanExpense(!p.is_writeoff)
        // Trip, category and receipt belong to the linked expense
        const linked = p.expense_id != null ? (expenses as Expense[]).find(e => e.id === p.expense_id) : undefined
        setEditLinkUnknown(!!p.club_expense && !linked)
        setEditTrip(linked?.trip_id ?? null)
        setEditCategory(linked?.category ?? null)
        editReceipt.reset(linked?.receipt ?? null)
    }

    function openEditExpense(e: Expense) {
        setEditTarget({kind: 'expense', id: e.id})
        // Positive expense amount = money going out, negative = income
        setEditDirection(e.amount >= 0 ? 'out' : 'in')
        setEditAmount(Math.abs(e.amount).toFixed(2))
        setEditNote(e.description)
        setEditDate(e.date ?? (e.created_at ? e.created_at.slice(0, 10) : ''))
        setEditTrip(e.trip_id ?? null)
        setEditCategory(e.category ?? null)
        editReceipt.reset(e.receipt ?? null)
    }

    async function submitEdit() {
        if (!editTarget) return
        const abs = parseAmount(editAmount)
        if (!abs || abs <= 0) return
        setSavingEdit(true)
        try {
            if (editTarget.kind === 'payment') {
                const amount = editDirection === 'in' ? abs : -abs
                const asExpense = editDirection === 'in' && editAsExpense
                const saved = await api.updateMemberPayment(editTarget.id, {
                    amount, note: editNote, date: editDate,
                    as_club_expense: asExpense,
                    ...(asExpense ? {
                        trip_id: editTrip ?? (editLinkUnknown ? undefined : null),
                        category: editCategory ?? (editLinkUnknown ? undefined : null),
                    } : {}),
                })
                if (asExpense) await editReceipt.save(saved.expense_id)
                refetchBalances()
                refetchGuestBalances()
                qc.invalidateQueries({queryKey: ['member-payments']})
                qc.invalidateQueries({queryKey: ['all-payments']})
                refetchExpenses()
                qc.invalidateQueries({queryKey: ['committee-trips']})
                qc.invalidateQueries({queryKey: ['trip-expenses']})
            } else {
                if (!editNote.trim()) return
                const amount = editDirection === 'out' ? abs : -abs
                await api.updateExpense(editTarget.id, {amount, description: editNote.trim(), date: editDate, trip_id: editTrip,
                    category: editDirection === 'out' ? editCategory : null})
                await editReceipt.save(editTarget.id)
                refetchExpenses()
                qc.invalidateQueries({queryKey: ['committee-trips']})
                qc.invalidateQueries({queryKey: ['trip-expenses']})
                qc.invalidateQueries({queryKey: ['member-payments']})
                qc.invalidateQueries({queryKey: ['all-payments']})
                refetchBalances()
                refetchGuestBalances()
            }
            setEditTarget(null)
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setSavingEdit(false)
        }
    }

    // Guest cost transfer sheet — credit guest + debit chosen regular member
    const [transferGuest, setTransferGuest] = useState<{ id: number; name: string } | null>(null)
    const [transferTargetId, setTransferTargetId] = useState<number | null>(null)
    const [transferAmount, setTransferAmount] = useState('')
    const [transferNote, setTransferNote] = useState('')
    const [transferring, setTransferring] = useState(false)

    function openTransferSheet(id: number, name: string, prefillAmount: number) {
        setTransferGuest({id, name})
        setTransferTargetId(null)
        setTransferAmount(prefillAmount > 0 ? prefillAmount.toFixed(2) : '')
        setTransferNote('')
    }

    async function submitTransfer() {
        if (!transferGuest || !transferTargetId) return
        const abs = parseAmount(transferAmount)
        if (!abs || abs <= 0) return
        setTransferring(true)
        try {
            await api.transferGuestCosts({
                guest_id: transferGuest.id,
                target_member_id: transferTargetId,
                amount: abs,
                note: transferNote || undefined,
            })
            refetchBalances()
            refetchGuestBalances()
            qc.invalidateQueries({queryKey: ['member-payments', transferGuest.id]})
            qc.invalidateQueries({queryKey: ['member-payments', transferTargetId]})
            qc.invalidateQueries({queryKey: ['all-payments']})
            setTransferGuest(null)
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setTransferring(false)
        }
    }

    // New booking sheet — unified for Club expenses and member payments
    const [bookingSheet, setBookingSheet] = useState(false)
    const [bookingTarget, setBookingTarget] = useState<'club' | number>('club')
    const [bookingDirection, setBookingDirection] = useState<'in' | 'out'>('out')
    const [bookingAmount, setBookingAmount] = useState('')
    const [bookingNote, setBookingNote] = useState('')
    const [bookingDate, setBookingDate] = useState(todayDateInput)
    const [bookingAsExpense, setBookingAsExpense] = useState(false)
    const [bookingTrip, setBookingTrip] = useState<number | null>(null)
    const [bookingCategory, setBookingCategory] = useState<ExpenseCategory | null>(null)
    const [savingBooking, setSavingBooking] = useState(false)
    const bookingReceipt = useReceiptDraft({
        values: {amount: bookingAmount, date: bookingDate, description: bookingNote, category: bookingCategory},
        onFill: v => {
            if (v.amount !== undefined) setBookingAmount(v.amount)
            if (v.date !== undefined) setBookingDate(v.date)
            if (v.description !== undefined) setBookingNote(v.description)
            if (v.category !== undefined) setBookingCategory(v.category)
        },
    })

    function openBookingSheet() {
        setBookingTarget('club')
        setBookingDirection('out')
        setBookingAmount('')
        setBookingNote('')
        setBookingDate(todayDateInput())
        setBookingAsExpense(false)
        setBookingTrip(null)
        setBookingCategory(null)
        bookingReceipt.reset(null, {date: todayDateInput()})
        setBookingSheet(true)
    }

    // Only regular (non-guest) members in the booking sheet picker
    const memberPickerList = (balances as Balance[]).filter(b => {
        const rm = regularMembers.find(r => r.id === b.regular_member_id)
        return rm && !rm.is_guest
    })

    async function submitBooking() {
        const abs = parseAmount(bookingAmount)
        if (!abs || abs <= 0) return
        setSavingBooking(true)
        try {
            if (bookingTarget === 'club') {
                if (!bookingNote.trim()) return
                // Positive = expense (Ausgabe), negative = income (Einnahme)
                const amount = bookingDirection === 'out' ? abs : -abs
                const created = await api.createExpense({
                    amount,
                    description: bookingNote.trim(),
                    date: bookingDate || undefined,
                    trip_id: bookingTrip ?? undefined,
                    category: bookingDirection === 'out' ? bookingCategory ?? undefined : undefined,
                })
                await bookingReceipt.save(created.id)
                refetchExpenses()
            } else {
                const amount = bookingDirection === 'in' ? abs : -abs
                const asExpense = bookingAsExpense && bookingDirection === 'in'
                const created = await api.createMemberPayment({
                    regular_member_id: bookingTarget,
                    amount,
                    note: bookingNote || undefined,
                    date: bookingDate || undefined,
                    as_club_expense: asExpense || undefined,
                    trip_id: asExpense && bookingTrip != null ? bookingTrip : undefined,
                    category: asExpense ? bookingCategory ?? undefined : undefined,
                })
                if (asExpense) await bookingReceipt.save(created.expense_id)
                if (asExpense) refetchExpenses()
                refetchBalances()
                refetchGuestBalances()
                qc.invalidateQueries({queryKey: ['member-payments', bookingTarget]})
                qc.invalidateQueries({queryKey: ['all-payments']})
            }
            if (bookingTrip != null) {
                qc.invalidateQueries({queryKey: ['committee-trips']})
                qc.invalidateQueries({queryKey: ['trip-expenses']})
            }
            setBookingSheet(false)
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setSavingBooking(false)
        }
    }

    // Derived glance stats — full money flow: paid-in → expenses → cash on hand,
    // plus outstanding debt (members + guests) and the projected cash if everyone
    // settled up. Kept in lib/treasurySummary.ts (pure, tested).
    //
    // Always on the raw balances: the Übersicht is what every member reads, so it
    // must show the club's real figures. The player filter and its leaving-member
    // simulation live in the Analyse tab and scope that tab only.
    const summary = treasurySummary(balances, guestBalances as Balance[], expenses as Expense[])

    const totalOutstanding = balances.reduce((s, b) => b.balance < 0 ? s + Math.abs(b.balance) : s, 0)
    const totalSurplus = balances.reduce((s, b) => b.balance > 0 ? s + b.balance : s, 0)
    // Total paid in by members (gross deposits) — separate from totalSurplus (credit),
    // since credit is money the till already owes back to the member, not free cash.
    const totalPaidMembers = balances.reduce((s, b) => s + cashPaidIn(b), 0)
    const maxAccountPenalty = balances.reduce((m, b) => Math.max(m, b.penalty_total), 0)
    // Debtor / credit / settled splits — the "Wer schuldet noch?" card and the Konten tab
    // both read the whole club, so one unfiltered derivation serves both.
    const debtors = [...balances].filter(b => b.balance < -0.005).sort((a, b) => a.balance - b.balance)
    const credits = balances.filter(b => b.balance > 0.005).sort((a, b) => b.balance - a.balance)
    const exactlySettled = balances.filter(b => b.balance >= -0.005 && b.balance <= 0.005)

    const guestDebtors = (guestBalances as Balance[]).filter(b => b.balance < -0.005)
        .sort((a, b) => a.balance - b.balance)

    // Merged bookings for Buchungen tab — sorted by effective date desc
    // Uses the `date` field if set (admin backdate), otherwise `created_at`
    const mergedBookings: BookingEntry[] = [
        ...(allPayments as Payment[]).map(p => ({kind: 'payment' as const, data: p})),
        ...(expenses as Expense[]).map(e => ({kind: 'expense' as const, data: e})),
    ].sort((a, b) => {
        const ta = a.data.date ?? a.data.created_at ?? ''
        const tb = b.data.date ?? b.data.created_at ?? ''
        return tb.localeCompare(ta)
    })

    const aq = accountSearch.trim().toLowerCase()
    const filteredBalances = aq
        ? [...balances].filter(b => b.name.toLowerCase().includes(aq) || (b.nickname ?? '').toLowerCase().includes(aq))
        : balances

    const bq = bookingSearch.trim().toLowerCase()
    const filteredBookings = bq
        ? mergedBookings.filter(entry =>
            entry.kind === 'payment'
                ? entry.data.member_name.toLowerCase().includes(bq) || (entry.data.note ?? '').toLowerCase().includes(bq)
                : entry.data.description.toLowerCase().includes(bq)
                    || (entry.data.category != null && t(`treasury.category.${entry.data.category}`).toLowerCase().includes(bq))
        )
        : mergedBookings

    // Month separators in the Kassenbuch: the cash balance at the end of each month,
    // derived from the same event stream as the Verlauf graph (all bookings, unfiltered).
    const monthStatements = new Map(
        monthlyStatements(clubEventsFromBookings(allPayments as any[], expenses as any[]), [])
            .map(m => [monthKeyOf(new Date(m.start)), m]))
    const bookingMonthScale = maxAbs([...monthStatements.values()].flatMap(m => [m.inflow, m.outflow]))
    // Month sections fold: only the newest month is open until the user opens others (a search shows all).
    const [monthToggles, setMonthToggles] = useState<Record<string, boolean>>({})
    const isMonthOpen = (scope: string, key: string, newest: boolean, forceOpen = false) =>
        forceOpen || (monthToggles[`${scope}:${key}`] ?? newest)
    const toggleMonth = (scope: string, key: string, open: boolean) =>
        setMonthToggles(prev => ({...prev, [`${scope}:${key}`]: !open}))
    // Two thin bars under a month header — in vs. out on one scale shared by every month,
    // so a busy month is visibly longer than a quiet one.
    const monthBars = (inflow: number, outflow: number, scale: number, testid: string) => scale > 0 && (
        <span className="basis-full flex flex-col gap-0.5 mt-1" data-testid={testid}
              role="img" aria-label={fill(t('treasury.bar.monthAria'), {in: fe(inflow), out: fe(Math.abs(outflow))})}>
            <ProportionBar height={4} total={scale} ariaLabel="" segments={[{key: 'in', value: inflow, color: 'var(--positive)'}]}/>
            <ProportionBar height={4} total={scale} ariaLabel="" segments={[{key: 'out', value: Math.abs(outflow), color: 'var(--danger)'}]}/>
        </span>
    )

    const paypalHandle = (club as any)?.settings?.paypal_me as string | undefined
    const bankAccount = clubBankAccount(club?.settings)
    const myRegularMemberId = user?.regular_member_id
    const myBalanceEntry = balances.find(b => b.regular_member_id === myRegularMemberId)
    const myDebtAmount = myBalanceEntry && myBalanceEntry.balance < -0.005 ? Math.abs(myBalanceEntry.balance) : 0
    const hasPendingMyRequest = myPaymentRequests.some((r: any) => r.status === 'pending')

    const pendingRequestCount = seesDesk ? paymentRequests.length : 0
    const isMoreTab = (id: string) => id === 'analysis' || id === 'charts' || id === 'audit'
    const TABS = [
        {id: 'overview', label: t('treasury.tab.overview')},
        ...(seesDesk ? [{id: 'treasurer', label: t('role.treasurer') + (pendingRequestCount > 0 ? ` (${pendingRequestCount})` : '')}] as const : []),
        {id: 'analysis', label: t('treasury.tab.analysis')},
        {id: 'charts', label: t('treasury.tab.charts')},
        {id: 'accounts', label: t('treasury.tab.accounts')},
        {id: 'bookings', label: t('treasury.tab.bookings')},
        {id: 'audit', label: t('treasury.tab.audit')},
    ] as const

    // Statement (payments + penalties per evening) for an expanded account.
    const statementMonthScale = maxAbs([...statementMonths(accountStatement).values()].flatMap(m => [m.paid, m.penalties]))
    const eveningScale = maxAbs(accountStatement.flatMap(e => e.kind === 'evening' ? [e.total] : []))

    const renderStatement = (memberId: number, memberName: string) => !memberPaymentsLoading && !memberPenaltiesLoading && accountStatement.length > 0 ? (
        <StatementNew entries={accountStatement} months={statementMonths(accountStatement)} eveningScale={eveningScale}
                      isOpen={(key, newest) => isMonthOpen(`acct${expandedMember}`, key, newest)}
                      onToggle={(key, open) => toggleMonth(`acct${expandedMember}`, key, open)}
                      monthBars={m => monthBars(m.paid, m.penalties, statementMonthScale, 'statement-month-bars')}
                      admin={admin}
                      onEdit={p => openEditPayment(p, memberId, memberName)}
                      onDelete={p => setConfirmDeletePayment({id: p.id, memberId})}/>
    ) : memberPaymentsLoading || memberPenaltiesLoading ? <SkeletonRows rows={3}/>
        : <p className="text-xs text-muted mb-2">{t('treasury.payment.noHistory')}</p>

    // My account below the figure: share paid, trend and history
    const myDetails = myBalanceEntry && (
        <>
            {paidShare(myBalanceEntry) !== null && (
                <>
                    <PaidShareBar b={myBalanceEntry}/>
                    <div className="text-xs text-muted mt-1">
                        {Math.round((paidShare(myBalanceEntry) ?? 0) * 100)}% {t('treasury.my.paidShare')}
                    </div>
                </>
            )}
            {myRegularMemberId != null && <MyBalanceSparkline memberId={myRegularMemberId}/>}
            <div className="mt-2 pt-2 border-t border-line" data-testid="my-history">
                <ExpandableCard bare
                                headerClassName="text-xs font-bold text-muted py-1"
                                title={t('treasury.my.history')}
                                // The statement is the expanded member's: another account opened since closes mine
                                open={showMyHistory && expandedMember === myRegularMemberId}
                                onToggle={open => {
                                    setShowMyHistory(open)
                                    setExpandedMember(open ? myRegularMemberId ?? null : null)
                                }}>
                    <div className="pt-2">
                        {renderStatement(myRegularMemberId as number, myBalanceEntry.nickname || myBalanceEntry.name)}
                    </div>
                </ExpandableCard>
            </div>
        </>
    )
    const myPayment = myBalanceEntry && myDebtAmount > 0 && (paypalHandle || bankAccount) && (
        <div className="mt-2 pt-2 border-t border-line">
            {!hasPendingMyRequest ? (
                !reportingMyPayment ? (
                    <div className="flex flex-col gap-2">
                        {bankAccount && (
                            <GiroCodeButton account={bankAccount} amount={myDebtAmount}
                                            memberId={myBalanceEntry.regular_member_id}
                                            memberName={myBalanceEntry.nickname || myBalanceEntry.name}
                                            variant={paypalHandle ? 'secondary' : 'primary'}/>
                        )}
                        <div className="flex gap-2">
                            {paypalHandle && (
                                <a
                                    href={`https://paypal.me/${paypalHandle}/${myDebtAmount.toFixed(2)}EUR`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="btn-primary flex-1 text-center text-sm py-2 no-underline"
                                >
                                    {t('profile.payNow')}
                                </a>
                            )}
                            <Button variant="secondary" size="sm" className="flex-1"
                                    onClick={() => { setReportingMyPayment(true); setMyPaymentAmount('') }}>
                                <span>{t('profile.reportPayment')}</span> <span aria-hidden="true">✓</span>
                            </Button>
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                            <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">€</span>
                            <input
                                className="kce-input flex-1"
                                type="text" inputMode="decimal"
                                value={myPaymentAmount}
                                placeholder={myDebtAmount.toFixed(2)}
                                onChange={e => setMyPaymentAmount(e.target.value)}
                            />
                        </div>
                        <div className="flex gap-2">
                            <Button variant="secondary" size="sm" className="flex-1"
                                    onClick={() => { setReportingMyPayment(false); setMyPaymentAmount('') }}>
                                {t('action.cancel')}
                            </Button>
                            <Button variant="primary" size="sm" className="flex-1" onClick={async () => {
                                const amt = myPaymentAmount.trim()
                                    ? parseFloat(myPaymentAmount.replace(',', '.'))
                                    : myDebtAmount
                                if (!amt || amt <= 0) return
                                try {
                                    await api.createPaymentRequest({amount: amt})
                                    await refetchMyPaymentRequests()
                                    if (admin) refetchPaymentRequests()
                                    setReportingMyPayment(false)
                                    setMyPaymentAmount('')
                                    showToast(`${t('profile.reportPayment')} ✓`)
                                } catch (e) { toastError(e) }
                            }}>
                                <span>{t('profile.reportPayment')}</span> <span aria-hidden="true">✓</span>
                            </Button>
                        </div>
                    </div>
                )
            ) : (
                <div className="text-xs text-accent-fg text-center py-1">
                    {t('paymentRequest.pending')}
                </div>
            )}
        </div>
    )

    async function remindDebtors() {
        setRemindingDebtors(true)
        try {
            await api.remindDebtors()
            showToast(t('treasury.remindDebtorsDone'))
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setRemindingDebtors(false)
        }
    }

    const requestDate = (iso: string | null) => iso
        ? new Date(iso).toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: '2-digit'}) : ''

    /** Payments members reported that wait for the treasurer. */
    const pendingRequests = seesDesk && paymentRequests.length > 0 && (
        <div className="mb-3">
            {paymentRequests.map(r => (
                <div key={r.id} className={`mb-2 rounded-xl bg-surface p-3.5 ${deepLinkRid === r.id ? 'ring-2 ring-accent' : ''}`}>
                    <p className="text-base font-bold">
                        {fill(t('paymentRequest.reports'), {name: r.member_name, amount: fe(r.amount)})}
                    </p>
                    <p className="text-sm text-muted">
                        {[r.note, requestDate(r.created_at), t('paymentRequest.waiting')].filter(Boolean).join(' · ')}
                    </p>
                    {admin && (
                        <div className="mt-3 flex gap-2">
                            <Button variant="primary" className="flex-1 !min-h-12"
                                    onClick={() => confirmRequest(r.id, r.regular_member_id)}>
                                {t('paymentRequest.confirmPayment')}
                            </Button>
                            <Button variant="secondary" className="!min-h-12" onClick={() => rejectRequest(r.id)}>
                                {t('paymentRequest.reject')}
                            </Button>
                        </div>
                    )}
                </div>
            ))}
        </div>
    )

    // Me first, then whoever owes the most
    const sortedAccounts = [...filteredBalances].sort((a, b) => {
        if (myRegularMemberId) {
            if (a.regular_member_id === myRegularMemberId) return -1
            if (b.regular_member_id === myRegularMemberId) return 1
        }
        return a.balance - b.balance
    })
    const sortedGuests = [...(guestBalances as Balance[])].sort((a, b) => a.balance - b.balance)

    const bookingLines = (): BookingLine[] => filteredBookings.map(entry => {
        if (entry.kind === 'payment') {
            const p = entry.data
            return {
                key: `p-${p.id}`, date: p.date ?? p.created_at, title: p.member_name,
                mine: p.regular_member_id === myRegularMemberId,
                note: p.note ?? (p.is_writeoff ? null
                    : p.amount >= 0 ? t('treasury.payment.deposit') : t('treasury.payment.withdrawal')),
                amount: p.amount, writeoff: p.is_writeoff, edited: !!p.updated_at,
                onEdit: () => openEditPayment(p, p.regular_member_id, p.member_name),
                onDelete: () => setConfirmDeletePayment({id: p.id, memberId: p.regular_member_id}),
            }
        }
        const e = entry.data
        return {
            // An expense counts up what left the till; the line shows what came in
            key: `e-${e.id}`, date: e.date ?? e.created_at, title: e.description, club: true, note: null,
            amount: -e.amount, edited: !!e.updated_at,
            trip: e.trip_id != null ? tripName(e.trip_id) : undefined,
            category: e.category ? t(`treasury.category.${e.category}`) : undefined,
            receipt: !!e.receipt,
            onReceipt: e.receipt?.can_view ? () => setReceiptTarget({expenseId: e.id, title: e.description}) : undefined,
            onEdit: () => openEditExpense(e),
            onDelete: () => setConfirmDeleteExpense(e.id),
        }
    })

    /** Who paid which part of their penalties, folded away on the accounts tab. */
    const shareChart = balances.length > 0 && (
        <ExpandableCard className="mb-3"
                        headerClassName="!min-h-11"
                        title={<span className="text-sm font-bold text-accent-fg">{t('treasury.accounts.shareChart')}</span>}>
                <div>
                    <div className="flex items-center justify-end gap-3 text-xs text-muted mb-2">
                        <span className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full inline-block flex-shrink-0" style={{background: 'var(--positive-fg)'}}/>
                            {t('treasury.paidLabel')}
                        </span>
                        <span className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full inline-block flex-shrink-0" style={{background: 'var(--danger-fg)'}}/>
                            {t('treasury.accounts.shareChartOpen')}
                        </span>
                    </div>
                    <div className="flex flex-col gap-2.5">
                        {[...balances].sort((a, b) => b.penalty_total - a.penalty_total).map(b => {
                            const isMe = b.regular_member_id === myRegularMemberId
                            const paidPortion = Math.max(0, Math.min(b.payments_total, b.penalty_total))
                            const openPortion = Math.max(0, b.penalty_total - b.payments_total)
                            const paidPct = maxAccountPenalty > 0 ? (paidPortion / maxAccountPenalty) * 100 : 0
                            const openPct = maxAccountPenalty > 0 ? (openPortion / maxAccountPenalty) * 100 : 0
                            return (
                                <div key={b.regular_member_id}>
                                    <div className="flex items-center justify-between text-xs mb-1">
                                        <span className="font-bold truncate flex items-center gap-1">
                                            {b.nickname || b.name}
                                            {isMe && <MeBadge/>}
                                        </span>
                                        <span className="text-muted flex-shrink-0">{fe(paidPortion)} / {fe(b.penalty_total)}</span>
                                    </div>
                                    <div className="h-1.5 rounded-full overflow-hidden flex"
                                         style={{background: 'var(--surface-2)', gap: '2px'}}>
                                        {paidPct > 0 && <div className="h-full rounded-full" style={{width: `${paidPct}%`, background: 'var(--positive-fg)'}}/>}
                                        {openPct > 0 && <div className="h-full rounded-full" style={{width: `${openPct}%`, background: 'var(--danger-fg)'}}/>}
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                </div>
        </ExpandableCard>
    )

    /** Chips in the sheets that pick a person. */
    const pickClass = (selected: boolean) => `chip ${selected ? 'active' : ''}`

    const isClubBooking = bookingTarget === 'club'
    const showAsExpense = !isClubBooking && bookingDirection === 'in'
    // Trip, category and receipt go with a club expense, also with one a member paid for
    const bookingIsExpense = isClubBooking || (showAsExpense && bookingAsExpense)
    const editIsExpense = editTarget?.kind === 'expense' || (editTarget?.kind === 'payment' && editAsExpense && editDirection === 'in')
    function viewEditReceipt() {
        const expense = (expenses as Expense[]).find(e => e.receipt && e.receipt.id === editReceipt.current?.id)
        if (expense) setReceiptTarget({expenseId: expense.id, title: expense.description})
    }
    const bookingValid = parseAmount(bookingAmount) > 0
        && (bookingIsExpense ? bookingNote.trim().length > 0 : true)
    const editValid = parseAmount(editAmount) > 0 && (editIsExpense ? editNote.trim().length > 0 : true)

    return (
        <div className="page-scroll px-3 py-3 pb-24">
            {/* The tabs say where you are, and the export sits beside the cash figure */}
            {/* The three evaluating tabs share "more" */}
            <Tabs items={[
                ...TABS.filter(tb => !isMoreTab(tb.id)),
                {id: 'more', label: t('treasury.tab.more')},
            ]} value={isMoreTab(tab) ? 'more' : tab} className="mb-3"
                  onChange={id => setTab(id === 'more' ? 'analysis' : id as typeof tab)}/>
            {isMoreTab(tab) && (
                <div className="kce-segment kce-segment-raised flex gap-1 mb-3" role="group" aria-label={t('treasury.tab.more')}>
                    {TABS.filter(tb => isMoreTab(tb.id)).map(tb => (
                        <button key={tb.id} type="button" aria-pressed={tab === tb.id}
                                className="flex-1 font-bold" onClick={() => setTab(tb.id)}>
                            {tb.label}
                        </button>
                    ))}
                </div>
            )}

            {/* ── Übersicht ── */}
            {tab === 'overview' && (
                <OverviewNew
                    requests={admin && pendingRequests} admin={admin} myMemberId={myRegularMemberId}
                    netAssets={summary.cashOnHand}
                    flow={<TreasuryFlow summary={summary} expenses={expenses as any[]} years={bookingYears}
                                        onAnalysis={() => setTab('analysis')}/>}
                    mine={myBalanceEntry} myDetails={myDetails} myPayment={myPayment}
                    myDetailsOpen={showMyAccount}
                    onToggleMyDetails={() => {
                        if (showMyAccount) {
                            setShowMyHistory(false)
                            setExpandedMember(null)
                        }
                        setShowMyAccount(!showMyAccount)
                    }}
                    debtors={debtors} credits={credits} settled={exactlySettled} guests={guestDebtors}
                    loading={(balancesLoading && balances.length === 0) || (expensesLoading && expenses.length === 0)}
                    avatarOf={id => regularMembers.find(m => m.id === id)?.avatar}
                    onExport={() => setShowExportSheet(true)}
                    onSettle={b => openPaymentSheet(b.regular_member_id, b.nickname || b.name, Math.abs(b.balance))}
                    onTransfer={b => openTransferSheet(b.regular_member_id, b.nickname || b.name, Math.abs(b.balance))}
                    onRemind={remindDebtors} reminding={remindingDebtors}/>
            )}

            {/* ── Kassenwart ── */}
            {tab === 'treasurer' && (
                <TreasurerDesk
                    requests={pendingRequests} canManage={admin} members={regularMembers}
                    cashBalance={summary.cashBalance} debtors={debtors} guests={guestDebtors} balances={balances}
                    loading={(balancesLoading && balances.length === 0) || (expensesLoading && expenses.length === 0)}
                    onBook={openBookingSheet} onExport={() => setShowExportSheet(true)}
                    onAccounts={() => setTab('accounts')} onRemind={remindDebtors} reminding={remindingDebtors}/>
            )}

            {/* ── Analyse ── */}
            {tab === 'analysis' && <TreasuryAnalysis/>}
            {tab === 'charts' && <Suspense fallback={<SkeletonChart height="260px"/>}><TreasuryCharts/></Suspense>}
            {tab === 'audit' && <TreasuryAudit/>}

            {/* ── Konten ── */}
            {tab === 'accounts' && (
                <AccountsNew
                    requests={admin && pendingRequests} admin={admin} myMemberId={myRegularMemberId}
                    totals={balances.length > 0
                        ? {open: totalOutstanding, paid: totalPaidMembers, credit: totalSurplus, debtors: debtors.length}
                        : null}
                    shareChart={shareChart} search={accountSearch} onSearch={setAccountSearch}
                    loading={balancesLoading && balances.length === 0}
                    accounts={sortedAccounts} guests={sortedGuests}
                    expanded={expandedMember} onExpand={setExpandedMember}
                    statement={renderStatement} myPayment={myPayment}
                    avatarOf={id => regularMembers.find(m => m.id === id)?.avatar}
                    onSettle={b => openPaymentSheet(b.regular_member_id, b.nickname || b.name, Math.abs(b.balance))}
                    onRecord={b => openPaymentSheet(b.regular_member_id, b.nickname || b.name)}
                    onTransfer={b => openTransferSheet(b.regular_member_id, b.nickname || b.name, Math.abs(b.balance))}/>
            )}

            {/* ── Buchungen ── */}
            {tab === 'bookings' && (
                <BookingsNew
                    cash={summary.cashOnHand} cashBalance={summary.cashBalance} admin={admin} onAdd={openBookingSheet}
                    search={bookingSearch} onSearch={setBookingSearch}
                    loading={(allPaymentsLoading || expensesLoading) && filteredBookings.length === 0}
                    lines={bookingLines()} months={monthStatements}
                    isOpen={(key, newest) => isMonthOpen('book', key, newest)}
                    onToggle={(key, open) => toggleMonth('book', key, open)}
                    monthBars={m => monthBars(m.inflow, m.outflow, bookingMonthScale, 'booking-month-bars')}/>
            )}

            {/* Confirm payment deletion */}
            <ConfirmSheet open={!!confirmDeletePayment} onClose={() => {setConfirmDeletePayment(null); setDeletePaymentReason('')}}
                          title={t('treasury.payment.deleteConfirm')} message={t('treasury.payment.deleteConfirmHint')}
                          confirmLabel={t('action.delete')} withCancel busy={deletingPaymentId !== null}
                          onConfirm={() => confirmDeletePayment && deletePayment(confirmDeletePayment.id, deletePaymentReason)}>
                <input className="kce-input" value={deletePaymentReason}
                       onChange={e => setDeletePaymentReason(e.target.value)}
                       placeholder={t('treasury.payment.deleteReasonPlaceholder')} />
            </ConfirmSheet>

            {/* Confirm expense deletion */}
            <ConfirmSheet open={!!confirmDeleteExpense} onClose={() => {setConfirmDeleteExpense(null); setDeleteExpenseReason('')}}
                          title={t('treasury.expense.deleteConfirm')} message={t('treasury.expense.deleteConfirmHint')}
                          confirmLabel={t('action.delete')} withCancel busy={deletingExpenseId !== null}
                          onConfirm={() => confirmDeleteExpense !== null && deleteExpense(confirmDeleteExpense, deleteExpenseReason)}>
                <input className="kce-input" value={deleteExpenseReason}
                       onChange={e => setDeleteExpenseReason(e.target.value)}
                       placeholder={t('treasury.expense.deleteReasonPlaceholder')} />
            </ConfirmSheet>

            {/* Edit booking sheet */}
            <Sheet open={!!editTarget} onClose={() => setEditTarget(null)} title={t('treasury.booking.edit')} onSubmit={submitEdit}>
                <div className="flex flex-col gap-3">
                    {editTarget?.kind === 'payment' && (
                        <div><label className="field-label">{t('treasury.booking.for')}: <span className="font-bold text-ink">{editTarget.label}</span></label></div>
                    )}

                    {/* Direction */}
                    <ModeToggle
                        options={editTarget?.kind === 'expense'
                            ? [
                                {value: 'in', label: t('treasury.booking.income')},
                                {value: 'out', label: t('treasury.booking.expense')},
                            ]
                            : [
                                {value: 'in', label: t('treasury.payment.deposit')},
                                {value: 'out', label: t('treasury.payment.withdrawal')},
                            ]
                        }
                        value={editDirection}
                        onChange={v => setEditDirection(v as 'in' | 'out')}/>

                    {editTarget?.kind === 'payment' && editDirection === 'in' && editPayCanExpense && (
                        <label className="flex items-start gap-2 text-sm cursor-pointer">
                            <input type="checkbox" className="mt-1" checked={editAsExpense}
                                   onChange={e => setEditAsExpense(e.target.checked)}/>
                            <span>
                                <span className="font-bold">{t('treasury.booking.asExpense')}</span>
                                <span className="block text-xs text-muted">{t('treasury.booking.asExpenseHint')}</span>
                            </span>
                        </label>
                    )}

                    {editIsExpense && <ReceiptField draft={editReceipt} onView={viewEditReceipt}/>}

                    {/* Amount */}
                    <Field label={t('treasury.payment.amount')}>
                        <div className="flex items-center gap-2">
                            <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0 select-none">€</span>
                            <input className="kce-input flex-1" type="text" inputMode="decimal"
                                   value={editAmount} onChange={e => setEditAmount(e.target.value)}
                                   placeholder="0,00" autoFocus/>
                        </div>
                    </Field>

                    {/* Note / description */}
                    <Field label={editTarget?.kind === 'expense' ? t('treasury.expense.description') : t('treasury.payment.note')}>
                        <input className="kce-input" value={editNote}
                               onChange={e => setEditNote(e.target.value)}
                               placeholder={editTarget?.kind === 'expense' ? t('treasury.expense.descPlaceholder') : t('treasury.payment.notePlaceholder')}/>
                    </Field>

                    {/* Date override */}
                    <Field label={t('treasury.expense.date')}>
                        <input type="date" className="kce-input" value={editDate}
                               onChange={e => setEditDate(e.target.value)}/>
                    </Field>

                    {editIsExpense && !(editTarget?.kind === 'expense' && editDirection === 'in') && (
                        <CategoryField value={editCategory} onChange={setEditCategory}/>
                    )}

                    {editIsExpense && (
                        <TripPicker trips={trips as ClubTrip[]} value={editTrip} onChange={setEditTrip}/>
                    )}

                    <Button type="submit" variant="primary" block
                            disabled={savingEdit || !editValid}>
                        ✓ {t('action.save')}
                    </Button>
                </div>
            </Sheet>

            <ReceiptSheet target={receiptTarget} onClose={() => setReceiptTarget(null)}/>

            {/* Guest cost transfer sheet */}
            <Sheet open={!!transferGuest} onClose={() => setTransferGuest(null)} title={t('treasury.transfer.title')} onSubmit={submitTransfer}>
                <div className="flex flex-col gap-3">
                    <p className="text-xs text-muted">
                        {t('treasury.transfer.hint')}
                    </p>
                    <div><label className="field-label">{t('treasury.transfer.fromGuest')}: <span className="font-bold text-ink">{transferGuest?.name ?? ''}</span></label></div>
                    <Field label={t('treasury.transfer.target')}>
                        {memberPickerList.length === 0
                            ? <p className="text-xs text-muted">{t('treasury.transfer.noTargets')}</p>
                            : (
                                <div className="flex gap-2 flex-wrap">
                                    {memberPickerList.map(m => (
                                        <button key={m.regular_member_id} type="button"
                                                className={pickClass(transferTargetId === m.regular_member_id)}
                                                onClick={() => setTransferTargetId(m.regular_member_id)}>
                                            {m.nickname || m.name}
                                        </button>
                                    ))}
                                </div>
                            )}
                    </Field>
                    <Field label={t('treasury.payment.amount')}>
                        <div className="flex items-center gap-2">
                            <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0 select-none">€</span>
                            <input className="kce-input flex-1" type="text" inputMode="decimal"
                                   value={transferAmount} onChange={e => setTransferAmount(e.target.value)}
                                   placeholder="0,00"/>
                        </div>
                    </Field>
                    <Field label={t('treasury.payment.note')}>
                        <input className="kce-input" value={transferNote}
                               onChange={e => setTransferNote(e.target.value)}
                               placeholder={t('treasury.transfer.notePlaceholder')}/>
                    </Field>
                    <Button type="submit" variant="primary" block
                            disabled={transferring || !transferTargetId || parseAmount(transferAmount) <= 0}>
                        ✓ {t('treasury.transfer.submit')}
                    </Button>
                </div>
            </Sheet>

            {/* Payment sheet */}
            <Sheet open={!!paymentTarget} onClose={() => setPaymentTarget(null)} title={paymentTarget?.name ?? ''} onSubmit={submitPayment}>
                <div className="flex flex-col gap-3">
                    <ModeToggle
                        options={[
                            {value: 'deposit', label: t('treasury.payment.deposit')},
                            {value: 'withdrawal', label: t('treasury.payment.withdrawal')},
                        ]}
                        value={paymentMode}
                        onChange={v => setPaymentMode(v as 'deposit' | 'withdrawal')}/>
                    <Field label={t('treasury.payment.amount')}>
                        <div className="flex items-center gap-2">
                            <span
                                className="text-muted font-bold text-sm w-5 text-center flex-shrink-0 select-none">€</span>
                            <input className="kce-input flex-1" type="text" inputMode="decimal"
                                   value={paymentAmount} onChange={e => setPaymentAmount(e.target.value)}
                                   placeholder="0,00" autoFocus/>
                        </div>
                    </Field>
                    <Field label={t('treasury.payment.note')}>
                        <input className="kce-input" value={paymentNote}
                               onChange={e => setPaymentNote(e.target.value)}
                               placeholder={t('treasury.payment.notePlaceholder')}/>
                    </Field>
                    <Button type="submit" variant="primary" block
                            disabled={saving || !paymentAmount || parseAmount(paymentAmount) <= 0}>
                        ✓ {t('treasury.payment.record')}
                    </Button>
                </div>
            </Sheet>

            {/* New booking sheet */}
            <Sheet open={bookingSheet} onClose={() => setBookingSheet(false)} title={t('treasury.booking.add')} onSubmit={submitBooking}>
                <div className="flex flex-col gap-3">
                    {/* Target: Club or member */}
                    <Field label={t('treasury.booking.for')}>
                        <div className="flex gap-2 flex-wrap">
                            <button type="button"
                                    className={pickClass(bookingTarget === 'club')}
                                    onClick={() => { setBookingTarget('club'); setBookingDirection('out') }}>
                                {t('treasury.booking.club')}
                            </button>
                            {memberPickerList.map(m => (
                                <button key={m.regular_member_id} type="button"
                                        className={pickClass(bookingTarget === m.regular_member_id)}
                                        onClick={() => { setBookingTarget(m.regular_member_id); setBookingDirection('in') }}>
                                    {m.nickname || m.name}
                                </button>
                            ))}
                        </div>
                    </Field>

                    {/* Direction */}
                    <ModeToggle
                        options={isClubBooking
                            ? [
                                {value: 'in', label: t('treasury.booking.income')},
                                {value: 'out', label: t('treasury.booking.expense')},
                            ]
                            : [
                                {value: 'in', label: t('treasury.payment.deposit')},
                                {value: 'out', label: t('treasury.payment.withdrawal')},
                            ]
                        }
                        value={bookingDirection}
                        onChange={v => setBookingDirection(v as 'in' | 'out')}/>

                    {/* Member paid a club cost out of pocket → also book a linked club expense */}
                    {showAsExpense && (
                        <label className="flex items-start gap-2 text-sm cursor-pointer">
                            <input type="checkbox" className="mt-1" checked={bookingAsExpense}
                                   onChange={e => setBookingAsExpense(e.target.checked)}/>
                            <span>
                                <span className="font-bold">{t('treasury.booking.asExpense')}</span>
                                <span className="block text-xs text-muted">{t('treasury.booking.asExpenseHint')}</span>
                            </span>
                        </label>
                    )}

                    {bookingIsExpense && <ReceiptField draft={bookingReceipt}/>}

                    {/* Amount */}
                    <Field label={t('treasury.payment.amount')}>
                        <div className="flex items-center gap-2">
                            <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0 select-none">€</span>
                            <input className="kce-input flex-1" type="text" inputMode="decimal"
                                   value={bookingAmount} onChange={e => setBookingAmount(e.target.value)}
                                   placeholder="0,00" autoFocus/>
                        </div>
                    </Field>

                    {/* Note / description */}
                    <Field label={isClubBooking ? t('treasury.expense.description') : t('treasury.payment.note')}>
                        <input className="kce-input" value={bookingNote}
                               onChange={e => setBookingNote(e.target.value)}
                               placeholder={isClubBooking ? t('treasury.expense.descPlaceholder') : t('treasury.payment.notePlaceholder')}/>
                    </Field>

                    {bookingIsExpense && !(isClubBooking && bookingDirection === 'in') && (
                        <CategoryField value={bookingCategory} onChange={setBookingCategory}/>
                    )}

                    {bookingIsExpense && (
                        <TripPicker trips={trips as ClubTrip[]} value={bookingTrip} onChange={setBookingTrip}/>
                    )}

                    {/* Date override */}
                    <Field label={t('treasury.expense.date')}>
                        <input type="date" className="kce-input" value={bookingDate}
                               onChange={e => setBookingDate(e.target.value)}/>
                    </Field>

                    <Button type="submit" variant="primary" block
                            disabled={savingBooking || !bookingValid}>
                        ✓ {t('action.save')}
                    </Button>
                </div>
            </Sheet>

            {/* Export sheet — admin only */}
            <Sheet open={showExportSheet} onClose={() => setShowExportSheet(false)} title={t('report.export')} onSubmit={downloadReport}>
                <div className="flex flex-col gap-3">
                    <Field label={t('report.year')}>
                        <select
                            value={exportYear ?? ''}
                            onChange={e => setExportYear(e.target.value ? parseInt(e.target.value, 10) : null)}
                            className="kce-input">
                            <option value="">{t('report.yearAll')}</option>
                            {bookingYears.map(y => (
                                <option key={y} value={y}>{y}</option>
                            ))}
                        </select>
                    </Field>
                    <Field label={t('report.format')}>
                        <select
                            value={exportFormat}
                            onChange={e => setExportFormat(e.target.value as 'xlsx' | 'pdf')}
                            className="kce-input">
                            <option value="xlsx">Excel</option>
                            <option value="pdf">PDF</option>
                        </select>
                    </Field>
                    <Button type="submit" variant="primary" block disabled={exporting}>
                        {exporting ? t('report.downloading') : t('report.download')}
                    </Button>
                </div>
            </Sheet>

        </div>
    )
}
