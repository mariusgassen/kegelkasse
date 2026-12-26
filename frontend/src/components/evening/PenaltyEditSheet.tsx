import {useState} from 'react'
import {useAppStore} from '@/store/app.ts'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {AmountInput} from '@/components/evening/AmountInput.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {EmojiPickerButton} from '@/components/ui/EmojiPickerButton.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {ModeToggle} from '@/components/ui/ModeToggle.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {toDateTimeInput} from '@/lib/datetime.ts'
import {toastError} from '@/utils/error.ts'
import {parseAmount} from '@/utils/parse.ts'
import type {Evening, PenaltyLogEntry, PenaltyMode} from '@/types.ts'

/** Changes a booked penalty, on the running evening or on a past one. */
export function PenaltyEditSheet({evening, entry, onClose, onSaved}: {
    evening: Evening
    entry: PenaltyLogEntry
    onClose: () => void
    onSaved: () => void
}) {
    const t = useT()
    const penaltyTypes = useAppStore(s => s.penaltyTypes)
    const players = evening.players
    const bookedType = penaltyTypes.find(type => type.name === entry.penalty_type_name)
    const [editTab, setEditTab] = useState<'quick' | 'custom'>(bookedType ? 'quick' : 'custom')
    const [editPlayerId, setEditPlayerId] = useState<number | null>(entry.player_id)
    const [editType, setEditType] = useState<number | null>(bookedType?.id ?? null)
    const [editIcon, setEditIcon] = useState(entry.icon || '⚠️')
    const [editName, setEditName] = useState(entry.penalty_type_name)
    const [editMode, setEditMode] = useState<PenaltyMode>(entry.mode)
    const [editAmount, setEditAmount] = useState(String(entry.amount))
    const [editUnitAmount, setEditUnitAmount] = useState(entry.unit_amount != null ? String(entry.unit_amount) : '')
    const [editDate, setEditDate] = useState(() => toDateTimeInput(entry.client_timestamp))
    const [saving, setSaving] = useState(false)

    const pt = penaltyTypes.find(type => type.id === editType)

    async function submitEdit() {
        if (saving) return
        const patch: Parameters<typeof api.updatePenalty>[2] = {}
        if (editPlayerId !== entry.player_id) patch.player_id = editPlayerId ?? undefined
        if (editTab === 'custom') {
            const name = editName.trim()
            if (!name) return
            if (name !== entry.penalty_type_name) patch.penalty_type_name = name
            if (editIcon !== entry.icon) patch.icon = editIcon
        } else if (pt && pt.name !== entry.penalty_type_name) {
            patch.penalty_type_name = pt.name
            patch.icon = pt.icon
        }
        if (editMode !== entry.mode) patch.mode = editMode
        const newAmount = editMode === 'count'
            ? (parseInt(editAmount) || 1)
            : (parseAmount(editAmount) || (editTab === 'quick' ? pt?.default_amount ?? entry.amount : entry.amount))
        if (newAmount !== entry.amount) patch.amount = newAmount
        if (editMode === 'count') {
            // The price per piece is frozen when booking, so another type or mode brings its own
            const unitAmount = editTab === 'custom'
                ? (editUnitAmount.trim() ? parseAmount(editUnitAmount) : null)
                : (patch.penalty_type_name || patch.mode ? pt?.default_amount : null)
            if (unitAmount != null && unitAmount !== entry.unit_amount) patch.unit_amount = unitAmount
        }
        // Compare in local wall-clock; send timezone-aware ISO so the backend
        // (which treats naive strings as UTC) stores the intended local time
        if (editDate && editDate !== toDateTimeInput(entry.client_timestamp)) patch.date = new Date(editDate).toISOString()
        setSaving(true)
        try {
            if (evening.is_closed) await api.updatePenalty(evening.id, entry.id, patch, {noQueue: true})
            else await api.updatePenalty(evening.id, entry.id, patch)
            onSaved()
            onClose()
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    return (
        <Sheet open onClose={onClose} title={t('penalty.edit')}
               onSubmit={submitEdit}>
            <div className="flex flex-col gap-3">
                {/* Quick / custom toggle */}
                <div className="kce-segment flex gap-1">
                    {([['quick', '⚡', t('penalty.quick')], ['custom', '✏️', t('penalty.custom')]] as const).map(([id, icon, label]) => (
                        <button key={id} type="button" aria-pressed={editTab === id}
                                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition ${editTab === id ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'}`}
                                onClick={() => setEditTab(id)}><span aria-hidden="true">{icon}</span> <span>{label}</span>
                        </button>
                    ))}
                </div>

                {editTab === 'quick' ? (
                    /* Penalty type */
                    <div>
                        <div className="field-label">{t('penalty.type')}</div>
                        <div className="flex flex-wrap gap-1.5">
                            {penaltyTypes.map(type => (
                                <button key={type.id} type="button"
                                        className={`chip ${editType === type.id ? 'active' : ''}`}
                                        onClick={() => {
                                            setEditType(type.id);
                                            setEditAmount('')
                                        }}>
                                    {type.icon} {type.name}
                                </button>
                            ))}
                        </div>
                    </div>
                ) : (
                    /* Icon + Name */
                    <div className="flex gap-2">
                        <Field label="Icon">
                            <EmojiPickerButton value={editIcon} onChange={setEditIcon}/>
                        </Field>
                        <Field label="Name" className="flex-1">
                            <input className="kce-input" value={editName}
                                   onChange={e => setEditName(e.target.value)}
                                   placeholder="z.B. Zu spät…"/>
                        </Field>
                    </div>
                )}

                {/* Mode */}
                <ModeToggle
                    options={[{value: 'count', label: t('penalty.mode.count')}, {
                        value: 'euro',
                        label: t('penalty.mode.euro')
                    }]}
                    value={editMode} onChange={v => {
                    setEditMode(v as PenaltyMode);
                    setEditAmount('')
                }}/>

                {/* Amount */}
                <AmountInput
                    mode={editMode}
                    value={editAmount}
                    onChange={setEditAmount}
                    defaultAmount={editMode === 'euro' && editTab === 'quick' ? pt?.default_amount : undefined}/>

                {/* A custom penalty has no type that would know its price */}
                {editTab === 'custom' && editMode === 'count' && (
                    <Field label={t('penalty.unitAmount')}>
                        <input className="kce-input" type="text" inputMode="decimal" value={editUnitAmount}
                               placeholder="0,50" onChange={e => setEditUnitAmount(e.target.value)}/>
                    </Field>
                )}

                {/* Player */}
                <div>
                    <div className="field-label">{t('penalty.who')}</div>
                    <div className="flex flex-wrap gap-1.5">
                        {players.map(p => (
                            <button key={p.id} type="button"
                                    className={`chip ${editPlayerId === p.id ? 'active' : ''}`}
                                    onClick={() => setEditPlayerId(p.id)}>
                                {p.nickname || p.name}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Date override */}
                <Field label={t('penalty.date')}>
                    <input type="datetime-local" className="kce-input" value={editDate}
                           onChange={e => setEditDate(e.target.value)}/>
                </Field>

                <Button type="submit" variant="primary" block
                        disabled={saving || (editTab === 'custom' && !editName.trim()) || (editTab === 'quick' && !editType)}>
                    {t('action.save')}
                </Button>
            </div>
        </Sheet>
    )
}
