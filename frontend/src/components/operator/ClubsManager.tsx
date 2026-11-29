import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {api, authState} from '@/api/client.ts'
import {useAppStore} from '@/store/app.ts'
import {useT} from '@/i18n'
import {CardActionMenu} from '@/components/ui/ActionSheet.tsx'
import {AddButton} from '@/components/ui/AddButton.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {showToast} from '@/components/ui/Toast.tsx'
import {toastError} from '@/utils/error.ts'

/** Every club on this installation: create, switch into, rename, delete. */
export function ClubsManager() {
    const t = useT()
    const qc = useQueryClient()
    const setUser = useAppStore(s => s.setUser)
    const [creating, setCreating] = useState(false)
    const [newName, setNewName] = useState('')
    const [saving, setSaving] = useState(false)
    const [editClub, setEditClub] = useState<{id: number; name: string; slug: string} | null>(null)
    const [editName, setEditName] = useState('')
    const [editSlug, setEditSlug] = useState('')
    const [deleteClubId, setDeleteClubId] = useState<number | null>(null)
    const {data: clubs = [], refetch, isLoading, error} = useQuery({
        queryKey: ['superadmin-clubs'],
        queryFn: api.listAllClubs,
    })

    const handleSwitch = async (clubId: number) => {
        try {
            const res = await api.switchClub(clubId)
            authState.setToken(res.access_token)
            setUser(res.user)
            await qc.invalidateQueries()
            window.location.reload()
        } catch (e) { toastError(e) }
    }

    const handleCreate = async () => {
        if (saving || !newName.trim()) return
        setSaving(true)
        try {
            await api.createClub(newName.trim())
            setNewName('')
            setCreating(false)
            refetch()
            showToast(t('superadmin.clubs.created'))
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    const openEdit = (c: {id: number; name: string; slug: string}) => {
        setEditClub(c)
        setEditName(c.name)
        setEditSlug(c.slug)
    }

    /** A club's name shows in the header and beside every user in the global roles. */
    const refreshClubs = () => {
        refetch()
        qc.invalidateQueries({queryKey: ['club']})
        qc.invalidateQueries({queryKey: ['superadmin-users']})
    }

    const handleUpdate = async () => {
        if (saving || !editClub) return
        setSaving(true)
        try {
            await api.updateClub(editClub.id, {name: editName.trim(), slug: editSlug.trim()})
            setEditClub(null)
            refreshClubs()
            showToast(t('superadmin.clubs.updated'))
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    const handleDelete = async (clubId: number) => {
        if (saving) return
        setSaving(true)
        try {
            await api.deleteClub(clubId)
            setDeleteClubId(null)
            refreshClubs()
            showToast(t('superadmin.clubs.deleted'))
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    return (
        <div>
            <div className="flex justify-end pt-2">
                <AddButton label={t('superadmin.clubs.create')} onClick={() => setCreating(true)}/>
            </div>
            {isLoading && <SkeletonRows rows={2}/>}
            {error && <p className="mt-3 text-sm text-danger-fg" role="alert">{(error as Error).message}</p>}
            {clubs.map(c => (
                <LedgerRow key={c.id}
                           title={<span className="truncate">{c.name}</span>}
                           subtitle={`${c.slug} · ${c.member_count === 1
                               ? t('treasury.oneMember') : `${c.member_count} ${t('treasury.membersCount')}`}`}
                           value={c.is_active
                               ? <span className="rounded bg-accent-tint px-2 py-0.5 text-xs text-accent-tint-fg">{t('superadmin.clubs.active')}</span>
                               : undefined}
                           trailing={<>
                               {!c.is_active && (
                                   <Button variant="secondary" size="sm" onClick={() => handleSwitch(c.id)}>
                                       {t('superadmin.clubs.switch')}
                                   </Button>
                               )}
                               <CardActionMenu title={c.name} label={`${t('action.more')}: ${c.name}`} actions={[
                                   {icon: '✏️', label: t('superadmin.clubs.edit'), onClick: () => openEdit(c)},
                                   // The club one is working in cannot be deleted
                                   ...(c.is_active ? [] : [{
                                       icon: '🗑️', label: t('superadmin.clubs.delete'), danger: true,
                                       onClick: () => setDeleteClubId(c.id),
                                   }]),
                               ]}/>
                           </>}/>
            ))}

            {creating && (
                <Sheet open onClose={() => setCreating(false)} title={t('superadmin.clubs.create')} onSubmit={handleCreate}>
                    <div className="flex flex-col gap-3">
                        <Field label={t('club.name')}>
                            <input className="kce-input" value={newName} onChange={e => setNewName(e.target.value)}
                                   placeholder={t('superadmin.clubs.namePlaceholder')} autoFocus/>
                        </Field>
                        <Button type="submit" variant="primary" block disabled={saving || !newName.trim()}>
                            {t('action.save')}
                        </Button>
                    </div>
                </Sheet>
            )}

            {editClub && (
                <Sheet open onClose={() => setEditClub(null)} title={t('superadmin.clubs.edit')} onSubmit={handleUpdate}>
                    <div className="flex flex-col gap-3">
                        <Field label={t('club.name')}>
                            <input className="kce-input" value={editName} onChange={e => setEditName(e.target.value)} autoFocus/>
                        </Field>
                        <Field label={t('superadmin.clubs.slug')}>
                            <input className="kce-input font-mono" value={editSlug}
                                   onChange={e => setEditSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                                   placeholder={t('superadmin.clubs.slugPlaceholder')}/>
                        </Field>
                        <Button type="submit" variant="primary" block disabled={saving || !editName.trim() || !editSlug.trim()}>
                            {t('action.save')}
                        </Button>
                    </div>
                </Sheet>
            )}

            {deleteClubId !== null && (
                <ConfirmSheet open onClose={() => setDeleteClubId(null)} title={t('superadmin.clubs.delete')}
                              message={t('superadmin.clubs.deleteConfirm')} busy={saving}
                              onConfirm={() => handleDelete(deleteClubId)}/>
            )}
        </div>
    )
}
