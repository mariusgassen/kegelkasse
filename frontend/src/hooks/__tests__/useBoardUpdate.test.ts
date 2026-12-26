import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {renderHook, waitFor} from '@testing-library/react'

vi.mock('@/lib/swActivate.ts', () => ({activateNewWorker: vi.fn()}))

import {activateNewWorker} from '@/lib/swActivate.ts'
import {useBoardUpdate} from '../useBoardUpdate'

const reload = vi.fn()
const fetchMock = vi.fn()
const withWorker = (registration: unknown) =>
    vi.stubGlobal('navigator', {serviceWorker: {getRegistration: async () => registration}})
const served = (script: string) => fetchMock.mockResolvedValue({ok: true, text: async () => `<script type="module" src="${script}"></script>`})

beforeEach(() => {
    vi.stubGlobal('location', {pathname: '/tv/tok', reload})
    vi.stubGlobal('fetch', fetchMock)
    document.head.innerHTML = '<script type="module" src="/assets/old.js"></script>'
})
afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
    document.head.innerHTML = ''
})

describe('useBoardUpdate', () => {
    it('replaces a waiting service worker', async () => {
        withWorker({})
        vi.mocked(activateNewWorker).mockResolvedValue(true)
        renderHook(() => useBoardUpdate(false))
        await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    })

    it('compares scripts without a service worker', async () => {
        withWorker(undefined)
        served('/assets/old.js')
        const {unmount} = renderHook(() => useBoardUpdate(false))
        await waitFor(() => expect(fetchMock).toHaveBeenCalled())
        await new Promise(r => setTimeout(r, 0))
        expect(reload).not.toHaveBeenCalled()
        unmount()
        served('/assets/new.js')
        renderHook(() => useBoardUpdate(false))
        await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    })

    it('does not interrupt a presentation', async () => {
        withWorker({})
        renderHook(() => useBoardUpdate(true))
        await new Promise(r => setTimeout(r, 0))
        expect(activateNewWorker).not.toHaveBeenCalled()
    })
})
