import {Line, Mat, Slate} from '@/components/wrapped/art/kit.tsx'
import {Lane, Pennant, rowValue, Scene, SceneBackground, SlateRow, STAGE} from '@/components/wrapped/art/scenes.tsx'
import {say, type WrappedCard, type WrappedT} from '@/lib/wrapped.ts'
import {MATERIAL as M, type WrappedPaint} from '@/lib/wrappedPaint.ts'

export type WrappedFormat = 'story' | 'square'

export interface PosterProps {
    format: WrappedFormat
    paint: WrappedPaint
    t: WrappedT
    /** "Year in Review 2026" */
    title: string
    /** Whose year it is. */
    name: string
    club: string
    /** The club's logo as a data URL: an SVG used as an image loads nothing by itself. */
    logo: string | null
}

export const POSTER_WIDTH = 360
/**
 * Stories keep clear of the top and bottom, where Instagram and WhatsApp lay their own controls.
 * `stage`: top edge and scale of a card's picture.
 */
const LAYOUT = {
    story: {height: 640, head: 82, headline: 106, stage: {y: 118, scale: .86}, foot: 566},
    square: {height: 360, head: 29, headline: 49, stage: {y: 58, scale: .555}, foot: 350},
}

export const posterHeight = (format: WrappedFormat) => LAYOUT[format].height

function Head({ink, y, title, club, logo}: {ink: string; y: number} & Pick<PosterProps, 'title' | 'club' | 'logo'>) {
    return (
        <>
            {logo && (
                <>
                    <clipPath id="club-logo"><circle cx={30} cy={y - 6} r={12}/></clipPath>
                    <image href={logo} x={18} y={y - 18} width={24} height={24} preserveAspectRatio="xMidYMid slice" clipPath="url(#club-logo)"/>
                </>
            )}
            <Line display size={18} max={logo ? 180 : 200} x={logo ? 50 : 20} y={y} fill={ink}>{title}</Line>
            <Line size={13} max={108} x={340} y={y} textAnchor="end" fill={ink}>{club}</Line>
        </>
    )
}

/** One card of the deck as an image of its own. */
export function CardPoster({card, ...props}: PosterProps & {card: WrappedCard}) {
    const {format, paint, t, name} = props
    const at = LAYOUT[format]
    const {ink} = paint.tones[card.tone]
    const x = (POSTER_WIDTH - STAGE.width * at.stage.scale) / 2
    return (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${POSTER_WIDTH} ${at.height}`}>
            <g transform={`translate(${x} ${at.stage.y}) scale(${at.stage.scale})`}><SceneBackground card={card} paint={paint}/></g>
            <g transform={`translate(${x} ${at.stage.y}) scale(${at.stage.scale})`}><Scene card={card} value={card.value} paint={paint} t={t} name={name}/></g>
            <Head {...props} ink={ink} y={at.head}/>
            <Line size={15} max={320} x={20} y={at.headline} fill={ink}>{`${name}: ${t(card.shareHeadlineKey ?? card.headlineKey)}`}</Line>
            {format === 'story' && <Line size={12} max={200} x={180} y={at.foot} textAnchor="middle" fill={ink}>Kegelkasse</Line>}
        </svg>
    )
}

/** The whole year on one image: banner, beer mat and a slate with every other figure. */
export function OverviewPoster({cards, ...props}: PosterProps & {cards: WrappedCard[]}) {
    const {format, paint, t, name} = props
    const at = LAYOUT[format]
    const story = format === 'story'
    const pennant = cards.map(c => c.art).find(a => a.kind === 'pennant')
    const drinks = cards.find(c => c.art.kind === 'coaster')
    const mat = drinks?.art.kind === 'coaster' ? drinks.art : null
    const rows = cards.flatMap(c => c.rows)

    // The slate is as high as its lines need, in the space beside or below the banner
    const slate = story ? {x: 16, w: 328, top: 340, room: 206} : {x: 170, w: 176, top: 48, room: 290}
    const step = Math.min(story ? 26 : 34, (slate.room - 20) / Math.max(1, rows.length))
    const h = step * rows.length + 20
    const top = story ? slate.top : slate.top + (slate.room - h) / 2
    const size = Math.min(story ? 14.500 : 11.500, step * .72)
    const pad = story ? 22 : 15
    const banner = story
        ? {x: mat ? 108 : 180, y: 124, scale: .55}
        : {x: rows.length ? 86 : 180, y: mat ? 74 : 100, scale: mat ? .41 : .56}
    const place = story ? {x: 278, y: 232, scale: .42} : {x: 86, y: 288, scale: .37}
    return (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${POSTER_WIDTH} ${at.height}`}>
            <Lane paint={paint} y={story ? 60 : 62}/>
            <Head {...props} ink={paint.onAccent} y={at.head}/>
            {pennant && (
                <g transform={`translate(${banner.x} ${banner.y}) scale(${banner.scale})`}>
                    <Pennant crest={pennant.crest} title={say(t, pennant.title)} line={name} paint={paint} fill={M.cream} trim={paint.dark} ink={paint.dark} accent={paint.accent}/>
                </g>
            )}
            {mat && drinks && (
                <g transform={`translate(${place.x} ${place.y}) scale(${place.scale})`}>
                    <circle cx={4} cy={8} r={158} fill={paint.accentLo}/>
                    <Mat {...mat} bold value={drinks.value} unit={t(mat.beers ? 'wrapped.beer' : 'wrapped.shots')} paint={paint}
                         more={mat.beers && mat.shots ? `${mat.shots.toLocaleString('de-DE')} ${t('wrapped.shots')}` : undefined}/>
                </g>
            )}
            {rows.length > 0 && (
                <Slate x={slate.x} y={top} w={slate.w} h={h} frame={7}>
                    {rows.map((row, i) => (
                        <SlateRow key={i} label={say(t, row.label)} value={rowValue(t, row.value)} x={slate.x + pad} w={slate.w - 2 * pad}
                                  y={top + 10 + step * (i + .5) + size * .35} size={size} color={paint.chalk}/>
                    ))}
                </Slate>
            )}
            {story && <Line size={12} max={200} x={180} y={at.foot} textAnchor="middle" fill={paint.onAccent}>Kegelkasse</Line>}
        </svg>
    )
}
