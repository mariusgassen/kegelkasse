import {useState} from 'react'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {useAppStore} from '@/store/app.ts'
import {Button} from '@/components/ui/Button.tsx'
import {toastError} from '@/utils/error.ts'
import {memberLabels} from '@/lib/guestNames'
import type {RegularMember, ScheduledEvening, ScheduledEveningGuest} from '@/types.ts'

/** Adds a guest to a scheduled evening: pick a known one or type a new name. */
export function AddGuestForm({se, onAdded, onCancel}: {
    se: ScheduledEvening
    onAdded: (guest: ScheduledEveningGuest) => void
    onCancel: () => void
}) {
    const t = useT()
    const regularMembers = useAppStore(s => s.regularMembers)
    const knownGuests = regularMembers.filter(m => m.is_guest || m.deactivated_at)
    // Filter out guests already in the scheduled evening
    const alreadyAdded = new Set(se.guests.map(g => g.regular_member_id).filter(Boolean))
    const availableKnownGuests = knownGuests.filter(m => !alreadyAdded.has(m.id))

    const [name, setName] = useState('')
    const [matchedId, setMatchedId] = useState<number | null>(null)
    const [saving, setSaving] = useState(false)

    function pickKnown(m: RegularMember) {
        setName(m.nickname || m.name)
        setMatchedId(m.id)
    }

    async function submit() {
        if (saving || !name.trim()) return
        setSaving(true)
        try {
            const guest = await api.addScheduledGuest(se.id, {
                name: name.trim(),
                regular_member_id: matchedId ?? undefined,
            })
            if (guest) {
                onAdded(guest)
                // The backend eagerly saved (or linked) a roster entry for the guest —
                // refresh so it shows up under "Bekannte Gäste" immediately
                api.listRegularMembers().then(d => useAppStore.getState().setRegularMembers(d))
            } else {
                // Queued offline — optimistically show the guest in the list
                onAdded({id: -Date.now(), name: name.trim(), regular_member_id: matchedId})
            }
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    const guestLabel = memberLabels(availableKnownGuests)
    return (
        <div className="mt-2 p-2.5 rounded-lg bg-canvas border border-line space-y-2">
            {/* Known guest chips */}
            {availableKnownGuests.length > 0 && (
                <div>
                    <div className="text-xs text-muted font-bold uppercase tracking-wider mb-1">
                        {t('player.knownGuests')}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {availableKnownGuests.map(m => (
                            <button
                                key={m.id}
                                type="button"
                                className={`chip ${matchedId === m.id ? 'active' : ''}`}
                                onClick={() => pickKnown(m)}
                            >
                                {guestLabel.get(m.id) ?? (m.nickname || m.name)}
                            </button>
                        ))}
                    </div>
                </div>
            )}
            {/* New guest name input */}
            <div>
                {availableKnownGuests.length > 0 && (
                    <div className="text-xs text-muted font-bold uppercase tracking-wider mb-1">
                        {t('player.newGuest')}
                    </div>
                )}
                <input
                    className="kce-input"
                    placeholder={t('schedule.guestName')}
                    value={name}
                    enterKeyHint="done"
                    onKeyDown={e => {
                        if (e.key !== 'Enter') return
                        e.preventDefault()
                        submit()
                    }}
                    onChange={e => {
                        setName(e.target.value)
                        // Typing a known guest's full name (not the Kegelname) links to it —
                        // the same case-insensitive full-name rule the backend applies
                        const typed = e.target.value.trim().toLowerCase()
                        const match = availableKnownGuests.find(
                            m => m.name.trim().toLowerCase() === typed)
                        setMatchedId(match ? match.id : null)
                    }}
                    autoFocus={availableKnownGuests.length === 0}
                />
                {matchedId && (
                    <p className="text-xs text-positive-fg mt-1">✓ <span>{t('schedule.guestKnown')}</span></p>
                )}
            </div>
            <div className="flex gap-2">
                <Button variant="secondary" size="sm" className="flex-1" onClick={onCancel}>{t('action.cancel')}</Button>
                <Button variant="primary" size="sm" className="flex-1" disabled={saving || !name.trim()} onClick={submit}>
                    {t('action.save')}
                </Button>
            </div>
        </div>
    )
}
