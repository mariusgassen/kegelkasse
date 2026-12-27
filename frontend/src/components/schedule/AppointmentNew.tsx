import {useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {ChevronRight, Play, X} from 'lucide-react'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {useAppStore} from '@/store/app.ts'
import {CardActionMenu, type SheetAction} from '@/components/ui/ActionSheet.tsx'
import {AddButton} from '@/components/ui/AddButton.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {InlineMarkdown} from '@/components/ui/Markdown.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {scheduledGuestLabels} from '@/lib/guestNames'
import {appendPendingScheduleGuest, removePendingScheduleGuest} from '@/lib/scheduleGuests.ts'
import {todayDateInput} from '@/lib/datetime.ts'
import {toastError} from '@/utils/error.ts'
import type {ScheduledEvening, ScheduledEveningGuest} from '@/types.ts'
import {AddGuestForm} from './AddGuestForm.tsx'
import {AttendanceCounts} from './AttendanceCounts.tsx'
import {RsvpSegment} from './RsvpSegment.tsx'
import {SeriesRule} from './SeriesFields.tsx'
import {ScheduleCelebrationNote} from '@/components/evening/CelebrationBanner.tsx'
import {useKingTips} from '@/hooks/useClub.ts'
import {KingPredictionSheet} from '@/components/evening/KingPredictionPanel.tsx'

/** Who comes along to a date: remove a guest or add one. */
function GuestSheet({se, title, labels, onClose}: {
    se: ScheduledEvening
    title: string
    labels: Map<number, string>
    onClose: () => void
}) {
    const t = useT()
    const qc = useQueryClient()
    // With nobody on the list there is nothing to read first
    const [adding, setAdding] = useState(se.guests.length === 0)

    async function remove(guest: ScheduledEveningGuest) {
        try {
            if (guest.id < 0) {
                await removePendingScheduleGuest(qc, se.id, guest)
                return
            }
            await api.removeScheduledGuest(se.id, guest.id)
            qc.invalidateQueries({queryKey: ['schedule']})
        } catch (e) {
            toastError(e)
        }
    }

    return (
        <Sheet open onClose={onClose} title={`${t('schedule.guests')} · ${title}`}>
            {se.guests.map(g => {
                const name = labels.get(g.id) ?? g.name
                return (
                    <div key={g.id} className="flex items-center gap-2 border-b border-line/70">
                        <span className="min-w-0 flex-1 truncate py-3 text-base text-ink">{name}</span>
                        <button type="button" className="kce-icon-button p-2 text-muted"
                                aria-label={`${t('action.delete')}: ${name}`} onClick={() => remove(g)}>
                            <X size={18} strokeWidth={2} aria-hidden="true"/>
                        </button>
                    </div>
                )
            })}
            {adding ? (
                <AddGuestForm se={se}
                              onAdded={(guest) => {
                                  setAdding(false)
                                  if (guest.id < 0) appendPendingScheduleGuest(qc, se.id, guest)
                                  else qc.invalidateQueries({queryKey: ['schedule']})
                              }}
                              onCancel={() => setAdding(false)}/>
            ) : (
                <AddButton className="mt-3 w-full" label={t('schedule.addGuest')} onClick={() => setAdding(true)}/>
            )}
        </Sheet>
    )
}

/** One upcoming date in the flat list: the facts, my answer, the guests. */
export function AppointmentNew({se, title, activeEveningId, actions, onRsvpUpdate, onStart, onNavigate}: {
    se: ScheduledEvening
    /** Date and time as shown. */
    title: string
    activeEveningId: number | null
    /** Entries of the ⋮ menu. */
    actions: SheetAction[]
    onRsvpUpdate: () => void
    onStart: () => void
    onNavigate?: () => void
}) {
    const t = useT()
    const regularMembers = useAppStore(s => s.regularMembers)
    const labels = scheduledGuestLabels(se.guests, regularMembers)
    const [guestsOpen, setGuestsOpen] = useState(false)
    const [tipOpen, setTipOpen] = useState(false)
    const isAlreadyStarted = se.evening_id !== null
    const kingTips = useKingTips()
    const tipCount = se.king_tip_count ?? 0
    const tipValue = se.my_king_prediction
        ? se.my_king_prediction.predicted_name
        : tipCount > 0
            ? (tipCount === 1 ? t('kingTip.tipCountOne') : t('kingTip.tipCount').replace('{n}', String(tipCount)))
            : t('kingTip.pickAction')
    // Read now, not when the app was opened: it may have stayed open past midnight
    const isDue = se.scheduled_at.slice(0, 10) <= todayDateInput()

    return (
        <article className="pt-3">
            <div className="flex items-start gap-1">
                <div className="min-w-0 flex-1">
                    <h3 className="text-base font-bold text-ink">{title}</h3>
                    {se.venue && <p className="truncate text-sm text-muted">{se.venue}</p>}
                    {se.series && <SeriesRule series={se.series}/>}
                    {se.note && <InlineMarkdown text={se.note} className="block truncate text-sm text-muted"/>}
                    <AttendanceCounts se={se}/>
                </div>
                <CardActionMenu title={title} actions={actions}/>
            </div>

            <RsvpSegment se={se} onChanged={onRsvpUpdate}/>
            <ScheduleCelebrationNote celebrations={se.celebrations}/>

            {/* Any club member may start: an evening must not wait for an admin. Before the day itself
                there is nothing to press */}
            {isAlreadyStarted ? (
                <Button variant="primary" block className="mt-2" onClick={() => onNavigate?.()}>
                    {t('home.openEvening')}
                </Button>
            ) : isDue && (activeEveningId !== null ? (
                <p className="mt-2 text-sm text-muted">{t('evening.alreadyActive')}</p>
            ) : (
                <Button variant="primary" block className="mt-2 flex items-center justify-center gap-1.5" onClick={onStart}>
                    <Play size={16} strokeWidth={2.5} aria-hidden="true"/>
                    <span>{t('schedule.start')}</span>
                </Button>
            ))}

            {/* Quieter than a ledger row: the date is what the block is about */}
            <button type="button" onClick={() => setGuestsOpen(true)}
                    className="flex !min-h-12 w-full items-center gap-2 border-b border-line/70 text-left text-sm">
                <span className="font-bold text-muted">{t('schedule.guests')}</span>
                <span className="min-w-0 flex-1 truncate text-right text-ink">
                    {se.guests.map(g => labels.get(g.id) ?? g.name).join(', ') || '–'}
                </span>
                <ChevronRight size={18} strokeWidth={2} aria-hidden="true" className="flex-shrink-0 text-muted"/>
            </button>

            {guestsOpen && <GuestSheet se={se} title={title} labels={labels} onClose={() => setGuestsOpen(false)}/>}
            {kingTips && (!se.king_prediction_locked || tipCount > 0) && (
                <button type="button" onClick={() => setTipOpen(true)}
                        className="flex !min-h-12 w-full items-center gap-2 border-b border-line/70 text-left text-sm">
                    <span className="font-bold text-muted">{t('kingTip.title')}</span>
                    <span className="min-w-0 flex-1 truncate text-right text-ink">{tipValue}</span>
                    <ChevronRight size={18} strokeWidth={2} aria-hidden="true" className="flex-shrink-0 text-muted"/>
                </button>
            )}
            {kingTips && <KingPredictionSheet
                open={tipOpen}
                onClose={() => setTipOpen(false)}
                eveningId={se.evening_id}
                scheduledEveningId={se.id}
                title={title}
            />}
        </article>
    )
}
