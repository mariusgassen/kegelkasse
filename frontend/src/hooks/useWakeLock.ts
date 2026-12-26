import {useEffect} from 'react'

/**
 * Keeps the screen on while the component is mounted (Screen Wake Lock API).
 *
 * The browser drops the lock whenever the page is hidden, so it is requested again once the page is
 * visible. It may also refuse one: in battery saver mode, or in Safari until the page has been
 * tapped. That stays silent, and the next tap simply tries again.
 */
export function useWakeLock() {
    useEffect(() => {
        if (!('wakeLock' in navigator)) return
        let active = true
        let held: WakeLockSentinel | null = null
        const isHeld = () => held !== null && !held.released

        async function acquire() {
            if (isHeld() || document.visibilityState !== 'visible') return
            try {
                const lock = await navigator.wakeLock.request('screen')
                // Unmounted meanwhile, or an overlapping request was faster
                if (!active || isHeld()) await lock.release()
                else held = lock
            } catch {
                // Refused: the screen behaves as it would without a lock
            }
        }

        acquire()
        document.addEventListener('visibilitychange', acquire)
        document.addEventListener('click', acquire, true)
        return () => {
            active = false
            document.removeEventListener('visibilitychange', acquire)
            document.removeEventListener('click', acquire, true)
            held?.release().catch(() => {})
        }
    }, [])
}
