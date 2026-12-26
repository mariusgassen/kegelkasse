import {useEffect} from 'react'
import {activateNewWorker} from '@/lib/swActivate.ts'

const CHECK_MS = 10 * 60_000

/**
 * Whether a newer version of the app is ready to be loaded. A tablet that also has the app gets every page from
 * its service worker, so that has to be replaced first. Other screens compare their script with the server's.
 */
async function newVersionReady(): Promise<boolean> {
    const registration = await navigator.serviceWorker?.getRegistration()
    if (registration) return activateNewWorker(registration)
    const own = document.querySelector('script[type="module"][src]')?.getAttribute('src')
    const res = await fetch(window.location.pathname, {cache: 'no-store'})
    const page = res.ok ? await res.text() : ''
    return !!own && page.includes('<script') && !page.includes(own)
}

/**
 * Nobody taps "update" on a TV board, so it updates itself: on opening and every ten minutes, but not while
 * `busy`. Without this it would not know of anything that was added since.
 */
export function useBoardUpdate(busy: boolean) {
    useEffect(() => {
        if (busy) return
        let alive = true
        const check = () => {
            newVersionReady().then(ready => { if (ready && alive) window.location.reload() }).catch(() => {})
        }
        check()
        const id = setInterval(check, CHECK_MS)
        return () => {
            alive = false
            clearInterval(id)
        }
    }, [busy])
}
