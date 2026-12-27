import type {ReactNode} from 'react'
import {Crest, Trophy} from '@/components/wrapped/art/crests.tsx'
import {Ball, breakText, Crown, fitText, Line, Mat, matPer, perStroke, Pin, Slate, Stroke, Tally, vars, widthOf, wobble} from '@/components/wrapped/art/kit.tsx'
import {say, type WrappedArt, type WrappedCard, type WrappedT, type WrappedText} from '@/lib/wrapped.ts'
import {MATERIAL as M, type WrappedPaint} from '@/lib/wrappedPaint.ts'

/** Every picture is drawn on a stage of this size; its background goes on beyond it on all sides. */
export const STAGE = {width: 360, height: 500}
const FAR = 2000

interface SceneProps {
    card: WrappedCard
    /** The card's figure, on its way up while it counts. */
    value: string
    paint: WrappedPaint
    t: WrappedT
}

/** The lane from the bowler's place, up to the horizon at `y`. */
export function Lane({paint, y = 170}: {paint: WrappedPaint; y?: number}) {
    const spread = FAR * .64
    return (
        <g>
            <rect x={-FAR} y={-FAR} width={2 * FAR} height={2 * FAR} fill={paint.accent}/>
            <path d={`M108 ${y}H252L${252 + spread} ${y + FAR}H${108 - spread}Z`} fill={paint.accentHi}/>
            <path d={`M${-FAR} ${y}H${FAR}${Array.from({length: 9}, (_, i) => `M${108 + i * 18} ${y}L${108 + i * 18 + (i - 4) / 4 * spread} ${y + FAR}`).join('')}`}
                  stroke={paint.accentLo} strokeWidth={1.4} fill="none"/>
        </g>
    )
}

export function SceneBackground({card, paint}: Pick<SceneProps, 'card' | 'paint'>) {
    if (card.art.kind === 'lane') return <Lane paint={paint}/>
    return (
        <g>
            <rect x={-FAR} y={-FAR} width={2 * FAR} height={2 * FAR} fill={paint.tones[card.tone].bg}/>
            {card.tone === 'cloth' && (
                <path d={Array.from({length: 33}, (_, i) => `M${-FAR} ${-FAR + 5 + i * 126}H${FAR}`).join('')} stroke={paint.clothLo} strokeWidth={2} fill="none"/>
            )}
        </g>
    )
}

// Where the nine pins stand, and where the ball sends them: x, y, turn
const STANDING = [[180, 105], [155, 118], [205, 118], [130, 132], [180, 132], [230, 132], [155, 147], [205, 147], [180, 163]]
const FLYING = [[176, 53, -24], [98, 63, -62], [248, 47, 38], [44, 141, -104], [136, 141, -38], [318, 125, 74], [78, 221, -128], [284, 209, 112], [218, 131, 22]]

function LaneScene({card, value, paint, t}: SceneProps) {
    const {ink} = paint.tones[card.tone]
    return (
        <>
            {FLYING.map(([x, y, turn], i) => {
                // The way back to its place, seen from the turned pin
                const a = -turn * Math.PI / 180, dx = STANDING[i][0] - x, dy = STANDING[i][1] - y
                return (
                    <g key={i} transform={`translate(${x} ${y}) rotate(${turn})`}>
                        <g className="kce-scene-hit" style={vars({
                            '--turn': `${-turn}deg`, '--x': `${(dx * Math.cos(a) - dy * Math.sin(a)).toFixed(1)}px`,
                            '--y': `${(dx * Math.sin(a) + dy * Math.cos(a)).toFixed(1)}px`,
                        })}><Pin/></g>
                    </g>
                )
            })}
            <g transform="translate(180 197)"><g className="kce-scene-roll"><Ball r={36} color={paint.dark}/></g></g>
            <g className="kce-scene-late">
                <Line display size={148} max={328} x={180} y={430} textAnchor="middle" fill={ink}>{value}</Line>
                {card.sub && <Line size={20} max={328} x={180} y={476} textAnchor="middle" fill={ink}>{say(t, card.sub)}</Line>}
            </g>
        </>
    )
}

