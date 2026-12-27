// Pure segment maths for the small proportion bars that sit next to the Kasse figures.
/** Largest absolute value in a list — the shared scale for a column of mini bars. */
export function maxAbs(values: number[]): number {
    return values.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
}

/** Replace `{name}` placeholders in a translated string (the i18n layer has no interpolation). */
export function fill(text: string, vars: Record<string, string | number>): string {
    return Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), text)
}

/**
 * Running balance after each event, oldest first — the points of an account sparkline.
 * Starts at 0 before the first event so the line shows where the account came from.
 */
export function runningBalance(events: { ts: number; delta: number }[]): { ts: number; balance: number }[] {
    const sorted = [...events].sort((a, b) => a.ts - b.ts)
    if (sorted.length === 0) return []
    let balance = 0
    const points = [{ts: sorted[0].ts, balance: 0}]
    for (const e of sorted) {
        balance = Math.round((balance + e.delta) * 100) / 100
        points.push({ts: e.ts, balance})
    }
    return points
}
