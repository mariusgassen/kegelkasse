import {describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, within} from '@testing-library/react'
import {useState} from 'react'
import {ScoreEntry} from '../ScoreEntry'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))

const ROWS = [{key: 'p:1', label: 'Bine'}, {key: 'p:2', label: 'Andi'}]
const submit = vi.fn()

function Harness({initial = {}}: { initial?: Record<string, string> }) {
    const [values, setValues] = useState<Record<string, string>>(initial)
    return (
        <form onSubmit={submit}>
            <ScoreEntry rows={ROWS} values={values} onChange={(k, v) => setValues(p => ({...p, [k]: v}))}/>
            <output data-testid="values">{JSON.stringify(values)}</output>
        </form>
    )
}

const press = (...keys: string[]) => keys.forEach(k => fireEvent.click(screen.getByRole('button', {name: k})))
const values = () => JSON.parse(screen.getByTestId('values').textContent!)

describe('ScoreEntry', () => {
    it('types into the first row and moves on with one key', () => {
        render(<Harness/>)
        press('1', '2', 'score.next', '7', 'score.next')
        expect(values()).toEqual({'p:1': '12', 'p:2': '7'})
        expect(screen.getByRole('button', {name: /Bine/})).toHaveAttribute('aria-pressed', 'true')
    })

    it('replaces an existing result on the first key and appends afterwards', () => {
        render(<Harness initial={{'p:1': '9'}}/>)
        press('4', '5')
        expect(values()['p:1']).toBe('45')
    })

    it('jumps to the row that is tapped', () => {
        render(<Harness/>)
        fireEvent.click(screen.getByRole('button', {name: /Andi/}))
        press('3')
        expect(values()).toEqual({'p:2': '3'})
    })

    it('handles decimals once and deleting', () => {
        render(<Harness/>)
        press(',', '1', ',', '5', ',')
        expect(values()['p:1']).toBe('1.5')
        press('score.erase')
        expect(values()['p:1']).toBe('1.')
    })

    it('stops at seven characters', () => {
        render(<Harness/>)
        press('1', '2', '3', '4', '5', '6', '7', '8')
        expect(values()['p:1']).toBe('1234567')
    })

    it('takes a physical keyboard without submitting the form around it', () => {
        render(<Harness/>)
        const pad = screen.getByRole('group', {name: 'game.scores'})
        for (const key of ['4', '2', 'Enter', '8', 'Backspace']) fireEvent.keyDown(pad, {key})
        expect(values()).toEqual({'p:1': '42', 'p:2': ''})
        expect(submit).not.toHaveBeenCalled()
    })

    it('scrolls the row being filled in into view when moving on', () => {
        const scrolled: string[] = []
        const original = Element.prototype.scrollIntoView
        Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this.textContent ?? '') }
        try {
            render(<Harness/>)
            press('score.next')
            expect(scrolled[scrolled.length - 1]).toContain('Andi')
        } finally {
            Element.prototype.scrollIntoView = original
        }
    })

    it('shows values through a custom format, e.g. money, and names the pad', () => {
        render(<ScoreEntry rows={ROWS} values={{'p:1': '2.5'}} onChange={() => {}} label="Strafen"
                           format={v => (v ? `${v} €` : '–')}/>)
        expect(screen.getByRole('button', {name: /Bine/})).toHaveTextContent('2.5 €')
        expect(screen.getByRole('button', {name: /Andi/})).toHaveTextContent('–')
        expect(screen.getByRole('group', {name: 'Strafen'})).toBeInTheDocument()
    })

    it('fills a second column on the same pad, row by row', () => {
        function Two() {
            const [points, setPoints] = useState<Record<string, string>>({})
            const [money, setMoney] = useState<Record<string, string>>({})
            return <>
                <ScoreEntry rows={ROWS} values={points} onChange={(k, v) => setPoints(p => ({...p, [k]: v}))} label="Punkte"
                            extra={{label: 'Strafe', values: money, onChange: (k, v) => setMoney(p => ({...p, [k]: v})),
                                    format: v => (v ? `${v} €` : '–')}}/>
                <output data-testid="values">{JSON.stringify({points, money})}</output>
            </>
        }
        render(<Two/>)
        const tap = (pad: string, ...keys: string[]) => keys.forEach(k =>
            fireEvent.click(within(screen.getByRole('group', {name: pad})).getByRole('button', {name: k})))
        tap('Punkte', '9', 'score.next')
        tap('Strafe', '1', 'score.next')
        tap('Punkte', '4')
        expect(values()).toEqual({points: {'p:1': '9', 'p:2': '4'}, money: {'p:1': '1'}})
        expect(screen.getByRole('button', {name: 'Bine: Strafe'})).toHaveTextContent('1 €')
        // Tapping a cell jumps there
        fireEvent.click(screen.getByRole('button', {name: 'Andi: Strafe'}))
        expect(screen.getByRole('button', {name: 'Andi: Strafe'})).toHaveAttribute('aria-pressed', 'true')
        expect(screen.getByRole('group', {name: 'Strafe'})).toBeInTheDocument()
    })

    it('renders nothing without anyone to score', () => {
        const {container} = render(<ScoreEntry rows={[]} values={{}} onChange={() => {}}/>)
        expect(container).toBeEmptyDOMElement()
    })
})
