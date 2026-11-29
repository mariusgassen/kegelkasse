import {useEffect, useId, useState} from 'react'
import {useT} from '@/i18n'
import {WhatsNewSheet} from '@/components/WhatsNewSheet'
import {InstallHowToSheet} from '@/components/InstallPrompt'
import {WrappedDeck} from '@/components/WrappedDeck'
import {Sheet} from '@/components/ui/Sheet'
import {Tabs} from '@/components/ui/Tabs'
import {Button} from '@/components/ui/Button.tsx'
import {AccountActions} from '@/components/profile/AccountActions.tsx'
import {AccountFields} from '@/components/profile/AccountFields.tsx'
import {AppearanceSettings} from '@/components/profile/AppearanceSettings.tsx'
import {AvatarEditor} from '@/components/profile/AvatarEditor.tsx'
import {HelpLinks, InstallRow, OperatorLink, VersionLine} from '@/components/profile/HelpLinks.tsx'
import {NotificationSettings} from '@/components/profile/NotificationSettings.tsx'
import {SeasonSection} from '@/components/profile/SeasonSection.tsx'
import {useAccountForm} from '@/components/profile/useAccountForm.ts'
import {useNotificationSettings} from '@/components/profile/useNotificationSettings.ts'
import type {OpenProfileDetail} from '@/lib/aiLinks'
import type {WrappedStats} from '@/types'

interface Props {
    open: boolean
    onClose: () => void
    /** Tab to show when opened from a link (AI search); otherwise starts on the season tab. */
    initialTab?: OpenProfileDetail['tab']
}

/** The classic look's profile; the new look shows the same sections on a page of their own. */
export function ProfileSheet({open, onClose, initialTab}: Props) {
    if (!open) return null
    return <ProfileSheetBody onClose={onClose} initialTab={initialTab}/>
}

function ProfileSheetBody({onClose, initialTab}: Omit<Props, 'open'>) {
    const t = useT()
    const formId = useId()
    const [whatsNewOpen, setWhatsNewOpen] = useState(false)
    const [installHowToOpen, setInstallHowToOpen] = useState(false)
    const [wrapped, setWrapped] = useState<WrappedStats | null>(null)
    const wanted = initialTab && (initialTab === 'season' ? 'season' : 'settings')
    const [tab, setTab] = useState<'season' | 'settings'>(wanted ?? 'season')
    useEffect(() => {
        if (wanted) setTab(wanted)
    }, [wanted])
    // Held here, so that switching tabs inside the sheet keeps what was typed
    const form = useAccountForm(onClose)
    const notifications = useNotificationSettings(true)

    return (
        <Sheet open onClose={onClose} title={t('profile.title')}
               header={
                   <Tabs value={tab} onChange={setTab} className="" items={[
                       {id: 'season', label: t('profile.tab.season'), icon: '🎳'},
                       {id: 'settings', label: t('profile.tab.settings'), icon: '⚙️'},
                   ]}/>
               }
               overlays={<>
                   <WhatsNewSheet open={whatsNewOpen} onClose={() => setWhatsNewOpen(false)}/>
                   <InstallHowToSheet open={installHowToOpen} onClose={() => setInstallHowToOpen(false)}/>
                   {wrapped && <WrappedDeck open onClose={() => setWrapped(null)} stats={wrapped}/>}
               </>}>
            {tab === 'season' && <SeasonSection onWrapped={setWrapped}/>}

            {tab === 'settings' && (
                <div className="flex flex-col gap-3">
                    <AvatarEditor/>
                    <form id={formId} className="flex flex-col gap-3"
                          onSubmit={e => { e.preventDefault(); void form.save() }}>
                        <AccountFields form={form}/>
                    </form>
                    <AppearanceSettings/>
                    <InstallRow onShowHowTo={() => setInstallHowToOpen(true)}/>
                    <NotificationSettings state={notifications}/>
                    <Button type="submit" form={formId} variant="primary" block disabled={form.saving}>
                        {form.saving ? t('action.saving') : t('action.save')}
                    </Button>
                    <HelpLinks onWhatsNew={() => setWhatsNewOpen(true)} onLeave={onClose}/>
                    <OperatorLink onLeave={onClose}/>
                    <AccountActions/>
                    <VersionLine/>
                </div>
            )}
        </Sheet>
    )
}
