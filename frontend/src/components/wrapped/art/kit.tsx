import type {CSSProperties, ReactNode, SVGProps} from 'react'
import {MATERIAL as M, type WrappedPaint} from '@/lib/wrappedPaint.ts'

const DISPLAY = 'Lora, Georgia, serif'
const BODY = 'Nunito, system-ui, sans-serif'

let ruler: CanvasRenderingContext2D | null | undefined

export function widthOf(text: string, size: number, display = false): number {
    if (ruler === undefined) ruler = document.createElement('canvas').getContext('2d')
    if (!ruler) return text.length * size * .56
    ruler.font = `${display ? 700 : 800} ${size}px ${display ? DISPLAY : BODY}`
    return ruler.measureText(text).width
}

/** The largest size up to `size` in which the text fits; below `least` it is cut instead. */
export function fitText(text: string, size: number, max: number, {display = false, least = size * .6} = {}): {text: string; size: number} {
    const fitting = Math.min(size, size * max / Math.max(1, widthOf(text, size, display)))
    if (fitting >= least) return {text, size: fitting}
    const chars = [...text]
    while (chars.length > 1 && widthOf(`${chars.join('')}…`, least, display) > max) chars.pop()
    return {text: `${chars.join('').trimEnd()}…`, size: least}
}

interface LineProps extends Omit<SVGProps<SVGTextElement>, 'children' | 'fontSize' | 'display'> {
    children: string
    size: number
    /** Available width; the text shrinks to it. */
    max: number
    least?: number
    display?: boolean
}

/** One line of text that never leaves its place, however long the name in it is. */
export function Line({children, size, max, least, display = false, ...props}: LineProps) {
    const fit = fitText(children, size, max, {display, least})
    return (
        <text fontFamily={display ? DISPLAY : BODY} fontWeight={display ? 700 : 800} fontSize={Math.round(fit.size * 10) / 10}
              {...props}>{fit.text}</text>
    )
}

/** In two lines, where the text would get smaller than `least` in one. */
export function breakText(text: string, size: number, max: number, least: number, display = false): string[] {
    const words = text.split(' ')
    if (words.length < 2 || widthOf(text, least, display) <= max) return [text]
    // Where the longer of the two lines is shortest
    const breaks = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')])
    const longer = (lines: string[]) => Math.max(...lines.map(l => widthOf(l, size, display)))
    return breaks.reduce((best, lines) => longer(lines) < longer(best) ? lines : best)
}

/** Same "random" number every time: a card must not change between two renderings. */
export function wobble(seed: number, by: number): number {
    const x = Math.sin(seed * 127.1) * 43758.5453
    return (x - Math.floor(x) - .5) * 2 * by
}

/** Custom properties for the animations in index.css. */
export const vars = (v: Record<`--${string}`, string | number>) => v as CSSProperties

interface StrokeProps {
    d: string
    color: string
    width: number
    /** When it is drawn, as a share (0–1) of the whole drawing. */
    at: number
}

/** A line drawn by hand. */
export function Stroke({d, color, width, at}: StrokeProps) {
    return <path d={d} pathLength={1} strokeDasharray={1} className="kce-scene-draw" style={vars({'--at': Math.round(at * 1000) / 1000})}
                 stroke={color} strokeWidth={width} strokeLinecap="round" fill="none"/>
}

const n1 = (v: number) => v.toFixed(1)
export const lineTo = (x1: number, y1: number, x2: number, y2: number) => `M${n1(x1)} ${n1(y1)}L${n1(x2)} ${n1(y2)}`

/** How many things one stroke stands for, so that at most `most` strokes are needed. */
export function perStroke(count: number, most: number): number {
    for (let ten = 1; ; ten *= 10) {
        for (const per of [ten, 2 * ten, 5 * ten]) if (count / per <= most) return per
    }
}

