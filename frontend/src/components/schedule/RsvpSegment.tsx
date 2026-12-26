import {Check} from 'lucide-react'
import {useT} from '@/i18n'
import {useRsvp} from '@/hooks/useRsvp.ts'
import type {RsvpStatus, ScheduledEvening} from '@/types.ts'

/** The two-way switch itself, for anything a member can answer. */
export function RsvpSwitch({value, busy, onChange, withPrompt}: {
    value: RsvpStatus | null
    busy: boolean
    onChange: (status: RsvpStatus) => void
    /** Ask "are you in?" above the switch while there is no answer yet. */
    withPrompt?: boolean
}) {
    const t = useT()
    const attending = value === 'attending'
    const absent = value === 'absent'
    return (
        <>
            {withPrompt && !attending && !absent && <p className="mt-2 text-sm font-bold">{t('home.rsvp.prompt')}</p>}
            <div className="kce-segment kce-segment-raised mt-2 flex" role="group" aria-label={t('home.rsvp.prompt')}>
                {/* Neither side pressed: no explicit answer yet. There is nothing to take back, so
                    tapping the current answer does nothing */}
                <button type="button" className="flex flex-1 items-center justify-center gap-1.5 font-bold"
                        disabled={busy} aria-pressed={attending}
                        onClick={() => { if (!attending) onChange('attending') }}>
                    {attending && <Check size={16} strokeWidth={2.5} aria-hidden="true"/>}
                    {t('home.rsvp.yes')}
                </button>
                <button type="button" className="flex flex-1 items-center justify-center gap-1.5 font-bold"
                        disabled={busy} aria-pressed={absent}
                        onClick={() => { if (!absent) onChange('absent') }}>
                    {absent && <Check size={16} strokeWidth={2.5} aria-hidden="true"/>}
                    {t(absent ? 'home.rsvp.noState' : 'home.rsvp.no')}
                </button>
            </div>
        </>
    )
}

/** Answering a date, where no answer counts as coming. */
export function RsvpSegment({se, onChanged, withPrompt}: {
    se: ScheduledEvening
    onChanged: () => void
    withPrompt?: boolean
}) {
    const {busy, setStatus} = useRsvp(se, onChanged)
    return <RsvpSwitch value={se.my_rsvp} busy={busy} onChange={setStatus} withPrompt={withPrompt}/>
}
