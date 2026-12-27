import {Plus} from 'lucide-react'
import {useRef, useState} from 'react'
import {NicknameSuggestions} from '@/components/ai/AiSuggestions.tsx'
import {getHashParams, clearHashParams} from '@/utils/hashParams.ts'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {isAdmin, useAppStore} from '@/store/app.ts'
import {useActiveEvening} from '@/hooks/useEvening.ts'
import {useT} from '@/i18n'
import {treasurySummary} from '@/lib/treasurySummary.ts'
import {api} from '@/api/client.ts'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {ActionItem, CardActionMenu, type SheetAction} from '@/components/ui/ActionSheet.tsx'
import {LedgerHeading, LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {Empty} from '@/components/ui/Empty.tsx'
import {MemberRow} from '@/components/ui/MemberRow.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {ModeToggle} from '@/components/ui/ModeToggle.tsx'
import {Avatar} from '@/components/ui/Avatar.tsx'
import {SearchInput} from '@/components/ui/SearchInput.tsx'
import {showToast} from '@/components/ui/Toast.tsx'
import {morphFrom} from '@/lib/viewTransition.ts'
import {toastError} from '@/utils/error.ts'
import {shareOrCopy} from '@/utils/share.ts'
import {useOnline} from '@/hooks/useOnline.ts'
import {parseAmount} from '@/utils/parse.ts'
import {todayDateInput} from '@/lib/datetime.ts'
import {formatMemberships, membershipsValid} from '@/lib/membership.ts'
import {MembershipFields} from '@/components/members/MembershipFields.tsx'
import type {Membership, RegularMember, UserRole} from '@/types.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {Switch} from '@/components/ui/Switch.tsx'
import {AddButton} from '@/components/ui/AddButton.tsx'

type MemberAction = SheetAction

const CLUB_ROLES: { role: UserRole; labelKey: string; descKey: string }[] = [
    {role: 'admin', labelKey: 'role.admin', descKey: 'member.roles.desc.admin'},
    {role: 'treasurer', labelKey: 'role.treasurer', descKey: 'member.roles.desc.treasurer'},
    {role: 'auditor', labelKey: 'role.auditor', descKey: 'member.roles.desc.auditor'},
    {role: 'committee', labelKey: 'role.committee', descKey: 'member.roles.desc.committee'},
    {role: 'zeugwart', labelKey: 'role.zeugwart', descKey: 'member.roles.desc.zeugwart'},
]

export function MembersPage() {
    const t = useT()
    const isOnline = useOnline()
    const qc = useQueryClient()
    const {regularMembers, setRegularMembers, user, setUser} = useAppStore()
    const {evening, invalidate: invalidateEvening} = useActiveEvening()
    const admin = isAdmin(user)

    const {data: pins = []} = useQuery({queryKey: ['pins'], queryFn: api.listPins, staleTime: 60000})

    const [showInactive, setShowInactive] = useState(false)
    // Leaving the club, or settling the account of somebody who already left
    const [leaving, setLeaving] = useState<RegularMember | null>(null)
    const [leaveDate, setLeaveDate] = useState('')
    const [leaveSettle, setLeaveSettle] = useState<'later' | 'now'>('later')
    // undefined while loading, null when it could not be loaded
    const [leaveBalance, setLeaveBalance] = useState<number | null | undefined>(undefined)
    const [leavePayout, setLeavePayout] = useState('')
    const [leaveBusy, setLeaveBusy] = useState(false)
    const leaveRequest = useRef(0)
    const [lockUser, setLockUser] = useState<{ id: number; name: string } | null>(null)
    const [promoteConfirm, setPromoteConfirm] = useState<RegularMember | null>(null)
    const [promoteEntryFee, setPromoteEntryFee] = useState('')
    const [promoteJoinDate, setPromoteJoinDate] = useState('')
    const [purgeConfirm, setPurgeConfirm] = useState<RegularMember | null>(null)
    const [purging, setPurging] = useState(false)
    const [search, setSearch] = useState(() => {
        const v = getHashParams().get('memberName') ?? ''
        if (v) clearHashParams()
        return v
    })

    // App-Nutzer — admins always fetch all so we know if inactive exist
    const {data: appUsers = [], refetch: refetchUsers, isLoading: usersLoading, isError: usersFailed} = useQuery({
        queryKey: ['club-members', admin],
        queryFn: () => api.getMembers(admin),
        staleTime: 60000,
    })

    // Stammspieler sheet
    const [sheet, setSheet] = useState(false)
    const [editing, setEditing] = useState<RegularMember | null>(null)
    const [name, setName] = useState('')
    const [nickname, setNickname] = useState('')
    const [email, setEmail] = useState('')
    const [spells, setSpells] = useState<Membership[]>([])
    const [birthDate, setBirthDate] = useState('')
    const [birthdayOptOut, setBirthdayOptOut] = useState(false)
    const [saving, setSaving] = useState(false)

    const [inviteSheet, setInviteSheet] = useState(false)
    const [inviteUrl, setInviteUrl] = useState<string | null>(null)
    const [inviteName, setInviteName] = useState('')
    const [copied, setCopied] = useState(false)

    // Reset password sheet
    const [resetSheet, setResetSheet] = useState(false)
    const [resetUrl, setResetUrl] = useState<string | null>(null)
    const [resetUserName, setResetUserName] = useState('')
    const [resetUsername, setResetUsername] = useState<string | null>(null)
    const [resetCopied, setResetCopied] = useState(false)

    // Link sheet — link app user to roster member
    const [linkSheet, setLinkSheet] = useState(false)
    const [linkUserId, setLinkUserId] = useState<number | null>(null)
    const [linkUserName, setLinkUserName] = useState('')

    // Merge sheet — merge duplicate roster entries
    const [mergeSheet, setMergeSheet] = useState(false)
    const [mergeDiscard, setMergeDiscard] = useState<RegularMember | null>(null)

    // Row action sheet — tap a member/user row to see its available actions
    const [actionSheet, setActionSheet] = useState<{ title: string; actions: MemberAction[] } | null>(null)
    const [rolesUser, setRolesUser] = useState<(typeof appUsers)[number] | null>(null)
    const [rolesMenuOpen, setRolesMenuOpen] = useState(false)
    const [selectedMenuRole, setSelectedMenuRole] = useState<UserRole>('admin')
    const [updatingRoles, setUpdatingRoles] = useState(false)

    function getUserRoles(u: { role: string; roles?: string[] }): UserRole[] {
        if (u.roles && Array.isArray(u.roles) && u.roles.length > 0) {
            return u.roles as UserRole[]
        }
        return (u.role ? [u.role] : ['member']) as UserRole[]
    }

    async function handleToggleUserRole(targetUser: (typeof appUsers)[number], roleToToggle: UserRole) {
        const currentRoles = getUserRoles(targetUser)
        const has = currentRoles.includes(roleToToggle)
        let nextRoles: UserRole[]
        if (has) {
            nextRoles = currentRoles.filter(r => r !== roleToToggle)
            if (nextRoles.length === 0) nextRoles = ['member']
        } else {
            nextRoles = [...currentRoles.filter(r => r !== 'member'), roleToToggle]
        }
        setUpdatingRoles(true)
        try {
            const res = await api.updateMemberRoles(targetUser.id, nextRoles)
            setRolesUser(prev => prev && prev.id === targetUser.id ? {...prev, role: res.role, roles: res.roles} : prev)
            if (user && targetUser.id === user.id && typeof setUser === 'function') {
                setUser({...user, role: res.role as UserRole, roles: res.roles as UserRole[]})
            }
            await Promise.all([
                refetchUsers(),
                refetchRoster(),
                qc.invalidateQueries({queryKey: ['inventory-keepers']}),
                qc.invalidateQueries({queryKey: ['inventory']}),
                qc.invalidateQueries({queryKey: ['treasury-auditors']}),
                qc.invalidateQueries({queryKey: ['treasury-audits']}),
                qc.invalidateQueries({queryKey: ['committee-members']}),
            ])
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setUpdatingRoles(false)
        }
    }

    /**
     * `origin` is the tapped row. Passing it through `morphFrom` lets the browser grow that row
     * into the sheet (#72) where View Transitions are supported; elsewhere the sheet just opens.
     */
    function openActionSheet(title: string, actions: MemberAction[], origin?: HTMLElement | null) {
        void morphFrom(origin, () => setActionSheet({
            title,
            actions: actions.map(a => ({...a, onClick: () => { setActionSheet(null); a.onClick() }})),
        }))
    }

    async function openResetSheet(userId: number, userName: string) {
        try {
            const res = await api.createResetToken(userId)
            setResetUrl(window.location.origin + res.reset_url)
            setResetUserName(userName)
            setResetUsername(res.username)
            setResetCopied(false)
            setResetSheet(true)
        } catch (e: unknown) {
            toastError(e)
        }
    }

    async function openInvite(m: RegularMember) {
        try {
            const res = await api.createMemberInvite(m.id)
            setInviteUrl(window.location.origin + res.invite_url)
            setInviteName(res.member_name)
            setCopied(false)
            setInviteSheet(true)
        } catch (e) { toastError(e) }
    }

    async function openGeneralInvite() {
        try {
            const res = await api.createInvite()
            setInviteUrl(window.location.origin + res.invite_url)
            setInviteName(t('club.invite.create'))
            setCopied(false)
            setInviteSheet(true)
        } catch (e) { toastError(e) }
    }

    async function refetchRoster() {
        const d = await api.listRegularMembers()
        setRegularMembers(d)
    }

    function openNew() {
        setEditing(null);
        setName('');
        setNickname('');
        setEmail('');
        setSpells([]);
        setBirthDate('');
        setBirthdayOptOut(false);
        setSheet(true)
    }

    function openEdit(m: RegularMember) {
        setEditing(m);
        setName(m.name);
        setNickname(m.nickname ?? '');
        setEmail(m.email ?? '');
        setSpells(m.memberships ?? []);
        setBirthDate(m.birth_date ? m.birth_date.slice(0, 10) : '');
        setBirthdayOptOut(Boolean(m.birthday_opt_out));
        setSheet(true)
    }

    const isCurrent = (m: RegularMember) => !m.is_guest && !m.deactivated_at
    const spellsChanged = !!editing && JSON.stringify(spells) !== JSON.stringify(editing.memberships ?? [])
    const spellsValid = !spellsChanged || membershipsValid(spells, isCurrent(editing), todayDateInput())

    async function save() {
        if (!name.trim() || !spellsValid) return
        setSaving(true)
        try {
            if (editing) await api.updateRegularMember(editing.id, {
                name: name.trim(),
                nickname: nickname || undefined,
                is_guest: editing.is_guest,
                // Only admins see these fields; an empty value clears them
                ...(admin ? {
                    email: email.trim(),
                    ...(spellsChanged ? {memberships: spells} : {}),
                    ...(!editing.is_guest && birthDate !== (editing.birth_date?.slice(0, 10) ?? '') ? {birth_date: birthDate} : {}),
                    ...(!editing.is_guest && birthdayOptOut !== Boolean(editing.birthday_opt_out) ? {birthday_opt_out: birthdayOptOut} : {}),
                } : {}),
            })
            else await api.createRegularMember({
                name: name.trim(),
                nickname: nickname || undefined,
                ...(admin && email.trim() ? {email: email.trim()} : {}),
                ...(admin && birthDate ? {birth_date: birthDate} : {}),
                ...(admin && birthdayOptOut ? {birthday_opt_out: birthdayOptOut} : {}),
            })
            await refetchRoster()
            // The operator's people overview shows guests and their addresses too; the membership also shifts capped balances.
            void qc.invalidateQueries({queryKey: ['superadmin-guests']})
            void qc.invalidateQueries({queryKey: ['club-celebrations']})
            void qc.invalidateQueries({queryKey: ['schedule']})
            void qc.invalidateQueries({queryKey: ['evening']})
            invalidateBalances()
            setSheet(false)
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function openLeave(m: RegularMember) {
        const request = ++leaveRequest.current
        setLeaving(m)
        setLeaveDate(todayDateInput())
        setLeaveSettle('later')
        setLeaveBalance(undefined)
        setLeavePayout('')
        let balance: number | null = null
        try {
            const balances = await api.getMemberBalances()
            balance = balances.find(b => b.regular_member_id === m.id)?.balance ?? 0
        } catch {
            // Without the balance the account cannot be settled, leaving still works
        }
        // Another member's sheet may have been opened meanwhile
        if (request !== leaveRequest.current) return
        setLeaveBalance(balance)
        // Only a real credit is paid out. Money already used up by penalties is not refunded.
        if (balance !== null && balance > 0.005) setLeavePayout(balance.toFixed(2))
    }

    const settleOnly = !!leaving?.deactivated_at
    const accountEven = typeof leaveBalance === 'number' && Math.abs(leaveBalance) <= 0.005
    const settleNow = typeof leaveBalance === 'number' && (settleOnly || accountEven || leaveSettle === 'now')

    async function leave(m: RegularMember) {
        setLeaveBusy(true)
        try {
            if (settleNow) await settleAndRemove(m, leaveBalance)
            else await api.deactivateRegularMember(m.id, leaveDate)
            await Promise.all([refetchRoster(), refetchUsers()])
            invalidateBalances()
            showToast(t(settleOnly ? 'member.settled' : 'member.left'))
            setLeaving(null)
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setLeaveBusy(false)
        }
    }

    async function settleAndRemove(m: RegularMember, balance: number) {
        await api.deleteRegularMember(m.id, m.deactivated_at ? undefined : leaveDate)
        // Write off the open debt so the balance reaches zero — not a deposit, no cash moves
        if (balance < -0.005) {
            await api.createMemberPayment({
                regular_member_id: m.id,
                amount: Math.round(-balance * 100) / 100,
                note: t('member.writeOffNote'),
                is_writeoff: true,
            })
        }
        const payoutAmt = parseAmount(leavePayout)
        if (payoutAmt > 0) {
            await api.treasuryPayout({
                payouts: [{regular_member_id: m.id, amount: payoutAmt}],
                note: t('member.payoutNote'),
            })
        }
    }

    // A guest joining for the first time
    const isNewMember = (m: RegularMember) => m.is_guest && !m.deactivated_at && !m.joined_at

    // Member status and join date change capped balances everywhere in the treasury.
    function invalidateBalances() {
        for (const key of ['member-balances', 'guest-balances', 'all-payments', 'club-expenses', 'treasury-debt-timeline', 'member-penalties', 'my-balance',
            'season-balance-preview', 'treasury-audit-preview']) {
            void qc.invalidateQueries({queryKey: [key]})
        }
    }

    async function openPromoteConfirm(m: RegularMember) {
        setPromoteConfirm(m)
        setPromoteEntryFee('')
        setPromoteJoinDate(todayDateInput())
        try {
            const [balances, guests, expenses] = await Promise.all([
                api.getMemberBalances(),
                api.getGuestBalances(),
                api.getExpenses(),
            ])
            const memberCount = balances.length
            if (memberCount > 0) {
                // Keep the promoted guest's real paid-in cash, but drop their own open debt (they still owe it).
                const guestsWithoutOwnDebt = guests.map(g =>
                    g.regular_member_id === m.id ? {...g, balance: Math.max(0, g.balance)} : g,
                )
                // Share of the club treasury (settled cash + open debts, excluding member credit).
                const {cashOnHand} = treasurySummary(balances, guestsWithoutOwnDebt, expenses)
                const entryFee = Math.max(0, cashOnHand / memberCount)
                if (entryFee > 0.01) {
                    setPromoteEntryFee(entryFee.toFixed(2))
                }
            }
        } catch {
            // suggested fee is optional — sheet still works without it
        }
    }

    async function promote(m: RegularMember) {
        try {
            await api.reactivateRegularMember(m.id, isNewMember(m) || m.deactivated_at ? promoteJoinDate || undefined : undefined)
            const feeAmt = parseAmount(promoteEntryFee)
            if (feeAmt > 0) {
                // Negative payment = debt the new member owes the club, linked to the club's income
                await api.createMemberPayment({
                    regular_member_id: m.id,
                    amount: -feeAmt,
                    note: t('member.entryFeeNote'),
                    as_club_income: true,
                })
            }
            await Promise.all([refetchRoster(), refetchUsers()])
            invalidateBalances()
            showToast(t('member.promotedToMember'))
            setPromoteConfirm(null)
        } catch (e: unknown) {
            toastError(e)
        }
    }

    async function undoDeactivate(m: RegularMember) {
        try {
            await api.reactivateRegularMember(m.id)
            await Promise.all([refetchRoster(), refetchUsers()])
            invalidateBalances()
            showToast(t('member.reactivated'))
        } catch (e: unknown) {
            toastError(e)
        }
    }

    async function purgePenalties(m: RegularMember) {
        setPurging(true)
        try {
            const res = await api.purgePenaltiesSinceDeactivation(m.id)
            showToast(res.removed > 0 ? t('member.purgePenaltiesResult').replace('{n}', String(res.removed)) : t('member.purgePenaltiesNone'))
            setPurgeConfirm(null)
            qc.invalidateQueries({queryKey: ['member-balances']})
            qc.invalidateQueries({queryKey: ['guest-balances']})
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setPurging(false)
        }
    }

    async function addToEvening(m: RegularMember) {
        if (!evening) return
        try {
            await api.addPlayer(evening.id, {name: m.nickname || m.name, regular_member_id: m.id})
            invalidateEvening()
            showToast(`${m.name} ${t('member.addedToEvening')}`)
        } catch (e: unknown) {
            toastError(e)
        }
    }

    async function handleDeactivate(userId: number) {
        try {
            await api.deactivateMember(userId);
            refetchUsers()
            setLockUser(null)
        } catch (e: unknown) {
            toastError(e)
        }
    }

    async function handleReactivate(userId: number) {
        try {
            await api.reactivateMember(userId);
            refetchUsers()
        } catch (e: unknown) {
            toastError(e)
        }
    }

    async function handleLink(memberId: number) {
        if (!linkUserId) return
        try {
            await api.linkUserToRoster(linkUserId, memberId)
            await Promise.all([refetchUsers(), refetchRoster()])
            setLinkSheet(false)
        } catch (e: unknown) {
            toastError(e)
        }
    }

    async function handleMerge(keepId: number) {
        if (!mergeDiscard) return
        try {
            await api.mergeRegularMembers(mergeDiscard.id, keepId)
            await Promise.all([refetchUsers(), refetchRoster()])
            invalidateEvening()
            setMergeSheet(false)
            showToast(t('member.merged'))
        } catch (e: unknown) {
            toastError(e)
        }
    }

    async function handleAutoCreateRoster(userId: number, userName: string) {
        try {
            const newMember = await api.createRegularMember({name: userName})
            await api.linkUserToRoster(userId, newMember.id)
            await Promise.all([refetchUsers(), refetchRoster()])
        } catch (e: unknown) {
            toastError(e)
        }
    }

    /** Leaving the club, with or without app access. Whoever left already only has the account to settle. */
    const leaveAction = (m: RegularMember): MemberAction => m.deactivated_at
        ? {icon: '💶', label: t('member.action.settle'), onClick: () => openLeave(m)}
        : {icon: '👋', label: t('member.action.leave'), danger: true, onClick: () => openLeave(m)}

    function formatEveningCount(count?: number) {
        if (!count) return t('member.eveningCountNone')
        if (count === 1) return t('member.eveningCountSingular')
        return t('member.eveningCountPlural').replace('{n}', String(count))
    }

    const alreadyInEvening = new Set(evening?.players.map(p => p.regular_member_id).filter(Boolean))
    const linkedMemberIds = new Set(appUsers.map(u => u.regular_member_id).filter(Boolean))
    // Unlinked roster = not linked to any active app user
    const activeLinkedIds = new Set(appUsers.filter(u => u.is_active).map(u => u.regular_member_id).filter(Boolean))

    const q = search.trim().toLowerCase()
    const matchesMember = (m: RegularMember) =>
        !q || m.name.toLowerCase().includes(q) || (m.nickname ?? '').toLowerCase().includes(q)

    const unlinkedRoster = regularMembers.filter(m => !m.is_guest && !activeLinkedIds.has(m.id) && matchesMember(m)).sort((a, b) => {
        if (a.id === user?.regular_member_id) return -1
        if (b.id === user?.regular_member_id) return 1
        return 0
    })
    const savedGuests = regularMembers.filter(m => m.is_guest && matchesMember(m))

    // For link sheet: roster members not already linked to someone
    const availableForLink = regularMembers.filter(m => !linkedMemberIds.has(m.id))

    // Merge sheet keep-candidates: merging a guest offers the other known guests (the
    // duplicate case, e.g. form-registered vs. manually created); Stammspieler keeps the
    // full roster as before.
    const knownGuests = regularMembers.filter(m => m.is_guest || m.deactivated_at)
    const mergeCandidates = mergeDiscard?.is_guest
        ? knownGuests.filter(m => m.id !== mergeDiscard.id)
        : regularMembers.filter(m => m.id !== mergeDiscard?.id)

    const activeUsers = appUsers.filter(u => {
        if (!u.is_active) return false
        if (!q) return true
        const linked = regularMembers.find(m => m.id === u.regular_member_id)
        return u.name.toLowerCase().includes(q) || (linked?.nickname ?? '').toLowerCase().includes(q)
    }).sort((a, b) => {
        if (a.id === user?.id) return -1
        if (b.id === user?.id) return 1
        return 0
    })
    const inactiveUsers = appUsers.filter(u => !u.is_active)

    // What the admin does to the club as a whole, behind one menu
    const clubActions: SheetAction[] = !admin ? [] : [
        {icon: '🛡️', label: t('member.roles.menu'), onClick: () => setRolesMenuOpen(true)},
        {icon: '📨', label: t('club.tab.invites'), disabled: !isOnline, onClick: openGeneralInvite},
        ...(inactiveUsers.length > 0 ? [{
            icon: '💤',
            label: showInactive ? t('member.hideInactive') : `+ ${inactiveUsers.length} ${t('member.showInactive')}`,
            onClick: () => setShowInactive(v => !v),
        }] : []),
    ]
    // Who has no app access is only known once the accounts are there
    const accountsMissing = usersFailed && appUsers.length === 0
    // A search without hits must not claim the club has nobody
    const nothing = (key: Parameters<typeof t>[0]) => {
        const text = t(q ? 'search.noResults' : key)
        return <p className="py-3 text-sm text-muted">{text}</p>
    }

    return (
        <div className="page-scroll px-4 py-3 pb-24">

            {/* ── Suche ── */}
            <div className="flex items-center gap-2">
                <SearchInput className="min-w-0 flex-1" value={search} onChange={setSearch}
                             placeholder={t('member.search')}/>
                {admin && <AddButton iconOnly label={t('member.add')} onClick={openNew}/>}
                <CardActionMenu title={t('member.manage')} label={t('member.manage')} actions={clubActions}/>
            </div>

            {/* ── App-Nutzer ── */}
            <LedgerHeading title={t('member.appUsers')} aside={activeUsers.length || undefined}/>

            {usersLoading && activeUsers.length === 0
                ? <SkeletonRows rows={3}/>
                : activeUsers.length === 0
                ? nothing('member.noAppUsers')
                : activeUsers.map(u => {
                    const linked = regularMembers.find(m => m.id === u.regular_member_id)
                    const displayName = linked?.nickname || u.name
                    const uRoles = getUserRoles(u)
                    const visibleRoles = uRoles.filter(r => r !== 'member')
                    const activeAdminCount = appUsers.filter(au => au.is_active && getUserRoles(au).includes('admin')).length
                    const isLastAdminUser = uRoles.includes('admin') && activeAdminCount <= 1

                    const actions: MemberAction[] = []
                    if (linked) actions.push({icon: '✏️', label: t('action.edit'), onClick: () => openEdit(linked)})
                    if (admin) {
                        if (!linked && u.role !== 'superadmin') actions.push({
                            icon: '🔗', label: t('member.action.linkToRoster'),
                            onClick: () => { setLinkUserId(u.id); setLinkUserName(u.name); setLinkSheet(true) },
                        })
                        if (u.role !== 'superadmin') actions.push({
                            icon: '🔑', label: t('auth.reset.createLink'), disabled: !isOnline,
                            onClick: () => openResetSheet(u.id, u.name),
                        })
                        if (u.role !== 'superadmin') actions.push({
                            icon: '🛡️', label: t('member.action.manageRoles'),
                            onClick: () => setRolesUser(u),
                        })
                        if (u.role !== 'superadmin' && u.id !== user?.id && !isLastAdminUser) {
                            actions.push({
                                icon: '🔒', label: t('member.action.lockAccess'),
                                onClick: () => setLockUser({id: u.id, name: displayName}),
                            })
                            if (linked && !linked.is_guest) actions.push(leaveAction(linked))
                        }
                    }
                    const hasActions = actions.length > 0

                    return (
                        <MemberRow
                            key={u.id}
                            name={displayName}
                            avatar={u.avatar}
                            isMe={u.id === user?.id}
                            pins={pins}
                            memberId={linked?.id}
                            subtitle={linked?.nickname ? u.name : undefined}
                            meta={<>
                                {u.username && admin && <div className="truncate">@{u.username}</div>}
                                {!linked && <div>{t('member.noRosterEntry')}</div>}
                                <div className="flex flex-wrap items-center gap-1 mt-1 whitespace-normal">
                                    {(visibleRoles.length > 0 ? visibleRoles : ['member' as UserRole]).map(r => (
                                        <span
                                            key={r}
                                            className={r === 'admin' || r === 'superadmin' ? 'role-badge-admin' : 'role-badge-member'}>
                                            {t(`role.${r}` as Parameters<typeof t>[0])}
                                        </span>
                                    ))}
                                </div>
                            </>}
                            actionLabel={`${t('member.actionsFor')} ${displayName}`}
                            onClick={hasActions ? (origin) => openActionSheet(displayName, actions, origin) : undefined}
                        />
                    )
                })
            }

            {/* Inactive users */}
            {showInactive && inactiveUsers.length > 0 && (
                <>
                    <LedgerHeading title={t('member.inactive')} aside={inactiveUsers.length}/>
                    {inactiveUsers.map(u => (
                        <LedgerRow key={u.id} lead={<Avatar name={u.name} variant="muted"/>}
                                   title={<span className="truncate text-muted line-through">{u.name}</span>}
                                   trailing={admin && (
                                       <Button variant="secondary" size="sm" onClick={() => handleReactivate(u.id)}>
                                           {t('member.unlockAccess')}
                                       </Button>
                                   )}/>
                    ))}
                </>
            )}

            {/* ── Spieler-Roster ── */}
            <LedgerHeading title={t(accountsMissing ? 'member.roster' : 'member.withoutApp')}
                           aside={usersLoading ? undefined : unlinkedRoster.length || undefined}/>
            {usersLoading
                ? <SkeletonRows rows={5}/>
                : unlinkedRoster.length === 0
                ? nothing(!accountsMissing ? 'member.allWithApp' : 'member.none')
                : unlinkedRoster.map(m => {
                    const inEvening = alreadyInEvening.has(m.id)
                    const displayName = m.nickname || m.name
                    const deactivated = !!m.deactivated_at

                    const actions: MemberAction[] = []
                    if (evening && !evening.is_closed && !deactivated) actions.push({
                        icon: inEvening ? '✓' : '+',
                        label: inEvening ? t('member.action.inEvening') : t('member.addToEvening'),
                        disabled: inEvening,
                        onClick: () => addToEvening(m),
                    })
                    if (admin && !deactivated) actions.push({icon: '📨', label: t('member.action.createInvite'), disabled: !isOnline, onClick: () => openInvite(m)})
                    actions.push({icon: '✏️', label: t('action.edit'), onClick: () => openEdit(m)})
                    if (admin) {
                        actions.push({
                            icon: '⇄', label: t('member.action.merge'),
                            onClick: () => { setMergeDiscard(m); setMergeSheet(true) },
                        })
                        if (deactivated) {
                            actions.push({icon: '↩️', label: t('member.action.undoLeave'), onClick: () => undoDeactivate(m)})
                            actions.push({icon: '⬆️', label: t('member.rejoin'), onClick: () => openPromoteConfirm(m)})
                            actions.push({icon: '🧹', label: t('member.action.purgePenalties'), onClick: () => setPurgeConfirm(m)})
                        }
                        actions.push(leaveAction(m))
                    }
                    const hasActions = actions.length > 0

                    return (
                        <MemberRow
                            key={m.id}
                            name={displayName}
                            avatar={m.avatar}
                            avatarVariant={deactivated ? 'muted' : undefined}
                            isMe={m.id === user?.regular_member_id}
                            pins={pins}
                            memberId={m.id}
                            subtitle={m.nickname ? m.name : undefined}
                            meta={deactivated
                                ? t('member.leftUnsettled').replace('{date}', new Date(m.deactivated_at!).toLocaleDateString('de-DE'))
                                : undefined}
                            trailing={inEvening
                                ? <span className="text-accent-fg text-sm flex-shrink-0" aria-hidden="true">✓</span>
                                : undefined}
                            actionLabel={`${t('member.actionsFor')} ${displayName}`}
                            onClick={hasActions ? (origin) => openActionSheet(displayName, actions, origin) : undefined}
                        />
                    )
                })
            }

            {/* ── Gäste ── */}
            {savedGuests.length > 0 && (<>
                <LedgerHeading title={t('player.knownGuests')} aside={savedGuests.length}/>
                {savedGuests.map(m => {
                    const inEvening = alreadyInEvening.has(m.id)
                    const displayName = m.nickname || m.name

                    const actions: MemberAction[] = []
                    if (evening && !evening.is_closed) actions.push({
                        icon: inEvening ? '✓' : '+',
                        label: inEvening ? t('member.action.inEvening') : t('member.addToEvening'),
                        disabled: inEvening,
                        onClick: () => addToEvening(m),
                    })
                    actions.push({icon: '✏️', label: t('action.edit'), onClick: () => openEdit(m)})
                    if (admin) actions.push({
                        icon: '⇄', label: t('member.action.merge'),
                        onClick: () => { setMergeDiscard(m); setMergeSheet(true) },
                    })
                    if (admin) actions.push({icon: '⬆️', label: t(m.deactivated_at ? 'member.rejoin' : 'member.reactivateRoster'), onClick: () => openPromoteConfirm(m)})

                    return (
                        <MemberRow
                            key={m.id}
                            name={displayName}
                            avatar={m.avatar}
                            avatarVariant="muted"
                            // The heading already says that these are guests
                            meta={<>{m.nickname ? m.name + ' · ' : ''}<span>{formatEveningCount(m.evening_count)}</span>
                                {!!m.memberships?.length && (
                                    <div>{t('member.formerMember')} {formatMemberships(m.memberships, t('member.membershipFrom'), t('member.membershipUntil'))}</div>
                                )}</>}
                            trailing={inEvening
                                ? <span className="text-accent-fg text-sm flex-shrink-0" aria-hidden="true">✓</span>
                                : undefined}
                            actionLabel={`${t('member.actionsFor')} ${displayName}`}
                            onClick={(origin) => openActionSheet(displayName, actions, origin)}
                        />
                    )
                })}
            </>)}

            {/* Row action sheet — actions for the tapped member/user */}
            <Sheet open={!!actionSheet} onClose={() => setActionSheet(null)} title={actionSheet?.title ?? ''} morph>
                <div className="flex flex-col">
                    {actionSheet?.actions.map((a, i) => <ActionItem key={i} {...a}/>)}
                </div>
            </Sheet>

            {/* Leaving the club / settling the account afterwards */}
            <Sheet open={!!leaving} onClose={() => setLeaving(null)}
                   title={t(settleOnly ? 'member.settleTitle' : 'member.leaveTitle')}>
                <div className="flex flex-col gap-4">
                    {!settleOnly && <p className="text-sm text-muted">{t('member.leaveHint')}</p>}
                    {leaving && (
                        <div className="kce-card p-3 flex items-center gap-3">
                            <Avatar name={leaving.nickname || leaving.name} size="sm" variant="muted"/>
                            <div className="font-bold text-sm">{leaving.nickname || leaving.name}</div>
                        </div>
                    )}
                    {!settleOnly && (
                        <Field label={t('member.membershipTo')} htmlFor="leave-date" hint={t('member.leaveDateHint')}>
                            <input id="leave-date" className="kce-input w-full" type="date" required max={todayDateInput()}
                                   value={leaveDate} onChange={e => setLeaveDate(e.target.value)}/>
                        </Field>
                    )}
                    <div>
                        <div className="field-label">{t('member.leaveAccount')}</div>
                        {leaveBalance === undefined ? <SkeletonRows rows={1}/>
                            : leaveBalance === null ? <p className="text-sm text-muted">{t('member.leaveBalanceFailed')}</p>
                            : accountEven ? <p className="text-sm text-muted">{t('member.leaveEven')}</p>
                            : <>
                                <p className={`mb-2 text-sm font-bold ${leaveBalance < 0 ? 'text-danger-fg' : 'text-ink'}`}>
                                    {t(leaveBalance < 0 ? 'member.leaveDebt' : 'member.leaveCredit')
                                        .replace('{amount}', Math.abs(leaveBalance).toFixed(2).replace('.', ','))}
                                </p>
                                {!settleOnly && (
                                    <ModeToggle value={leaveSettle} onChange={v => setLeaveSettle(v as 'later' | 'now')} options={[
                                        {value: 'later', label: t('member.settleLater')},
                                        {value: 'now', label: t('member.settleNow')},
                                    ]}/>
                                )}
                                <p className="text-xs text-muted">
                                    {t(!settleNow ? 'member.settleLaterHint'
                                        : leaveBalance < 0 ? 'member.settleDebtHint' : 'member.settleCreditHint')}
                                </p>
                            </>}
                    </div>
                    {settleNow && leaveBalance > 0.005 && (
                        <Field label={t('member.payoutLabel')} htmlFor="leave-payout">
                            <div className="flex items-center gap-2">
                                <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0 select-none">€</span>
                                <input
                                    id="leave-payout"
                                    className="kce-input flex-1"
                                    type="text" inputMode="decimal"
                                    placeholder="0,00"
                                    value={leavePayout}
                                    onChange={e => setLeavePayout(e.target.value)}
                                />
                            </div>
                        </Field>
                    )}
                    <div className="flex gap-2">
                        <Button variant="secondary" size="sm" className="flex-1" onClick={() => setLeaving(null)}>
                            {t('action.cancel')}
                        </Button>
                        <Button variant="primary" size="sm" className="flex-1"
                                disabled={leaveBusy || leaveBalance === undefined
                                    || (settleOnly ? leaveBalance === null : !leaveDate || leaveDate > todayDateInput())}
                                onClick={() => leaving && leave(leaving)}>
                            {t(settleOnly ? 'member.action.settle' : 'member.leaveConfirm')}
                        </Button>
                    </div>
                </div>
            </Sheet>

            <ConfirmSheet open={!!lockUser} onClose={() => setLockUser(null)} title={t('member.lockTitle')}
                          message={t('member.lockHint').replace('{name}', () => lockUser?.name ?? '')}
                          confirmLabel={t('member.lockConfirm')} withCancel
                          onConfirm={() => lockUser && handleDeactivate(lockUser.id)}/>

            {/* Confirm promote guest to member sheet */}
            <Sheet open={!!promoteConfirm} onClose={() => setPromoteConfirm(null)}
                   title={t('member.promoteConfirm')}>
                <div className="flex flex-col gap-4">
                    <p className="text-sm text-muted">{t('member.promoteConfirmHint')}</p>
                    {promoteConfirm && (
                        <div className="kce-card p-3 flex items-center gap-3">
                            <Avatar name={promoteConfirm.nickname || promoteConfirm.name} size="sm" variant="muted"/>
                            <div className="font-bold text-sm">{promoteConfirm.nickname || promoteConfirm.name}</div>
                        </div>
                    )}
                    {/* Pro-rata entry fee (1/x of treasury) */}
                    <Field label={t('member.entryFeeLabel')}>
                        <p className="text-xs text-muted mb-1.5">{t('member.entryFeeHint')}</p>
                        <div className="flex items-center gap-2">
                            <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0 select-none">€</span>
                            <input
                                className="kce-input flex-1"
                                type="text" inputMode="decimal"
                                placeholder="0,00"
                                value={promoteEntryFee}
                                onChange={e => setPromoteEntryFee(e.target.value)}
                            />
                        </div>
                    </Field>
                    {promoteConfirm && (isNewMember(promoteConfirm) || promoteConfirm.deactivated_at) && (
                        <Field label={t(promoteConfirm.deactivated_at ? 'member.rejoinDateLabel' : 'member.joinDateLabel')}
                               hint={t(promoteConfirm.deactivated_at ? 'member.rejoinDateHint' : 'member.joinDateHint')}>
                            <input
                                className="kce-input"
                                type="date"
                                min={promoteConfirm.deactivated_at?.slice(0, 10)}
                                aria-label={t(promoteConfirm.deactivated_at ? 'member.rejoinDateLabel' : 'member.joinDateLabel')}
                                value={promoteJoinDate}
                                onChange={e => setPromoteJoinDate(e.target.value)}
                            />
                        </Field>
                    )}
                    <div className="flex gap-2">
                        <Button variant="secondary" size="sm" className="flex-1" onClick={() => setPromoteConfirm(null)}>
                            {t('action.cancel')}
                        </Button>
                        <Button variant="primary" size="sm" className="flex-1"
                                disabled={!!promoteConfirm?.deactivated_at && promoteJoinDate < promoteConfirm.deactivated_at.slice(0, 10)}
                                onClick={() => promoteConfirm && promote(promoteConfirm)}>
                            {t(promoteConfirm?.deactivated_at ? 'member.rejoin' : 'member.reactivateRoster')}
                        </Button>
                    </div>
                </div>
            </Sheet>

            {/* Confirm purge-penalties-since-deactivation sheet */}
            <Sheet open={!!purgeConfirm} onClose={() => setPurgeConfirm(null)}
                   title={t('member.purgePenaltiesConfirm')}>
                <div className="flex flex-col gap-4">
                    <p className="text-sm text-muted">{t('member.purgePenaltiesConfirmHint')}</p>
                    {purgeConfirm && (
                        <div className="kce-card p-3 flex items-center gap-3">
                            <Avatar name={purgeConfirm.nickname || purgeConfirm.name} size="sm" variant="muted"/>
                            <div className="font-bold text-sm">{purgeConfirm.nickname || purgeConfirm.name}</div>
                        </div>
                    )}
                    <div className="flex gap-2">
                        <Button variant="secondary" size="sm" className="flex-1" onClick={() => setPurgeConfirm(null)} disabled={purging}>
                            {t('action.cancel')}
                        </Button>
                        <Button variant="primary" size="sm" className="flex-1" disabled={purging}
                                onClick={() => purgeConfirm && purgePenalties(purgeConfirm)}>
                            {t('member.action.purgePenalties')}
                        </Button>
                    </div>
                </div>
            </Sheet>

            {/* Link to roster sheet */}
            <Sheet open={linkSheet} onClose={() => setLinkSheet(false)} title={`${linkUserName} ${t('member.linkWith')}`}>
                <div className="flex flex-col gap-2">
                    <p className="text-xs text-muted mb-1">
                        {t('member.linkHint')}
                    </p>
                    {availableForLink.map(m => (
                        <button key={m.id} className="kce-card p-3 flex items-center gap-3 text-left active:opacity-70"
                                onClick={() => handleLink(m.id)}>
                            <Avatar name={m.nickname || m.name} size="sm"/>
                            <div className="flex-1 min-w-0">
                                <div className="text-sm font-bold truncate">{m.nickname || m.name}</div>
                                {m.nickname && <div className="text-xs text-muted">{m.name}</div>}
                            </div>
                        </button>
                    ))}
                    {availableForLink.length === 0 && (
                        <Empty text={t('member.allLinked')}/>
                    )}
                    <Button variant="secondary" size="sm" className="mt-1"
                            onClick={async () => {
                                await handleAutoCreateRoster(linkUserId!, linkUserName);
                                setLinkSheet(false)
                            }}>
                        <Plus size={14} aria-hidden="true"/> {t('member.createRosterEntry')} „{linkUserName}"
                    </Button>
                </div>
            </Sheet>

            {/* Merge roster sheet */}
            <Sheet open={mergeSheet} onClose={() => setMergeSheet(false)} title={`"${mergeDiscard?.nickname || mergeDiscard?.name}" (${formatEveningCount(mergeDiscard?.evening_count)}) ${t('member.mergeWith')}`}>
                <div className="flex flex-col gap-2">
                    <p className="text-xs text-muted mb-1">
                        {t('member.mergeHint')}
                    </p>
                    {mergeCandidates.map(m => (
                        <button key={m.id} className="kce-card p-3 flex items-center gap-3 text-left active:opacity-70"
                                onClick={() => handleMerge(m.id)}>
                            <Avatar name={m.nickname || m.name} size="sm"/>
                            <div className="flex-1 min-w-0">
                                <div className="text-sm font-bold truncate">{m.nickname || m.name}</div>
                                <div className="text-xs text-muted">
                                    {m.nickname ? `${m.name} · ` : ''}
                                    {m.is_guest ? <>{t('member.guestLabel')} · </> : null}
                                    <span>{formatEveningCount(m.evening_count)}</span>
                                </div>
                            </div>
                            <span className="text-xs text-muted">{t('member.keep')} →</span>
                        </button>
                    ))}
                    {mergeCandidates.length === 0 && (
                        <Empty text={t('member.noOtherEntries')}/>
                    )}
                </div>
            </Sheet>

            <Sheet open={inviteSheet} onClose={() => setInviteSheet(false)} title={`Einladung für ${inviteName}`}>
                <div className="flex flex-col gap-3">
                    <p className="text-xs text-muted">
                        {t('member.inviteHint')}
                    </p>
                    {inviteUrl && (
                        <>
                            <div className="bg-canvas rounded-lg p-3 text-xs font-mono text-ink break-all">
                                {inviteUrl}
                            </div>
                            <div className="flex gap-2">
                                <Button variant="secondary" size="sm" className="flex-1" onClick={() => {
                                    navigator.clipboard.writeText(inviteUrl)
                                    setCopied(true)
                                    setTimeout(() => setCopied(false), 2000)
                                }}>{copied ? `✓ ${t('auth.invite.copied')}` : <><span aria-hidden="true">📋</span> <span>{t('club.invite.copy')}</span></>}</Button>
                                <Button variant="primary" size="sm" className="flex-1" onClick={async () => {
                                    await shareOrCopy(inviteUrl, `Kegelkasse Einladung für ${inviteName}`)
                                }}>{t('share.button')}</Button>
                            </div>
                        </>
                    )}
                </div>
            </Sheet>

            {/* Reset password sheet */}
            <Sheet open={resetSheet} onClose={() => setResetSheet(false)} title={resetUserName}>
                <div className="flex flex-col gap-3">
                    <p className="text-xs text-muted">
                        {t('auth.reset.createLink')} — gültig 7 Tage, einmalig verwendbar.
                    </p>
                    {resetUsername && (
                        <div className="text-xs text-muted">
                            {t('auth.username')}: <span className="font-mono text-ink">@{resetUsername}</span>
                        </div>
                    )}
                    {resetUrl && (
                        <>
                            <div className="bg-canvas rounded-lg p-3 text-xs font-mono text-ink break-all">
                                {resetUrl}
                            </div>
                            <div className="flex gap-2">
                                <Button variant="secondary" size="sm" className="flex-1" onClick={() => {
                                    navigator.clipboard.writeText(resetUrl)
                                    setResetCopied(true)
                                    setTimeout(() => setResetCopied(false), 2000)
                                }}>{resetCopied ? `✓ ${t('auth.invite.copied')}` : <><span aria-hidden="true">📋</span> <span>{t('club.invite.copy')}</span></>}</Button>
                                <Button variant="primary" size="sm" className="flex-1" onClick={async () => {
                                    await shareOrCopy(resetUrl, `${resetUserName} — Passwort zurücksetzen`)
                                }}>{t('share.button')}</Button>
                            </div>
                        </>
                    )}
                </div>
            </Sheet>

            <Sheet open={sheet} onClose={() => setSheet(false)}
                   title={editing ? t('action.edit') : t('member.add')} onSubmit={save}>
                <div className="flex flex-col gap-3">
                    <Field label={t('auth.name')}>
                        <input className="kce-input" value={name} onChange={e => setName(e.target.value)}
                               placeholder={t('member.namePlaceholder')}/>
                    </Field>
                    <Field label={t('member.nickname')}>
                        <input className="kce-input" value={nickname} onChange={e => setNickname(e.target.value)}
                               placeholder="z.B. Kapitän, Aufschläger…"/>
                        {editing && <NicknameSuggestions memberId={editing.id} onPick={setNickname}/>}
                    </Field>
                    {admin && (
                        <Field label={t('member.email')} hint={t('member.email.hint')}>
                            <input className="kce-input" type="email" inputMode="email" autoComplete="off"
                                   value={email} onChange={e => setEmail(e.target.value)}
                                   placeholder="name@example.com"/>
                        </Field>
                    )}
                    {admin && !!editing?.memberships?.length && (
                        <MembershipFields value={spells} current={isCurrent(editing)} required={!editing.is_guest} onChange={setSpells}/>
                    )}
                    {admin && (!editing || !editing.is_guest) && (
                        <>
                            <Field label={t('member.birthDateLabel')} hint={t('member.birthDateHint')}>
                                <input className="kce-input" type="date" aria-label={t('member.birthDateLabel')}
                                       value={birthDate} onChange={e => setBirthDate(e.target.value)}/>
                            </Field>
                            <Switch checked={birthdayOptOut} onChange={setBirthdayOptOut}
                                    label={t('member.birthdayOptOutLabel')} hint={t('member.birthdayOptOutHint')}/>
                        </>
                    )}
                    <Button type="submit" variant="primary" block disabled={saving || !name.trim() || !spellsValid}>
                        {t('action.save')}
                    </Button>
                </div>
            </Sheet>

            {/* Manage club roles sheet (per member) */}
            <Sheet open={!!rolesUser} onClose={() => setRolesUser(null)} title={`${rolesUser?.name ?? ''} — ${t('member.action.manageRoles')}`}>
                {rolesUser && (() => {
                    const activeAdminCount = appUsers.filter(au => au.is_active && getUserRoles(au).includes('admin')).length
                    const currentRoles = getUserRoles(rolesUser)
                    const isLastAdminUser = currentRoles.includes('admin') && activeAdminCount <= 1
                    return (
                        <div className="flex flex-col gap-2">
                            {CLUB_ROLES.map(({role, labelKey, descKey}) => {
                                const isActive = currentRoles.includes(role)
                                const isLastAdminGuard = role === 'admin' && isActive && activeAdminCount <= 1
                                return (
                                    <button
                                        key={role}
                                        type="button"
                                        disabled={updatingRoles || isLastAdminGuard}
                                        onClick={() => handleToggleUserRole(rolesUser, role)}
                                        className={`kce-card p-3 flex items-center justify-between gap-3 text-left transition ${
                                            isActive ? 'border-accent bg-accent-tint' : 'border-line'
                                        } ${updatingRoles || isLastAdminGuard ? 'opacity-50 cursor-not-allowed' : ''}`}
                                    >
                                        <div className="min-w-0">
                                            <div className="text-sm font-bold text-ink">
                                                {t(labelKey as Parameters<typeof t>[0])}
                                            </div>
                                            <div className="text-xs text-muted">
                                                {t(descKey as Parameters<typeof t>[0])}
                                            </div>
                                        </div>
                                        <span className={`text-xs font-bold px-2 py-0.5 rounded flex-shrink-0 ${
                                            isActive ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'
                                        }`}>
                                            {isActive ? '✓' : '+'}
                                        </span>
                                    </button>
                                )
                            })}
                            {isLastAdminUser && (
                                <p className="text-xs text-muted pt-1">{t('member.roles.lastAdminHint')}</p>
                            )}
                        </div>
                    )
                })()}
            </Sheet>

            {/* Club Role Assignment Menu Sheet (by role across all active members) */}
            <Sheet open={rolesMenuOpen} onClose={() => setRolesMenuOpen(false)} title={t('member.roles.menuTitle')}>
                {(() => {
                    const allActiveUsers = appUsers.filter(u => u.is_active)
                    const activeAdminCount = allActiveUsers.filter(u => getUserRoles(u).includes('admin')).length
                    const activeRoleDef = CLUB_ROLES.find(r => r.role === selectedMenuRole) ?? CLUB_ROLES[0]
                    const actorIsSuper = user ? getUserRoles(user).includes('superadmin') : false
                    return (
                        <div className="flex flex-col gap-3">
                            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t('member.roles.menuTitle')}>
                                {CLUB_ROLES.map(({role, labelKey}) => {
                                    const count = allActiveUsers.filter(u => getUserRoles(u).includes(role)).length
                                    const selected = selectedMenuRole === role
                                    return (
                                        <button
                                            key={role}
                                            type="button"
                                            role="tab"
                                            aria-selected={selected}
                                            onClick={() => setSelectedMenuRole(role)}
                                            className={`chip flex items-center gap-1.5 ${selected ? 'active' : ''}`}
                                        >
                                            <span>{t(labelKey as Parameters<typeof t>[0])}</span>
                                            <span className={`text-xs font-extrabold px-1.5 rounded-full ${
                                                selected ? 'bg-on-accent/20 text-on-accent' : 'bg-surface text-muted'
                                            }`}>
                                                {count}
                                            </span>
                                        </button>
                                    )
                                })}
                            </div>

                            <p className="text-xs text-muted">
                                {t(activeRoleDef.descKey as Parameters<typeof t>[0])}
                                {selectedMenuRole === 'admin' && activeAdminCount <= 1 && (
                                    <> {t('member.roles.lastAdminHint')}</>
                                )}
                            </p>

                            {allActiveUsers.length === 0 ? (
                                <Empty text={t('member.noAppUsers')}/>
                            ) : (
                                <div className="flex flex-col gap-2">
                                    {allActiveUsers.map(u => {
                                        const linked = regularMembers.find(m => m.id === u.regular_member_id)
                                        const displayName = linked?.nickname || u.name
                                        const uRoles = getUserRoles(u)
                                        const isActive = uRoles.includes(selectedMenuRole)
                                        const isSuperTarget = uRoles.includes('superadmin')
                                        const isLastAdminGuard = selectedMenuRole === 'admin' && isActive && activeAdminCount <= 1
                                        const disabled = updatingRoles || isLastAdminGuard || (isSuperTarget && !actorIsSuper)
                                        return (
                                            <button
                                                key={u.id}
                                                type="button"
                                                disabled={disabled}
                                                onClick={() => handleToggleUserRole(u, selectedMenuRole)}
                                                className={`kce-card p-3 flex items-center justify-between gap-3 text-left transition ${
                                                    isActive ? 'border-accent bg-accent-tint' : 'border-line'
                                                } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
                                            >
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <Avatar name={displayName} src={u.avatar} size="sm"/>
                                                    <div className="min-w-0">
                                                        <div className="text-sm font-bold text-ink truncate">{displayName}</div>
                                                        {linked?.nickname && (
                                                            <div className="text-xs text-muted truncate">{u.name}</div>
                                                        )}
                                                    </div>
                                                </div>
                                                <span className={`text-xs font-bold px-2 py-0.5 rounded flex-shrink-0 ${
                                                    isActive ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'
                                                }`}>
                                                    {isActive ? '✓' : '+'}
                                                </span>
                                            </button>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    )
                })()}
            </Sheet>
        </div>
    )
}