function BoardScene({art, value, paint, t}: SceneProps & {art: Extract<WrappedArt, {kind: 'board'}>}) {
    const per = perStroke(art.count, 300)
    return (
        <>
            <Slate x={14} y={8} w={332} h={468}>
                <Line display size={60} max={272} x={180} y={90} textAnchor="middle" fill={M.cream}>{value}</Line>
                <path d="M52 112Q170 104 308 111" stroke={paint.chalk} strokeWidth={4} strokeLinecap="round" fill="none"/>
                <Line size={19} max={264} x={48} y={158} fill={M.cream}>{say(t, art.label)}</Line>
                <Tally count={Math.max(1, Math.round(art.count / per))} x={48} y={180} w={264} h={per > 1 ? 150 : 172} color={M.cream}/>
                {per > 1 && <Line size={14} max={264} x={48} y={354} fill={M.cream}>{say(t, {key: 'wrapped.perStroke', vars: {n: per}})}</Line>}
                <g className="kce-scene-late">
                    {art.rows.map((row, i) => <SlateRow key={i} label={say(t, row.label)} value={rowValue(t, row.value)}
                                                        x={48} y={404 + i * 38} w={264} size={18} color={paint.chalk}/>)}
                </g>
            </Slate>
            <rect x={8} y={472} width={344} height={12} rx={3} fill={M.woodLight}/>
            <rect x={8} y={481} width={344} height={7} rx={2} fill={M.woodDark}/>
            <rect x={62} y={464} width={46} height={9} rx={3} fill={M.cream}/>
            <rect x={236} y={452} width={64} height={21} rx={4} fill={paint.accent}/>
            <rect x={236} y={464} width={64} height={9} rx={3} fill={paint.accentLo}/>
        </>
    )
}

export const rowValue = (t: WrappedT, value: string | WrappedText) => typeof value === 'string' ? value : say(t, value)

/** What it is on the left, how much on the right. The figure goes first where both do not fit. */
export function SlateRow({label, value, x, y, w, size, color}: {label: string; value: string; x: number; y: number; w: number; size: number; color: string}) {
    const right = fitText(value, size, w * .6)
    const taken = widthOf(right.text, right.size)
    return (
        <>
            <Line size={size} max={w - (value ? taken + size * .6 : 0)} least={size * .75} x={x} y={y} fill={M.cream}>{label}</Line>
            {value && <Line size={size} max={w * .6} x={x + w} y={y} textAnchor="end" fill={color}>{value}</Line>}
        </>
    )
}

function CrownScene({card, value, paint, t}: SceneProps) {
    const accentInk = paint.tones.cream.ink
    return (
        <>
            <path d={`M${-FAR} 436H${FAR}V${FAR}H${-FAR}Z`} fill={paint.accent}/>
            <g transform="translate(112 292) scale(3.300)"><Pin line={paint.dark}/></g>
            <g transform="translate(112 126) scale(1.250)"><g className="kce-scene-drop"><Crown fill={paint.accent} line={paint.dark}/></g></g>
            <Line display size={92} max={148} least={24} x={262} y={258} textAnchor="middle" fill={accentInk}>{value}</Line>
            {card.sub && <Line size={18} max={150} least={11} x={262} y={292} textAnchor="middle" fill={accentInk}>{say(t, card.sub)}</Line>}
        </>
    )
}

function SlipScene({card, art, value, paint, t}: SceneProps & {art: Extract<WrappedArt, {kind: 'slip'}>}) {
    const tips = Math.max(art.tips, art.hits, 1)
    const columns = Math.max(3, Math.ceil(Math.sqrt(tips * 1.6)))
    const cell = Math.min(62, 236 / columns, 150 / Math.ceil(tips / columns))
    const left = 180 - Math.min(tips, columns) * cell / 2
    return (
        <g transform="rotate(-4 180 240)">
            <rect x={39} y={31} width={290} height={432} rx={3} fill={paint.clothLo}/>
            <rect x={34} y={24} width={290} height={432} rx={3} fill={M.cream}/>
            <path d="M34 78H324" stroke={paint.accent} strokeWidth={10}/>
            <g transform="translate(180 54) scale(.42)"><Crown fill={paint.accent} line={paint.dark}/></g>
            <Line display size={110} max={250} x={180} y={196} textAnchor="middle" fill={paint.dark}>{value}</Line>
            {Array.from({length: tips}, (_, i) => {
                const x = left + (i % columns) * cell, y = 236 + Math.floor(i / columns) * cell, s = cell * .72
                return (
                    <g key={i}>
                        <rect x={x + cell * .14} y={y} width={s} height={s} rx={cell * .06} fill="none" stroke={paint.cloth} strokeWidth={Math.max(1.2, cell * .045)}/>
                        {i < art.hits && <Stroke d={`M${x + cell * .24} ${y + s * .52}L${x + cell * .44} ${y + s * .82}L${x + cell * .86} ${y + s * .04}`}
                                                 color={M.red} width={Math.max(2, cell * .1)} at={i / art.hits}/>}
                    </g>
                )
            })}
            {card.sub && <Line size={20} max={250} x={180} y={428} textAnchor="middle" fill={paint.dark}>{say(t, card.sub)}</Line>}
        </g>
    )
}

