import {render} from '@testing-library/react'
import {describe, expect, it} from 'vitest'
import {Empty} from '../Empty.tsx'

describe('Empty', () => {
    it('is one quiet line', () => {
        const {container} = render(<Empty text="Nichts da"/>)
        expect(container.querySelector('p')?.textContent).toBe('Nichts da')
    })
})
