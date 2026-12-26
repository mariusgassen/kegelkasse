import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {act, renderHook} from '@testing-library/react'
import {useWakeLock} from '../useWakeLock'

function makeLock() {
    const lock = {released: false, release: vi.fn(async () => { lock.released = true })}
    return lock
}

let locks: ReturnType<typeof makeLock>[]
let visibility: DocumentVisibilityState
const request = vi.fn()

const setVisibility = (state: DocumentVisibilityState) => act(async () => {
    visibility = state
    document.dispatchEvent(new Event('visibilitychange'))
})
const tap = () => act(async () => { document.body.click() })
const mount = async () => {
    const hook = renderHook(() => useWakeLock())
    await act(async () => {})
    return hook
}

beforeEach(() => {
    locks = []
    visibility = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    request.mockReset().mockImplementation(async () => {
        const lock = makeLock()
        locks.push(lock)
        return lock
    })
    Object.defineProperty(navigator, 'wakeLock', {value: {request}, configurable: true})
})

afterEach(() => {
    vi.restoreAllMocks()
    Reflect.deleteProperty(navigator, 'wakeLock')
})

describe('useWakeLock', () => {
    it('requests a screen lock and does not repeat it while it is held', async () => {
        await mount()
        await tap()
        expect(request).toHaveBeenCalledTimes(1)
        expect(request).toHaveBeenCalledWith('screen')
    })

    it('requests a new lock when the page is visible again', async () => {
        await mount()
        locks[0].released = true // what the browser does on hiding the page
        await setVisibility('hidden')
        expect(request).toHaveBeenCalledTimes(1)
        await setVisibility('visible')
        expect(request).toHaveBeenCalledTimes(2)
    })

    it('releases the lock on unmount and stops listening', async () => {
        const {unmount} = await mount()
        unmount()
        expect(locks[0].release).toHaveBeenCalledTimes(1)
        await setVisibility('visible')
        await tap()
        expect(request).toHaveBeenCalledTimes(1)
    })

    it('releases a lock that is only granted after unmount', async () => {
        let grant!: (lock: unknown) => void
        request.mockReturnValueOnce(new Promise(resolve => { grant = resolve }))
        const {unmount} = await mount()
        unmount()
        const late = makeLock()
        await act(async () => grant(late))
        expect(late.release).toHaveBeenCalledTimes(1)
    })

    it('keeps only one of two overlapping locks', async () => {
        let grant!: (lock: unknown) => void
        request.mockReturnValueOnce(new Promise(resolve => { grant = resolve }))
        await mount()
        await tap()
        const second = makeLock()
        await act(async () => grant(second))
        expect(second.release).toHaveBeenCalledTimes(1)
        expect(locks[0].released).toBe(false)
    })

    it('does nothing without browser support', async () => {
        Reflect.deleteProperty(navigator, 'wakeLock')
        const {unmount} = await mount()
        await tap()
        expect(() => unmount()).not.toThrow()
        expect(request).not.toHaveBeenCalled()
    })

    it('stays silent when refused and tries again on the next tap', async () => {
        const logged = vi.spyOn(console, 'error')
        request.mockRejectedValueOnce(new DOMException('Permission was denied', 'NotAllowedError'))
        await mount()
        expect(logged).not.toHaveBeenCalled()
        await tap()
        expect(request).toHaveBeenCalledTimes(2)
        expect(locks).toHaveLength(1)
    })
})
