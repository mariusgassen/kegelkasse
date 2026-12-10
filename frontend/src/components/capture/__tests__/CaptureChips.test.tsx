/** The phone chips stay one scrolling row with the newest line first. */
import {describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, within} from '@testing-library/react'
import {CaptureChips} from '../CaptureChips.tsx'
import type {CaptureLine} from '../captureView.ts'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))

const line = (key: string, name: string, remove?: () => void): CaptureLine =>
    ({key, icon: '🎳', name, count: 1, value: 0.5, playerId: 1, remove})

describe('CaptureChips', () => {
    it('lists the newest line first in a single row that does not wrap', () => {
        render(<CaptureChips lines={[line('a', 'Gosse'), line('b', 'Bande'), line('c', 'Pudel')]}
                             multiPerson={false} nameOf={() => '?'}/>)
        const list = screen.getByRole('list', {name: 'capture.penalties'})
        expect(within(list).getAllByRole('listitem').map(li => li.textContent)).toEqual(['🎳Pudel…', '🎳Bande…', '🎳Gosse…'])
        expect(list.className).toContain('overflow-x-auto')
        expect(list.className).not.toContain('flex-wrap')
    })

    it('removes the tapped line', () => {
        const remove = vi.fn()
        render(<CaptureChips lines={[line('a', 'Gosse', remove), line('b', 'Bande')]}
                             multiPerson={false} nameOf={() => '?'}/>)
        fireEvent.click(screen.getByRole('button', {name: 'capture.remove: Gosse'}))
        expect(remove).toHaveBeenCalledOnce()
    })

    it('renders nothing without lines', () => {
        const {container} = render(<CaptureChips lines={[]} multiPerson={false} nameOf={() => '?'}/>)
        expect(container).toBeEmptyDOMElement()
    })
})
