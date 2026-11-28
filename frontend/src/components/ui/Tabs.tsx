interface TabItem<T extends string> { id: T; label: string; icon?: string }

interface TabsProps<T extends string> {
    items: readonly TabItem<T>[]
    value: T
    onChange: (id: T) => void
    /** Margin/layout for the strip, e.g. "mb-3". */
    className?: string
    /** A strip inside a page that already has one; the new design sets it apart as a segment. */
    nested?: boolean
}

/** Horizontally scrolling pill tab strip used for page and sheet sections. */
export function Tabs<T extends string>({items, value, onChange, className = 'mb-3', nested}: TabsProps<T>) {
    return (
        <div className={`kce-tabs ${nested ? 'kce-subtabs ' : ''}flex gap-1 overflow-x-auto pb-1 min-w-0 ${className}`}>
            {items.map(tb => (
                <button key={tb.id} type="button" aria-current={value === tb.id ? 'page' : undefined}
                        className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${value === tb.id ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'}`}
                        onClick={() => onChange(tb.id)}>
                    {tb.icon && <><span aria-hidden="true">{tb.icon}</span>{' '}</>}<span>{tb.label}</span>
                </button>
            ))}
        </div>
    )
}
