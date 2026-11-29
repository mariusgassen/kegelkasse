import type {ReactNode} from 'react'
import {ChevronDown, ChevronRight} from 'lucide-react'

/** Section heading of the new design's flat lists, optionally with a link on the right. */
export function LedgerHeading({title, action, onAction, aside, as: Heading = 'h2'}: {
    /** `h3` for the parts of something that already has a heading. */
    as?: 'h2' | 'h3'
    title: ReactNode
    action?: string
    onAction?: () => void
    /** Plain text on the right, e.g. a count or a sum. */
    aside?: ReactNode
}) {
    // With a link, leave room for the area that answers a tap around it
    return (
        <div className={`mt-5 flex items-center justify-between gap-3 ${action ? 'mb-3' : 'mb-1'}`}>
            <Heading className="text-sm font-bold text-muted">{title}</Heading>
            {aside && <span className="text-sm text-muted">{aside}</span>}
            {action && (
                <button type="button" onClick={onAction}
                        className="kce-hit flex items-center gap-0.5 text-sm font-bold text-accent-fg">
                    {action} <ChevronRight size={14} strokeWidth={2.5} aria-hidden="true"/>
                </button>
            )}
        </div>
    )
}

interface LedgerRowProps {
    /** Emoji or avatar in front of the text. */
    lead?: ReactNode
    title: ReactNode
    subtitle?: ReactNode
    value?: ReactNode
    /** Makes the row tappable; it then shows a chevron. */
    onClick?: () => void
    /** For a row that unfolds details below itself. */
    expanded?: boolean
    /** Controls beside the row, e.g. its ⋮ menu. */
    trailing?: ReactNode
}

/** One line of the new design's flat lists: what it is on the left, the figure on the right. */
export function LedgerRow({lead, title, subtitle, value, onClick, expanded, trailing}: LedgerRowProps) {
    const content = (
        <>
            {lead && <span className="flex-shrink-0 text-xl" aria-hidden="true">{lead}</span>}
            <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-base font-bold text-ink">{title}</span>
                {subtitle && <span className="block truncate text-sm text-muted">{subtitle}</span>}
            </span>
            {value != null && <span className="flex-shrink-0 text-right font-bold">{value}</span>}
        </>
    )
    const box = 'flex !min-h-16 min-w-0 flex-1 items-center gap-3 py-2 text-left'
    const Chevron = expanded === undefined ? ChevronRight : ChevronDown
    return (
        <div className="flex items-center gap-1 border-b border-line/70">
            {onClick ? (
                <button type="button" className={`w-full ${box}`} onClick={onClick} aria-expanded={expanded}>
                    {content}
                    <Chevron size={18} strokeWidth={2} aria-hidden="true"
                             className={`flex-shrink-0 text-muted ${expanded ? 'rotate-180' : ''}`}/>
                </button>
            ) : <div className={box}>{content}</div>}
            {trailing}
        </div>
    )
}
