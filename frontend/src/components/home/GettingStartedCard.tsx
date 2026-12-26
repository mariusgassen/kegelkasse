import {useState} from 'react'
import {ChevronRight, ListChecks, X} from 'lucide-react'
import {useT} from '@/i18n'
import {useAppStore} from '@/store/app'
import {useGettingStarted} from '@/hooks/useGettingStarted'
import {dismissGettingStarted, isGettingStartedDismissed, isNewcomer} from '@/lib/gettingStarted'
import {GettingStartedSheet} from './GettingStartedSheet.tsx'
import {PasskeyNudgeCard} from './PasskeyNudgeCard.tsx'

/**
 * Start-page entry to the getting-started list for new members, until everything is set up or it is
 * dismissed. The passkey is one of its steps, so the separate passkey hint waits until it is gone.
 */
export function GettingStartedCard() {
    const t = useT()
    const user = useAppStore(s => s.user)
    const [dismissedFor, setDismissedFor] = useState<number | null>(null)
    const [open, setOpen] = useState(false)
    const wanted = user != null && isNewcomer(user) && dismissedFor !== user.id && !isGettingStartedDismissed(user.id)
    const steps = useGettingStarted(wanted)

    if (!wanted) return <PasskeyNudgeCard/>
    // The sheet stays open when its last step is ticked off
    const next = steps?.find(s => !s.done)
    if (!steps || (!next && !open)) return null

    return (
        <>
            <div data-testid="getting-started-card" className="flex items-center gap-1 border-b border-line/70">
                <button type="button" onClick={() => setOpen(true)}
                        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2 text-left">
                    <span className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-xl bg-accent-tint">
                        <ListChecks size={20} strokeWidth={2} className="text-accent-fg" aria-hidden="true"/>
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-base font-bold">{t('gettingStarted.title')}</span>
                        <span className="block truncate text-sm text-muted">
                            {t('gettingStarted.progress')
                                .replace('{done}', String(steps.filter(s => s.done).length))
                                .replace('{total}', String(steps.length))}
                            {next && ` · ${t(`gettingStarted.step.${next.id}`)}`}
                        </span>
                    </span>
                    <ChevronRight size={18} strokeWidth={2} className="flex-shrink-0 text-muted" aria-hidden="true"/>
                </button>
                <button type="button" aria-label={t('gettingStarted.dismiss')}
                        onClick={() => { dismissGettingStarted(user.id); setDismissedFor(user.id) }}
                        className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-full text-muted">
                    <X size={16} strokeWidth={2.2} aria-hidden="true"/>
                </button>
            </div>
            {open && <GettingStartedSheet onClose={() => setOpen(false)}/>}
        </>
    )
}
