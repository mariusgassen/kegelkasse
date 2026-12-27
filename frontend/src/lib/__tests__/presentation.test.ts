import {describe, expect, it} from 'vitest'
import type {WrappedSlide} from '@/types.ts'
import {carrySlides, countLost, fingerprint, insertSection, matchSlides, moveSection, sectionStart, splitSections, stepCount, viewAt} from '../presentation'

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

describe('carrySlides', () => {
    const places = (slides: WrappedSlide[]) => slides.map(s => [s.value, s.heading, s.position])

    it('follows a heading that is reworded, along with a title that repeats it', () => {
        const [next] = carrySlides('# A\nx\n# B', '# Neu\nx\n# B', [slide({title: 'A'})])
        expect(next).toMatchObject({heading: 'Neu', position: 0, title: 'Neu'})
    })

    it('leaves the next section alone when one is deleted, and finds the slide when it is pasted again', () => {
        const cut = carrySlides('# A\n# B\n# C', '# A\n# C', [slide({heading: 'B', position: 1})])
        expect(countLost(cut)).toBe(1)
        expect(matchSlides(splitSections('# A\n# C'), cut).bySection).toEqual([undefined, undefined])
        const back = carrySlides('# A\n# C', '# A\n# C\n# B', cut)
        expect(places(back)).toEqual([['1', 'B', 2]])
    })

    it('goes by the text when everything else changes', () => {
        const next = carrySlides('# A\nText eins\n# B', '# Start\n# B\n# Neu\nText eins', [slide({basis: fingerprint('Text eins')})])
        expect(places(next)).toEqual([['1', 'Neu', 2]])
    })

    it('tells equal headings apart when they move', () => {
        const slides = [slide({value: '1', basis: fingerprint('eins')}), slide({value: '2', position: 1, basis: fingerprint('zwei')})]
        expect(places(carrySlides('# A\neins\n# A\nzwei', '# X\n# A\neins\n# A\nzwei', slides))).toEqual([['1', 'A', 1], ['2', 'A', 2]])
    })

    it('never gives a detached slide to a section', () => {
        const next = carrySlides('# A', '# A\nx', [slide({detached: true})])
        expect(matchSlides(splitSections('# A\nx'), next).bySection).toEqual([undefined])
    })
})

describe('changing sections', () => {
    it('finds where one starts, even among equal ones', () => {
        const text = 'Hallo # A\r\n\r\n# A\r\nx\r\n# A\r\ny'
        expect([0, 1, 2].map(i => sectionStart(text, i))).toEqual([0, 11, 17])
    })

    it('moves one with its text', () => {
        expect(moveSection('Hallo\n# A\na\n\n# B\nb', 2, 1)).toBe('Hallo\n\n# B\nb\n\n# A\na')
    })

    it('inserts one with a heading like the others', () => {
        expect(insertSection('# Jahr\n## A\na\n## B', 2, 'Neu')).toBe('# Jahr\n\n## A\na\n\n## Neu\n\n## B')
        expect(insertSection('', 0, 'Neu')).toBe('# Neu')
        expect(insertSection('Hallo', 1, 'Neu')).toBe('Hallo\n\n# Neu')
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