function CupScene({card, value, paint, t}: SceneProps) {
    const {ink} = paint.tones[card.tone]
    return (
        <>
            <path d={`M${-FAR} 404H${FAR}V${FAR}H${-FAR}Z`} fill={paint.accentHi}/>
            <path d={`M${-FAR} 404H${FAR}`} stroke={paint.accentLo} strokeWidth={2}/>
            <g className="kce-scene-rise">
                <g transform="translate(180 226) scale(2.750)"><Trophy fill={M.cream} line={paint.dark} base={paint.cloth}/></g>
                <Line display size={104} max={186} least={24} x={180} y={196} textAnchor="middle" fill={paint.dark}>{value}</Line>
            </g>
            {card.sub && <Line size={22} max={320} x={180} y={452} textAnchor="middle" fill={ink}>{say(t, card.sub)}</Line>}
        </>
    )
}

function MatScene({art, value, paint, t}: SceneProps & {art: Extract<WrappedArt, {kind: 'coaster'}>}) {
    const {beers, shots, evenings} = art
    const per = matPer(beers, shots)
    const lines = [
        beers > 0 && shots > 0 && say(t, {key: 'wrapped.shotsToo', vars: {n: shots.toLocaleString('de-DE')}}),
        evenings > 1 && say(t, {key: 'wrapped.onEvenings', vars: {n: evenings}}),
        per > 1 && say(t, {key: 'wrapped.perStroke', vars: {n: per}}),
    ].filter(l => typeof l === 'string')
    return (
        <>
            <g transform="translate(180 190)">
                <g className="kce-scene-slide">
                    <circle cx={3} cy={6} r={158} fill={paint.clothLo}/>
                    <Mat beers={beers} shots={shots} value={value} unit={t(beers ? 'wrapped.beer' : 'wrapped.shots')} paint={paint}/>
                </g>
            </g>
            <g transform="translate(298 424)">
                <g className="kce-scene-push">
                    <circle cx={8} cy={10} r={76} fill={paint.clothLo}/>
                    <circle r={74} fill={M.glass}/><circle r={68} fill={M.beer}/><circle r={63} fill={M.foam}/>
                    <g fill="none" stroke={M.bubble} strokeWidth={2}>
                        {[[-25, -25, 8], [2, -37, 5], [24, -16, 10], [-10, 9, 6], [18, 20, 7], [-32, 12, 4], [4, 38, 5]].map(([x, y, r]) =>
                            <circle key={x} cx={x} cy={y} r={r}/>)}
                    </g>
                </g>
            </g>
            {lines.map((line, i) => <Line key={i} size={i ? 16 : 20} max={196} x={20} y={424 + i * 26} fill={M.cream}>{line}</Line>)}
        </>
    )
}

const PATCHES = [[92, 256, 34, -14], [270, 252, 36, 10], [92, 356, 36, 12], [272, 358, 32, -8], [180, 388, 26, 6], [44, 306, 19, -20], [318, 304, 18, 16], [136, 214, 18, 20], [226, 212, 19, -12]]

