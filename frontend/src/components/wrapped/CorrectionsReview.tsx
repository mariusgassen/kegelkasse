import {useState} from 'react'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {ChevronRight} from 'lucide-react'
import {api} from '@/api/client.ts'
import {useT} from '@/i18n'
import {euro as fe} from '@/lib/format.ts'
import {invalidatePastEvening} from '@/lib/pastEvening.ts'
import type {CorrectionKind, CorrectionReview, WrappedPrep} from '@/types.ts'
import {toastError} from '@/utils/error.ts'
import {Button} from '@/components/ui/Button.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton.tsx'
import {showToast} from '@/components/ui/Toast.tsx'

type Entry = CorrectionReview['entries'][number]
type Fee = CorrectionReview['fees'][number]
type Change = {entry: Entry; kind: CorrectionKind | null; eveningId?: number}

const KINDS: CorrectionKind[] = ['opening', 'paper', 'correction']
const day = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.')

/** Leads the treasurer to the sums booked by hand, as long as the year has any. */
export function CorrectionsReview({year, facts}: {year: number; facts: WrappedPrep['facts']}) {
    const t = useT()
    const [open, setOpen] = useState(false)
    const {data, isError} = useQuery({queryKey: ['corrections', year], queryFn: () => api.getCorrections(year)})
    const agree = new Set(Object.values(facts.sums)).size === 1
    const unsorted = facts.club.corrections.unsorted.count
    const status = [
        unsorted > 0 && t('corrections.open').replace('{n}', String(unsorted)),
        !!data?.fees.length && t('corrections.feesOpen').replace('{n}', String(data.fees.length)),
    ].filter(Boolean).join(' · ')

    return (
        <>
            {!agree && <p role="alert" className="text-sm text-danger-fg">{t('corrections.mismatch')}</p>}
            <button type="button" onClick={() => setOpen(true)}
                    className="kce-card p-4 w-full flex items-center gap-3 text-left active:opacity-70 transition-opacity">
                <span className="text-2xl" aria-hidden="true">📄</span>
                <span className="flex-1">
                    <span className="block text-sm font-bold text-ink">{t('corrections.title')}</span>
                    <span className="block text-sm text-muted">{status || t('corrections.done')}</span>
                </span>
                <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="text-accent-fg flex-shrink-0"/>
            </button>
            <Sheet open={open} onClose={() => setOpen(false)} title={`${t('corrections.title')} ${year}`}>
                {data ? <Review data={data}/>
                    : isError ? <p className="text-sm text-muted">{t('corrections.loadError')}</p>
                        : <SkeletonRows rows={5}/>}
            </Sheet>
        </>
    )
}

