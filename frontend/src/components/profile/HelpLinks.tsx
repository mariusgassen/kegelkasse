declare const __APP_VERSION__: string

import {Book, BookOpen, Code, Download, ExternalLink, ListChecks, Map, Sparkles, type LucideIcon} from 'lucide-react'
import {useT} from '@/i18n'
import {showToast} from '@/components/ui/Toast'
import {usePwaInstall} from '@/hooks/usePwaInstall'
import {currentExternalHref} from '@/lib/externalLink'
import {ALL_RELEASES} from '@/components/WhatsNewSheet'
import {hasUnseen} from '@/lib/changelog'
import {useWhatsNewStore} from '@/store/whatsNew'
import {router} from '@/router'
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

/** A page served beside the app, opened in the browser. */
function ExternalRow({path, label, Icon}: { path: string; label: string; Icon: LucideIcon }) {
    const {isStandalone} = usePwaInstall()
    return (
        <a href={currentExternalHref(path, isStandalone)} target="_blank" rel="noopener noreferrer"
           className="flex min-h-16 items-center gap-3 border-b border-line/70 py-2 text-ink no-underline">
            <span aria-hidden="true">{icon(Icon)}</span>
            <span className="min-w-0 flex-1 text-base font-bold">{label}</span>
            <ExternalLink size={18} strokeWidth={2} aria-hidden="true" className="text-muted"/>
        </a>
    )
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
