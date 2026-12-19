/**
 * Browser error logging via Grafana Faro.
 *
 * Off unless the server has a collector configured (`GET /telemetry/config`); only then is the
 * Faro SDK chunk loaded. Payloads go to the app's own `/api/v1/telemetry/faro`, which forwards them
 * to Grafana Alloy — same origin, so no CORS and no collector key in the bundle.
 *
 * Privacy: members are identified by user id and role only, page URLs lose their query string and
 * hash (invite/reset tokens) and the TV scoreboard token is masked.
 */
import type {Faro, TransportItem} from '@grafana/faro-web-sdk'
import {api} from '@/api/client'
import {router} from '@/router'
import {useAppStore} from '@/store/app'
import type {User} from '@/types'

declare const __APP_VERSION__: string
declare const __BUILD_HASH__: string

export const TELEMETRY_ENDPOINT = '/api/v1/telemetry/faro'
const MAX_EARLY_ERRORS = 20

let faro: Faro | null = null
let started = false
const earlyErrors: Array<{error: Error; componentStack?: string}> = []

/** Strips query and hash and masks secret path segments, so no token ever leaves the device. */
export function scrubUrl(href: string): string {
    try {
        const url = new URL(href)
        return url.origin + viewName(url.pathname)
    } catch {
        return ''
    }
}

/** Low-cardinality view name for a pathname (the TV scoreboard path carries a secret token). */
export function viewName(pathname: string): string {
    return pathname.replace(/^\/tv\/[^/]+/, '/tv/:token') || '/'
}

/** Faro `beforeSend` hook: scrubs the page URL that every item carries in its meta. */
export function scrubItem<T extends TransportItem>(item: T): T {
    const page = item.meta?.page
    if (page?.url) item.meta = {...item.meta, page: {...page, url: scrubUrl(page.url)}}
    return item
}

function toError(value: unknown): Error {
    if (value instanceof Error) return value
    return new Error(String(value))
}

function applyUser(user: User | null) {
    if (!faro) return
    if (user) faro.api.setUser({id: String(user.id), attributes: {role: user.role}})
    else faro.api.resetUser()
}

/**
 * React root error hook (`onCaughtError` / `onUncaughtError`): reports render crashes with their
 * component stack and keeps React's default console output.
 */
export function reportReactError(error: unknown, info: {componentStack?: string | null}) {
    const err = toError(error)
    const componentStack = info.componentStack ?? undefined
    if (faro) {
        faro.api.pushError(err, {context: componentStack ? {componentStack} : undefined})
        // The unpatched console keeps Faro's console capture from reporting the same error twice.
        faro.unpatchedConsole.error(error)
        return
    }
    if (started && earlyErrors.length < MAX_EARLY_ERRORS) earlyErrors.push({error: err, componentStack})
    console.error(error)
}

/** Loads and starts Faro when the server has telemetry enabled. Safe to call once at boot. */
export async function initTelemetry(): Promise<void> {
    if (started) return
    started = true
    let enabled = false
    try {
        enabled = (await api.getTelemetryConfig()).enabled
    } catch {
        // Offline or older server: no telemetry for this session.
    }
    if (!enabled) {
        started = false
        earlyErrors.length = 0
        return
    }

    const sdk = await import('@grafana/faro-web-sdk')
    faro = sdk.initializeFaro({
        url: TELEMETRY_ENDPOINT,
        app: {
            name: 'kegelkasse',
            version: __APP_VERSION__,
            release: __BUILD_HASH__,
            environment: import.meta.env.MODE,
        },
        // Only what helps debugging: errors, console errors/warnings, Web Vitals, sessions and views.
        instrumentations: [
            new sdk.ErrorsInstrumentation(),
            new sdk.WebVitalsInstrumentation(),
            new sdk.SessionInstrumentation(),
            new sdk.ViewInstrumentation(),
            new sdk.ConsoleInstrumentation(),
        ],
        consoleInstrumentation: {
            disabledLevels: [sdk.LogLevel.TRACE, sdk.LogLevel.DEBUG, sdk.LogLevel.LOG, sdk.LogLevel.INFO],
        },
        sessionTracking: {enabled: true, persistent: true},
        view: {name: viewName(window.location.pathname)},
        beforeSend: scrubItem,
    })

    for (const {error, componentStack} of earlyErrors.splice(0)) {
        faro.api.pushError(error, {context: componentStack ? {componentStack} : undefined})
    }

    applyUser(useAppStore.getState().user)
    useAppStore.subscribe((state, prev) => {
        if (state.user?.id !== prev.user?.id || state.user?.role !== prev.user?.role) applyUser(state.user)
    })

    router.subscribe('onResolved', ({toLocation}) => {
        faro?.api.setView({name: viewName(toLocation.pathname)})
    })
}

/** Test hook: forget the running instance. */
export function _resetTelemetryForTests() {
    faro = null
    started = false
    earlyErrors.length = 0
}
