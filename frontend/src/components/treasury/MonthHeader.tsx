import type {ReactNode} from 'react'
import {ChevronDown} from 'lucide-react'

const money = (v: number) => v.toLocaleString('de-DE', {style: 'currency', currency: 'EUR'})

/** A month of the new design's booking lists: what came in and went out, and what was left. */
export function MonthHeader({date, open, onToggle, inflow, outflow, closing, closingLabel, bars, testId}: {
    date: Date
    open: boolean
    onToggle: () => void
    /** Missing while the month's figures are not known. */
    inflow?: number
    /** Negative or zero. */
    outflow?: number
    closing?: number
    closingLabel: string
    bars?: ReactNode
    testId: string
}) {
    return (
        <button type="button" aria-expanded={open} onClick={onToggle} data-testid={testId}
                className="mt-3 flex !min-h-14 w-full flex-col justify-center border-b border-line py-2 text-left">
            <span className="flex w-full items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 text-sm font-bold text-ink">
                    <ChevronDown size={16} strokeWidth={2.5} aria-hidden="true"
                                 className={`flex-shrink-0 text-muted ${open ? '' : '-rotate-90'}`}/>
                    {date.toLocaleDateString('de-DE', {month: 'long', year: 'numeric'})}
                </span>
                {closing != null && (
                    <span className="text-right text-sm text-muted">
                        {closingLabel} <span className={`font-bold ${closing < 0 ? 'text-danger-fg' : 'text-ink'}`}>{money(closing)}</span>
                    </span>
                )}
            </span>
            {inflow != null && outflow != null && (
                <span className="flex w-full gap-3 pl-6 text-xs font-bold">
                    <span className="text-positive-fg">+{money(inflow)}</span>
                    <span className="text-danger-fg">{money(outflow)}</span>
                </span>
            )}
            {bars}
        </button>
    )
}
