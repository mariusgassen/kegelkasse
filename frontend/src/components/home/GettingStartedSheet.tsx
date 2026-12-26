import {useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {CalendarDays, Check, Circle, Trophy, Users, Wallet, type LucideIcon} from 'lucide-react'
import {useT} from '@/i18n'
import {router} from '@/router'
import {useAppStore} from '@/store/app'
import {useGettingStarted} from '@/hooks/useGettingStarted'
import {usePasskeyRegister} from '@/hooks/usePasskeyRegister'
import {usePwaInstall} from '@/hooks/usePwaInstall'
import type {GettingStartedStepId} from '@/lib/gettingStarted'
import {subscribeThisDevice} from '@/lib/pushSubscribe'
import {toastError} from '@/utils/error'
import {InstallHowToSheet} from '@/components/InstallPrompt'
import {PasskeyReauthSheet} from '@/components/profile/PasskeyReauthSheet'
import {LedgerHeading, LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {Sheet} from '@/components/ui/Sheet'
import {SkeletonRows} from '@/components/ui/Skeleton.tsx'
import {showToast} from '@/components/ui/Toast'

/** The getting-started list: what to set up, each a tap away, and where to find what. */
export function GettingStartedSheet({onClose}: {onClose: () => void}) {
    const t = useT()
    const qc = useQueryClient()
    const steps = useGettingStarted()
    const eveningRunning = useAppStore(s => s.activeEveningId != null)
    const {isIos, canInstall, promptInstall} = usePwaInstall()
    const [howToOpen, setHowToOpen] = useState(false)
    const [busy, setBusy] = useState(false)
    const {adding, reauthOpen, reauthError, busyReauth, registerPasskey, submitReauth, closeReauth} = usePasskeyRegister()

    const go = (to: '/schedule' | '/treasury' | '/committee' | '/evening') => {
        onClose()
        router.navigate({to}).catch(() => {})
    }

    async function install() {
        if (isIos && !canInstall) setHowToOpen(true)
        else if (await promptInstall() === 'accepted') showToast(t('install.done'))
    }

    async function enablePush() {
        if (await subscribeThisDevice() !== 'granted') {
            showToast(t('push.notAllowed'))
            return
        }
        showToast(t('push.activated'))
        await qc.invalidateQueries({queryKey: ['push-status']})
    }

    async function run(id: GettingStartedStepId) {
        if (busy || adding) return
        setBusy(true)
        try {
            if (id === 'rsvp') go('/schedule')
            else if (id === 'photo') {
                onClose()
                await router.navigate({to: '/profile', search: {tab: 'account'}})
            } else if (id === 'install') await install()
            else if (id === 'push') await enablePush()
            else await registerPasskey()
        } catch (e) {
            toastError(e)
        } finally {
            setBusy(false)
        }
    }

    const icon = (Icon: LucideIcon) => <Icon size={20} strokeWidth={2} className="text-muted"/>

    return (
        <>
            <Sheet open onClose={() => { if (!howToOpen && !reauthOpen) onClose() }} title={t('gettingStarted.title')}>
                {!steps ? <SkeletonRows rows={4}/> : steps.map(step => step.done ? (
                    <LedgerRow key={step.id} lead={<Check size={20} strokeWidth={2.5} className="text-positive-fg"/>}
                               title={<span className="font-normal text-muted">{t(`gettingStarted.step.${step.id}`)}</span>}
                               value={<span className="text-sm font-normal text-muted">{t('gettingStarted.done')}</span>}/>
                ) : (
                    <LedgerRow key={step.id} lead={icon(Circle)} title={t(`gettingStarted.step.${step.id}`)}
                               onClick={() => void run(step.id)}/>
                ))}
                {steps?.every(s => s.done) && <p className="pt-3 text-sm text-muted">{t('gettingStarted.allDone')}</p>}

                <LedgerHeading title={t('gettingStarted.where')}/>
                {/* The evening's tab exists only while one is running */}
                <LedgerRow lead={icon(Trophy)} title={t('nav.evening')}
                           subtitle={<span className="whitespace-normal">{t('gettingStarted.where.evening')}</span>}
                           onClick={eveningRunning ? () => go('/evening') : undefined}/>
                <LedgerRow lead={icon(CalendarDays)} title={t('nav.schedule')} subtitle={t('gettingStarted.where.schedule')}
                           onClick={() => go('/schedule')}/>
                <LedgerRow lead={icon(Wallet)} title={t('nav.treasury')} subtitle={t('gettingStarted.where.treasury')}
                           onClick={() => go('/treasury')}/>
                <LedgerRow lead={icon(Users)} title={t('nav.verein')} subtitle={t('gettingStarted.where.verein')}
                           onClick={() => go('/committee')}/>
            </Sheet>
            <InstallHowToSheet open={howToOpen} onClose={() => setHowToOpen(false)}/>
            <PasskeyReauthSheet open={reauthOpen} onClose={closeReauth} onSubmit={submitReauth}
                                error={reauthError} busy={busyReauth}/>
        </>
    )
}
