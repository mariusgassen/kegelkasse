import {Check} from 'lucide-react'
import {useT} from '@/i18n'
import {useRsvp} from '@/hooks/useRsvp.ts'
import type {ScheduledEvening} from '@/types.ts'

/** The new design's two-way switch for answering a date. */
export function RsvpSegment({se, onChanged, withPrompt, clearable}: {
    se: ScheduledEvening
    onChanged: () => void
    /** Ask "are you in?" above the switch while there is no answer yet. */
    withPrompt?: boolean
    /** A second tap on the answer takes it back. Off on the start page: no undoing by accident. */
    clearable?: boolean
}) {
    const t = useT()
    const {busy, setStatus} = useRsvp(se, onChanged)
    const attending = se.my_rsvp === 'attending'
    const absent = se.my_rsvp === 'absent'
    return (
        <>
            {withPrompt && !attending && !absent && <p className="mt-2 text-sm font-bold">{t('home.rsvp.prompt')}</p>}
            <div className="kce-segment kce-segment-raised mt-2 flex" role="group" aria-label={t('home.rsvp.prompt')}>
                <button type="button" className="flex flex-1 items-center justify-center gap-1.5 font-bold"
                        disabled={busy} aria-pressed={attending}
                        onClick={() => { if (clearable || !attending) setStatus('attending') }}>
                    {attending && <Check size={16} strokeWidth={2.5} aria-hidden="true"/>}
                    {t('home.rsvp.yes')}
                </button>
                <button type="button" className="flex flex-1 items-center justify-center gap-1.5 font-bold"
                        disabled={busy} aria-pressed={absent}
                        onClick={() => { if (clearable || !absent) setStatus('absent') }}>
                    {absent && <Check size={16} strokeWidth={2.5} aria-hidden="true"/>}
                    {t(absent ? 'home.rsvp.noState' : 'home.rsvp.no')}
                </button>
            </div>
        </>
    )
}