function SuitcaseScene({card, art, value, paint, t}: SceneProps & {art: Extract<WrappedArt, {kind: 'suitcase'}>}) {
    const fills = [paint.accent, M.cream, paint.cloth, M.red]
    return (
        <g transform="translate(0 -48)">
            <path d="M126 176V138Q126 118 146 118H214Q234 118 234 138V176" fill="none" stroke={M.woodDark} strokeWidth={14}/>
            <rect x={14} y={170} width={332} height={250} rx={22} fill={M.wood}/>
            <path d="M54 170V420M306 170V420" stroke={M.woodDark} strokeWidth={12}/>
            {[[14, 170, 0], [346, 170, 90], [346, 420, 180], [14, 420, 270]].map(([x, y, turn]) =>
                <path key={turn} d="M0 30V22Q0 0 22 0H30Q30 30 0 30Z" transform={`translate(${x} ${y}) rotate(${turn})`} fill={M.woodLight}/>)}
            {/* The middle one carries the figure, the others are the rest of them */}
            {PATCHES.slice(0, Math.max(0, art.count - 1)).map(([x, y, r, turn], i) => (
                <g key={i} transform={`translate(${x} ${y}) rotate(${turn})`}>
                    <g className="kce-scene-stick" style={vars({'--at': i / PATCHES.length})}>
                        <circle r={r} fill={M.foam}/><circle r={r * .86} fill={fills[i % fills.length]}/>
                        <g transform={`scale(${r / 64})`}><Pin line={paint.dark}/></g>
                    </g>
                </g>
            ))}
            <g transform="translate(180 296)">
                <g className="kce-scene-pop"><circle r={66} fill={M.foam}/><circle r={59} fill="none" stroke={paint.cloth} strokeWidth={3}/>
                    <Line display size={66} max={98} least={14} y={22} textAnchor="middle" fill={paint.dark}>{value}</Line></g>
            </g>
            {card.sub && <Line size={20} max={326} least={13} x={180} y={466} textAnchor="middle" fill={M.cream}>{say(t, card.sub)}</Line>}
        </g>
    )
}

function TicketScene({card, art, value, paint, t}: SceneProps & {art: Extract<WrappedArt, {kind: 'ticket'}>}) {
    const ink = paint.onAccent
    return (
        <g className="kce-scene-slide">
            <g transform="rotate(-5 180 240)">
                <path d={`M24 60H336V${value ? 296 : 330}a16 16 0 0 0 0 32V430H24V${value ? 328 : 362}a16 16 0 0 0 0 -32Z`} fill={paint.accent}/>
                <path d={`M50 ${value ? 312 : 346}H312`} stroke={ink} strokeWidth={2.500} strokeDasharray="7 8"/>
                {/* The coach */}
                <g transform="translate(180 146)">
                    <path d="M-104 34V-34Q-104 -48 -90 -48H78Q92 -48 97 -34L108 4V34Z" fill={paint.dark}/>
                    <path d="M-92 -34H-58V-6H-92ZM-50 -34H-16V-6H-50ZM-8 -34H26V-6H-8ZM34 -34H60V-6H34ZM68 -34H84L93 -6H68Z" fill={M.cream}/>
                    <path d="M-104 8H108V16H-104Z" fill={paint.accent}/>
                    {[-62, 64].map(x => <g key={x}><circle cx={x} cy={36} r={19} fill={paint.dark} stroke={paint.accent} strokeWidth={4}/><circle cx={x} cy={36} r={7} fill={M.cream}/></g>)}
                </g>
                <Line display size={48} max={264} least={20} x={180} y={266} textAnchor="middle" fill={ink}>{art.destination}</Line>
                {value && <Line display size={42} max={264} x={180} y={374} textAnchor="middle" fill={ink}>{value}</Line>}
                {card.sub && <Line size={18} max={264} x={180} y={404} textAnchor="middle" fill={ink}>{say(t, card.sub)}</Line>}
                {!value && <g transform="translate(180 394) scale(.5)"><Ball r={36} color={paint.dark}/></g>}
            </g>
        </g>
    )
}

// The pins' places from above, the front one first
const PLACES = [[0, 2], [-1, 1], [1, 1], [-2, 0], [0, 0], [2, 0], [-1, -1], [1, -1], [0, -2]]

function PinsScene({card, art, value, paint, t}: SceneProps & {art: Extract<WrappedArt, {kind: 'pins'}>}) {
    const {ink} = paint.tones[card.tone]
    return (
        <>
            <path d="M180 6L328 154L180 302L32 154Z" fill={paint.accentHi} stroke={paint.accentLo} strokeWidth={2}/>
            {PLACES.map(([x, y], i) => (
                <g key={i} transform={`translate(${180 + x * 49} ${154 + y * 49})`}>
                    <circle r={21} fill="none" stroke={ink} strokeWidth={3}/>
                    {i < art.down && <g className="kce-scene-stick" style={vars({'--at': i / 9})}><circle r={21} fill={ink}/><circle r={7} fill={paint.accentHi}/></g>}
                </g>
            ))}
            <Line display size={104} max={330} x={180} y={430} textAnchor="middle" fill={ink}>{value}</Line>
            {card.sub && <Line size={20} max={330} x={180} y={470} textAnchor="middle" fill={ink}>{say(t, card.sub)}</Line>}
        </>
    )
}

