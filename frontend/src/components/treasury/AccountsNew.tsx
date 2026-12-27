import {type ReactNode, useEffect, useRef} from 'react'
import {useT} from '@/i18n'
import {CardActionMenu} from '@/components/ui/ActionSheet.tsx'
import {Avatar} from '@/components/ui/Avatar.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {LedgerHeading, LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {MeBadge} from '@/components/ui/MemberBadges.tsx'
import {ProportionBar} from '@/components/ui/ProportionBar.tsx'
import {SearchInput} from '@/components/ui/SearchInput.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {fill} from '@/lib/treasuryBars.ts'
import type {OverviewBalance} from './OverviewNew.tsx'
import {euro as money} from '@/lib/format.ts'

export interface AccountTotals {
    open: number
    paid: number
    credit: number
    debtors: number
}

/** The accounts: what is open overall, then one row per account that unfolds. */
export function AccountsNew({
    admin, myMemberId, totals, shareChart, search, onSearch, loading, accounts, guests,
    expanded, onExpand, statement, myPayment, avatarOf, onSettle, onRecord, onTransfer,
}: {
    admin: boolean
    myMemberId: number | null | undefined
    /** Missing while there are no accounts. */
    totals: AccountTotals | null
    shareChart: ReactNode
    search: string
    onSearch: (value: string) => void
    loading: boolean
    /** Already filtered and sorted. */
    accounts: OverviewBalance[]
    guests: OverviewBalance[]
    expanded: number | null
    onExpand: (memberId: number | null) => void
    /** The unfolded account's history. */
    statement: (memberId: number, name: string) => ReactNode
    /** Pay now / report a payment, on my own account when something is owed. */
    myPayment: ReactNode
    avatarOf: (memberId: number) => string | null | undefined
    onSettle: (b: OverviewBalance) => void
    onRecord: (b: OverviewBalance) => void
    onTransfer: (b: OverviewBalance) => void
}) {
    const t = useT()
    const name = (b: OverviewBalance) => b.nickname || b.name
    // Arriving with an account already open, from the overview or a link: it may be far down the list
    const openRow = useRef<HTMLDivElement>(null)
    useEffect(() => {
        openRow.current?.scrollIntoView?.({block: 'nearest'})
    }, [])
    const owes = (b: OverviewBalance) => b.balance < -0.005

    const account = (b: OverviewBalance, guest: boolean) => {
        const isOpen = expanded === b.regular_member_id
        const isMe = !guest && b.regular_member_id === myMemberId
        const credit = b.balance > 0.005
        // Within a cent either way counts as settled, and never reads "-0,00 €"
        const balance = owes(b) || credit ? b.balance : 0
        return (
            <div key={b.regular_member_id} ref={isOpen ? openRow : undefined}>
                <LedgerRow lead={<Avatar name={name(b)} src={avatarOf(b.regular_member_id)} variant={guest ? 'muted' : 'default'}/>}
                           title={<><span className="truncate">{name(b)}</span>{isMe && <MeBadge/>}</>}
                           subtitle={`${t('treasury.penaltiesLabel')} ${money(b.penalty_total)} · ${t('treasury.paidLabel')} ${money(b.payments_total)}`}
                           value={<span className={owes(b) ? 'text-danger-fg' : credit ? 'text-positive-fg' : 'text-muted'}>
                               {credit ? '+' : ''}{money(balance)}
                           </span>}
                           expanded={isOpen} onClick={() => onExpand(isOpen ? null : b.regular_member_id)}
                           trailing={guest && admin && owes(b) && (
                               <CardActionMenu title={name(b)} label={`${t('action.more')}: ${name(b)}`} actions={[
                                   {icon: '💶', label: t('treasury.payment.settle'), onClick: () => onSettle(b)},
                                   {icon: '↪️', label: t('treasury.transfer.button'), onClick: () => onTransfer(b)},
                               ]}/>
                           )}/>
                {isOpen && (
                    <div className="pb-3">
                        {/* Above the history: it can be long */}
                        {admin && !guest && (
                            <div className="mt-3 flex gap-2">
                                {owes(b) && (
                                    <Button variant="primary" className="flex-1" onClick={() => onSettle(b)}>
                                        {t('treasury.payment.settle')}
                                    </Button>
                                )}
                                <Button variant="secondary" className="flex-1" onClick={() => onRecord(b)}>
                                    {t('treasury.payment.record')}
                                </Button>
                            </div>
                        )}
                        {/* Its dividing line would double the one above */}
                        {isMe && <div className="[&>div]:border-t-0">{myPayment}</div>}
                        {statement(b.regular_member_id, name(b))}
                    </div>
                )}
            </div>
        )
    }

    return (
        <div>
            {totals && (
                <section className="border-b border-line/70 pb-3">
                    <dl className="grid grid-cols-2 gap-3">
                        <div>
                            <dt className="text-sm text-muted">{t('treasury.accounts.totalOpen')}</dt>
                            <dd className="font-display text-2xl font-bold text-danger-fg">{money(totals.open)}</dd>
                            <dd className="text-sm text-muted">
                                {totals.debtors === 1 ? t('treasury.oneMember') : `${totals.debtors} ${t('treasury.membersCount')}`}
                            </dd>
                        </div>
                        <div>
                            <dt className="text-sm text-muted">{t('treasury.accounts.totalPaid')}</dt>
                            <dd className="font-display text-2xl font-bold text-positive-fg">{money(totals.paid)}</dd>
                            {totals.credit > 0 && (
                                <dd className="text-sm text-muted">{t('treasury.creditLabel')} {money(totals.credit)}</dd>
                            )}
                        </div>
                    </dl>
                    <ProportionBar className="mt-3" data-testid="accounts-total-bar" height={8}
                                   ariaLabel={fill(t('treasury.bar.penaltyAria'), {paid: money(totals.paid), open: money(totals.open)})}
                                   segments={[
                                       {key: 'paid', value: totals.paid, color: 'var(--positive)'},
                                       {key: 'open', value: totals.open, color: 'var(--danger)'},
                                   ]}/>
                </section>
            )}
            {shareChart}

            <SearchInput className="mt-3" value={search} onChange={onSearch} placeholder={t('treasury.accounts.search')}/>
            {loading ? <SkeletonRows rows={5}/>
                : accounts.length === 0 ? (
                    <p className="py-3 text-sm text-muted">{t(search.trim() ? 'search.noResults' : 'treasury.noData')}</p>
                )
                    : accounts.map(b => account(b, false))}

            {guests.length > 0 && (
                <>
                    <LedgerHeading title={t('treasury.guestsLabel')}/>
                    {guests.map(b => account(b, true))}
                </>
            )}
        </div>
    )
}
