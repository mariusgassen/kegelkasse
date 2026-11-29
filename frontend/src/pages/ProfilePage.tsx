import {useState} from 'react'
import {useT} from '@/i18n'
import {useHashTab} from '@/hooks/usePage.ts'
import {WhatsNewSheet} from '@/components/WhatsNewSheet'
import {InstallHowToSheet} from '@/components/InstallPrompt'
import {WrappedDeck} from '@/components/WrappedDeck'
import {AreaPicker} from '@/components/ui/AreaPicker.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {LedgerHeading} from '@/components/ui/LedgerRow.tsx'
import {AccountActions} from '@/components/profile/AccountActions.tsx'
import {AccountFields} from '@/components/profile/AccountFields.tsx'
import {AppearanceSettings} from '@/components/profile/AppearanceSettings.tsx'
import {AvatarEditor} from '@/components/profile/AvatarEditor.tsx'
import {HelpLinks, InstallRow, OperatorLink, VersionLine} from '@/components/profile/HelpLinks.tsx'
import {NotificationSettings} from '@/components/profile/NotificationSettings.tsx'
import {SeasonSection} from '@/components/profile/SeasonSection.tsx'
import {useAccountForm} from '@/components/profile/useAccountForm.ts'
import {useNotificationSettings} from '@/components/profile/useNotificationSettings.ts'
import type {WrappedStats} from '@/types'

const AREAS = ['season', 'account', 'notifications', 'app'] as const
export type ProfileArea = (typeof AREAS)[number]

/** The signed-in member's own page: season, account, notifications, and help. */
export function ProfilePage() {
    const t = useT()
    const [area, setArea] = useHashTab<ProfileArea>('season', [...AREAS])
    const [whatsNewOpen, setWhatsNewOpen] = useState(false)
    const [installHowToOpen, setInstallHowToOpen] = useState(false)
    const [wrapped, setWrapped] = useState<WrappedStats | null>(null)
    // Held here, so that switching areas keeps what was typed
    const form = useAccountForm()
    const notifications = useNotificationSettings(area === 'notifications')

    return (
        <div className="page-scroll px-4 py-3 pb-24">
            <AvatarEditor/>
            <AreaPicker label={t('profile.title')} value={area} onChange={setArea}
                        items={AREAS.map(id => ({id, label: t(`profile.area.${id}`)}))}/>

            {area === 'season' && <SeasonSection onWrapped={setWrapped}/>}

            {area === 'account' && (
                <>
                    <div className="flex flex-col gap-3 pt-2">
                        <AccountFields form={form}/>
                        <Button variant="primary" block disabled={form.saving} onClick={form.save}>
                            {form.saving ? t('action.saving') : t('action.save')}
                        </Button>
                    </div>
                    <LedgerHeading title={t('profile.tab.settings')}/>
                    <AppearanceSettings/>
                    <AccountActions/>
                </>
            )}

            {area === 'notifications' && <NotificationSettings state={notifications}/>}

            {area === 'app' && (
                <>
                    <InstallRow onShowHowTo={() => setInstallHowToOpen(true)}/>
                    <HelpLinks onWhatsNew={() => setWhatsNewOpen(true)}/>
                    <VersionLine/>
                </>
            )}

            {/* Running the installation, apart from the member's own settings */}
            <div className="mt-6">
                <OperatorLink/>
            </div>

            <WhatsNewSheet open={whatsNewOpen} onClose={() => setWhatsNewOpen(false)}/>
            <InstallHowToSheet open={installHowToOpen} onClose={() => setInstallHowToOpen(false)}/>
            {wrapped && <WrappedDeck open onClose={() => setWrapped(null)} stats={wrapped}/>}
        </div>
    )
}
