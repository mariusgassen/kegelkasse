import type {ReactNode} from 'react'
import {useUiDesign} from '@/lib/design'

/**
 * An emoji that only decorates a heading or a control. The classic design shows it, the new one
 * leaves it out: Lucide icons are controls, emoji are content.
 */
export function Deco({children}: { children: ReactNode }) {
    return <span className="kce-deco" aria-hidden="true">{children}</span>
}

/** The same for plain strings such as option labels: the prefix in classic, nothing in the new design. */
export function useDeco(): (emoji: string) => string {
    const isNew = useUiDesign() === 'new'
    return emoji => isNew ? '' : `${emoji} `
}
