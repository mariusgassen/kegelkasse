import type {ReactNode} from 'react'

/** One setting of the new look: what it is on the left, its control on the right. */
export function SettingRow({label, detail, children}: { label: string; detail?: ReactNode; children?: ReactNode }) {
    return (
        <div className="flex min-h-16 items-center justify-between gap-3 border-b border-line/70 py-2">
            <div className="min-w-0">
                <div className="text-sm font-bold text-ink">{label}</div>
                {detail && <div className="text-xs text-muted">{detail}</div>}
            </div>
            {children}
        </div>
    )
}
