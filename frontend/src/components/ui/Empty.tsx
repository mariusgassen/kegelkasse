import {useUiDesign} from '@/lib/design'

/**
 * Empty state. With an `icon`: classic centres a large glyph above the text. Without one, and always
 * in the new design, it is one quiet line.
 */
export function Empty({icon, text}: { icon?: string; text: string }) {
    const isNew = useUiDesign() === 'new'
    if (!icon || isNew) return <p className="text-center py-4 text-sm text-muted">{text}</p>
    return (
        <div className="text-center py-8 text-muted">
            <div className="text-4xl mb-2 opacity-40">{icon}</div>
            <p className="text-xs">{text}</p>
        </div>
    )
}
