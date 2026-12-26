import {useCallback, useEffect, useRef} from 'react'
import {router} from '@/router'
import {vereinArea} from '@/lib/verein'

const historyIndex = () => (router.state.location.state as {__TSR_index?: number} | undefined)?.__TSR_index

/**
 * The way back from an area to the Verein overview.
 *
 * If the user came from the overview, this goes back to that history entry, however many tabs they
 * opened since. Otherwise every return would add another entry, and the back gesture would swing
 * between area and overview. After a direct link there is no such entry, so the overview is opened.
 */
export function useVereinReturn(): () => void {
    const overviewIndex = useRef<number | undefined>(undefined)

    useEffect(() => {
        const track = () => {
            const page = router.state.location.pathname.slice(1)
            const index = historyIndex()
            if (page === 'verein') overviewIndex.current = index
            else if (!vereinArea(page) || index === undefined || !(index > (overviewIndex.current ?? index))) {
                overviewIndex.current = undefined
            }
        }
        track()
        return router.subscribe('onResolved', track)
    }, [])

    return useCallback(() => {
        const steps = (overviewIndex.current ?? NaN) - (historyIndex() ?? NaN)
        if (steps < 0) router.history.go(steps)
        else router.navigate({to: '/verein'}).catch(() => {})
    }, [])
}
