import {Plus, X} from 'lucide-react'
import {useT} from '@/i18n'
import {todayDateInput} from '@/lib/datetime.ts'
import {pastHoldersValid} from '@/lib/pins.ts'
import type {PastPinHolder, RegularMember} from '@/types.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'

/** Who had a pin before, former members included. People who are not in the app go by their name. */
export function PastHolderFields({value, members, onChange}: {
    value: PastPinHolder[]
    members: RegularMember[]
    onChange: (v: PastPinHolder[]) => void
}) {
    const t = useT()
    const today = todayDateInput()
    const patch = (i: number, p: Partial<PastPinHolder>) => onChange(value.map((h, j) => j === i ? {...h, ...p} : h))
    return (
        <Field label={t('pin.pastHolders')} hint={t('pin.pastHoldersHint')}
               error={pastHoldersValid(value, today) ? undefined : t('pin.pastHoldersInvalid')}>
            <div className="flex flex-col gap-4">
                {value.map((h, i) => {
                    const label = `${t('pin.pastHolder')} ${i + 1}`
                    // Not in the list: merged or deactivated since
                    const missing = h.regular_member_id !== null && !members.some(m => m.id === h.regular_member_id)
                    return (
                        <div key={i} className="flex flex-col gap-2 border-b border-line pb-3">
                            <div className="flex items-center gap-2">
                                <select className="kce-input min-w-0 flex-1" aria-label={label} value={h.regular_member_id ?? ''}
                                        onChange={e => patch(i, {regular_member_id: e.target.value ? Number(e.target.value) : null, name: ''})}>
                                    <option value="">{t('pin.otherPerson')}</option>
                                    {missing && <option value={h.regular_member_id!}>{h.name}</option>}
                                    {members.map(m => <option key={m.id} value={m.id}>{m.nickname || m.name}</option>)}
                                </select>
                                <button type="button" className="flex h-11 w-9 flex-shrink-0 items-center justify-center text-muted"
                                        aria-label={`${t('action.delete')}: ${label}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
                                    <X size={16} strokeWidth={2} aria-hidden="true"/>
                                </button>
                            </div>
                            {h.regular_member_id === null && (
                                <input className="kce-input" maxLength={100} value={h.name} aria-label={`${label}: ${t('pin.personName')}`}
                                       placeholder={t('pin.personName')} onChange={e => patch(i, {name: e.target.value})}/>
                            )}
                            <div className="flex gap-2">
                                {(['from', 'to'] as const).map(end => (
                                    <label key={end} className="min-w-0 flex-1 text-xs text-muted">
                                        {t(`pin.${end}`)}
                                        <input type="date" className="kce-input mt-1 w-full" value={h[end] ?? ''} max={today}
                                               onChange={e => patch(i, {[end]: e.target.value || null})}/>
                                    </label>
                                ))}
                            </div>
                        </div>
                    )
                })}
                <Button type="button" size="sm" className="flex items-center gap-1 self-start"
                        onClick={() => onChange([...value, {regular_member_id: null, name: '', from: null, to: null}])}>
                    <Plus size={16} strokeWidth={2} aria-hidden="true"/> {t('pin.addPastHolder')}
                </Button>
            </div>
        </Field>
    )
}
