import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {Lock, LockOpen} from 'lucide-react'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {Button} from '@/components/ui/Button.tsx'
import {LedgerHeading, LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {showToast} from '@/components/ui/Toast.tsx'
import {toastError} from '@/utils/error.ts'

/** The past years, each one open or locked against changes. */
export function YearLocks({canLock}: {canLock: boolean}) {
    const t = useT()
    const qc = useQueryClient()
    const [year, setYear] = useState<number | null>(null)
    const [busy, setBusy] = useState(false)
    const {data: pastYears = [], isLoading: yearsLoading} = useQuery({
        queryKey: ['season-available-years'], queryFn: api.listSeasonAvailableYears,
    })
    const {data: snapshots = [], isLoading: locksLoading} = useQuery({
        queryKey: ['season-snapshots'], queryFn: api.listSeasonSnapshots,
    })
    const lockOf = (y: number) => snapshots.find(s => s.year === y)
    const years = [...new Set([...pastYears, ...snapshots.map(s => s.year)])].sort((a, b) => b - a)
    const selected = year != null ? lockOf(year) : undefined
    const text = (key: Parameters<typeof t>[0]) => t(key).replace('{year}', String(year))

    async function toggle() {
        if (year == null) return
        setBusy(true)
        try {
            if (selected) await api.deleteSeasonSnapshot(year)
            else await api.closeSeason(year)
            showToast(text(selected ? 'yearLock.unlocked' : 'yearLock.locked'))
            setYear(null)
            // Unlocking a year closed the old way removes its bookings, locking ends evenings still running
            await Promise.all(['season-snapshots', 'season-available-years', 'evenings', 'evening', 'member-balances',
                'guest-balances', 'all-payments', 'member-payments', 'my-balance', 'treasury-debt-timeline'].map(key =>
                qc.invalidateQueries({queryKey: [key]})))
        } catch (e) {
            toastError(e)
        } finally {
            setBusy(false)
        }
    }

    if (yearsLoading || locksLoading) return <SkeletonRows rows={2}/>
    if (years.length === 0) return null

    return (
        <section>
            <LedgerHeading title={t('yearLock.title')}/>
            {years.map(y => {
                const lock = lockOf(y)
                const Icon = lock ? Lock : LockOpen
                return (
                    <LedgerRow key={y} lead={<Icon size={20} strokeWidth={2} className="text-muted"/>} title={y}
                               subtitle={lock
                                   ? t('yearLock.since').replace('{date}', new Date(lock.closed_at).toLocaleDateString('de-DE'))
                                   : t('yearLock.open')}
                               onClick={canLock ? () => setYear(y) : undefined}/>
                )
            })}
            <Sheet open={year != null} onClose={() => setYear(null)}
                   title={text(selected ? 'yearLock.unlockTitle' : 'yearLock.lockTitle')}>
                <div className="flex flex-col gap-3">
                    <p className="text-sm text-muted">
                        {text(!selected ? 'yearLock.lockHint'
                            : selected.carry_over_count > 0 ? 'yearLock.unlockLegacyHint' : 'yearLock.unlockHint')}
                    </p>
                    <Button type="button" variant="primary" block disabled={busy} onClick={toggle}>
                        {t(selected ? 'yearLock.unlock' : 'yearLock.lock')}
                    </Button>
                </div>
            </Sheet>
        </section>
    )
}
