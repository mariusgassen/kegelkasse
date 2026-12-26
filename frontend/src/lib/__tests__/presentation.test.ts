import {describe, expect, it} from 'vitest'
import type {WrappedSlide} from '@/types.ts'
import {matchSlides, splitSections, stepCount, viewAt} from '../presentation'

const slide = (over: Partial<WrappedSlide> = {}): WrappedSlide => ({
    heading: 'A', position: 0, kind: 'number', title: 'T', value: '1', caption: '', rows: [], media_url: null, basis: '', suggested: false, replaces: null, ...over,
})
const section = {heading: 'A', body: ''}

describe('splitSections', () => {
    it('splits at headings of any level and keeps the text before the first one', () => {
        expect(splitSections('Hallo\n\n# Der **Verein**\nEins\nZwei\r\n## Ende')).toEqual([
            {heading: '', body: 'Hallo'}, {heading: 'Der Verein', body: 'Eins\nZwei'}, {heading: 'Ende', body: ''},
        ])
        expect(splitSections('  \n')).toEqual([])
    })
})

describe('matchSlides', () => {
    const sections = splitSections('# A\n# Neu\n# C')
    it('goes by heading, then by place, and keeps what fits nowhere', () => {
        const [c, renamed, gone] = [slide({heading: 'C', position: 1}), slide({heading: 'B', position: 1}), slide({heading: 'X', position: 7})]
        expect(matchSlides(sections, [c, renamed, gone])).toEqual({bySection: [undefined, renamed, c], left: [gone]})
    })

    it('tells equal headings apart by their place', () => {
        const [first, second] = [slide({value: '1'}), slide({value: '2', position: 1})]
        expect(matchSlides(splitSections('# A\n# A'), [second, first]).bySection).toEqual([first, second])
    })
})

describe('viewAt', () => {
    it('shows the heading without a slide', () => {
        expect(viewAt({heading: '', body: 'x'}, 0, undefined, 0, 'Rückblick')).toMatchObject({kind: 'title', title: 'Rückblick', celebrate: false})
    })

    it('uncovers a ranking from the last place up, and gives nothing away before', () => {
        const s = slide({kind: 'ranking', caption: 'Wer sonst', rows: [{name: 'Eva', value: '9'}, {name: 'Udo', value: '5'}]})
        expect(stepCount(s)).toBe(3)
        const names = [0, 1, 2].map(step => viewAt(section, 0, s, step, '').rows.map(r => r.name))
        expect(names).toEqual([[null, null], [null, 'Udo'], ['Eva', 'Udo']])
        expect(JSON.stringify(viewAt(section, 0, s, 1, ''))).not.toMatch(/Eva|Wer sonst/)
        expect(viewAt(section, 0, s, 2, '')).toMatchObject({caption: 'Wer sonst', celebrate: true})
    })

    it('answers a question on the second step', () => {
        const s = slide({kind: 'question', value: 'Eva', caption: 'Klar'})
        expect(viewAt(section, 0, s, 0, '')).toMatchObject({value: null, caption: null, celebrate: false})
        expect(viewAt(section, 0, s, 1, '')).toMatchObject({value: 'Eva', caption: 'Klar', celebrate: true})
    })

    it('answers each of several questions before the next one', () => {
        const s = slide({kind: 'question', title: 'Wer?', value: 'Eva', caption: 'Klar', rows: [{name: 'Wann?', value: 'Mai'}]})
        expect(stepCount(s)).toBe(4)
        const views = [0, 1, 2, 3].map(step => viewAt(section, 0, s, step, ''))
        expect(views.map(v => [v.title, v.value, v.celebrate])).toEqual([
            ['Wer?', null, false], ['Wer?', 'Eva', true], ['Wann?', null, false], ['Wann?', 'Mai', true]])
        expect(JSON.stringify(views.slice(0, 2))).not.toMatch(/Wann|Mai|Klar/)
        expect(views[3]).toMatchObject({caption: 'Klar', rows: []})
    })
})
