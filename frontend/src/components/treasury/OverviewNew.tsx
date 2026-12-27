import type {ReactNode} from 'react'
import {Download} from 'lucide-react'
import {useT} from '@/i18n'
import {Avatar} from '@/components/ui/Avatar.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {CardActionMenu} from '@/components/ui/ActionSheet.tsx'
import {CountUp} from '@/components/ui/CountUp'
import {InfoTip} from '@/components/ui/InfoTip.tsx'
import {ExpandableCard} from '@/components/ui/ExpandableCard.tsx'
import {LedgerHeading, LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {MeBadge} from '@/components/ui/MemberBadges.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {euro as money} from '@/lib/format.ts'

export interface OverviewBalance {
    regular_member_id: number
    name: string
    nickname: string | null
    penalty_total: number
    payments_total: number
    balance: number
}

interface OverviewNewProps {
    /** Payments waiting for the treasurer; they come first. */
    requests: ReactNode
    admin: boolean
    myMemberId: number | null | undefined
    /** The club's net assets today. */
    netAssets: number
    /** How they come about, line by line. */
    flow: ReactNode
    mine: OverviewBalance | undefined
    /** Unfolded below "my account": share paid, trend and history. */
    myDetails: ReactNode
    myDetailsOpen: boolean
    onToggleMyDetails: () => void
    /** Pay now / report a payment, when something is owed. */
    myPayment: ReactNode
    debtors: OverviewBalance[]
    credits: OverviewBalance[]
    settled: OverviewBalance[]
    guests: OverviewBalance[]
    loading: boolean
    avatarOf: (memberId: number) => string | null | undefined
    onExport: () => void
    onSettle: (b: OverviewBalance) => void
    onTransfer: (b: OverviewBalance) => void
    onRemind: () => void
    reminding: boolean
}

/** The treasury overview: what waits, the till, your account, who still owes. */
export function OverviewNew({
    requests, admin, myMemberId, netAssets, flow, mine, myDetails, myDetailsOpen, onToggleMyDetails, myPayment,
    debtors, credits, settled, guests, loading, avatarOf, onExport, onSettle, onTransfer, onRemind, reminding,
}: OverviewNewProps) {
    const t = useT()
    const members = (n: number) => n === 1 ? t('treasury.oneMember') : `${n} ${t('treasury.membersCount')}`
    const name = (b: OverviewBalance) => b.nickname || b.name
    const meFirst = (list: OverviewBalance[]) =>
        [...list].sort((a, b) => Number(b.regular_member_id === myMemberId) - Number(a.regular_member_id === myMemberId))
    const totals = (b: OverviewBalance) =>
        `${t('treasury.penaltiesLabel')} ${money(b.penalty_total)} · ${t('treasury.paidLabel')} ${money(b.payments_total)}`
    const sum = (list: OverviewBalance[]) => list.reduce((s, b) => s + b.balance, 0)

    const person = (b: OverviewBalance, tone: string, onClick?: () => void, trailing?: ReactNode) => (
        <LedgerRow key={b.regular_member_id}
                   lead={<Avatar name={name(b)} src={avatarOf(b.regular_member_id)}/>}
                   title={<>
                       <span className="truncate">{name(b)}</span>
                       {b.regular_member_id === myMemberId && <MeBadge/>}
                       {onClick && <span className="sr-only">{t('treasury.payment.settle')}</span>}
                   </>}
                   subtitle={totals(b)}
                   value={<span className={tone}>{b.balance > 0 ? '+' : ''}{money(b.balance)}</span>}
                   onClick={onClick} trailing={trailing}/>
    )

    // "My account": balance, pay-now actions and the unfoldable history
    const mySection = mine && (
        <>
            <LedgerHeading title={t('treasury.position')}/>
            <LedgerRow title={t('treasury.my.title')} subtitle={totals(mine)} expanded={myDetailsOpen}
                       onClick={onToggleMyDetails}
                       value={<span className={mine.balance < -0.005 ? 'text-danger-fg' : mine.balance > 0.005 ? 'text-positive-fg' : ''}>
                           {mine.balance > 0.005 ? '+' : ''}{money(mine.balance)}
                       </span>}/>
            {myPayment}
            {myDetailsOpen && <div className="py-2">{myDetails}</div>}
        </>
    )

    // Not yet a till of 0,00 € and nobody owing anything
    if (loading) return <div>{requests}<SkeletonRows rows={5}/></div>

    return (
        <div>
            {requests}

            {/* Members see their own account first; the till and the club-wide picture follow. */}
            {!admin && mySection}

            <section className="border-b border-line/70 pb-1">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-sm text-muted">
                            {t('treasury.cashOnHand')}
                            <InfoTip term={t('treasury.cashOnHand')} text={t('treasury.flow.netAssetsInfo')}/>
                        </p>
                        <CountUp value={netAssets} format={money}
                                 className={`block font-display text-4xl font-bold ${netAssets < 0 ? 'text-danger-fg' : ''}`}/>
                    </div>
                    {admin && (
                        <Button variant="secondary" onClick={onExport}>
                            <Download size={18} strokeWidth={2} aria-hidden="true"/> {t('report.export')}
                        </Button>
                    )}
                </div>
                {flow}
            </section>

            {admin && mySection}

            {debtors.length === 0 && credits.length === 0 && (
                <p className="mt-5 text-center font-bold text-positive-fg">{t('treasury.noOutstanding')} 🎉</p>
            )}

            {debtors.length > 0 && (
                <>
                    <LedgerHeading title={t('treasury.openLabel')} aside={`${members(debtors.length)} · ${money(sum(debtors))}`}/>
                    {debtors.map(b => person(b, 'text-danger-fg', admin ? () => onSettle(b) : undefined))}
                    {admin && (
                        <Button variant="secondary" block className="mt-3" disabled={reminding} onClick={onRemind}>
                            {reminding ? '…' : t('treasury.remindDebtors')}
                        </Button>
                    )}
                </>
            )}

            {credits.length > 0 && (
                <>
                    <LedgerHeading title={t('treasury.creditLabel')} aside={`${members(credits.length)} · +${money(sum(credits))}`}/>
                    <p className="text-sm text-muted">{t('treasury.creditHint')}</p>
                    {meFirst(credits).map(b => person(b, 'text-positive-fg'))}
                </>
            )}

            {settled.length > 0 && (debtors.length > 0 || credits.length > 0) && (
                <div className="mt-2">
                    <ExpandableCard bare headerClassName="justify-center gap-1 text-sm text-muted min-h-11"
                                    title={<>+ {settled.length} {t('treasury.settledCount')}</>}>
                        {meFirst(settled).map(b => person(b, ''))}
                    </ExpandableCard>
                </div>
            )}

            {guests.length > 0 && (
                <>
                    <LedgerHeading title={t('treasury.guestsLabel')} aside={money(sum(guests))}/>
                    <p className="text-sm text-muted">{t('treasury.guestsHint')}</p>
                    {guests.map(b => person(b, 'text-danger-fg', undefined, admin && (
                        <CardActionMenu title={name(b)} label={`${t('action.more')}: ${name(b)}`} actions={[
                            {icon: '💶', label: t('treasury.payment.settle'), onClick: () => onSettle(b)},
                            {icon: '↪️', label: t('treasury.transfer.button'), onClick: () => onTransfer(b)},
                        ]}/>
                    )))}
                </>
            )}
        </div>
    )
}
