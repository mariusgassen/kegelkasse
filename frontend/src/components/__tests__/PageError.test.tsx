import {act, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {createMemoryHistory, createRootRoute, createRoute, createRouter, lazyRouteComponent, RouterProvider} from '@tanstack/react-router'
import {createRoot} from 'react-dom/client'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {loadPage, PageLoadError} from '@/lib/pageError'
import {PageError} from '../PageError'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
const {diagnose, reloadApp} = vi.hoisted(() => ({diagnose: vi.fn(), reloadApp: vi.fn()}))
vi.mock('@/lib/pageError', async (original) => ({
    ...await original<typeof import('@/lib/pageError')>(), diagnoseLoadFailure: diagnose, reloadApp,
}))

const SAFARI = 'Importing a module script failed.'
const loadError = new PageLoadError('operator', new TypeError(SAFARI))

beforeEach(() => {
    diagnose.mockReset()
    reloadApp.mockReset().mockResolvedValue(undefined)
})
afterEach(() => {
    vi.restoreAllMocks()
    sessionStorage.clear()
})

describe('PageError', () => {
    it('offers a reload for a new version, but only on request', async () => {
        diagnose.mockResolvedValue('update')
        render(<PageError error={loadError}/>)
        expect(await screen.findByText('pageError.update.title')).toBeInTheDocument()
        expect(reloadApp).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', {name: 'pageError.reload'}))
        expect(reloadApp).toHaveBeenCalledExactlyOnceWith({activateUpdate: true})
    })

    it('shows the general hint for a crash without asking for the version', () => {
        render(<PageError error={new TypeError('null is not an object')}/>)
        expect(screen.getByText('pageError.general.title')).toBeInTheDocument()
        expect(diagnose).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button'))
        expect(reloadApp).toHaveBeenCalledWith({activateUpdate: false})
    })

    it('offers the reload only once the connection is back', async () => {
        diagnose.mockResolvedValue('offline')
        const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
        render(<PageError error={loadError}/>)
        expect(await screen.findByText('pageError.offline.title')).toBeInTheDocument()
        expect(screen.queryByRole('button')).toBeNull()
        online.mockReturnValue(true)
        act(() => { window.dispatchEvent(new Event('online')) })
        expect(screen.getByRole('button', {name: 'pageError.reload'})).toBeInTheDocument()
    })
})

describe('PageError in the router', () => {
    it('replaces a page that fails to load, reports the error and does not reload', async () => {
        diagnose.mockResolvedValue('update')
        const root = createRootRoute()
        const route = createRoute({
            getParentRoute: () => root, path: '/operator',
            component: lazyRouteComponent(
                (() => loadPage('operator', () => Promise.reject(new TypeError(SAFARI)))) as never, 'Page'),
        })
        const router = createRouter({
            routeTree: root.addChildren([route]), defaultErrorComponent: PageError,
            history: createMemoryHistory({initialEntries: ['/operator']}),
        })
        // The same hook that main.tsx connects to the telemetry
        const onCaughtError = vi.fn()
        const container = document.body.appendChild(document.createElement('div'))
        const reactRoot = createRoot(container, {onCaughtError})
        act(() => { reactRoot.render(<RouterProvider router={router as never}/>) })

        await waitFor(() => expect(container).toHaveTextContent('pageError.update.title'))
        expect(onCaughtError.mock.calls[0][0]).toBeInstanceOf(PageLoadError)
        // TanStack's own unasked reload leaves this mark
        expect(Object.keys(sessionStorage).filter(k => k.startsWith('tanstack_router_reload'))).toEqual([])
        act(() => reactRoot.unmount())
        container.remove()
    })
})
