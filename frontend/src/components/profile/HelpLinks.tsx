declare const __APP_VERSION__: string

import {Book, BookOpen, Code, Download, ExternalLink, Map, Sparkles, Wrench, type LucideIcon, ChevronRight} from 'lucide-react'
import {isSuperadmin, useAppStore} from '@/store/app'
import {useT} from '@/i18n'
import {showToast} from '@/components/ui/Toast'
import {usePwaInstall} from '@/hooks/usePwaInstall'
import {currentExternalHref} from '@/lib/externalLink'
import {useUiDesign} from '@/lib/design'
import {ALL_RELEASES} from '@/components/WhatsNewSheet'
import {hasUnseen} from '@/lib/changelog'
import {useWhatsNewStore} from '@/store/whatsNew'
import {router} from '@/router'
import {Caption} from '@/components/ui/Caption.tsx'
import {LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {SettingRow} from '@/components/profile/SettingRow.tsx'
import {Deco} from '@/components/ui/Deco.tsx'

const icon = (Icon: LucideIcon) => <Icon size={20} strokeWidth={2} className="text-muted"/>

/** Offers to install the app, or says that it already runs as one. Nothing where neither applies. */
export function InstallRow({onShowHowTo}: { onShowHowTo: () => void }) {
    const t = useT()
    const isNew = useUiDesign() === 'new'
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
        if (isNew) return <SettingRow label={t('install.profile.installed')}/>
        return (
            <div className="kce-card p-4 flex items-center justify-between">
                <Caption as="span">{t('install.profile.button')}</Caption>
                <span className="text-xs text-positive-fg font-bold">✓ {t('install.profile.installed')}</span>
            </div>
        )
    }
    if (!canInstall && !isIos) return null
    if (isNew) return <LedgerRow lead={icon(Download)} title={t('install.profile.button')} onClick={install}/>
    return (
        <div className="kce-card p-4 flex items-center justify-between">
            <Caption as="span">{t('install.profile.button')}</Caption>
            <button type="button" onClick={install}
                    className="text-xs font-extrabold px-2.5 py-1 rounded-lg bg-accent text-on-accent">
                <Deco>📲 </Deco>{t('install.banner.button')}
            </button>
        </div>
    )
}

const CLASSIC_ROW = 'kce-card p-3 flex items-center justify-between text-sm text-ink active:opacity-70 transition-opacity w-full text-left'

/** A page served beside the app, opened in the browser. */
function ExternalRow({path, label, emoji, Icon}: { path: string; label: string; emoji: string; Icon: LucideIcon }) {
    const isNew = useUiDesign() === 'new'
    const {isStandalone} = usePwaInstall()
    return (
        <a href={currentExternalHref(path, isStandalone)} target="_blank" rel="noopener noreferrer"
           className={isNew
               ? 'flex min-h-16 items-center gap-3 border-b border-line/70 py-2 text-ink no-underline'
               : `${CLASSIC_ROW} no-underline`}>
            {isNew ? (
                <>
                    <span aria-hidden="true">{icon(Icon)}</span>
                    <span className="min-w-0 flex-1 text-base font-bold">{label}</span>
                    <ExternalLink size={18} strokeWidth={2} aria-hidden="true" className="text-muted"/>
                </>
            ) : (
                <>
                    <span>{emoji} {label}</span>
                    <span className="text-muted text-xs">↗</span>
                </>
            )}
        </a>
    )
}

/** The way to the operator's area, for operators only. */
export function OperatorLink({onLeave}: { onLeave?: () => void }) {
    const t = useT()
    const isNew = useUiDesign() === 'new'
    const user = useAppStore().user
    if (!isSuperadmin(user)) return null
    const go = () => {
        onLeave?.()
        void router.navigate({to: '/operator'})
    }
    if (isNew) return (
        <LedgerRow lead={icon(Wrench)} title={t('operator.title')} onClick={go}
                   subtitle={[t('club.tab.clubs'), t('operator.tab.roles'), t('club.tab.backups')].join(' · ')}/>
    )
    return (
        <button type="button" onClick={go} className={CLASSIC_ROW}>
            <span><Deco>🛠️</Deco> <span>{t('operator.title')}</span></span>
            <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="text-muted flex-shrink-0"/>
        </button>
    )
}

interface HelpLinksProps {
    onWhatsNew: () => void
    /** Called before navigating away, so a sheet can close. */
    onLeave?: () => void
}

/** What's new, roadmap and documentation. */
export function HelpLinks({onWhatsNew, onLeave}: HelpLinksProps) {
    const t = useT()
    const isNew = useUiDesign() === 'new'
    const lastSeenVersion = useWhatsNewStore(s => s.lastSeen)
    const unseen = hasUnseen(ALL_RELEASES, lastSeenVersion)
    const badge = unseen && (
        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-accent-tint text-accent-tint-fg"
              data-testid="whats-new-badge">{t('whatsNew.new')}</span>
    )
    const go = (to: '/roadmap' | '/book') => {
        onLeave?.()
        void router.navigate({to})
    }
    const pageRow = (to: '/roadmap' | '/book', label: string, emoji: string, Icon: LucideIcon) => isNew ? (
        <LedgerRow lead={icon(Icon)} title={label} onClick={() => go(to)}/>
    ) : (
        <button type="button" onClick={() => go(to)} className={CLASSIC_ROW}>
            <span><span aria-hidden="true">{emoji}</span> <span>{label}</span></span>
            <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="text-muted flex-shrink-0"/>
        </button>
    )

    return (
        <>
            {isNew ? (
                <LedgerRow lead={icon(Sparkles)} title={t('profile.whatsNew')} value={badge || undefined}
                           onClick={onWhatsNew}/>
            ) : (
                <button type="button" onClick={onWhatsNew} className={CLASSIC_ROW}>
                    <span><Deco>🆕 </Deco>{t('profile.whatsNew')}</span>
                    {badge}
                </button>
            )}
            {pageRow('/roadmap', t('profile.roadmap'), '🗺️', Map)}
            {pageRow('/book', t('profile.book'), '📘', Book)}
            <ExternalRow path="/docs/index.html" label={t('profile.docs')} emoji="📖" Icon={BookOpen}/>
            <ExternalRow path="/api/docs" label={t('profile.apiDocs')} emoji="⚙️" Icon={Code}/>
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
