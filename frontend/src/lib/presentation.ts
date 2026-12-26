import type {TvView, WrappedSlide} from '@/types.ts'

/** Longest heading the server takes. */
const HEADING_MAX = 200

/** A part of the manuscript, presented in one go. */
export interface Section {
    /** Empty for the text before the first heading. */
    heading: string
    body: string
}

/** Splits the manuscript at its headings. */
export function splitSections(text: string): Section[] {
    const sections: Section[] = [{heading: '', body: ''}]
    for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
        const heading = /^#{1,6}\s+(.*)$/.exec(line.trimEnd())
        if (heading) sections.push({heading: heading[1].replace(/[*`]/g, '').trim().slice(0, HEADING_MAX), body: ''})
        else sections[sections.length - 1].body += `${line}\n`
    }
    return sections.map(s => ({...s, body: s.body.trim()})).filter(s => s.heading || s.body)
}

/**
 * Finds each section's slide: by its heading or, after that was reworded, by its place. Slides whose
 * section is gone are `left`.
 */
export function matchSlides(sections: Section[], slides: WrappedSlide[]) {
    const left = [...slides]
    const take = (fits: (s: WrappedSlide) => boolean) => {
        const i = left.findIndex(fits)
        return i < 0 ? undefined : left.splice(i, 1)[0]
    }
    const found = sections.map(({heading}, i) =>
        take(s => s.heading === heading && s.position === i) ?? take(s => s.heading === heading))
    return {bySection: found.map((slide, i) => slide ?? take(s => s.position === i && !sections.some(x => x.heading === s.heading))), left}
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
