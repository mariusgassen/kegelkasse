declare const __APP_VERSION__: string

import {Book, BookOpen, Code, Download, ListChecks, Map, Sparkles, type LucideIcon} from 'lucide-react'
import {useT} from '@/i18n'
import {showToast} from '@/components/ui/Toast'
import {usePwaInstall} from '@/hooks/usePwaInstall'
import {ALL_RELEASES} from '@/components/WhatsNewSheet'
import {hasUnseen} from '@/lib/changelog'
import {useWhatsNewStore} from '@/store/whatsNew'
import {router} from '@/router'
import {ExternalRow} from '@/components/ui/ExternalRow.tsx'
import {LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {SettingRow} from '@/components/profile/SettingRow.tsx'

const icon = (Icon: LucideIcon) => <Icon size={20} strokeWidth={2} className="text-muted"/>

/** Offers to install the app, or says that it already runs as one. Nothing where neither applies. */
export function InstallRow({onShowHowTo}: { onShowHowTo: () => void }) {
    const t = useT()
    const {canInstall, isIos, isStandalone, promptInstall} = usePwaInstall()

    async function install() {
        if (isIos && !canInstall) {
            onShowHowTo()
            return
        }
        const outcome = await promptInstall()
        if (outcome === 'accepted') showToast(t('install.done'))
    }

    if (isStandalone) {
        return <SettingRow label={t('install.profile.installed')}/>
    }
    if (!canInstall && !isIos) return null
    return <LedgerRow lead={icon(Download)} title={t('install.profile.button')} onClick={install}/>
}

interface HelpLinksProps {
    onWhatsNew: () => void
    /** Opens the getting-started list. */
    onGettingStarted: () => void
}

/** What's new, roadmap and documentation. */
export function HelpLinks({onWhatsNew, onGettingStarted}: HelpLinksProps) {
    const t = useT()
    const lastSeenVersion = useWhatsNewStore(s => s.lastSeen)
    const unseen = hasUnseen(ALL_RELEASES, lastSeenVersion)
    const badge = unseen && (
        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-accent-tint text-accent-tint-fg"
              data-testid="whats-new-badge">{t('whatsNew.new')}</span>
    )
    const pageRow = (to: '/roadmap' | '/book', label: string, Icon: LucideIcon) =>
        <LedgerRow lead={icon(Icon)} title={label} onClick={() => void router.navigate({to})}/>

    return (
        <>
            <LedgerRow lead={icon(ListChecks)} title={t('gettingStarted.title')} onClick={onGettingStarted}/>
            <LedgerRow lead={icon(Sparkles)} title={t('profile.whatsNew')} value={badge || undefined}
                       onClick={onWhatsNew}/>
            {pageRow('/roadmap', t('profile.roadmap'), Map)}
            {pageRow('/book', t('profile.book'), Book)}
            <ExternalRow path="/docs/index.html" label={t('profile.docs')} Icon={BookOpen}/>
            <ExternalRow path="/api/docs" label={t('profile.apiDocs')} Icon={Code}/>
        </>
    )
}

export function VersionLine() {
    return (
        <p className="text-xs text-muted/40 text-center py-2">
            v{__APP_VERSION__} · © 2026 Marius Gassen
        </p>
    )
}