/** A bowling pin, 90 high around its middle. `line` outlines it on light ground. */
export function Pin({line, band = M.pencil}: {line?: string; band?: string}) {
    return (
        <g transform="translate(-20 -45)">
            <path d="M20 2C27 2 30 7 29 13C28 18 25 21 25 27C25 37 36 44 36 62C36 74 31 84 28 88H12C9 84 4 74 4 62C4 44 15 37 15 27C15 21 12 18 11 13C10 7 13 2 20 2Z"
                  fill={M.cream} stroke={line} strokeWidth={line ? 5 : undefined} strokeLinejoin="round" paintOrder="stroke"/>
            <path d="M26.500 38C31 45 36 50 36 62C36 74 31 84 28 88H20C27 80 30 72 29.500 60C29 50 27 46 26.500 38Z" fill={M.pinShade}/>
            <path d="M15 25.500H25V30.500H15Z" fill={band}/>
        </g>
    )
}

export function Ball({r, color}: {r: number; color: string}) {
    return (
        <g>
            <circle r={r} fill={color}/>
            {[[-.28, -.4], [.08, -.48], [-.05, -.12]].map(([x, y]) => <circle key={x} cx={x * r} cy={y * r} r={r * .11} fill={M.cream} opacity={.3}/>)}
        </g>
    )
}

const CROWN = 'M-38 22L-46 -22L-20 -4L0 -30L20 -4L46 -22L38 22Z'

export function Crown({fill, line}: {fill: string; line: string}) {
    return (
        <g stroke={line} strokeWidth={4} strokeLinejoin="round">
            <path d={CROWN} fill={fill}/>
            {[[-46, -22], [0, -30], [46, -22]].map(([x, y]) => <circle key={x} cx={x} cy={y} r={5} fill={fill}/>)}
            <path d="M-36 11H36" fill="none"/>
        </g>
    )
}

/** Specks of slate over everything written on it, which makes the writing look like chalk. */
function ChalkDust({x, y, w, h}: {x: number; y: number; w: number; h: number}) {
    const specks = Array.from({length: Math.round(w * h / 26)}, (_, i) => {
        const px = x + w / 2 + wobble(i + 1, w / 2 - 2), py = y + h / 2 + wobble(i + 5000.5, h / 2 - 2)
        return `M${n1(px)} ${n1(py)}h.01`
    }).join('')
    return <path d={specks} stroke={M.slate} strokeWidth={.9} strokeLinecap="round" fill="none"/>
}

/** A framed slate; the children are written in chalk. */
export function Slate({x, y, w, h, frame = 12, children}: {x: number; y: number; w: number; h: number; frame?: number; children: ReactNode}) {
    return (
        <g>
            <rect x={x} y={y} width={w} height={h} rx={frame * .6} fill={M.wood}/>
            <path d={`M${x} ${y + frame / 2}L${x + frame} ${y + frame}V${y + h - frame}L${x} ${y + h - frame / 2}ZM${x + w} ${y + frame / 2}L${x + w - frame} ${y + frame}V${y + h - frame}L${x + w} ${y + h - frame / 2}Z`}
                  fill={M.woodDark}/>
            <rect x={x + frame} y={y + frame} width={w - 2 * frame} height={h - 2 * frame} rx={2} fill={M.slate}/>
            {children}
            <ChalkDust x={x + frame} y={y + frame} w={w - 2 * frame} h={h - 2 * frame}/>
        </g>
    )
}

