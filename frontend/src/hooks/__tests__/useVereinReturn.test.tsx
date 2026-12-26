import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {Outlet, RouterProvider} from '@tanstack/react-router'

vi.mock('@/RootLayout', async () => {
    const {useVereinReturn} = await import('../useVereinReturn')
    return {
        RootLayout: () => {
            const back = useVereinReturn()
            return <><button onClick={back}>back</button><Outlet/></>
        },
    }
})
vi.mock('@/pages/VereinPage', () => ({VereinPage: () => <p>overview</p>}))
vi.mock('@/pages/StatsPage', () => ({StatsPage: () => <p>stats</p>}))
vi.mock('@/pages/CommitteePage', () => ({CommitteePage: () => <p>news</p>}))
vi.mock('@/pages/HomePage', () => ({HomePage: () => <p>home</p>}))

import {router} from '@/router'

const path = () => router.state.location.pathname + router.state.location.searchStr
const index = () => (router.state.location.state as {__TSR_index: number}).__TSR_index
const go = async (to: string, search = {}) => {
    await act(async () => { await router.navigate({to, search} as never) })
}
const tapBack = () => fireEvent.click(screen.getByText('back'))

beforeEach(async () => {
    render(<RouterProvider router={router}/>)
    await go('/home')
    await screen.findByText('home')
})
afterEach(cleanup)

describe('useVereinReturn', () => {
    it('goes back to the overview the user came from, past the tabs opened since', async () => {
        await go('/verein')
        const overview = index()
        await go('/stats')
        await go('/stats', {tab: 'year'})
        await go('/stats', {tab: 'lab'})
        tapBack()
        await screen.findByText('overview')
        // The same entry as before: the next back gesture leaves Verein instead of returning to the area
        expect(index()).toBe(overview)
        act(() => router.history.back())
        await screen.findByText('home')
    })

    it('opens the overview after a direct link into an area', async () => {
        await go('/committee', {tab: 'trips', item: 5})
        expect(path()).toBe('/committee?tab=trips&item=5')
        const area = index()
        tapBack()
        await screen.findByText('overview')
        expect(index()).toBe(area + 1)
    })

    it('does not use an overview entry that has been left behind', async () => {
        await go('/verein')
        await go('/home')
        await go('/stats')
        const area = index()
        tapBack()
        await screen.findByText('overview')
        expect(index()).toBe(area + 1)
    })

    it('forgets the entry once the user went back past it', async () => {
        await go('/stats')
        await go('/verein')
        act(() => router.history.back())
        await screen.findByText('stats')
        await go('/stats', {tab: 'lab'})
        await go('/committee')
        tapBack()
        await waitFor(() => expect(path()).toBe('/verein'))
    })
})
