import {useState} from 'react'
import {Check, ChevronDown} from 'lucide-react'
import {Sheet} from '@/components/ui/Sheet.tsx'

interface AreaPickerProps<T extends string> {
    /** What is being chosen, e.g. "club administration". */
    label: string
    items: ReadonlyArray<{ id: T; label: string; icon?: string }>
    value: T
    onChange: (id: T) => void
}

/**
 * The new design's choice of a page area where another tab strip would stack under the section
 * navigation: the current area as a heading, all of them in a sheet.
 */
export function AreaPicker<T extends string>({label, items, value, onChange}: AreaPickerProps<T>) {
    const [open, setOpen] = useState(false)
    // Nothing rather than the wrong entry while the chosen one is not in the list (yet)
    const current = items.find(item => item.id === value)
    return (
        <>
            <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}
                    className="flex !min-h-14 w-full items-center justify-between gap-3 text-left">
                <span className="min-w-0">
                    <span className="block text-xs text-muted">{label}</span>
                    <span className="block truncate font-display text-xl font-bold text-ink">{current?.label ?? '–'}</span>
                </span>
                <ChevronDown size={22} strokeWidth={2} aria-hidden="true" className="flex-shrink-0 text-muted"/>
            </button>
            {/* Stays mounted: closing it is what gives the focus back to the button */}
            <Sheet open={open} onClose={() => setOpen(false)} title={label}>
                <ul>
                    {items.map(item => (
                        <li key={item.id} className="border-b border-line/70">
                            <button type="button" aria-current={item === current ? 'page' : undefined}
                                    className="flex !min-h-12 w-full items-center gap-3 text-left font-bold"
                                    onClick={() => {
                                        onChange(item.id)
                                        setOpen(false)
                                    }}>
                                {item.icon && <span aria-hidden="true" className="w-6 text-center">{item.icon}</span>}
                                <span className="min-w-0 flex-1">{item.label}</span>
                                {item === current
                                    && <Check size={20} strokeWidth={2.5} aria-hidden="true" className="text-accent-fg"/>}
                            </button>
                        </li>
                    ))}
                </ul>
            </Sheet>
        </>
    )
}
