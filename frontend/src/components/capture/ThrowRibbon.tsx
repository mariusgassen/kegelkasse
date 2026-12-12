import {Target} from 'lucide-react'
import {useT} from '@/i18n'

export interface RibbonThrow {
    id: number
    throw_num: number
    pins: number
    /** Who threw it, when the camera knew. */
    name: string | null
}

/**
 * The game's throws as a lane display: pins in large figures, the thrower below, newest first.
 * A throw is tapped to correct or void it (see `ThrowSheet`), so the strip carries no icon buttons.
 */
export function ThrowRibbon({throws, onPick, onHeatmap}: {
    /** In the order they were thrown. */
    throws: RibbonThrow[]
    onPick: (id: number) => void
    /** Shown when some throws carry pin data. */
    onHeatmap?: () => void
}) {
    const t = useT()
    const newestFirst = [...throws].reverse()
    return (
        <div className="flex min-w-0 items-center gap-1">
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto" data-testid="throw-ribbon">
                {newestFirst.map((th, i) => (
                    <button key={th.id} type="button"
                            aria-label={`${t('quickEntry.throw')} ${th.throw_num}: ${th.name ? `${th.name}, ` : ''}${th.pins}`}
                            onClick={() => onPick(th.id)}
                            className={`flex h-11 min-w-11 flex-shrink-0 flex-col items-center justify-center rounded-lg px-2 leading-none transition-colors active:opacity-70 ${i === 0 ? 'bg-accent-tint ring-1 ring-inset ring-accent' : 'bg-surface-2'}`}>
                        <span className={`font-mono text-base font-bold ${th.pins >= 9 ? 'text-positive-fg' : i === 0 ? 'text-accent-fg' : 'text-ink'}`}>
                            {th.pins}
                        </span>
                        {th.name && <span className="mt-1 max-w-16 truncate text-xs text-muted">{th.name}</span>}
                    </button>
                ))}
            </div>
            {onHeatmap && (
                <button type="button" aria-label={t('quickEntry.heatmap')} onClick={onHeatmap}
                        className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg text-muted transition-colors active:opacity-70">
                    <Target size={18} strokeWidth={2} aria-hidden="true"/>
                </button>
            )}
        </div>
    )
}