function LadderScene({card, art, value, paint, t}: SceneProps & {art: Extract<WrappedArt, {kind: 'ladder'}>}) {
    const rungs = Math.min(16, Math.max(2, art.of))
    const own = Math.round((Math.min(art.rank, art.of) - 1) / Math.max(1, art.of - 1) * (rungs - 1))
    const gap = 340 / (rungs - 1)
    const y = (i: number) => 112 + i * gap
    return (
        <>
            <path d={`M${-FAR} 478H${FAR}V${FAR}H${-FAR}Z`} fill={paint.cloth}/>
            <path d="M196 78L188 478M316 78L324 478" stroke={M.wood} strokeWidth={14} strokeLinecap="round"/>
            {Array.from({length: rungs}, (_, i) => (
                <path key={i} d={`M194 ${y(i)}H318`} stroke={i === own ? paint.accent : M.woodLight} strokeWidth={Math.min(12, gap * .5)}/>
            ))}
            <g transform={`translate(256 ${y(own) - 42})`}><g className="kce-scene-climb"><Pin line={paint.dark} band={M.red}/></g></g>
            <Line display size={112} max={150} least={30} x={92} y={270} textAnchor="middle" fill={M.cream}>{value}</Line>
            {card.sub && <Line size={26} max={150} x={92} y={312} textAnchor="middle" fill={M.cream}>{say(t, card.sub)}</Line>}
        </>
    )
}

function CalendarScene({card, value, paint, t}: SceneProps) {
    return (
        <>
            <rect x={45} y={51} width={280} height={330} rx={10} fill={M.pinShade}/>
            <rect x={40} y={44} width={280} height={330} rx={10} fill={M.foam}/>
            <path d="M40 122V54Q40 44 50 44H310Q320 44 320 54V122Z" fill={M.red}/>
            {[96, 180, 264].map(x => <g key={x}><circle cx={x} cy={70} r={8} fill={paint.dark}/><path d={`M${x} 28V68`} stroke={paint.dark} strokeWidth={7} strokeLinecap="round"/></g>)}
            <g className="kce-scene-rise"><Line display size={168} max={250} x={180} y={306} textAnchor="middle" fill={paint.dark}>{value}</Line></g>
            <path d="M320 336L282 374H310Q320 374 320 364Z" fill={M.pinShade}/>
            {card.sub && <Line size={20} max={320} x={180} y={440} textAnchor="middle" fill={paint.dark}>{say(t, card.sub)}</Line>}
        </>
    )
}

function BadgeScene({card, value, paint, t}: SceneProps) {
    return (
        <g className="kce-scene-swing">
            <path d="M150 10L172 122M210 10L188 122" stroke={paint.accent} strokeWidth={16}/>
            <rect x={96} y={2} width={168} height={16} rx={8} fill={M.wood}/>
            <rect x={164} y={106} width={32} height={34} rx={6} fill={M.glass}/>
            <rect x={51} y={137} width={264} height={310} rx={18} fill={paint.clothLo}/>
            <rect x={48} y={130} width={264} height={310} rx={18} fill={M.cream}/>
            <rect x={150} y={146} width={60} height={12} rx={6} fill={paint.cloth}/>
            <path d="M48 372H312V422Q312 440 294 440H66Q48 440 48 422Z" fill={paint.accent}/>
            <Line display size={140} max={220} x={180} y={318} textAnchor="middle" fill={paint.dark}>{value}</Line>
            <Line size={26} max={230} x={180} y={415} textAnchor="middle" fill={paint.onAccent}>{t(card.headlineKey)}</Line>
        </g>
    )
}

