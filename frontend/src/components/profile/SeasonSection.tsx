import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {api} from '@/api/client'
import {useAppStore} from '@/store/app'
import {useBowlingStore} from '@/store/bowling'
import {useT} from '@/i18n'
import {showToast} from '@/components/ui/Toast'
import {toastError} from '@/utils/error'
import {throwTrackingEnabled} from '@/lib/clubSettings'
import {AchievementShelf} from '@/components/AchievementShelf'
import {MeBadge} from '@/components/ui/MemberBadges'
import {StatTile} from '@/components/ui/StatTile'
import {Button} from '@/components/ui/Button.tsx'
import {Caption} from '@/components/ui/Caption.tsx'
import {LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {SkeletonCard} from '@/components/ui/Skeleton.tsx'
import {GiroCodeButton} from '@/components/treasury/GiroCodeButton.tsx'
import {clubBankAccount} from '@/lib/girocode.ts'
import type {EveningThrowSummary, WrappedStats} from '@/types'
import {euro as fe} from '@/lib/format.ts'
import {ChevronRight} from 'lucide-react'

function ThrowTrendMini({evenings}: { evenings: EveningThrowSummary[] }) {
    const avgs = evenings.map(e => e.avg_pins)
    const minV = Math.min(...avgs)
    const maxV = Math.max(...avgs)
    const range = Math.max(maxV - minV, 1)
    const W = 300, H = 40, PAD = 4
    const iw = W - PAD * 2
    const ih = H - PAD * 2
    const n = avgs.length
    const pts = avgs.map((v, i) => {
        const x = PAD + (n === 1 ? iw / 2 : (i / (n - 1)) * iw)
        const y = PAD + ih - ((v - minV) / range) * ih
        return `${x},${y}`
    })
    return (
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{display: 'block', overflow: 'visible'}}>
            <polyline points={pts.join(' ')} fill="none" stroke="var(--accent-fg)" strokeWidth="2"
                      strokeLinejoin="round" strokeLinecap="round"/>
            {avgs.map((v, i) => {
                const [x, y] = pts[i].split(',').map(Number)
                return <circle key={i} cx={x} cy={y} r="3" fill="var(--accent-fg)">
                    <title>{v}</title>
                </circle>
            })}
        </svg>
    )
}

interface SeasonSectionProps {
    /** Opens the year review; the shell shows it above itself. */
    onWrapped: (stats: WrappedStats) => void
}

