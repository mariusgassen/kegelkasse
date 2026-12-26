import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {Repeat} from 'lucide-react'
import {useI18n, useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {ActionItem} from '@/components/ui/ActionSheet.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {LedgerHeading, LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {showToast} from '@/components/ui/Toast.tsx'
import {formatShortDate} from '@/lib/datetime.ts'
import {toastError} from '@/utils/error.ts'
import type {AdoptableEvening, EveningSeries} from '@/types.ts'
import {useRepeatLabel} from './SeriesFields.tsx'
import {SeriesEditSheet} from './SeriesSheets.tsx'

/** Lets the user pick single dates for the series; those that follow its rhythm are preselected. */
export function SeriesAdoptSheet({seriesId, evenings, onClose}: {
    seriesId: number
    evenings: AdoptableEvening[]
    onClose: () => void
}) {
    const t = useT()
    const qc = useQueryClient()
    const locale = useI18n(s => s.locale)
    const [busy, setBusy] = useState(false)
    const [chosen, setChosen] = useState(() => evenings.filter(e => e.on_rule).map(e => e.id))

    async function adopt() {
        setBusy(true)
        try {
            await api.adoptIntoSeries(seriesId, chosen)
            await Promise.all([
                qc.invalidateQueries({queryKey: ['schedule']}), qc.invalidateQueries({queryKey: ['evening-series']}),
            ])
            showToast(t('schedule.series.adopted'))
            onClose()
        } catch (e) {
            toastError(e)
        } finally {
            setBusy(false)
        }
    }

    return (
        <Sheet open onClose={onClose} title={t('schedule.series.adoptAsk')}>
            <div className="flex flex-col gap-3">
                <p className="text-sm text-muted">{t('schedule.series.adoptText')}</p>
                <div className="flex flex-col">
                    {evenings.map(e => (
                        <label key={e.id} className="flex min-h-11 items-center gap-3 text-sm">
                            <input type="checkbox" checked={chosen.includes(e.id)} disabled={busy}
                                   onChange={ev => setChosen(ev.target.checked
                                       ? [...chosen, e.id] : chosen.filter(id => id !== e.id))}/>
                            <span>
                                {new Date(e.scheduled_at).toLocaleDateString(locale, {
                                    weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric',
                                })} · {e.scheduled_at.slice(11)}
                                {!e.on_rule && (
                                    <span className="block text-xs text-muted">{t('schedule.series.offRule')}</span>
                                )}
                            </span>
                        </label>
                    ))}
                </div>
                <Button type="button" variant="primary" block disabled={busy || chosen.length === 0} onClick={adopt}>
                    {t('schedule.series.adopt')}
                </Button>
                <Button type="button" variant="secondary" block disabled={busy} onClick={onClose}>
                    {t('schedule.series.adoptSkip')}
                </Button>
            </div>
        </Sheet>
    )
}

/** The running series below the upcoming dates: how long each goes on, and edit or end it. */
export function SeriesList({onEnd}: {
    /** Ends the series; reports its own errors. */
    onEnd: (seriesId: number) => Promise<void>
}) {
    const t = useT()
    const qc = useQueryClient()
    const locale = useI18n(s => s.locale)
    const label = useRepeatLabel()
    const {data: list = []} = useQuery({queryKey: ['evening-series'], queryFn: api.listEveningSeries, staleTime: 30000})
    const [open, setOpen] = useState<{ step: 'menu' | 'edit' | 'end' | 'adopt'; series: EveningSeries } | null>(null)
    const [ending, setEnding] = useState(false)

    if (list.length === 0) return null
    const close = () => setOpen(null)
    const series = open?.series

    async function end(id: number) {
        setEnding(true)
        await onEnd(id)
        setEnding(false)
        close()
    }

    return (
        <>
            <LedgerHeading title={t('schedule.series.listTitle')}/>
            {list.map(s => (
                <LedgerRow key={s.id} lead={<Repeat size={20} strokeWidth={2}/>} title={label(s.start_date, s.repeat)}
                           subtitle={s.until
                               ? t('schedule.series.endsOn').replace('{date}', formatShortDate(s.until, locale))
                               : t('schedule.series.endless')}
                           onClick={() => setOpen({step: 'menu', series: s})}/>
            ))}

            {series && open.step === 'menu' && (
                <Sheet open onClose={close} title={label(series.start_date, series.repeat)}>
                    <ActionItem icon="✏️" label={t('schedule.series.edit')}
                                onClick={() => setOpen({step: 'edit', series})}/>
                    {series.adoptable.length > 0 && (
                        <ActionItem icon="+" label={`${t('schedule.series.adoptAsk')} (${series.adoptable.length})`}
                                    onClick={() => setOpen({step: 'adopt', series})}/>
                    )}
                    <ActionItem icon="🗑️" label={t('schedule.series.end')} danger
                                onClick={() => setOpen({step: 'end', series})}/>
                </Sheet>
            )}
            {series && open.step === 'edit' && (
                <SeriesEditSheet series={series} onClose={close} onSaved={() => {
                    qc.invalidateQueries({queryKey: ['schedule']})
                    qc.invalidateQueries({queryKey: ['evening-series']})
                }}/>
            )}
            {series && open.step === 'adopt' && (
                <SeriesAdoptSheet seriesId={series.id} evenings={series.adoptable} onClose={close}/>
            )}
            {series && open.step === 'end' && (
                <ConfirmSheet open onClose={close} title={t('schedule.series.end')} withCancel busy={ending}
                              message={`${t('schedule.series.deleteAllHint')} ${t('schedule.series.pastSafe')}`}
                              confirmLabel={t('schedule.series.end')} onConfirm={() => end(series.id)}/>
            )}
        </>
    )
}
