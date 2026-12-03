import {render, screen} from '@testing-library/react'
import {afterEach, describe, expect, it} from 'vitest'
import {useAppStore} from '@/store/app'
import {Empty} from '../Empty.tsx'

describe('Empty', () => {
    afterEach(() => useAppStore.setState({user: null}))

    it('is one quiet line in the new design, with or without an icon', () => {
        const {container} = render(<Empty icon="🎳" text="Nichts da"/>)
        expect(screen.queryByText('🎳')).toBeNull()
        expect(container.querySelector('p')?.textContent).toBe('Nichts da')
    })
    it('keeps the large glyph in the classic design', () => {
        useAppStore.setState({user: {ui_design: 'classic'} as never})
        render(<Empty icon="🎳" text="Nichts da"/>)
        expect(screen.getByText('🎳')).toBeTruthy()
    })
    it('renders a one-line inline note without an icon', () => {
        const {container} = render(<Empty text="Nichts da"/>)
        expect(container.querySelector('p')?.textContent).toBe('Nichts da')
        expect(container.querySelector('.text-4xl')).toBeNull()
    })
})
