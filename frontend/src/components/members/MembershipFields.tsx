import {Plus, X} from 'lucide-react'
import {useT} from '@/i18n'
import {todayDateInput} from '@/lib/datetime.ts'
import {membershipsValid} from '@/lib/membership.ts'
import type {Membership} from '@/types.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'

/** From when to when somebody was a member, more than once if they came back. */
export function MembershipFields({value, current, required, onChange}: {
    value: Membership[]
    /** A member today: the last spell has no end. */
    current: boolean
    /** At least one spell has to stay. */
    required: boolean
    onChange: (v: Membership[]) => void
}) {
    const t = useT()
    const today = todayDateInput()
    const patch = (i: number, p: Partial<Membership>) => onChange(value.map((s, j) => j === i ? {...s, ...p} : s))
    // The open spell of a member stays last
    const add = () => onChange(current ? [...value.slice(0, -1), {from: null, to: null}, ...value.slice(-1)] : [...value, {from: null, to: null}])
    return (
        <Field label={t('member.memberships')} hint={t('member.membershipsHint')}
               error={membershipsValid(value, current, today) ? undefined : t('member.membershipsInvalid')}>
            <div className="flex flex-col gap-3">
                {value.map(({from, to}, i) => {
                    const open = current && i === value.length - 1
                    return (
                        <div key={i} className="flex items-end gap-2">
                            <label className="min-w-0 flex-1 text-xs text-muted">
                                {t(i === 0 ? 'member.membershipFromOptional' : 'member.membershipFrom')}
                                <input type="date" className="kce-input mt-1 w-full" value={from ?? ''}
                                       onChange={e => patch(i, {from: e.target.value || null})}/>
                            </label>
                            {open ? (
                                <span className="flex min-h-11 flex-1 items-center text-sm text-muted">{t('member.membershipOpen')}</span>
                            ) : (
                                <label className="min-w-0 flex-1 text-xs text-muted">
                                    {t('member.membershipTo')}
                                    <input type="date" className="kce-input mt-1 w-full" value={to ?? ''} max={today}
                                           onChange={e => patch(i, {to: e.target.value || null})}/>
                                </label>
                            )}
                            {!open && (value.length > 1 || !required) && (
                                <button type="button" className="flex h-11 w-9 flex-shrink-0 items-center justify-center text-muted"
                                        aria-label={`${t('action.delete')}: ${t('member.memberships')} ${i + 1}`}
                                        onClick={() => onChange(value.filter((_, j) => j !== i))}>
                                    <X size={16} strokeWidth={2} aria-hidden="true"/>
                                </button>
                            )}
                        </div>
                    )
                })}
                <Button type="button" variant="secondary" size="sm" className="self-start" onClick={add}>
                    <Plus size={16} strokeWidth={2} aria-hidden="true"/> {t('member.membershipAdd')}
                </Button>
            </div>
        </Field>
    )
}
