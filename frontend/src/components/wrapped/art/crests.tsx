import type {ReactNode} from 'react'
import {Ball, Crown, Pin} from '@/components/wrapped/art/kit.tsx'
import {MATERIAL as M} from '@/lib/wrappedPaint.ts'

export function Mug({line}: {line: string}) {
    return (
        <g transform="translate(-187 -232)">
            <path d="M214 226h20q14 0 14 14v24q0 14-14 14h-20" fill="none" stroke={line} strokeWidth={9}/>
            <path d="M134 204H216V292Q216 300 208 300H142Q134 300 134 292Z" fill={line}/>
            <path d="M142 222H208V292H142Z" fill={M.beer}/>
            <path d="M156 234V280M175 234V280M194 234V280" stroke={M.cream} strokeWidth={5} strokeLinecap="round" opacity={.75}/>
            <path d="M130 214a14 14 0 0 1 12-22a20 20 0 0 1 34-7a18 18 0 0 1 32 7a13 13 0 0 1 10 23q-6 6-13 2q-4 16-14 2q-8 8-16 0q-10 7-18 0q-14 9-27-5Z"
                  fill={M.foam} stroke={line} strokeWidth={3}/>
        </g>
    )
}

/** A trophy around its middle, 130 high. The cup's front is left free for a figure. */
export function Trophy({fill, line, base}: {fill: string; line: string; base: string}) {
    return (
        <g stroke={line} strokeWidth={4} strokeLinejoin="round">
            <path d="M-40 -46H-60Q-62 -4 -28 2M40 -46H60Q62 -4 28 2" fill="none" strokeWidth={9} strokeLinecap="round"/>
            <path d="M-9 14H9L13 40H-13Z" fill={fill}/>
            <path d="M-44 -62H44Q44 22 0 22Q-44 22 -44 -62Z" fill={fill}/>
            <path d="M-50 -66H50V-54H-50Z" fill={fill}/>
            <path d="M-34 40H34V64H-34Z" fill={base}/>
        </g>
    )
}

/** The bowler types' coats of arms, about 120 high around their middle. */
const CRESTS: Record<string, (line: string, accent: string) => ReactNode> = {
    beerbaron: line => <>
        <Mug line={line}/>
        <g transform="translate(-12 -59) scale(.62)"><Crown fill={M.cream} line={line}/></g>
    </>,
    sinner: line => <>
        <path d="M22 34Q58 44 54 6" fill="none" stroke={line} strokeWidth={5} strokeLinecap="round"/>
        <path d="M54 -10L64 8H44Z" fill={M.red} stroke={line} strokeWidth={3} strokeLinejoin="round"/>
        <g transform="translate(0 8) scale(1.2)"><Pin line={line} band={M.red}/></g>
        <path d="M-9 -40Q-26 -42 -25 -62Q-14 -54 -3 -45ZM9 -40Q26 -42 25 -62Q14 -54 3 -45Z" fill={M.red} stroke={line} strokeWidth={3} strokeLinejoin="round"/>
    </>,
    saint: (line, accent) => <>
        <path d="M-14 4Q-34 -34 -62 -22Q-60 -8 -50 -4Q-54 6 -42 10Q-42 20 -28 20ZM14 4Q34 -34 62 -22Q60 -8 50 -4Q54 6 42 10Q42 20 28 20Z"
              fill={M.foam} stroke={line} strokeWidth={3} strokeLinejoin="round"/>
        <g transform="translate(0 12) scale(1.1)"><Pin line={line}/></g>
        <ellipse cy={-50} rx={24} ry={7} fill="none" stroke={line} strokeWidth={9}/>
        <ellipse cy={-50} rx={24} ry={7} fill="none" stroke={accent} strokeWidth={4}/>
    </>,
    monarch: (line, accent) => <>
        <path d="M-20 -8Q-46 20 -44 60H44Q46 20 20 -8Z" fill={M.red} stroke={line} strokeWidth={3} strokeLinejoin="round"/>
        <g transform="translate(0 12) scale(1.1)"><Pin line={line}/></g>
        <g transform="translate(0 -46) scale(.6)"><Crown fill={accent} line={line}/></g>
    </>,
    champion: (line, accent) => <Trophy fill={accent} line={line} base={M.cream}/>,
    loyal: (line, accent) => <>
        <path d="M-34 -62H-8L12 -4H-14ZM34 -62H8L-12 -4H14Z" fill={M.red} stroke={line} strokeWidth={3} strokeLinejoin="round"/>
        <circle cy={22} r={38} fill={accent} stroke={line} strokeWidth={4}/>
        <circle cy={22} r={29} fill={M.cream} stroke={line} strokeWidth={2}/>
        <g transform="translate(0 22) scale(.5)"><Pin line={line}/></g>
    </>,
    oracle: (line, accent) => <>
        <path d="M-40 58Q-34 36 -22 34H22Q34 36 40 58Z" fill={accent} stroke={line} strokeWidth={4} strokeLinejoin="round"/>
        <circle cy={-10} r={50} fill={M.glass} stroke={line} strokeWidth={4}/>
        <g transform="translate(0 0) scale(.62)"><Pin line={line}/></g>
        <g transform="translate(0 -33) scale(.3)"><Crown fill={accent} line={line}/></g>
        <path d="M-36 -20Q-30 -42 -12 -47" fill="none" stroke={M.foam} strokeWidth={5} strokeLinecap="round"/>
    </>,
    allrounder: line => <>
        <g transform="translate(-26 -4) rotate(-14) scale(1.15)"><Pin line={line}/></g>
        <g transform="translate(28 -4) rotate(16) scale(1.15)"><Pin line={line}/></g>
        <g transform="translate(0 32)"><circle r={32} fill={M.foam}/><Ball r={29} color={line}/></g>
    </>,
}

export function Crest({type, line, accent}: {type: string; line: string; accent: string}) {
    return <>{(CRESTS[type] ?? CRESTS.allrounder)(line, accent)}</>
}
