import {useT} from '@/i18n'
import type {GameThrowLog} from '@/types.ts'

/** Where each of the nine pins stands in the diamond, as fractions of the box. */
const PIN_POS: [number, number][] = [
    [0.50, 0.10],
    [0.30, 0.30], [0.70, 0.30],
    [0.10, 0.50], [0.50, 0.50], [0.90, 0.50],
    [0.30, 0.70], [0.70, 0.70],
    [0.50, 0.90],
]

/** How often each pin fell in this game's throws that carry pin data. */
export function PinHeatmap({throws}: {throws: GameThrowLog[]}) {
    const t = useT()
    const withPins = throws.filter(th => th.pin_states && th.pin_states.length === 9)
    const counts = Array<number>(9).fill(0)
    for (const th of withPins) {
        for (let i = 0; i < 9; i++) {
            if (th.pin_states[i]) counts[i]++
        }
    }
    const maxCount = Math.max(...counts, 1)
    return (
        <div className="flex flex-col items-center gap-3">
            <div className="relative h-48 w-56">
                {PIN_POS.map(([px, py], i) => {
                    const ratio = counts[i] / maxCount
                    return (
                        <div key={i} data-testid={`heatmap-pin-${i}`}
                             className="absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2"
                             style={{
                                 left: `${px * 100}%`,
                                 top: `${py * 100}%`,
                                 background: ratio === 0
                                     ? 'transparent'
                                     : `color-mix(in srgb, var(--accent) ${Math.round(ratio * 100)}%, var(--surface-2))`,
                                 borderColor: ratio > 0 ? 'var(--accent)' : 'var(--line)',
                             }}>
                            {counts[i] > 0 && (
                                <span className={`font-mono text-sm font-bold ${ratio > 0.5 ? 'text-on-accent' : 'text-accent-fg'}`}>
                                    {counts[i]}
                                </span>
                            )}
                        </div>
                    )
                })}
            </div>
            <p className="text-xs text-muted">
                {t('quickEntry.heatmapHint').replace('{n}', String(withPins.length))}
            </p>
        </div>
    )
}
