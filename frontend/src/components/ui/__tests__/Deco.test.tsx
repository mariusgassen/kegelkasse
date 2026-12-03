import {render, renderHook} from '@testing-library/react'
import {afterEach, describe, expect, it} from 'vitest'
import {useAppStore} from '@/store/app'
import {Deco, useDeco} from '../Deco.tsx'

describe('Deco', () => {
    afterEach(() => useAppStore.setState({user: null}))

    it('hides the emoji from screen readers and marks it for the new design to drop', () => {
        const {container} = render(<Deco>🎲 </Deco>)
        const span = container.querySelector('.kce-deco')
        expect(span?.getAttribute('aria-hidden')).toBe('true')
    })
    it('prefixes plain strings in the classic design only', () => {
        expect(renderHook(() => useDeco()).result.current('⬆')).toBe('')
        useAppStore.setState({user: {ui_design: 'classic'} as never})
        expect(renderHook(() => useDeco()).result.current('⬆')).toBe('⬆ ')
    })
})
