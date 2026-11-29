import {HOLD_MS} from '@/lib/capture.ts'

/**
 * The one countdown of the capture screens: until the selection lets go and the island sums up what
 * was booked. The track keeps its height while nothing counts, so nothing jumps.
 */
export function HoldBar({holdKey, active, durationMs = HOLD_MS}: {
    holdKey: number
    active: boolean
    durationMs?: number
}) {
    return (
        <div className="kce-hold-track" data-testid="hold-bar" aria-hidden="true">
            {active && <span key={`${holdKey}-${durationMs}`} className="kce-hold" style={{animationDuration: `${durationMs}ms`}}/>}
        </div>
    )
}
