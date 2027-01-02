import {useState, useMemo} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {ChevronRight} from 'lucide-react'
import {api} from '@/api/client'
import {useT} from '@/i18n'
import {showToast} from '@/components/ui/Toast'
import {toastError} from '@/utils/error'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {SearchInput} from '@/components/ui/SearchInput'
import {Sheet} from '@/components/ui/Sheet'
import {Switch} from '@/components/ui/Switch'
import type {UserRole} from '@/types'

const ROLES: UserRole[] = ['superadmin', 'it_admin', 'admin', 'treasurer', 'auditor', 'committee', 'zeugwart']

export function SuperadminRolesManager() {
    const t = useT()
    const qc = useQueryClient()
    const [search, setSearch] = useState('')
    const [updatingId, setUpdatingId] = useState<number | null>(null)
    const [editingId, setEditingId] = useState<number | null>(null)

    const {data: users = [], isLoading, error} = useQuery({
        queryKey: ['superadmin-users'],
        queryFn: api.superadminListUsers,
    })

    const {data: guests = []} = useQuery({
        queryKey: ['superadmin-guests'],
        queryFn: api.superadminListGuests,
    })

    const getUserRoles = (u: {role: UserRole; roles?: UserRole[]}): UserRole[] => {
        if (u.roles && Array.isArray(u.roles) && u.roles.length > 0) {
            return u.roles
        }
        return u.role ? [u.role] : ['member']
    }

    const q = search.toLowerCase().trim()
    const filteredUsers = useMemo(() => {
        const activeUsers = users.filter(u => u.is_active !== false)
        if (!q) return activeUsers
        return activeUsers.filter(u => (
            u.name.toLowerCase().includes(q) ||
            (u.email ?? '').toLowerCase().includes(q) ||
            (u.club_name && u.club_name.toLowerCase().includes(q)) ||
            getUserRoles(u).some(r => r.toLowerCase().includes(q))
        ))
    }, [users, q])
    const filteredGuests = useMemo(() => guests.filter(g => !q
        || g.name.toLowerCase().includes(q)
        || (g.nickname ?? '').toLowerCase().includes(q)
        || (g.email ?? '').toLowerCase().includes(q)
        || (g.club_name ?? '').toLowerCase().includes(q)
        || t('superadmin.roles.guest').toLowerCase().includes(q)), [guests, q, t])

    // People and guests grouped by club (clubs alphabetically, people without a club last)
    const groups = useMemo(() => {
        const byClub = new Map<number | null, {
            clubId: number | null; name: string; users: typeof users; guests: typeof guests
        }>()
        const entry = (clubId: number | null, name: string | null | undefined) => {
            if (!byClub.has(clubId)) byClub.set(clubId, {clubId, name: name ?? '', users: [], guests: []})
            return byClub.get(clubId)!
        }
        filteredUsers.forEach(u => entry(u.club_id, u.club_name).users.push(u))
        filteredGuests.forEach(g => entry(g.club_id, g.club_name).guests.push(g))
        return [...byClub.values()].sort((x, y) =>
            (x.clubId === null ? 1 : 0) - (y.clubId === null ? 1 : 0) || x.name.localeCompare(y.name))
    }, [filteredUsers, filteredGuests])

    const handleToggleRole = async (userId: number, currentRoles: UserRole[], roleToToggle: UserRole) => {
        setUpdatingId(userId)
        const has = currentRoles.includes(roleToToggle)
        let nextRoles: UserRole[]
        if (has) {
            nextRoles = currentRoles.filter(r => r !== roleToToggle)
            if (nextRoles.length === 0) {
                nextRoles = ['member']
            }
        } else {
            nextRoles = [...currentRoles.filter(r => r !== 'member'), roleToToggle]
        }

        try {
            const res = await api.superadminSetUserRoles(userId, nextRoles)
            showToast(t('superadmin.roles.updated'))
            qc.setQueryData<typeof users>(['superadmin-users'], old =>
                old ? old.map(u => u.id === userId ? {...u, role: res.role, roles: res.roles} : u) : old
            )
        } catch (err) {
            toastError(err)
        } finally {
            setUpdatingId(null)
        }
    }

    const roleLabel = (role: UserRole) => t(`role.${role}` as Parameters<typeof t>[0])

    const renderUser = (u: typeof users[number]) => {
        const roles = ROLES.filter(r => getUserRoles(u).includes(r))
        return (
            <button
                key={u.id}
                type="button"
                aria-haspopup="dialog"
                onClick={() => setEditingId(u.id)}
                className="w-full border-b border-line/70 py-3 flex items-center gap-3 text-left active:opacity-70 transition-opacity"
            >
                <span className="flex-1 min-w-0">
                    <span className="block text-sm font-bold text-ink truncate">{u.name}</span>
                    <span className="block text-xs text-muted truncate">
                        {u.email || t('superadmin.roles.noEmail')}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-1">
                        {roles.map(r => (
                            <span key={r} className={r === 'admin' || r === 'superadmin' ? 'role-badge-admin' : 'role-badge-member'}>
                                {roleLabel(r)}
                            </span>
                        ))}
                        {/* Everybody in a club is a member, whatever other roles they hold */}
                        {(u.club_id != null || roles.length === 0) && (
                            <span className="role-badge-member">{roleLabel('member')}</span>
                        )}
                    </span>
                </span>
                <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="text-muted flex-shrink-0"/>
            </button>
        )
    }

    const editing = users.find(u => u.id === editingId)
    const editingRoles = editing ? getUserRoles(editing) : []
    const isLastClubAdmin = editing?.club_id != null && editingRoles.includes('admin')
        && users.filter(x => x.is_active !== false && x.club_id === editing.club_id && getUserRoles(x).includes('admin')).length <= 1

    return (
        <div className="space-y-4">
            <SearchInput value={search} onChange={setSearch} placeholder={t('superadmin.roles.search')}/>

            {isLoading ? (
                <SkeletonRows rows={4} />
            ) : error && users.length === 0 ? (
                <p className="text-sm text-danger-fg" role="alert">{(error as Error).message}</p>
            ) : groups.length === 0 ? (
                <p className="text-sm text-muted">{t('superadmin.roles.empty')}</p>
            ) : (
                <div className="space-y-5">
                    {groups.map(g => (
                        <section key={g.clubId ?? 'none'} aria-label={g.name || t('superadmin.roles.noClub')}>
                            <h3 className="mb-1 text-sm font-bold text-ink">
                                {g.name || t('superadmin.roles.noClub')}
                                <span className="ml-2 font-normal">{g.users.length + g.guests.length}</span>
                            </h3>
                            <div>
                                {g.users.map(u => renderUser(u))}
                                {g.guests.map(guest => (
                                    <div key={`guest-${guest.id}`}
                                         className="border-b border-line/70 py-3">
                                        <div className="text-sm font-bold text-ink truncate">
                                            {guest.nickname || guest.name}
                                        </div>
                                        <div className="text-xs text-muted truncate">
                                            {guest.nickname ? `${guest.name} · ` : ''}{guest.email ?? t('superadmin.roles.noEmail')}
                                        </div>
                                        <div className="mt-1 flex">
                                            <span className="role-badge-member">{t('superadmin.roles.guest')}</span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </section>
                    ))}
                </div>
            )}

            <Sheet open={!!editing} onClose={() => setEditingId(null)}
                   title={`${editing?.name ?? ''} — ${t('member.action.manageRoles')}`}>
                {editing && (
                    <div className="divide-y divide-line">
                        {ROLES.map(role => (
                            <Switch
                                key={role}
                                end
                                checked={editingRoles.includes(role)}
                                onChange={() => handleToggleRole(editing.id, editingRoles, role)}
                                label={roleLabel(role)}
                                hint={t(`member.roles.desc.${role}` as Parameters<typeof t>[0])}
                                disabled={updatingId === editing.id || (role === 'admin' && isLastClubAdmin)}
                            />
                        ))}
                        {isLastClubAdmin && (
                            <p className="text-xs text-muted pt-3">{t('member.roles.lastAdminHint')}</p>
                        )}
                    </div>
                )}
            </Sheet>
        </div>
    )
}
