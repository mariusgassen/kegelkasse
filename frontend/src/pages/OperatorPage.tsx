import {useT} from '@/i18n'
import {isSuperadmin, useAppStore} from '@/store/app.ts'
import {useHashTab} from '@/hooks/usePage.ts'
import {BackupsManager} from '@/components/operator/BackupsManager.tsx'
import {ClubsManager} from '@/components/operator/ClubsManager.tsx'
import {SuperadminRolesManager} from '@/components/superadmin/SuperadminRolesManager'
import {OfflineNotice} from '@/components/ui/OfflineNotice.tsx'
import {Tabs} from '@/components/ui/Tabs'

type OperatorTab = 'clubs' | 'roles' | 'backups'

/**
 * Running the installation: all clubs, global roles and the database backups. These concern the
 * operator, not one club, so they live apart from the club's administration (reached from the profile).
 */
export function OperatorPage() {
    const t = useT()
    const user = useAppStore(s => s.user)
    const [tab, setTab] = useHashTab<OperatorTab>('clubs', ['clubs', 'roles', 'backups'])

    if (!isSuperadmin(user)) {
        return (
            <div className="page-scroll px-4 py-3">
                <p className="text-sm text-muted">{t('operator.only')}</p>
            </div>
        )
    }

    return (
        <div style={{position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column'}}>
            <div className="flex-shrink-0 px-4 pt-3">
                <h1 className="mb-2 font-display text-xl font-bold">{t('operator.title')}</h1>
                <Tabs items={[
                    {id: 'clubs', label: t('club.tab.clubs')},
                    {id: 'roles', label: t('operator.tab.roles')},
                    {id: 'backups', label: t('club.tab.backups')},
                ]} value={tab} onChange={setTab} className="mb-2"/>
            </div>
            <div className="page-scroll px-4 pb-24">
                <OfflineNotice message={t('offline.noticeAdmin')}/>
                {tab === 'clubs' && <ClubsManager/>}
                {tab === 'roles' && <div className="pt-2"><SuperadminRolesManager/></div>}
                {tab === 'backups' && <BackupsManager/>}
            </div>
        </div>
    )
}
