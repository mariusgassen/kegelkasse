/**
 * Pages are code-split, so opening one can fail even though the app itself runs: the server no longer
 * has the files of an older version, or the connection is gone. These helpers tell the cases apart for
 * the router's error page (`components/PageError.tsx`).
 */
import {activateNewWorker} from '@/lib/swActivate'

/** What the error page says: only `update` claims that there is a new version. */
export type PageErrorKind = 'update' | 'offline' | 'general'

const CHECK_TIMEOUT_MS = 5_000
const ACTIVATE_TIMEOUT_MS = 8_000

// Chrome, Firefox, Safari, and Vite's own error for a missing stylesheet of a page
const LOAD_FAILURE = /^(Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS)/i

export class PageLoadError extends Error {
    constructor(page: string, cause: Error) {
        super(`Page "${page}" could not be loaded: ${cause.message}`)
        this.name = 'PageLoadError'
    }
}

export function isLoadFailure(error: unknown): boolean {
    return error instanceof PageLoadError || (error instanceof Error && LOAD_FAILURE.test(error.message))
}

/**
 * Runs a page's dynamic import and names its load failures. Without this, TanStack Router recognises the
 * browser's message and reloads the app once per tab session, unasked and without the error ever being
 * reported; as a `PageLoadError` it reaches the error page and the telemetry every time.
 */
export async function loadPage<T>(page: string, loader: () => Promise<T>): Promise<T> {
    try {
        return await loader()
    } catch (error) {
        throw isLoadFailure(error) ? new PageLoadError(page, error as Error) : error
    }
}

/** The app's entry script in a built index.html; its file name changes with every version. */
function entryScript(doc: Document): string | null {
    return doc.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute('src') ?? null
}

/** Why a page's files are missing: asks the server which version it has instead of guessing. */
export async function diagnoseLoadFailure(): Promise<PageErrorKind> {
    if (navigator.onLine === false) return 'offline'
    let html: string
    try {
        // The query keeps the service worker from answering with its own copy
        const response = await fetch(`/index.html?check=${Date.now()}`, {
            cache: 'no-store', signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
        })
        if (!response.ok) return 'general'
        html = await response.text()
    } catch {
        return 'offline'
    }
    const running = entryScript(document)
    const current = entryScript(new DOMParser().parseFromString(html, 'text/html'))
    return running && current && running !== current ? 'update' : 'general'
}

/**
 * Reloads on the member's request. After a load failure a waiting new version is activated first:
 * otherwise the old service worker would serve the old app again, with the same page missing.
 */
export async function reloadApp({activateUpdate}: {activateUpdate: boolean}): Promise<void> {
    if (activateUpdate) {
        try {
            const registration = await navigator.serviceWorker?.getRegistration()
            if (registration) {
                await Promise.race([
                    activateNewWorker(registration, ACTIVATE_TIMEOUT_MS),
                    new Promise(resolve => setTimeout(resolve, ACTIVATE_TIMEOUT_MS)),
                ])
            }
        } catch {
            // No usable service worker: the plain reload below still fetches the current app.
        }
    }
    window.location.reload()
}
