import type {TvView, WrappedSlide} from '@/types.ts'

/** Longest heading the server takes. */
const HEADING_MAX = 200
/** Longest title of a slide the server takes. */
export const TITLE_MAX = 120

/** A part of the manuscript, presented in one go. */
export interface Section {
    /** Empty for the text before the first heading. */
    heading: string
    body: string
}

const HEADING = /^#{1,6}\s+(.*)$/

/** The sections, each with its part of the manuscript as written. */
function splitParts(text: string): (Section & {raw: string})[] {
    const parts: {heading: string; lines: string[]; raw: string[]}[] = [{heading: '', lines: [], raw: []}]
    for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
        const heading = HEADING.exec(line.trimEnd())
        if (heading) parts.push({heading: heading[1].replace(/[*`]/g, '').trim().slice(0, HEADING_MAX), lines: [], raw: [line]})
        else {
            parts[parts.length - 1].lines.push(line)
            parts[parts.length - 1].raw.push(line)
        }
    }
    return parts.map(p => ({heading: p.heading, body: p.lines.join('\n').trim(), raw: p.raw.join('\n').trim()})).filter(p => p.heading || p.body)
}

/** Splits the manuscript at its headings. */
export function splitSections(text: string): Section[] {
    return splitParts(text).map(({heading, body}) => ({heading, body}))
}

/** What the manuscript says in each section, heading included. */
export function sectionTexts(text: string): string[] {
    return splitParts(text).map(p => p.raw)
}

/** Where a section starts in the manuscript, counted in characters with plain line breaks. */
export function sectionStart(text: string, index: number): number {
    const plain = text.replace(/\r\n?/g, '\n')
    let [start, end] = [0, 0]
    for (const part of sectionTexts(text).slice(0, index + 1)) {
        start = plain.indexOf(part, end)
        end = start + part.length
    }
    return start
}

/** The list with one entry moved to another place. */
export function moved<T>(list: T[], from: number, to: number): T[] {
    const rest = list.filter((_, i) => i !== from)
    return [...rest.slice(0, to), list[from], ...rest.slice(to)]
}

/** The manuscript with a section moved to another place. */
export function moveSection(text: string, from: number, to: number): string {
    return moved(sectionTexts(text), from, to).join('\n\n')
}

/** The manuscript with a new, empty section at a place. Its heading is of the level used there. */
export function insertSection(text: string, at: number, heading: string): string {
    const parts = sectionTexts(text)
    const level = /^#{1,6}(?=\s)/.exec(parts[at] ?? parts[at - 1] ?? '')?.[0] ?? '#'
    return [...parts.slice(0, at), `${level} ${heading}`, ...parts.slice(at)].join('\n\n')
}

/** Place of a slide whose section is gone. It is found again only by heading or text. */
const NOWHERE = 99999

type Fits = (slide: WrappedSlide, section: Section, index: number, print: string) => boolean

const sameHeading: Fits = (s, {heading}) => s.heading === heading
const sameText: Fits = (s, _, __, print) => !!print && s.basis === print
const samePlace: Fits = (s, _, i) => s.position === i

/** Gives each section the first slide that fits, trying one way after the other. */
function assign(sections: Section[], slides: WrappedSlide[], ways: Fits[]) {
    const left = [...slides]
    const prints = sections.map(s => s.body && fingerprint(s.body))
    const bySection: (WrappedSlide | undefined)[] = sections.map(() => undefined)
    for (const fits of ways) sections.forEach((section, i) => {
        if (bySection[i]) return
        const found = left.findIndex(s => !s.detached && fits(s, section, i, prints[i]))
        if (found >= 0) bySection[i] = left.splice(found, 1)[0]
    })
    return {bySection, left}
}

/**
 * Finds each section's slide: by its heading or, after that was reworded, by its text or place. Slides
 * whose section is gone, or that were taken off it, are `left`.
 */
export function matchSlides(sections: Section[], slides: WrappedSlide[]) {
    return assign(sections, slides, [
        (...a) => sameHeading(...a) && sameText(...a), (...a) => sameHeading(...a) && samePlace(...a), sameHeading, sameText,
        (...a) => samePlace(...a) && !sections.some(x => x.heading === a[0].heading),
    ])
}

/** The slides to save, each with the heading and place its section has now. */
export function bindSlides(sections: Section[], bySection: (WrappedSlide | undefined)[], left: WrappedSlide[]): WrappedSlide[] {
    return [
        ...bySection.flatMap((s, i) => s ? [{...s, heading: sections[i].heading, position: i}] : []),
        ...left.map(s => ({...s, position: NOWHERE})),
    ]
}

/** How many slides lost their section to a change of the text. */
export function countLost(slides: WrappedSlide[]): number {
    return slides.filter(s => s.position === NOWHERE && !s.detached).length
}

/** Takes the slides along when the manuscript changes: each stays with its section, wherever that goes and whatever it is called. */
export function carrySlides(before: string, after: string, slides: WrappedSlide[]): WrappedSlide[] {
    const [old, now] = [splitSections(before), splitSections(after)]
    const count = (list: Section[], heading: string) => list.filter(s => s.heading === heading).length
    const known = matchSlides(old, slides)
    const {bySection, left} = assign(now, bindSlides(old, known.bySection, known.left), [
        (...a) => sameHeading(...a) && sameText(...a),
        (...a) => sameHeading(...a) && samePlace(...a),
        // Reworded in place: the old heading is gone, the new one was not there before
        (...a) => old.length === now.length && samePlace(...a) && !count(old, a[1].heading)
            && count(now, a[0].heading) < count(old, a[0].heading),
        sameHeading, sameText,
    ])
    // A title that repeats the heading follows it
    return bindSlides(now, bySection.map((s, i) =>
        s && s.title && s.title === old[s.position]?.heading ? {...s, title: now[i].heading.slice(0, TITLE_MAX)} : s), left)
}

/** Puts suggestions made for an earlier text next to the slides of the draft as it is now. */
export function addSuggestions(askedText: string, draft: {text: string; slides: WrappedSlide[]}, found: WrappedSlide[]): WrappedSlide[] {
    const asked = splitSections(askedText)
    const sections = splitSections(draft.text)
    const fresh = matchSlides(sections, carrySlides(askedText, draft.text,
        found.map(s => ({...s, basis: fingerprint(asked[s.position]?.body ?? '')})))).bySection
    const {bySection, left} = matchSlides(sections, draft.slides)
    return bindSlides(sections, bySection.map((old, i) => {
        const suggestion = fresh[i]
        return suggestion ? {...suggestion, replaces: acceptedSlide(old) ?? null} : old
    }), left)
}

/** Tells whether a section's text has changed. */
export function fingerprint(body: string): string {
    let hash = 5381
    for (const c of body.replace(/\s+/g, ' ').trim()) hash = (hash * 33 ^ c.codePointAt(0)!) >>> 0
    return hash.toString(36)
}

/** What is presented: a suggestion counts for nothing until it is accepted. */
export function acceptedSlide(slide: WrappedSlide | undefined): WrappedSlide | undefined {
    if (!slide?.suggested) return slide
    return slide.replaces ? {...slide.replaces, heading: slide.heading, position: slide.position} : undefined
}

/** Whether the section reads differently than when its slide was made. */
export function isOutdated(section: Section, slide: WrappedSlide | undefined): boolean {
    return !!slide?.basis && !slide.suggested && slide.basis !== fingerprint(section.body)
}

/** How many slides no longer go with the manuscript. */
export function countOutdated(text: string, slides: WrappedSlide[]): number {
    const sections = splitSections(text)
    const {bySection} = matchSlides(sections, slides)
    return sections.filter((s, i) => isOutdated(s, bySection[i])).length
}

/** The questions of a slide, each with its answer. */
export function questionsOf(slide: WrappedSlide): { name: string; value: string }[] {
    return [{name: slide.title, value: slide.value}, ...slide.rows]
}

/** How many taps a section takes: showing the slide, then uncovering it bit by bit. */
export function stepCount(slide: WrappedSlide | undefined): number {
    if (slide?.kind === 'question') return 2 * questionsOf(slide).length
    return slide?.kind === 'ranking' ? slide.rows.length + 1 : 1
}

/** What everybody may see at a step. Nothing still covered is in it, not even as a hint. */
export function viewAt(section: Section, index: number, slide: WrappedSlide | undefined, step: number, fallback: string): TvView {
    const view: TvView = {
        slide: index, kind: 'title', title: section.heading || fallback, value: null, caption: null, rows: [], media_url: null, celebrate: false,
    }
    if (!slide) return view
    const done = step >= stepCount(slide) - 1
    if (slide.kind === 'question') { // one after the other, each answered before the next
        const {name, value} = questionsOf(slide)[Math.floor(step / 2)]
        const answered = step % 2 === 1
        return {...view, kind: slide.kind, title: name, value: answered ? value : null, caption: done ? slide.caption || null : null, celebrate: answered}
    }
    return {
        ...view, kind: slide.kind, title: slide.title || view.title,
        value: done ? slide.value || null : null,
        caption: done ? slide.caption || null : null,
        rows: slide.rows.map((r, i) => i >= slide.rows.length - step ? r : {name: null, value: null}),
        media_url: slide.media_url,
        celebrate: done && slide.kind === 'ranking',
    }
}