function Review({data}: {data: CorrectionReview}) {
    const t = useT()
    const qc = useQueryClient()
    const [confirming, setConfirming] = useState<Fee | null>(null)

    const sort = useMutation({
        mutationFn: ({entry, kind, eveningId}: Change) => api.sortCorrection(entry.id, {kind, evening_id: eveningId}),
        onSuccess: (_, {entry, eveningId}) => {
            if (eveningId) void qc.invalidateQueries({queryKey: ['evening', eveningId]})
            invalidatePastEvening(qc, entry.evening_id)
        },
        onError: toastError,
    })
    const apply = useMutation({
        mutationFn: (fee: Fee) => api.applyAbsenceFees(fee.evening_id),
        onSuccess: (_, fee) => {
            setConfirming(null)
            showToast(t('corrections.applied'))
            invalidatePastEvening(qc, fee.evening_id)
        },
        onError: toastError,
    })
    const start = useMutation({
        mutationFn: (month: string) => api.setAppStart(month),
        onSuccess: () => {
            void qc.invalidateQueries({queryKey: ['corrections']})
            void qc.invalidateQueries({queryKey: ['wrapped-prep']})
        },
        onError: toastError,
    })
    const total = Object.values(data.sums).reduce((sum, s) => sum + s.amount, 0)
    const count = Object.values(data.sums).reduce((sum, s) => sum + s.count, 0)
    const sumOf = (fee: Fee, key: 'before' | 'after') => fe(fee.people.reduce((sum, p) => sum + p[key], 0))

    return (
        <div className="flex flex-col gap-5">
            <Field label={t('corrections.appStart')} htmlFor="app-start" hint={t('corrections.appStartHint')}>
                <input id="app-start" type="month" className="kce-input" key={data.app_start} defaultValue={data.app_start ?? ''}
                       disabled={start.isPending}
                       onBlur={e => e.target.value && e.target.value !== data.app_start && start.mutate(e.target.value)}/>
            </Field>

            <dl className="flex flex-col gap-1 text-sm">
                {([...KINDS, 'unsorted'] as const).map(kind => (
                    <div key={kind} className="flex justify-between gap-3">
                        <dt className="text-muted">{t(`corrections.kind.${kind}`)} ({data.sums[kind].count}×)</dt>
                        <dd className="text-ink">{fe(data.sums[kind].amount)}</dd>
                    </div>
                ))}
                <div className="flex justify-between gap-3 border-t border-line pt-1 font-bold text-ink">
                    <dt>{t('corrections.total')} ({count}×)</dt>
                    <dd>{fe(total)}</dd>
                </div>
            </dl>

            {data.fees.length > 0 && (
                <section className="flex flex-col gap-3">
                    <h3 className="text-sm font-bold text-ink">{t('corrections.fees')}</h3>
                    <p className="text-sm text-muted">{t('corrections.feesHint')}</p>
                    {data.fees.map(fee => (
                        <div key={fee.evening_id} className="kce-card flex flex-col gap-2 p-3 text-sm">
                            <p className="flex justify-between gap-3 font-bold text-ink">
                                <span>{day(fee.date)}</span>
                                <span>{t('corrections.average')} {fe(fee.average_before)} → {fe(fee.average_after)}</span>
                            </p>
                            <ul className="text-muted">
                                {fee.people.map((p, i) => (
                                    <li key={i} className="flex justify-between gap-3">
                                        <span>{p.name}</span><span>{fe(p.before)} → {fe(p.after)}</span>
                                    </li>
                                ))}
                            </ul>
                            <Button type="button" variant="secondary" size="sm" disabled={data.season_closed}
                                    onClick={() => setConfirming(fee)}>{t('corrections.apply')}</Button>
                        </div>
                    ))}
                </section>
            )}

            <section className="flex flex-col gap-3">
                <h3 className="text-sm font-bold text-ink">{t('corrections.entries')}</h3>
                <p className="text-sm text-muted">{t(data.season_closed ? 'corrections.closed' : 'corrections.hint')}</p>
                <ul className="text-xs text-muted">
                    {KINDS.map(kind => (
                        <li key={kind}><b>{t(`corrections.kind.${kind}`)}:</b> {t(`corrections.kindHint.${kind}`)}</li>
                    ))}
                </ul>
                {data.entries.length === 0 && <p className="text-sm text-muted">{t('corrections.none')}</p>}
                <ul className="flex flex-col gap-3">
                    {data.entries.map(entry => (
                        <EntryRow key={entry.id} entry={entry} evenings={data.evenings}
                                  disabled={data.season_closed || sort.isPending} onSort={sort.mutate}/>
                    ))}
                </ul>
            </section>

            {data.cash.length > 0 && (
                <section className="flex flex-col gap-2 text-sm">
                    <h3 className="font-bold text-ink">{t('corrections.cash')}</h3>
                    <p className="text-muted">{t('corrections.cashHint')}</p>
                    <ul className="text-ink">
                        {data.cash.map((c, i) => (
                            <li key={i} className="flex justify-between gap-3">
                                <span className="min-w-0">{day(c.date)} · {c.label}{c.note && ` (${c.note})`}</span>
                                <span className="flex-shrink-0">{fe(c.amount)}</span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {confirming && (
                <ConfirmSheet open onClose={() => setConfirming(null)} withCancel busy={apply.isPending}
                              title={t('corrections.applyTitle').replace('{date}', day(confirming.date))}
                              message={t('corrections.applyText').replace('{n}', String(confirming.people.length))
                                  .replace('{before}', sumOf(confirming, 'before')).replace('{after}', sumOf(confirming, 'after'))}
                              confirmLabel={t('corrections.apply')} onConfirm={() => apply.mutate(confirming)}/>
            )}
        </div>
    )
}

function EntryRow({entry, evenings, disabled, onSort}: {
    entry: Entry
    evenings: CorrectionReview['evenings']
    disabled: boolean
    onSort: (change: Change) => void
}) {
    const t = useT()
    const choices = evenings.filter(e => entry.evening_ids.includes(e.id))
    const booked = `${entry.type_name} · ${t('corrections.booked').replace('{at}', day(entry.booked_at))}`
    return (
        <li className="kce-card flex flex-col gap-2 p-3" aria-label={`${entry.name} ${fe(entry.amount)}`}>
            <div>
                <p className="flex justify-between gap-3 text-sm font-bold text-ink">
                    <span>{entry.name}</span><span>{fe(entry.amount)}</span>
                </p>
                <p className="text-xs text-muted">{booked}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
                {KINDS.map(kind => (
                    <button key={kind} type="button" disabled={disabled} aria-pressed={entry.kind === kind}
                            className={`chip ${entry.kind === kind ? 'active' : ''}`}
                            onClick={() => onSort({entry, kind: entry.kind === kind ? null : kind})}>
                        {t(`corrections.kind.${kind}`)}
                    </button>
                ))}
            </div>
            <select className="kce-input" aria-label={t('corrections.evening')} value={entry.evening_id}
                    disabled={disabled || entry.kind === 'opening' || choices.length < 2}
                    onChange={e => onSort({entry, kind: entry.kind, eveningId: Number(e.target.value)})}>
                {choices.map(e => <option key={e.id} value={e.id}>{day(e.date)}{e.venue ? ` · ${e.venue}` : ''}</option>)}
            </select>
        </li>
    )
}
