import {useEffect, useState} from 'react'
import {Pencil, Undo2} from 'lucide-react'
import {useT} from '@/i18n'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {ActionItem} from '@/components/ui/ActionSheet.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import type {GameThrowLog} from '@/types.ts'

/**
 * One throw from the ribbon: correct it (admins) or void it. Correcting switches the same sheet to a
 * small form, so the strip itself never holds inputs.
 */
export function ThrowSheet({throw: th, name, canEdit, onClose, onVoid, onSave}: {
    /** `null` keeps the sheet closed. */
    throw: GameThrowLog | null
    name: string | null
    canEdit: boolean
    onClose: () => void
    onVoid: (id: number) => Promise<void>
    onSave: (id: number, pins: number, cumulative: number | null) => Promise<void>
}) {
    const t = useT()
    const [editing, setEditing] = useState(false)
    const [pins, setPins] = useState(0)
    const [cumulative, setCumulative] = useState<number | null>(null)
    const [busy, setBusy] = useState(false)

    // Every throw opens on its actions, never on a form left over from the previous one
    useEffect(() => {
        setEditing(false)
        setBusy(false)
    }, [th?.id])

    if (!th) return null

    async function run(action: () => Promise<void>) {
        setBusy(true)
        try {
            await action()
            onClose()
        } finally {
            setBusy(false)
        }
    }

    const title = `${t('quickEntry.throw')} ${th.throw_num}${name ? ` · ${name}` : ''}`
    return (
        <Sheet open onClose={onClose} title={title}
               onSubmit={editing ? () => { run(() => onSave(th.id, pins, cumulative)).catch(() => {}) } : undefined}>
            <div className="mb-3 flex items-baseline gap-3">
                <span className="font-mono text-3xl font-bold text-ink">{th.pins}</span>
                {th.cumulative != null && <span className="text-sm text-muted">Σ {th.cumulative}</span>}
            </div>
            {editing ? (
                <div className="flex flex-col gap-3">
                    <div className="flex gap-3">
                        <Field label={t('quickEntry.pins')} htmlFor="throw-pins" className="flex-1">
                            <input id="throw-pins" className="kce-input w-full" type="number" min="0" max="9" inputMode="numeric"
                                   value={pins}
                                   onChange={e => setPins(Math.min(9, Math.max(0, parseInt(e.target.value) || 0)))}/>
                        </Field>
                        <Field label={t('quickEntry.gameScore')} htmlFor="throw-cumulative" className="flex-1">
                            <input id="throw-cumulative" className="kce-input w-full" type="number" min="0" inputMode="numeric"
                                   value={cumulative ?? ''} placeholder="—"
                                   onChange={e => setCumulative(e.target.value ? parseInt(e.target.value) : null)}/>
                        </Field>
                    </div>
                    <Button type="submit" variant="primary" block disabled={busy}>{t('action.save')}</Button>
                </div>
            ) : (
                <div className="flex flex-col">
                    {canEdit && (
                        <ActionItem icon={<Pencil size={18} strokeWidth={2}/>} label={t('quickEntry.editThrow')}
                                    onClick={() => {
                                        setPins(th.pins)
                                        setCumulative(th.cumulative)
                                        setEditing(true)
                                    }}/>
                    )}
                    <ActionItem icon={<Undo2 size={18} strokeWidth={2}/>} label={t('quickEntry.voidThrow')} danger
                                disabled={busy}
                                onClick={() => { run(() => onVoid(th.id)).catch(() => {}) }}/>
                </div>
            )}
        </Sheet>
    )
}