/** Strokes in bundles of five, as large as the space allows. */
export function Tally({count, x, y, w, h, color}: {count: number; x: number; y: number; w: number; h: number; color: string}) {
    const bundles = Math.ceil(count / 5)
    let scale = 1
    while (scale > .2 && Math.floor(w / (52 * scale)) * Math.floor(h / (52 * scale)) < bundles) scale -= .05
    const columns = Math.floor(w / (52 * scale))
    return <>{Array.from({length: count}, (_, i) => {
        const bundle = Math.floor(i / 5), k = i % 5
        const left = x + (bundle % columns) * 52 * scale + 6 * scale, top = y + Math.floor(bundle / columns) * 52 * scale
        const j = (s: number) => wobble(i * 4 + s, 1.6) * scale
        const d = k < 4
            ? lineTo(left + k * 9 * scale + j(1), top + j(2), left + k * 9 * scale + j(3), top + 36 * scale + j(4))
            : lineTo(left - 6 * scale, top + 29 * scale + j(1), left + 34 * scale, top + 7 * scale + j(2))
        return <Stroke key={i} d={d} color={color} width={Math.max(1.2, 3 * scale)} at={i / count}/>
    })}</>
}

/** Around the mat there is room for this many strokes. */
const MAT_MARKS = 100

export const matPer = (beers: number, shots: number) => perStroke(beers + shots, MAT_MARKS)

/**
 * A beer mat around its middle, radius 158: strokes for beers and crosses for shots along the rim.
 * `value`: the figure in the middle, beers or, without any, shots.
 */
export function Mat({beers, shots, value, unit, more, paint, bold = false}: {
    beers: number; shots: number; value: string; unit: string
    /** Second line in the middle, where the shots have no place beside the mat. */
    more?: string
    paint: WrappedPaint
    /** For a small mat. */
    bold?: boolean
}) {
    const per = matPer(beers, shots)
    const strokes = beers && Math.max(1, Math.round(beers / per)), crosses = shots && Math.max(1, Math.round(shots / per))
    // A bundle is five strokes and a gap; everything moves together when the rim gets full
    const units = strokes * 3.9 + Math.floor(strokes / 5) * 3.9 + crosses * 8 + 12
    const step = Math.min(1, 350 / units)
    const width = (bold ? 3.6 : 2.6) * Math.max(.55, step)
    const total = strokes + crosses
    const at = (deg: number, r: number) => [Math.cos(deg * Math.PI / 180) * r, Math.sin(deg * Math.PI / 180) * r] as const
    let deg = -178
    const marks: ReactNode[] = []
    for (let i = 0; i < strokes; i++) {
        const k = i % 5
        if (k === 4) {
            marks.push(<Stroke key={i} d={lineTo(...at(deg + 1.7 * step, 124), ...at(deg - 13.500 * step, 143))} color={M.pencil} width={width} at={i / total}/>)
            deg += 9 * step
        } else {
            marks.push(<Stroke key={i} d={lineTo(...at(deg + wobble(i, .5), 121 + wobble(i + 90, 2)), ...at(deg + wobble(i + 180, .5), 146 + wobble(i + 270, 2)))}
                               color={M.pencil} width={width} at={i / total}/>)
            deg += (k === 3 ? 2.6 : 3.9) * step
        }
    }
    deg += 8 * step
    const arm = 6 * Math.max(.5, step)
    for (let i = 0; i < crosses; i++) {
        const [x, y] = at(deg, 134)
        marks.push(<Stroke key={`x${i}`} d={lineTo(x - arm, y - arm, x + arm, y + arm) + lineTo(x + arm, y - arm, x - arm, y + arm)}
                           color={M.red} width={width} at={(strokes + i) / total}/>)
        deg += 8 * step
    }
    return (
        <g>
            <circle r={158} fill={M.cream}/>
            <circle r={107} fill="none" stroke={paint.cloth} strokeWidth={3}/>
            <circle r={101} fill="none" stroke={paint.cloth} strokeWidth={1}/>
            <Line display size={more ? 98 : 116} max={180} least={20} y={more ? 18 : 30} textAnchor="middle" fill={paint.dark}>{value}</Line>
            <Line size={more ? 27 : 21} max={150} y={more ? 48 : 62} textAnchor="middle" fill={paint.cloth}>{unit}</Line>
            {more && <Line size={23} max={130} y={78} textAnchor="middle" fill={M.red}>{more}</Line>}
            {marks}
        </g>
    )
}
