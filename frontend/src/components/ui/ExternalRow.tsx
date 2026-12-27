import {ExternalLink, type LucideIcon} from 'lucide-react'
import {usePwaInstall} from '@/hooks/usePwaInstall'
import {currentExternalHref} from '@/lib/externalLink'

/** A page served beside the app, opened in the browser. */
export function ExternalRow({path, label, Icon}: { path: string; label: string; Icon: LucideIcon }) {
    const {isStandalone} = usePwaInstall()
    return (
        <a href={currentExternalHref(path, isStandalone)} target="_blank" rel="noopener noreferrer"
           className="flex min-h-16 items-center gap-3 border-b border-line/70 py-2 text-ink no-underline">
            <span aria-hidden="true"><Icon size={20} strokeWidth={2} className="text-muted"/></span>
            <span className="min-w-0 flex-1 text-base font-bold">{label}</span>
            <ExternalLink size={18} strokeWidth={2} aria-hidden="true" className="text-muted"/>
        </a>
    )
}
