import {type ReactNode, useState} from 'react'
import {BookOpen, Download} from 'lucide-react'
import {useQuery} from '@tanstack/react-query'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {router} from '@/router'
import {useAppStore} from '@/store/app.ts'
import type {RegularMember} from '@/types.ts'
import {LeaveSheet} from '@/components/members/LeaveSheet.tsx'
import {CardActionMenu} from '@/components/ui/ActionSheet.tsx'
import {AddButton} from '@/components/ui/AddButton.tsx'
import {Avatar} from '@/components/ui/Avatar.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {ExternalRow} from '@/components/ui/ExternalRow.tsx'
import {InfoTip} from '@/components/ui/InfoTip.tsx'
import {LedgerHeading, LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {MeBadge} from '@/components/ui/MemberBadges.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {MoneyReminderSheet} from '@/components/treasury/MoneyReminderSheet.tsx'
import {auditPeriod, StatusBadge} from '@/components/treasury/TreasuryAudit.tsx'
import type {OverviewBalance} from '@/components/treasury/OverviewNew.tsx'
import {euro as money} from '@/lib/format.ts'

interface TreasurerDeskProps {
    /** Reported payments, waiting for an answer. */
    requests: ReactNode
    members: RegularMember[]
    myMemberId: number | null | undefined
    /** The money that must really be there. */
    cashBalance: number
    debtors: OverviewBalance[]
    guests: OverviewBalance[]
    balances: OverviewBalance[]
    loading: boolean
    /** The payment details are the admins' to set. */
    clubAdmin: boolean
    onBook: () => void
    onExport: () => void
    /** Looking at an account comes first; booking on it is in the row's menu. */
    onAccount: (memberId: number) => void
    onSettle: (b: OverviewBalance) => void
    onTransfer: (b: OverviewBalance) => void
    onAudits: () => void
    onRemind: () => void
    reminding: boolean
}

/** Everything the Kassenwart has to look after, in the order of the routine. */
export function TreasurerDesk({
    requests, members, myMemberId, cashBalance, debtors, guests, balances, loading, clubAdmin,
    onBook, onExport, onAccount, onSettle, onTransfer, onAudits, onRemind, reminding,
}: TreasurerDeskProps) {
    const t = useT()
    const sum = (list: OverviewBalance[]) => money(list.reduce((s, b) => s + b.balance, 0))
    const name = (b: OverviewBalance) => b.nickname || b.name
    const [settling, setSettling] = useState<RegularMember | null>(null)
    const [showReminders, setShowReminders] = useState(false)
    const {data: audits} = useQuery({queryKey: ['treasury-audits'], queryFn: api.listTreasuryAudits})
    const latestAudit = audits?.audits[0]
    const unsettled = members.filter(m => m.deactivated_at && !m.is_guest)

    if (loading) return <div>{requests}<SkeletonRows rows={5}/></div>

    return (
        <div>
            {requests || <p className="mb-3 text-sm text-muted">{t('desk.noRequests')}</p>}

            <section className="border-b border-line/70 pb-3">
                <p className="flex items-center gap-1.5 text-sm text-muted">
                    {t('treasury.flow.cashBalance')}
                    <InfoTip term={t('treasury.flow.cashBalance')} text={t('treasury.flow.cashBalanceInfo')}/>
                </p>
                <p className={`font-display text-4xl font-bold ${cashBalance < 0 ? 'text-danger-fg' : ''}`}>{money(cashBalance)}</p>
                <div className="mt-3 flex gap-2">
                    <AddButton label={t('treasury.booking.add')} onClick={onBook}/>
                    <Button variant="secondary" onClick={onExport}>
                        <Download size={18} strokeWidth={2} aria-hidden="true"/> {t('report.export')}
                    </Button>
                </div>
            </section>

            <LedgerHeading title={t('treasury.openLabel')} aside={debtors.length > 0 && sum(debtors)}/>
            {debtors.length === 0 && guests.length === 0 && <p className="text-sm text-muted">{t('treasury.noOutstanding')}</p>}
            {debtors.map(b => (
                <LedgerRow key={b.regular_member_id}
                           lead={<Avatar name={name(b)} src={members.find(m => m.id === b.regular_member_id)?.avatar}/>}
                           title={<>
                               <span className="truncate">{name(b)}</span>
                               {b.regular_member_id === myMemberId && <MeBadge/>}
                           </>}
                           value={<span className="text-danger-fg">{money(b.balance)}</span>}
                           onClick={() => onAccount(b.regular_member_id)}
                           trailing={<CardActionMenu title={name(b)} label={`${t('action.more')}: ${name(b)}`} actions={[
                               {icon: '💶', label: t('treasury.payment.settle'), onClick: () => onSettle(b)},
                           ]}/>}/>
            ))}
            {debtors.length > 0 && (
                <Button variant="secondary" block className="mt-3" disabled={reminding} onClick={onRemind}>
                    {reminding ? '…' : t('treasury.remindDebtors')}
                </Button>
            )}

            {guests.length > 0 && (
                <>
                    <LedgerHeading title={t('treasury.guestsLabel')} aside={sum(guests)}/>
                    {guests.map(b => (
                        <LedgerRow key={b.regular_member_id} lead={<Avatar name={name(b)} variant="muted"/>}
                                   title={<span className="truncate">{name(b)}</span>}
                                   value={<span className="text-danger-fg">{money(b.balance)}</span>}
                                   onClick={() => onAccount(b.regular_member_id)}
                                   trailing={<CardActionMenu title={name(b)} label={`${t('action.more')}: ${name(b)}`} actions={[
                                       {icon: '💶', label: t('treasury.payment.settle'), onClick: () => onSettle(b)},
                                       {icon: '↪️', label: t('treasury.transfer.button'), onClick: () => onTransfer(b)},
                                   ]}/>}/>
                    ))}
                </>
            )}

            {unsettled.length > 0 && (
                <>
                    <LedgerHeading title={t('desk.unsettled')}/>
                    {unsettled.map(m => {
                        const name = m.nickname || m.name
                        const balance = balances.find(b => b.regular_member_id === m.id)?.balance ?? 0
                        return (
                            <LedgerRow key={m.id} lead={<Avatar name={name} src={m.avatar} variant="muted"/>} title={name}
                                       subtitle={t('desk.leftOn').replace('{date}', new Date(m.deactivated_at!).toLocaleDateString('de-DE'))}
                                       value={money(balance)}
                                       onClick={() => onAccount(m.id)}
                                       trailing={<CardActionMenu title={name} label={`${t('action.more')}: ${name}`} actions={[
                                           {icon: '💶', label: t('member.action.settle'), onClick: () => setSettling(m)},
                                       ]}/>}/>
                        )
                    })}
                </>
            )}

            {audits && (
                <>
                    <LedgerHeading title={t('audit.title')}/>
                    <LedgerRow title={latestAudit ? auditPeriod(latestAudit) : t('audit.empty')} onClick={onAudits}
                               value={latestAudit && <StatusBadge status={latestAudit.status}/>}/>
                </>
            )}

            <LedgerHeading title={t('desk.settings')}/>
            {clubAdmin && (
                <LedgerRow title="PayPal & IBAN" onClick={() => router.navigate({
                    to: '/club', search: {tab: 'settings', section: 'operations', anchor: 'club-settings-payments'},
                }).catch(() => {})}/>
            )}
            <LedgerRow title={t('reminders.title')} onClick={() => setShowReminders(true)}/>

            <div className="mt-5">
                <ExternalRow path="/docs/funktionen/kasse-fuehren" label={t('desk.guide')} Icon={BookOpen}/>
            </div>

            {showReminders && <MoneyReminderSheet onClose={() => setShowReminders(false)}/>}
            {settling && (
                <LeaveSheet key={settling.id} member={settling} onClose={() => setSettling(null)}
                            onDone={async () => useAppStore.getState().setRegularMembers(await api.listRegularMembers())}/>
            )}
        </div>
    )
}
