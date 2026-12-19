import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import type {TransportItem} from '@grafana/faro-web-sdk'

const faroApi = {pushError: vi.fn(), setUser: vi.fn(), resetUser: vi.fn(), setView: vi.fn()}
const unpatchedError = vi.fn()
const initializeFaro = vi.fn((_config: unknown) => ({api: faroApi, unpatchedConsole: {error: unpatchedError}}))

vi.mock('@grafana/faro-web-sdk', () => {
    class Instrumentation {}
    return {
        initializeFaro,
        ErrorsInstrumentation: Instrumentation,
        WebVitalsInstrumentation: Instrumentation,
        SessionInstrumentation: Instrumentation,
        ViewInstrumentation: Instrumentation,
        ConsoleInstrumentation: Instrumentation,
        LogLevel: {TRACE: 'trace', DEBUG: 'debug', LOG: 'log', INFO: 'info', WARN: 'warn', ERROR: 'error'},
    }
})

const getTelemetryConfig = vi.fn()
vi.mock('@/api/client', () => ({api: {getTelemetryConfig: () => getTelemetryConfig()}}))

const routerSubscribe = vi.fn()
vi.mock('@/router', () => ({router: {subscribe: (...args: unknown[]) => routerSubscribe(...args)}}))

type Listener = (state: {user: unknown}, prev: {user: unknown}) => void
const storeState: {user: unknown} = {user: null}
const storeListeners: Listener[] = []
vi.mock('@/store/app', () => ({
    useAppStore: {
        getState: () => storeState,
        subscribe: (l: Listener) => storeListeners.push(l),
    },
}))

import {
    _resetTelemetryForTests,
    initTelemetry,
    reportReactError,
    scrubItem,
    scrubUrl,
    TELEMETRY_ENDPOINT,
    viewName,
} from '../telemetry'

beforeEach(() => {
    vi.stubGlobal('__APP_VERSION__', '1.2.3')
    vi.stubGlobal('__BUILD_HASH__', 'abc123')
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    _resetTelemetryForTests()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.clearAllMocks()
    storeState.user = null
    storeListeners.length = 0
})

describe('scrubUrl / viewName', () => {
    it('drops query strings and hashes that may carry invite or reset tokens', () => {
        expect(scrubUrl('https://kasse.example.de/?token=secret-invite#x')).toBe('https://kasse.example.de/')
        expect(scrubUrl('https://kasse.example.de/treasury?reset=abc')).toBe('https://kasse.example.de/treasury')
    })

    it('masks the TV scoreboard token', () => {
        expect(scrubUrl('https://kasse.example.de/tv/s3cr3t')).toBe('https://kasse.example.de/tv/:token')
        expect(viewName('/tv/s3cr3t/')).toBe('/tv/:token/')
        expect(viewName('/evening')).toBe('/evening')
        expect(viewName('')).toBe('/')
    })

    it('returns an empty string for unparsable URLs', () => {
        expect(scrubUrl('not a url')).toBe('')
    })

    it('scrubs the page URL in every transport item', () => {
        const item = {
            type: 'exception',
            payload: {},
            meta: {page: {url: 'https://kasse.example.de/?token=abc', id: 'p1'}},
        } as unknown as TransportItem
        expect(scrubItem(item).meta.page).toEqual({url: 'https://kasse.example.de/', id: 'p1'})
    })
})

describe('initTelemetry', () => {
    it('does not load the SDK when the server has telemetry disabled', async () => {
        getTelemetryConfig.mockResolvedValue({enabled: false})
        await initTelemetry()
        expect(initializeFaro).not.toHaveBeenCalled()
    })

    it('stays off when the config request fails (offline)', async () => {
        getTelemetryConfig.mockRejectedValue(new Error('offline'))
        await initTelemetry()
        expect(initializeFaro).not.toHaveBeenCalled()
    })

    it('starts Faro against the same-origin proxy and tracks user and views', async () => {
        storeState.user = {id: 7, role: 'admin', name: 'Anna', email: 'anna@example.de'}
        getTelemetryConfig.mockResolvedValue({enabled: true})
        await initTelemetry()

        expect(initializeFaro).toHaveBeenCalledTimes(1)
        const config = initializeFaro.mock.calls[0][0] as {url: string; app: {version: string}; beforeSend: unknown}
        expect(config.url).toBe(TELEMETRY_ENDPOINT)
        expect(config.app.version).toBe('1.2.3')
        expect(config.beforeSend).toBe(scrubItem)
        // Only id and role — never name or email
        expect(faroApi.setUser).toHaveBeenCalledWith({id: '7', attributes: {role: 'admin'}})

        storeListeners[0]({user: null}, {user: storeState.user})
        expect(faroApi.resetUser).toHaveBeenCalled()

        const [event, onResolved] = routerSubscribe.mock.calls[0]
        expect(event).toBe('onResolved')
        onResolved({toLocation: {pathname: '/tv/abc'}})
        expect(faroApi.setView).toHaveBeenCalledWith({name: '/tv/:token'})
    })

    it('only initialises once', async () => {
        getTelemetryConfig.mockResolvedValue({enabled: true})
        await Promise.all([initTelemetry(), initTelemetry()])
        expect(getTelemetryConfig).toHaveBeenCalledTimes(1)
        expect(initializeFaro).toHaveBeenCalledTimes(1)
    })
})

describe('reportReactError', () => {
    it('only logs to the console while telemetry is off', () => {
        const err = new Error('render crash')
        reportReactError(err, {componentStack: '\n  at Page'})
        expect(console.error).toHaveBeenCalledWith(err)
        expect(faroApi.pushError).not.toHaveBeenCalled()
    })

    it('reports errors raised before the SDK finished loading', async () => {
        let resolveConfig: (v: {enabled: boolean}) => void = () => {}
        getTelemetryConfig.mockReturnValue(new Promise(r => { resolveConfig = r }))
        const pending = initTelemetry()
        const early = new Error('early crash')
        reportReactError(early, {componentStack: '\n  at Boot'})
        resolveConfig({enabled: true})
        await pending
        expect(faroApi.pushError).toHaveBeenCalledWith(early, {context: {componentStack: '\n  at Boot'}})
    })

    it('pushes render crashes with their component stack once Faro runs', async () => {
        getTelemetryConfig.mockResolvedValue({enabled: true})
        await initTelemetry()
        reportReactError('boom', {componentStack: '\n  at Widget'})
        const [error, options] = faroApi.pushError.mock.calls[0]
        expect(error).toBeInstanceOf(Error)
        expect((error as Error).message).toBe('boom')
        expect(options).toEqual({context: {componentStack: '\n  at Widget'}})
        expect(unpatchedError).toHaveBeenCalledWith('boom')
        expect(console.error).not.toHaveBeenCalled()
    })
})
