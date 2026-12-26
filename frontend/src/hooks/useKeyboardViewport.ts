import {useEffect, useState} from 'react'

/**
 * The part of the screen the on-screen keyboard leaves visible, or null while it is closed.
 * The keyboard shrinks the *visual* viewport but (notably on iOS) not the layout viewport a fixed
 * overlay is sized to, so whatever sits at its bottom ends up behind the keyboard.
 */
export function useKeyboardViewport(active: boolean): {top: number; height: number} | null {
    const [viewport, setViewport] = useState<{top: number; height: number} | null>(null)
    useEffect(() => {
        const vv = window.visualViewport
        if (!active || !vv) return
        const update = () => setViewport(
            vv.height < window.innerHeight - 80 ? {top: vv.offsetTop, height: vv.height} : null)
        update()
        vv.addEventListener('resize', update)
        vv.addEventListener('scroll', update)
        return () => {
            vv.removeEventListener('resize', update)
            vv.removeEventListener('scroll', update)
            setViewport(null)
        }
    }, [active])
    return viewport
}
