import {useEffect, useRef, useState} from 'react'
import {useT} from '@/i18n'
import {isSuperadmin, useAppStore} from '@/store/app.ts'
import {useHashTab} from '@/hooks/usePage.ts'
import {useDeepLinkVersion, flashDeepLinkTarget} from '@/hooks/useDeepLink.ts'
import {getHashParams, clearHashParams} from '@/utils/hashParams.ts'
import {router} from '@/router'
import {WhatsNewSheet} from '@/components/WhatsNewSheet'
import {InstallHowToSheet} from '@/components/InstallPrompt'
import {GettingStartedSheet} from '@/components/home/GettingStartedSheet.tsx'
import {WrappedDeck} from '@/components/WrappedDeck'
import {AreaPicker} from '@/components/ui/AreaPicker.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {LedgerHeading} from '@/components/ui/LedgerRow.tsx'
import {AccountActions} from '@/components/profile/AccountActions.tsx'
import {AccountFields} from '@/components/profile/AccountFields.tsx'
import {ActiveSessions} from '@/components/profile/ActiveSessions.tsx'
import {AppearanceSettings} from '@/components/profile/AppearanceSettings.tsx'
import {AvatarEditor} from '@/components/profile/AvatarEditor.tsx'
import {HelpLinks, InstallRow, VersionLine} from '@/components/profile/HelpLinks.tsx'
import {NotificationSettings} from '@/components/profile/NotificationSettings.tsx'
import {PasskeySettings} from '@/components/profile/PasskeySettings.tsx'
import {SeasonSection} from '@/components/profile/SeasonSection.tsx'
import {useAccountForm} from '@/components/profile/useAccountForm.ts'
import {useNotificationSettings} from '@/components/profile/useNotificationSettings.ts'
import type {WrappedStats} from '@/types'

const AREAS = ['season', 'account', 'notifications', 'app'] as const
export type ProfileArea = (typeof AREAS)[number]

/** The signed-in member's own page: season, account, notifications, and help. */
export function ProfilePage() {
    const t = useT()
    // The operator's area is one more choice in the menu, not a link at the foot of every area
    const operator = isSuperadmin(useAppStore(s => s.user))
    const [area, setArea] = useHashTab<ProfileArea>('season', [...AREAS])
    const [whatsNewOpen, setWhatsNewOpen] = useState(false)
    const [gettingStartedOpen, setGettingStartedOpen] = useState(false)
    const [installHowToOpen, setInstallHowToOpen] = useState(false)
    const [wrapped, setWrapped] = useState<WrappedStats | null>(null)
    const hashVersion = useDeepLinkVersion()
    const stopFlash = useRef<(() => void) | null>(null)
    useEffect(() => () => stopFlash.current?.(), [])
    useEffect(() => {
        const params = getHashParams()
        const anchor = params.get('anchor')
        const sheet = params.get('sheet')
        if (!anchor && !sheet) return
        clearHashParams()
        if (sheet === 'getting-started') setGettingStartedOpen(true)
        if (anchor) {
            stopFlash.current?.()
            stopFlash.current = flashDeepLinkTarget(anchor)
        }
    }, [hashVersion, area])

    // Legacy links & bookmarks sometimes still ask for `?tab=settings`; replace directly so Back doesn't loop
    const rawTab = (router?.state?.location?.search as Record<string, unknown> | undefined)?.tab
    useEffect(() => {
        if (rawTab !== 'settings') return
        if (typeof router?.state?.location?.pathname === 'string') {
            router.navigate({to: '/profile', search: {tab: 'account'}, replace: true}).catch(() => {})
        } else {
            setArea('account')
        }
    }, [rawTab]) // eslint-disable-line react-hooks/exhaustive-deps
    // Held here, so that switching areas keeps what was typed
    const form = useAccountForm()
    const notifications = useNotificationSettings(area === 'notifications')

    return (
        <div className="page-scroll px-4 py-3 pb-24">
            <AvatarEditor/>
            <AreaPicker label={t('profile.title')} value={area}
                        onChange={id => id === 'operator' ? void router.navigate({to: '/operator'}) : setArea(id)}
                        items={[...AREAS, ...(operator ? ['operator' as const] : [])]
                            .map(id => ({id, label: t(`profile.area.${id}`)}))}/>

            {area === 'season' && <SeasonSection onWrapped={setWrapped}/>}

            {area === 'account' && (
                <>
                    <form className="flex flex-col gap-3 pt-2"
                          onSubmit={e => { e.preventDefault(); void form.save() }}>
                        <AccountFields form={form}/>
                        <Button type="submit" variant="primary" block disabled={form.saving}>
                            {form.saving ? t('action.saving') : t('action.save')}
                        </Button>
                    </form>
                    <LedgerHeading title={t('profile.tab.settings')}/>
                    <div id="profile-appearance"><AppearanceSettings/></div>
                    <div id="profile-passkeys"><PasskeySettings/></div>
                    <div id="profile-sessions"><ActiveSessions/></div>
                    <AccountActions/>
                </>
            )}

            {area === 'notifications' && <NotificationSettings state={notifications}/>}

            {area === 'app' && (
                <>
                    <InstallRow onShowHowTo={() => setInstallHowToOpen(true)}/>
                    <HelpLinks onWhatsNew={() => setWhatsNewOpen(true)} onGettingStarted={() => setGettingStartedOpen(true)}/>
                    <VersionLine/>
                </>
            )}

            <WhatsNewSheet open={whatsNewOpen} onClose={() => setWhatsNewOpen(false)}/>
            {gettingStartedOpen && <GettingStartedSheet onClose={() => setGettingStartedOpen(false)}/>}
            <InstallHowToSheet open={installHowToOpen} onClose={() => setInstallHowToOpen(false)}/>
            {wrapped && <WrappedDeck open onClose={() => setWrapped(null)} stats={wrapped}/>}
        </div>
    )
}
