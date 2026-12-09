import {useState, useMemo} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {Check, Plus} from 'lucide-react'
import {api} from '@/api/client'
import {useT} from '@/i18n'
import {useUiDesign} from '@/lib/design'
import {showToast} from '@/components/ui/Toast'
import {toastError} from '@/utils/error'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {SearchInput} from '@/components/ui/SearchInput'
import {realEmail} from '@/lib/email'
import type {UserRole} from '@/types'

const ROLE_CONFIG: {
    role: UserRole
    labelKey: string
    activeClass: string
    inactiveClass: string
}[] = [
    {
        role: 'superadmin',
        labelKey: 'role.superadmin',
        activeClass: 'bg-danger-tint text-danger-tint-fg border-danger/40',
        inactiveClass: 'text-muted border-line hover:text-danger-fg hover:border-danger/30',
    },
    {
        role: 'it_admin',
        labelKey: 'role.it_admin',
        activeClass: 'bg-accent-tint text-accent-tint-fg border-accent/40',
        inactiveClass: 'text-muted border-line hover:text-accent-fg hover:border-accent/30',
    },
    {
        role: 'admin',
        labelKey: 'role.admin',
        activeClass: 'bg-accent-tint text-accent-tint-fg border-accent/40',
        inactiveClass: 'text-muted border-line hover:text-accent-fg hover:border-accent/30',
    },
    {
        role: 'treasurer',
        labelKey: 'role.treasurer',
        activeClass: 'bg-positive-tint text-positive-tint-fg border-positive/40',
        inactiveClass: 'text-muted border-line hover:text-positive-fg hover:border-positive/30',
    },
    {
        role: 'auditor',
        labelKey: 'role.auditor',
        activeClass: 'bg-accent-tint text-accent-tint-fg border-accent/40',
        inactiveClass: 'text-muted border-line hover:text-accent-fg hover:border-accent/30',
    },
    {
        role: 'committee',
        labelKey: 'role.committee',
        activeClass: 'bg-accent-tint text-accent-tint-fg border-accent/40',
        inactiveClass: 'text-muted border-line hover:text-accent-fg hover:border-accent/30',
    },
    {
        role: 'zeugwart',
        labelKey: 'role.zeugwart',
        activeClass: 'bg-accent-tint text-accent-tint-fg border-accent/40',
        inactiveClass: 'text-muted border-line hover:text-accent-fg hover:border-accent/30',
    },
]

export function SuperadminRolesManager() {
    const t = useT()
    const isNew = useUiDesign() === 'new'
    const qc = useQueryClient()
    const [search, setSearch] = useState('')
    const [updatingId, setUpdatingId] = useState<number | null>(null)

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
            u.email.toLowerCase().includes(q) ||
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

    const renderUser = (u: typeof users[number]) => {
                        const uRoles = getUserRoles(u)
                        const isPlainMember = !ROLE_CONFIG.some(rc => uRoles.includes(rc.role))

                        return (
                            <div
                                key={u.id}
                                className={isNew
                                    ? 'border-b border-line/70 py-3 flex flex-col gap-2.5'
                                    : 'kce-card p-3 border border-line rounded-xl flex flex-col gap-2.5'}
                            >
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <span className="text-sm font-bold text-ink truncate">{u.name}</span>
                                            {isPlainMember && (
                                                <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-surface-2 text-muted border border-line">
                                                    {t('superadmin.roles.role.member')}
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-xs text-muted truncate">
                                            {realEmail(u.email) || t('superadmin.roles.noEmail')}
                                        </div>
                                    </div>
                                </div>

                                <div className={`flex flex-wrap items-center gap-1.5 ${isNew ? '' : 'pt-1.5 border-t border-line/50'}`}>
                                    <span className="text-xs font-medium text-muted mr-1">
                                        {t('superadmin.roles.role')}:
                                    </span>
                                    {ROLE_CONFIG.map(({role, labelKey, activeClass, inactiveClass}) => {
                                        const isActive = uRoles.includes(role)
                                        const clubAdminCount = u.club_id != null
                                            ? users.filter(x => x.is_active !== false && x.club_id === u.club_id && getUserRoles(x).includes('admin')).length
                                            : 0
                                        const isLastClubAdmin = role === 'admin' && isActive && u.club_id != null && clubAdminCount <= 1
                                        const isDisabled = updatingId === u.id || isLastClubAdmin
                                        return (
                                            <button
                                                key={role}
                                                type="button"
                                                disabled={isDisabled}
                                                onClick={() => handleToggleRole(u.id, uRoles, role)}
                                                className={`inline-flex min-h-11 items-center gap-1 px-3 text-xs font-bold rounded-lg border transition ${
                                                    isActive
                                                        ? `${activeClass} shadow-xs`
                                                        : `bg-surface-2 ${inactiveClass}`
                                                } ${
                                                    isDisabled
                                                        ? 'opacity-50 cursor-not-allowed'
                                                        : 'cursor-pointer active:scale-95'
                                                }`}
                                            >
                                                {isActive ? (
                                                    <Check className="w-3 h-3 flex-shrink-0" />
                                                ) : (
                                                    <Plus className="w-3 h-3 flex-shrink-0 opacity-60" />
                                                )}
                                                <span>{t(labelKey as Parameters<typeof t>[0])}</span>
                                            </button>
                                        )
                                    })}
                                </div>
                            </div>
                        )
    }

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
                            <div className={isNew ? '' : 'space-y-2'}>
                                {g.users.map(u => renderUser(u))}
                                {g.guests.map(guest => (
                                    <div key={`guest-${guest.id}`}
                                         className={isNew
                                             ? 'border-b border-line/70 py-3'
                                             : 'kce-card p-3 border border-line rounded-xl'}>
                                        <div className="flex items-center gap-2">
                                            <span className="text-sm font-bold text-ink truncate">
                                                {guest.nickname || guest.name}
                                            </span>
                                            <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-surface-2 text-muted border border-line">
                                                {t('superadmin.roles.guest')}
                                            </span>
                                        </div>
                                        <div className="text-xs text-muted truncate">
                                            {guest.nickname ? `${guest.name} · ` : ''}{guest.email ?? t('superadmin.roles.noEmail')}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </section>
                    ))}
                </div>
            )}
        </div>
    )
}
