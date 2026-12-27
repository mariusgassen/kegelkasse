import {useCallback} from 'react'
import {Bar, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis} from 'recharts'
import {useT} from '@/i18n'
import {chartAnimation} from '@/lib/motion.ts'
import {euro as fe} from '@/lib/format.ts'
import {axisLeftPad, compactEuro} from '@/lib/chartAxis.ts'

// Tokens only (CLAUDE.md → Colors); `-fg` twins are the ones readable as chart marks.
const C = {positive: 'var(--positive-fg)', danger: 'var(--danger-fg)', accent: 'var(--accent-fg)', ink: 'var(--ink)', muted: 'var(--muted)', line: 'var(--line)', surface: 'var(--surface-2)'}
const TICK = {fill: C.muted, fontSize: 12}
const TIP = {
    contentStyle: {background: C.surface, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 12, color: C.ink},
    labelStyle: {color: C.ink, fontWeight: 700},
    itemStyle: {color: C.ink},
}
const MARGIN = {top: 8, right: 4, bottom: 0, left: 0}

/** How many months the analysis shows — a year reads at a glance, older months stay in the list. */
export const CHART_MONTHS = 12

export interface BalancePoint {
    /** First moment of the month or year, ms. */
    start: number
    inflow: number
    /** Negative. */
    outflow: number
    /** Real money at the end. */
    closing: number
    /** The balance including what is owed. */
    virtual: number
}

/** Which of `count` equally wide columns a tap hit. A touch has no hover, so Recharts may not know yet. */
export function tappedIndex(count: number, axisWidth: number, state: unknown, event: unknown): number {
    const raw = (state as { activeTooltipIndex?: unknown } | null)?.activeTooltipIndex
    if (raw != null && raw !== '' && Number(raw) >= 0 && Number(raw) < count) return Number(raw)
    const ev = event as { clientX?: number; currentTarget?: Element } | null
    const rect = ev?.currentTarget?.getBoundingClientRect?.()
    if (!rect || typeof ev?.clientX !== 'number') return -1
    const plot = rect.width - axisWidth - MARGIN.right
    const i = Math.floor(((ev.clientX - rect.left - axisWidth) / plot) * count)
    return plot > 0 && i >= 0 && i < count ? i : -1
}

/**
 * The balances as lines and, below on their own scale, what came in and went out.
 * `points` come oldest first; with `onSelect` a tap picks one of them.
 */
export function MonthlyStatementsChart({points, actualLabel, virtualLabel, unit = 'month', selected = null, onSelect}: {
    points: BalancePoint[]
    actualLabel: string
    virtualLabel: string
    unit?: 'month' | 'year'
    selected?: number | null
    onSelect?: (start: number) => void
}) {
    const t = useT()
    const axisWidth = axisLeftPad(points.flatMap(p => [p.inflow, p.outflow, p.closing, p.virtual]).map(v => compactEuro(v)), TICK.fontSize, {gap: 8, min: 40})
    const handleClick = useCallback((state: unknown, event: unknown) => {
        const i = tappedIndex(points.length, axisWidth, state, event)
        if (i >= 0) onSelect?.(points[i].start)
    }, [points, axisWidth, onSelect])
    if (points.length < 2) return null

    const title = (start: number) => unit === 'year' ? String(new Date(start).getFullYear())
        : new Date(start).toLocaleDateString('de-DE', {month: 'long', year: 'numeric'})
    const tick = (start: number) => unit === 'year' ? title(start) : new Date(start).toLocaleDateString('de-DE', {month: 'short'})
    const anim = chartAnimation()
    const chart = {
        data: points, margin: MARGIN, syncId: 'balance-flow',
        ...(onSelect ? {onClick: handleClick, style: {cursor: 'pointer'}} : {}),
    }
    const yAxis = <YAxis tick={TICK} stroke={C.line} tickCount={4} tickFormatter={(v: number) => compactEuro(v)} width={axisWidth}/>
    const marker = selected !== null && <ReferenceLine x={selected} stroke={C.muted} strokeDasharray="3 3"/>
    const legend = (label: string, mark: React.ReactNode) => <span className="flex items-center gap-1">{mark}{label}</span>
    const line = (color: string, dashed = false) =>
        <span className="inline-block w-4" style={{borderTop: `2px ${dashed ? 'dashed' : 'solid'} ${color}`}}/>
    const box = (color: string) => <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{background: color}}/>

    return (
        <div className="mb-3 select-none" data-testid="statements-chart" role="img" aria-label={t('treasury.statements.chart')}>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                {legend(virtualLabel, line(C.accent, true))}
                {legend(actualLabel, line(C.ink))}
            </div>
            <div style={{width: '100%', height: 140}}>
                <ResponsiveContainer>
                    {/* `scale="band"` puts the points over the middle of the bars below */}
                    <LineChart {...chart}>
                        <XAxis dataKey="start" scale="band" hide/>
                        {yAxis}
                        {marker}
                        <ReferenceLine y={0} stroke={C.line}/>
                        <Tooltip {...TIP} labelFormatter={v => title(Number(v))} formatter={v => fe(Number(v))} cursor={{stroke: C.muted}}/>
                        <Line dataKey="virtual" name={virtualLabel} type="linear" stroke={C.accent} strokeWidth={2} strokeDasharray="4 3" dot={{r: 2.5, fill: C.accent, strokeDasharray: ''}} {...anim}/>
                        <Line dataKey="closing" name={actualLabel} type="linear" stroke={C.ink} strokeWidth={2} dot={{r: 2.5, fill: C.ink}} {...anim}/>
                    </LineChart>
                </ResponsiveContainer>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                {legend(t('treasury.statements.inflow'), box(C.positive))}
                {legend(t('treasury.statements.outflow'), box(C.danger))}
            </div>
            <div style={{width: '100%', height: 130}}>
                <ResponsiveContainer>
                    <ComposedChart {...chart} stackOffset="sign">
                        <XAxis dataKey="start" scale="band" tick={TICK} stroke={C.line} interval="preserveStartEnd" tickFormatter={tick}/>
                        {yAxis}
                        {marker}
                        <ReferenceLine y={0} stroke={C.line}/>
                        <Tooltip {...TIP} labelFormatter={v => title(Number(v))} formatter={v => fe(Number(v))} cursor={{fill: C.line, opacity: 0.3}}/>
                        <Bar dataKey="inflow" name={t('treasury.statements.inflow')} stackId="flow" maxBarSize={24} fill={C.positive} radius={[3, 3, 0, 0]} {...anim}/>
                        <Bar dataKey="outflow" name={t('treasury.statements.outflow')} stackId="flow" maxBarSize={24} fill={C.danger} radius={[3, 3, 0, 0]} {...anim}/>
                    </ComposedChart>
                </ResponsiveContainer>
            </div>
        </div>
    )
}