/** The member's own season: account, statistics, throws, badges. */
export function SeasonSection({onWrapped}: SeasonSectionProps) {
    const t = useT()
    const {user, regularMembers} = useAppStore()
    const bowlingDiscovered = useBowlingStore(s => s.discovered)
    const qc = useQueryClient()
    const year = new Date().getFullYear()
    const linked = !!user?.regular_member_id

    const {data: myStats} = useQuery({
        queryKey: ['my-stats', year],
        queryFn: () => api.getMyStats(year),
        enabled: linked,
        staleTime: 1000 * 60 * 5,
    })
    const {data: myThrowStats} = useQuery({
        queryKey: ['my-throw-stats', year],
        queryFn: () => api.getMyThrowStats(year),
        enabled: linked,
        staleTime: 1000 * 60 * 5,
    })
    const {data: myAchievements} = useQuery({
        queryKey: ['my-achievements'],
        queryFn: () => api.getMyAchievements(),
        enabled: linked,
        staleTime: 1000 * 60 * 5,
    })
    // Newest first: until the member's first evening of a new year that is still the past year
    const {data: wrappedYears = []} = useQuery({
        queryKey: ['my-wrapped-years'],
        queryFn: api.getMyWrappedYears,
        enabled: linked,
        staleTime: 1000 * 60 * 5,
    })
    const {data: myBalance, isLoading: balanceLoading} = useQuery({
        queryKey: ['my-balance'],
        queryFn: api.getMyBalance,
        enabled: linked,
        staleTime: 1000 * 30,
    })
    // Club-wide bowling leaderboard — only shown once the player has found the Easter egg.
    const {data: bowlingBoard = []} = useQuery({
        queryKey: ['bowling-leaderboard'],
        queryFn: api.getBowlingLeaderboard,
        enabled: bowlingDiscovered,
        staleTime: 1000 * 30,
    })
    const {data: myRequests = [], refetch: refetchRequests} = useQuery({
        queryKey: ['my-payment-requests'],
        queryFn: api.getMyPaymentRequests,
        enabled: linked,
        staleTime: 1000 * 30,
    })
    const {data: club} = useQuery({
        queryKey: ['club'],
        queryFn: api.getClub,
        staleTime: 1000 * 60,
    })

    const [wrappedYearsOpen, setWrappedYearsOpen] = useState(false)
    const [wrappedLoading, setWrappedLoading] = useState(false)
    const [reportingPayment, setReportingPayment] = useState(false)
    const [paymentAmount, setPaymentAmount] = useState('')

    const paypalHandle = club?.settings?.paypal_me
    const bankAccount = clubBankAccount(club?.settings)
    const me = regularMembers.find(m => m.id === user?.regular_member_id)
    const debtAmount = myBalance?.balance != null && myBalance.balance < 0 ? Math.abs(myBalance.balance) : 0
    const hasDebt = debtAmount > 0
    const hasPendingRequest = myRequests.some(r => r.status === 'pending')

    async function openWrapped(wrappedYear: number) {
        setWrappedLoading(true)
        try {
            const stats = await qc.fetchQuery({
                queryKey: ['my-wrapped', wrappedYear],
                queryFn: () => api.getMyWrapped(wrappedYear),
                staleTime: 1000 * 60 * 5,
            })
            setWrappedYearsOpen(false)
            onWrapped(stats)
        } catch (e) {
            toastError(e)
        } finally {
            setWrappedLoading(false)
        }
    }

    async function reportPayment() {
        const amt = paymentAmount.trim()
            ? parseFloat(paymentAmount.replace(',', '.'))
            : debtAmount
        if (!amt || amt <= 0) return
        try {
            await api.createPaymentRequest({amount: amt})
            await refetchRequests()
            qc.invalidateQueries({queryKey: ['payment-requests']})
            qc.invalidateQueries({queryKey: ['my-balance']})
            setReportingPayment(false)
            setPaymentAmount('')
            showToast(`${t('profile.reportPayment')} ✓`)
        } catch (e) {
            toastError(e)
        }
    }

    return (
        <div className="flex flex-col gap-3">
            {!linked && <p className="py-4 text-sm text-muted">{t('profile.noMember')}</p>}
            {balanceLoading && <SkeletonCard lines={3}/>}

            {/* Balance & payment link */}
            {myBalance?.balance != null && (
                <div className="kce-card p-4">
                    <Caption className="mb-3">
                        <span>{t('profile.myBalance')}</span>
                    </Caption>
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-xs text-muted">{t('profile.balance')}</span>
                        <span className={`font-display font-bold text-xl ${myBalance.balance < -0.01 ? 'text-danger-fg' : myBalance.balance > 0.01 ? 'text-positive-fg' : 'text-muted'}`}>
                            {fe(myBalance.balance)}
                        </span>
                    </div>
                    {hasDebt && (paypalHandle || bankAccount) && !hasPendingRequest && (
                        <div className="flex flex-col gap-2">
                            {!reportingPayment ? (
                                <>
                                    {paypalHandle && (
                                        <a
                                            href={`https://paypal.me/${paypalHandle}/${debtAmount.toFixed(2)}EUR`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="btn-primary text-center text-sm py-2"
                                        >
                                            {t('profile.payNow')}
                                        </a>
                                    )}
                                    {bankAccount && user?.regular_member_id != null && (
                                        <GiroCodeButton account={bankAccount} amount={debtAmount}
                                                        memberId={user.regular_member_id}
                                                        memberName={me?.nickname || me?.name || user.name}
                                                        variant={paypalHandle ? 'secondary' : 'primary'}/>
                                    )}
                                </>
                            ) : (
                                <div className="flex flex-col gap-2">
                                    <div className="flex items-center gap-2">
                                        <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">€</span>
                                        <input
                                            className="kce-input flex-1"
                                            type="text" inputMode="decimal"
                                            value={paymentAmount}
                                            placeholder={debtAmount.toFixed(2)}
                                            onChange={e => setPaymentAmount(e.target.value)}
                                        />
                                    </div>
                                    <div className="flex gap-2">
                                        <Button variant="secondary" size="sm" className="flex-1"
                                                onClick={() => { setReportingPayment(false); setPaymentAmount('') }}>
                                            {t('action.cancel')}
                                        </Button>
                                        <Button variant="primary" size="sm" className="flex-1" onClick={reportPayment}>
                                            <span>{t('profile.reportPayment')}</span> <span aria-hidden="true">✓</span>
                                        </Button>
                                    </div>
                                </div>
                            )}
                            {!reportingPayment && (
                                <Button variant="secondary" block className="text-sm" onClick={() => setReportingPayment(true)}>
                                    <span>{t('profile.reportPayment')}</span> <span aria-hidden="true">✓</span>
                                </Button>
                            )}
                        </div>
                    )}
                    {/* Said once, in the list of requests below */}
                    {myRequests.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-surface-2">
                            <Caption className="mb-2">
                                {t('profile.paymentRequests')}
                            </Caption>
                            {myRequests.map(r => (
                                <div key={r.id} className="flex items-center justify-between py-1 text-xs">
                                    <span className="text-muted">
                                        {r.created_at ? new Date(r.created_at).toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit'}) : ''}
                                    </span>
                                    <span className="font-bold">{fe(r.amount)}</span>
                                    <span className={`font-bold ${r.status === 'confirmed' ? 'text-positive-fg' : r.status === 'rejected' ? 'text-danger-fg' : 'text-accent-fg'}`}>
                                        {t(`paymentRequest.${r.status}` as Parameters<typeof t>[0])}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Personal year stats */}
            {myStats && (
                <div className="kce-card p-4">
                    <Caption className="mb-3">
                        {t('profile.myStats')} {year}
                    </Caption>
                    <div className="grid grid-cols-2 gap-2">
                        <StatTile bare tone="negative" value={fe(myStats.penalty_total)} label={t('profile.penalties')}/>
                        <StatTile bare tone="default" label={t('profile.evenings')}
                                  value={`${myStats.evenings_attended}/${myStats.total_evenings}`}/>
                        <StatTile bare value={myStats.game_wins} label={t('profile.wins')}/>
                        <StatTile bare tone="default" value={`🍺 ${myStats.beer_rounds}`} label={t('profile.beerRounds')}/>
                    </div>
                </div>
            )}

            {/* Throw performance card */}
            {throwTrackingEnabled(club?.settings) && myThrowStats && myThrowStats.throw_count > 0 && (
                <div className="kce-card p-4">
                    <Caption className="mb-3">
                        {t('profile.throwStats')} {year}
                    </Caption>
                    <div className="grid grid-cols-3 gap-2 mb-3">
                        <StatTile bare tone="default" value={myThrowStats.avg_pins ?? '—'} label={t('stats.avgPins')}/>
                        <StatTile bare tone="positive" value={myThrowStats.best_avg ?? '—'} label={t('profile.bestAvg')}/>
                        <StatTile bare tone="negative" value={myThrowStats.worst_avg ?? '—'} label={t('profile.worstAvg')}/>
                    </div>
                    {myThrowStats.evenings.length > 1 && (
                        <ThrowTrendMini evenings={myThrowStats.evenings}/>
                    )}
                    <div className="text-xs text-muted text-center mt-1">
                        {myThrowStats.throw_count} {t('stats.throwCount')} · {myThrowStats.total_pins} {t('stats.totalPins')}
                    </div>
                </div>
            )}

            {/* Kegel-Wrapped launcher */}
            {wrappedYears.length > 0 && (
                <button
                    type="button"
                    disabled={wrappedLoading}
                    onClick={() => void openWrapped(wrappedYears[0])}
                    className="kce-card p-4 w-full flex items-center gap-3 text-left active:opacity-70 transition-opacity"
                    style={{background: 'linear-gradient(135deg, var(--surface-2), var(--surface))'}}
                >
                    <span className="text-3xl" aria-hidden="true">🎁</span>
                    <span className="flex-1">
                        <span className="block text-sm font-bold text-ink">{t('wrapped.title')} {wrappedYears[0]}</span>
                        <span className="block text-sm text-muted">{t('wrapped.launchHint')}</span>
                    </span>
                    <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="text-accent-fg flex-shrink-0"/>
                </button>
            )}

            {wrappedYears.length > 1 && (
                <button type="button" onClick={() => setWrappedYearsOpen(true)}
                        className="kce-hit self-start flex items-center gap-0.5 text-sm font-bold text-accent-fg">
                    {t('wrapped.earlier')} <ChevronRight size={14} strokeWidth={2.5} aria-hidden="true"/>
                </button>
            )}
            <Sheet open={wrappedYearsOpen} onClose={() => setWrappedYearsOpen(false)} title={t('wrapped.earlier')}>
                {wrappedYears.slice(1).map(y => (
                    <LedgerRow key={y} title={y} onClick={() => { if (!wrappedLoading) void openWrapped(y) }}/>
                ))}
            </Sheet>

            {/* Achievements shelf */}
            {myAchievements && myAchievements.achievements.length > 0 && (
                <AchievementShelf achievements={myAchievements.achievements}/>
            )}

            {/* Hidden bowling game leaderboard — revealed only after the Easter egg is found */}
            {bowlingDiscovered && (
                <div className="kce-card p-4" data-testid="bowling-leaderboard">
                    <div className="text-sm font-bold text-ink flex items-center gap-2">
                        {t('bowling.leaderboard')}
                    </div>
                    {bowlingBoard.length === 0 ? (
                        <div className="text-sm text-muted">{t('bowling.leaderboard.empty')}</div>
                    ) : (
                        <div className="flex flex-col gap-1 mt-2">
                            {bowlingBoard.map(e => (
                                <div key={`${e.rank}-${e.player_name}`}
                                     className="flex items-center gap-2 text-xs">
                                    <span className="w-5 text-right font-bold text-muted">{e.rank}.</span>
                                    <span className={`flex-1 min-w-0 flex items-center gap-1.5 ${e.is_me ? 'text-accent-fg font-bold' : 'text-ink'}`}>
                                        <span className="truncate">{e.player_name}</span>
                                        {e.is_me && <MeBadge/>}
                                    </span>
                                    <span className="font-bold tabular-nums text-ink">{e.score}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
