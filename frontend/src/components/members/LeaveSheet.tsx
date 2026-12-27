import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {useT} from '@/i18n'
import type {RegularMember} from '@/types.ts'
import {Avatar} from '@/components/ui/Avatar.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {ModeToggle} from '@/components/ui/ModeToggle.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {showToast} from '@/components/ui/Toast.tsx'
import {invalidateBalances} from '@/lib/invalidateBalances.ts'
import {todayDateInput} from '@/lib/datetime.ts'
import {toastError} from '@/utils/error.ts'
import {parseAmount} from '@/utils/parse.ts'

/**
 * Leaving the club, or settling the account of somebody who already left.
 * Mount it per member (`key`), so nothing typed for one carries over to the next.
 */
export function LeaveSheet({member, onClose, onDone}: {
    member: RegularMember
    onClose: () => void
    /** Reloads the members; the balances are refreshed here. */
    onDone: () => Promise<unknown>
}) {
    const t = useT()
    const qc = useQueryClient()
    const [leaveDate, setLeaveDate] = useState(todayDateInput)
    const [leaveSettle, setLeaveSettle] = useState<'later' | 'now'>('later')
    /** Undefined until edited: the whole credit is paid out. */
    const [editedPayout, setEditedPayout] = useState<string>()
    const [busy, setBusy] = useState(false)

    // Asked for anew every time: money moves by this figure
    const {data, isError} = useQuery({
        queryKey: ['leave-balance', member.id],
        queryFn: async () => (await api.getMemberBalances()).find(b => b.regular_member_id === member.id)?.balance ?? 0,
        staleTime: Infinity,
        gcTime: 0,
        retry: false,
    })
    // Undefined while loading, null when it could not be loaded: then the account cannot be settled, leaving still works
    const balance = isError ? null : data

    const settleOnly = !!member.deactivated_at
    const accountEven = typeof balance === 'number' && Math.abs(balance) <= 0.005
    const settleNow = typeof balance === 'number' && (settleOnly || accountEven || leaveSettle === 'now')
    // Only a real credit is paid out. Money already used up by penalties is not refunded.
    const payout = editedPayout ?? (typeof balance === 'number' && balance > 0.005 ? balance.toFixed(2) : '')

    async function leave() {
        setBusy(true)
        try {
            if (settleNow) await api.settleAccount(member.id, {
                left_on: settleOnly ? undefined : leaveDate,
                payout: parseAmount(payout) || 0,
            })
            else await api.deactivateRegularMember(member.id, leaveDate)
            await onDone()
            invalidateBalances(qc)
            showToast(t(settleOnly ? 'member.settled' : 'member.left'))
            onClose()
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setBusy(false)
        }
    }

    return (
        <Sheet open onClose={onClose} title={t(settleOnly ? 'member.settleTitle' : 'member.leaveTitle')}>
            <div className="flex flex-col gap-4">
                {!settleOnly && <p className="text-sm text-muted">{t('member.leaveHint')}</p>}
                <div className="kce-card p-3 flex items-center gap-3">
                    <Avatar name={member.nickname || member.name} size="sm" variant="muted"/>
                    <div className="font-bold text-sm">{member.nickname || member.name}</div>
                </div>
                {!settleOnly && (
                    <Field label={t('member.membershipTo')} htmlFor="leave-date" hint={t('member.leaveDateHint')}>
                        <input id="leave-date" className="kce-input w-full" type="date" required max={todayDateInput()}
                               value={leaveDate} onChange={e => setLeaveDate(e.target.value)}/>
                    </Field>
                )}
                <div>
                    <div className="field-label">{t('member.leaveAccount')}</div>
                    {balance === undefined ? <SkeletonRows rows={1}/>
                        : balance === null ? <p className="text-sm text-muted">{t('member.leaveBalanceFailed')}</p>
                        : accountEven ? <p className="text-sm text-muted">{t('member.leaveEven')}</p>
                        : <>
                            <p className={`mb-2 text-sm font-bold ${balance < 0 ? 'text-danger-fg' : 'text-ink'}`}>
                                {t(balance < 0 ? 'member.leaveDebt' : 'member.leaveCredit')
                                    .replace('{amount}', Math.abs(balance).toFixed(2).replace('.', ','))}
                            </p>
                            {!settleOnly && (
                                <ModeToggle value={leaveSettle} onChange={v => setLeaveSettle(v as 'later' | 'now')} options={[
                                    {value: 'later', label: t('member.settleLater')},
                                    {value: 'now', label: t('member.settleNow')},
                                ]}/>
                            )}
                            <p className="text-xs text-muted">
                                {t(!settleNow ? 'member.settleLaterHint'
                                    : balance < 0 ? 'member.settleDebtHint' : 'member.settleCreditHint')}
                            </p>
                        </>}
                </div>
                {settleNow && balance > 0.005 && (
                    <Field label={t('member.payoutLabel')} htmlFor="leave-payout">
                        <div className="flex items-center gap-2">
                            <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0 select-none">€</span>
                            <input
                                id="leave-payout"
                                className="kce-input flex-1"
                                type="text" inputMode="decimal"
                                placeholder="0,00"
                                value={payout}
                                onChange={e => setEditedPayout(e.target.value)}
                            />
                        </div>
                    </Field>
                )}
                <div className="flex gap-2">
                    <Button variant="secondary" size="sm" className="flex-1" onClick={onClose}>
                        {t('action.cancel')}
                    </Button>
                    <Button variant="primary" size="sm" className="flex-1"
                            disabled={busy || balance === undefined
                                || (settleOnly ? balance === null : !leaveDate || leaveDate > todayDateInput())}
                            onClick={leave}>
                        {t(settleOnly ? 'member.action.settle' : 'member.leaveConfirm')}
                    </Button>
                </div>
            </div>
        </Sheet>
    )
}
