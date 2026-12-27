import type {ReactNode} from 'react'
import {BookOpen, Download} from 'lucide-react'
import {useQuery} from '@tanstack/react-query'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {router} from '@/router'
import type {RegularMember} from '@/types.ts'
import {AddButton} from '@/components/ui/AddButton.tsx'
import {Avatar} from '@/components/ui/Avatar.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {ExternalRow} from '@/components/ui/ExternalRow.tsx'
import {InfoTip} from '@/components/ui/InfoTip.tsx'
import {LedgerHeading, LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {auditPeriod, StatusBadge} from '@/components/treasury/TreasuryAudit.tsx'
import type {OverviewBalance} from '@/components/treasury/OverviewNew.tsx'
import {euro as money} from '@/lib/format.ts'

interface TreasurerDeskProps {
    /** Reported payments, waiting for an answer. */
    requests: ReactNode
    members: RegularMember[]
    /** The money that must really be there. */
    cashBalance: number
    debtors: OverviewBalance[]
    guests: OverviewBalance[]
    balances: OverviewBalance[]
    loading: boolean
    onBook: () => void
    onExport: () => void
    onAccounts: () => void
    onAudits: () => void
    onRemind: () => void
    reminding: boolean
}

/** Everything the Kassenwart has to look after, in the order of the routine. */
export function TreasurerDesk({
    requests, members, cashBalance, debtors, guests, balances, loading,
    onBook, onExport, onAccounts, onAudits, onRemind, reminding,
}: TreasurerDeskProps) {
    const t = useT()
    const sum = (list: OverviewBalance[]) => money(list.reduce((s, b) => s + b.balance, 0))
    const count = (n: number, one: Parameters<typeof t>[0], many: Parameters<typeof t>[0]) =>
        n === 1 ? t(one) : t(many).replace('{n}', String(n))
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

            <LedgerHeading title={t('treasury.openLabel')}/>
            {debtors.length === 0 && guests.length === 0 && <p className="text-sm text-muted">{t('treasury.noOutstanding')}</p>}
            {debtors.length > 0 && (
                <LedgerRow title={count(debtors.length, 'desk.member', 'desk.members')} onClick={onAccounts}
                           value={<span className="text-danger-fg">{sum(debtors)}</span>}/>
            )}
            {guests.length > 0 && (
                <LedgerRow title={count(guests.length, 'desk.guest', 'desk.guests')} onClick={onAccounts}
                           value={<span className="text-danger-fg">{sum(guests)}</span>}/>
            )}
            {debtors.length > 0 && (
                <Button variant="secondary" block className="mt-3" disabled={reminding} onClick={onRemind}>
                    {reminding ? '…' : t('treasury.remindDebtors')}
                </Button>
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
                                       onClick={() => {
                                           router.navigate({to: '/members', search: {memberName: m.name}}).catch(() => {})
                                       }}/>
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

            <div className="mt-5">
                <ExternalRow path="/docs/funktionen/kasse-fuehren" label={t('desk.guide')} Icon={BookOpen}/>
            </div>
        </div>
    )
}
