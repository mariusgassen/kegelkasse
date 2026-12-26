import {X} from 'lucide-react'
import {useT} from '@/i18n'
import {todayDateInput} from '@/lib/datetime.ts'
import {membershipsValid} from '@/lib/membership.ts'
import type {Membership} from '@/types.ts'
import {Field} from '@/components/ui/Field.tsx'

/**
 * Corrects from when to when somebody was a member, more than once if they came back. New periods are not added
 * here: joining, leaving and rejoining have their own actions, which also settle money and access.
 */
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
    return (
        <Field label={t('member.memberships')} hint={t(current ? 'member.membershipsHint' : 'member.membershipsHintFormer')}
               error={membershipsValid(value, current, today) ? undefined : t('member.membershipsInvalid')}>
            <div className="flex flex-col gap-3">
                {value.map(({from, to}, i) => {
                    const open = current && i === value.length - 1
                    return (
                        <div key={i} className="flex items-end gap-2">
                            <label className="min-w-0 flex-1 text-xs text-muted">
                                {t(open ? 'member.joinDateLabel' : i === 0 ? 'member.membershipFromOptional' : 'member.membershipFrom')}
                                <input type="date" className="kce-input mt-1 w-full" value={from ?? ''}
                                       onChange={e => patch(i, {from: e.target.value || null})}/>
                            </label>
                            {!open && (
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
            </div>
        </Field>
    )
}
