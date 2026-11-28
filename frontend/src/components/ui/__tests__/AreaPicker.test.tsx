import {describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen} from '@testing-library/react'
import {AreaPicker} from '../AreaPicker'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))

const items = [{id: 'a', label: 'First'}, {id: 'b', label: 'Second'}]

describe('AreaPicker', () => {
    it('shows the chosen entry and hands over another one', () => {
        const onChange = vi.fn()
        render(<AreaPicker label="Area" items={items} value="b" onChange={onChange}/>)
        const picker = screen.getByRole('button', {name: /Area/})
        expect(picker).toHaveTextContent('Second')
        fireEvent.click(picker)
        fireEvent.click(screen.getByRole('button', {name: 'First'}))
        expect(onChange).toHaveBeenCalledWith('a')
    })

    it('names no entry while the chosen one is not in the list', () => {
        render(<AreaPicker label="Area" items={items} value="z" onChange={vi.fn()}/>)
        const picker = screen.getByRole('button', {name: /Area/})
        expect(picker).not.toHaveTextContent('First')
        fireEvent.click(picker)
        expect(document.querySelector('[aria-current]')).toBeNull()
    })

    it('copes with an empty list', () => {
        render(<AreaPicker label="Area" items={[]} value="a" onChange={vi.fn()}/>)
        expect(screen.getByRole('button', {name: /Area/})).toHaveTextContent('–')
    })
})
