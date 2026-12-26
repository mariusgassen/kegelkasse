import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {diagnoseLoadFailure, isLoadFailure, loadPage, PageLoadError} from '../pageError'

const page = (entry: string) => `<html><head><script type="module" crossorigin src="/assets/${entry}.js"></script></head></html>`
const setOnline = (value: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value)

beforeEach(() => {
    const script = document.createElement('script')
    script.type = 'module'
    script.setAttribute('src', '/assets/index-old.js')
    document.head.append(script)
    setOnline(true)
})
afterEach(() => {
    document.head.innerHTML = ''
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('loadPage', () => {
    it.each([
        'Importing a module script failed.',
        'Failed to fetch dynamically imported module: https://x/assets/a.js',
        'error loading dynamically imported module: https://x/assets/a.js',
        'Unable to preload CSS for /assets/a.css',
    ])('names the load failure "%s"', async (message) => {
        const error = await loadPage('operator', () => Promise.reject(new TypeError(message))).catch(e => e)
        expect(error).toBeInstanceOf(PageLoadError)
        expect(error.message).toBe(`Page "operator" could not be loaded: ${message}`)
        expect(isLoadFailure(error)).toBe(true)
    })

    it('passes the page and any other error through', async () => {
        await expect(loadPage('stats', () => Promise.resolve('page'))).resolves.toBe('page')
        const crash = new TypeError('null is not an object')
        await expect(loadPage('stats', () => Promise.reject(crash))).rejects.toBe(crash)
        expect(isLoadFailure(crash)).toBe(false)
    })
})

describe('diagnoseLoadFailure', () => {
    const answer = (body: string, status = 200) =>
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, {status})))

    it('reports an update only when the server has another version', async () => {
        answer(page('index-new'))
        expect(await diagnoseLoadFailure()).toBe('update')
        answer(page('index-old'))
        expect(await diagnoseLoadFailure()).toBe('general')
    })

    it('claims no update for an error or a foreign page', async () => {
        answer('Bad gateway', 502)
        expect(await diagnoseLoadFailure()).toBe('general')
        answer('<html>Hotel-WLAN</html>')
        expect(await diagnoseLoadFailure()).toBe('general')
    })

    it('recognises a missing connection', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Load failed')))
        expect(await diagnoseLoadFailure()).toBe('offline')
        setOnline(false)
        answer(page('index-new'))
        expect(await diagnoseLoadFailure()).toBe('offline')
        expect(fetch).not.toHaveBeenCalled()
    })
})
