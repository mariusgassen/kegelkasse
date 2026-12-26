import {useQuery} from '@tanstack/react-query'
import {api} from '@/api/client'
import {usePwaInstall} from '@/hooks/usePwaInstall'
import {nextAppointment} from '@/lib/dashboard'
import {gettingStartedSteps, type GettingStartedStep} from '@/lib/gettingStarted'
import {usePasskeysQuery} from '@/lib/passkeyOnboarding'
import {pushSupported} from '@/lib/pushSubscribe'
import {isPasskeySupported} from '@/lib/webauthn'
import {useAppStore} from '@/store/app'

/**
 * The getting-started steps that apply to this member on this device, ticked off by what is really
 * set up. `null` while that is still being found out.
 */
export function useGettingStarted(enabled = true): GettingStartedStep[] | null {
    const user = useAppStore(s => s.user)
    const {canInstall, isIos, isStandalone} = usePwaInstall()
    const push = useQuery({queryKey: ['push-status'], queryFn: api.getPushStatus, enabled: enabled && pushSupported()})
    const passkeys = usePasskeysQuery(enabled)
    const schedule = useQuery({
        queryKey: ['schedule'], queryFn: api.listScheduledEvenings, staleTime: 30000,
        enabled: enabled && user?.regular_member_id != null,
    })
    if (!enabled || push.isLoading || passkeys.isLoading || schedule.isLoading) return null

    const today = new Date()
    const todayKey = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
        .map(n => String(n).padStart(2, '0')).join('-')
    const appointment = nextAppointment(schedule.data ?? [], todayKey)
    return gettingStartedSteps({
        rsvp: appointment ? appointment.my_rsvp != null : null,
        install: isStandalone ? true : canInstall || isIos ? false : null,
        push: push.data?.configured ? push.data.subscribed : null,
        passkey: isPasskeySupported() && passkeys.data ? passkeys.data.length > 0 : null,
        photo: user ? !!user.avatar : null,
    })
}