/** The club's banner, hanging from (0, 0): 228 wide and 360 high at scale 1. */
export function Pennant({crest, title, line, fill, trim, ink, accent, paint}: {
    crest: string; title: string; line: string; fill: string; trim: string; ink: string; accent: string; paint: WrappedPaint
}) {
    // A long title takes two lines rather than small letters
    const lines = breakText(title, 35, 172, 26, true)
    return (
        <g>
            <path d="M0 -40L-106 0M0 -40L106 0" stroke={paint.dark} strokeWidth={2}/>
            <circle cy={-40} r={4} fill={paint.dark}/>
            <g className="kce-scene-unroll">
                <path d="M-114 0H114V302L0 372L-114 302Z" fill={trim}/>
                <path d="M-100 0H100V294L0 355L-100 294Z" fill={fill}/>
                <path d="M-92 0H92V289L0 345L-92 289Z" fill="none" stroke={ink} strokeWidth={1.500}/>
                {lines.map((l, i) => <Line key={i} display size={lines.length > 1 ? 29 : 35} max={172} y={(lines.length > 1 ? 218 : 232) + i * 32} textAnchor="middle" fill={ink}>{l}</Line>)}
                <Line size={18} max={140} least={11} y={lines.length > 1 ? 278 : 264} textAnchor="middle" fill={ink}>{line}</Line>
            </g>
            <g transform="translate(0 108) scale(1.150)"><g className="kce-scene-pop"><Crest type={crest} line={paint.dark} accent={accent}/></g></g>
            <rect x={-124} y={-5} width={248} height={11} rx={5.500} fill={M.wood}/>
            <circle cx={-124} cy={.5} r={8} fill={M.woodDark}/><circle cx={124} cy={.5} r={8} fill={M.woodDark}/>
        </g>
    )
}

const CONFETTI = [[34, 30], [318, 36], [22, 148], [338, 166], [30, 276], [330, 284], [24, 390], [340, 396], [58, 442], [300, 446]]

function PennantScene({card, art, paint, t, name}: SceneProps & {art: Extract<WrappedArt, {kind: 'pennant'}>; name: string}) {
    const bits = [paint.accent, paint.cloth, M.red, paint.dark]
    // The crests are drawn for light ground: dark lines on a dark banner would be lost
    const light = paint.onAccent === paint.dark
    const lines = card.sub ? breakText(say(t, card.sub), 23, 330, 17, true) : []
    return (
        <>
            {CONFETTI.map(([x, y], i) => (
                <g key={i} className="kce-scene-burst" style={vars({'--x': `${180 - x}px`, '--y': `${190 - y}px`})}>
                    <rect x={x - 5} y={y - 3} width={i % 3 ? 11 : 7} height={7} rx={1} transform={`rotate(${Math.round(wobble(i + 1, 80))} ${x} ${y})`} fill={bits[i % 4]}/>
                </g>
            ))}
            <g transform="translate(180 54)">
                <Pennant crest={art.crest} title={t(art.title.key)} line={name} paint={paint} ink={paint.dark}
                         fill={light ? paint.accent : M.foam} trim={light ? paint.cloth : paint.accent} accent={light ? M.cream : paint.accent}/>
            </g>
            {lines.map((line, i) => <Line key={i} display size={lines.length > 1 ? 18 : 23} max={330} x={180} y={(lines.length > 1 ? 464 : 476) + i * 24}
                                          textAnchor="middle" fill={paint.dark}>{line}</Line>)}
        </>
    )
}

/** The picture of a card. `name`: whose year it is, for the banner. */
export function Scene({name, ...props}: SceneProps & {name: string}): ReactNode {
    const {art} = props.card
    switch (art.kind) {
        case 'lane': return <LaneScene {...props}/>
        case 'board': return <BoardScene {...props} art={art}/>
        case 'crown': return <CrownScene {...props}/>
        case 'slip': return <SlipScene {...props} art={art}/>
        case 'cup': return <CupScene {...props}/>
        case 'coaster': return <MatScene {...props} art={art}/>
        case 'suitcase': return <SuitcaseScene {...props} art={art}/>
        case 'ticket': return <TicketScene {...props} art={art}/>
        case 'pins': return <PinsScene {...props} art={art}/>
        case 'ladder': return <LadderScene {...props} art={art}/>
        case 'calendar': return <CalendarScene {...props}/>
        case 'badge': return <BadgeScene {...props}/>
        case 'pennant': return <PennantScene {...props} art={art} name={name}/>
    }
}
