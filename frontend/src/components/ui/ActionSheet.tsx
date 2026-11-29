import {type ReactNode, useState} from 'react'
import {
    ArrowRightLeft,
    ArrowUp,
    Banknote,
    Calculator,
    Check,
    Clock,
    Download,
    Eraser,
    KeyRound,
    Link2,
    Lock,
    Mail,
    Megaphone,
    Moon,
    MoreVertical,
    Pause,
    Pencil,
    Pin,
    PinOff,
    Plus,
    Shield,
    Trash2,
    Undo2,
    Unlock,
    Upload,
    Users,
    X,
    type LucideIcon,
} from 'lucide-react'
import {useT} from '@/i18n'
import {useUiDesign} from '@/lib/design'
import {Sheet} from '@/components/ui/Sheet.tsx'

/** A single action in a row/card action menu. */
export type SheetAction = {
    icon: ReactNode
    label: string
    onClick: () => void
    danger?: boolean
    disabled?: boolean
}

const LUCIDE_BY_EMOJI: Record<string, LucideIcon> = {
    '✏️': Pencil,
    '🗑️': Trash2,
    '🔓': Unlock,
    '🔒': Lock,
    '📤': Upload,
    '⬇️': Download,
    '⬆️': ArrowUp,
    '📣': Megaphone,
    '🛡️': Shield,
    '📨': Mail,
    '💤': Moon,
    '🔗': Link2,
    '🔑': KeyRound,
    '🧮': Calculator,
    '💶': Banknote,
    '↪️': ArrowRightLeft,
    '↩️': Undo2,
    '🧹': Eraser,
    '⏸️': Pause,
    '🕐': Clock,
    '👥': Users,
    '⇄': ArrowRightLeft,
    '📌': Pin,
    '📍': PinOff,
    '✓': Check,
    '+': Plus,
    '✕': X,
}

/**
 * One tappable action inside an action sheet — icon + bold label, red when `danger`.
 * Shared by every "tap the row / ⋮ → pick an action" surface so edit/delete/… look and
 * behave the same everywhere (Members roster, Neuigkeiten, …).
 */
export function ActionItem({icon, label, onClick, danger, disabled}: SheetAction) {
    const isNew = useUiDesign() === 'new'
    const Lucide = isNew && typeof icon === 'string' ? LUCIDE_BY_EMOJI[icon] : undefined
    return (
        <button type="button" disabled={disabled}
                className={isNew
                    ? `flex !min-h-14 w-full items-center gap-3 border-b border-line/70 py-2 text-left active:opacity-70 disabled:opacity-40 ${danger ? 'text-danger-fg' : 'text-ink'}`
                    : `kce-card p-3 flex items-center gap-3 text-left active:opacity-70 disabled:opacity-40 ${danger ? 'text-danger-fg' : ''}`}
                onClick={onClick}>
            <span className={`flex-shrink-0 w-6 flex items-center justify-center text-lg ${isNew ? (danger ? 'text-danger-fg' : 'text-muted') : ''}`}
                  aria-hidden="true">
                {Lucide ? <Lucide size={18} strokeWidth={2}/> : icon}
            </span>
            <span className={isNew ? 'text-base font-bold flex-1' : 'text-sm font-bold flex-1'}>{label}</span>
        </button>
    )
}

/**
 * The neutral "⋮" trigger that opens an action menu. Deliberately non-destructive-looking —
 * unlike a bare "×", it does not read as "dismiss/discard", so the actual delete lives one
 * clearly-labelled tap deeper inside the sheet.
 */
export function MoreButton({onClick, label}: {onClick: () => void; label?: string}) {
    const t = useT()
    return (
        <button
            type="button"
            aria-label={label ?? t('action.more')}
            className="kce-icon-button flex-shrink-0 p-1.5 rounded-lg text-muted hover:text-ink hover:bg-surface-2 transition-colors"
            onClick={onClick}>
            <MoreVertical size={18} strokeWidth={2}/>
        </button>
    )
}

/**
 * Self-contained "⋮ → action menu" for a card. Renders the neutral kebab trigger and its own
 * bottom sheet; picking an action closes the sheet and runs it. Destructive actions live here
 * (labelled + red) instead of as a bare icon on the card, so nothing reads as an accidental
 * one-tap delete. Renders nothing when there are no actions.
 */
export function CardActionMenu({title, actions, label}: {
    title: string
    actions: SheetAction[]
    label?: string
}) {
    const [open, setOpen] = useState(false)
    const isNew = useUiDesign() === 'new'
    if (actions.length === 0) return null
    return (
        <>
            <MoreButton label={label} onClick={() => setOpen(true)}/>
            <Sheet open={open} onClose={() => setOpen(false)} title={title}>
                <div className={isNew ? 'flex flex-col' : 'flex flex-col gap-2'}>
                    {actions.map((a, i) => (
                        <ActionItem key={i} {...a} onClick={() => { setOpen(false); a.onClick() }}/>
                    ))}
                </div>
            </Sheet>
        </>
    )
}
