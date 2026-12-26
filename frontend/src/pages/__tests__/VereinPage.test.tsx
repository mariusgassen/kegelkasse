import {beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {de} from '@/i18n/de'

const navigate = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
vi.mock('@/router', () => ({router: {navigate}}))
vi.mock('@/i18n', () => ({
    useT: () => (key: string) => (de as Record<string, string>)[key] ?? key,
    t: (key: string) => key,
}))

const api = vi.hoisted(() => ({
    listAnnouncements: vi.fn(), listTrips: vi.fn(), listPolls: vi.fn(), listEvenings: vi.fn(),
    listStickers: vi.fn(), listMyDocumentReviewRequests: vi.fn(), listInventory: vi.fn(),
}))
vi.mock('@/api/client.ts', () => ({api}))
vi.mock('@/hooks/useEvening.ts', async () => {
    const {useQuery} = await import('@tanstack/react-query')
    return {useEveningList: () => useQuery({queryKey: ['evenings'], queryFn: api.listEvenings})}
})

const state = vi.hoisted(() => ({user: null as unknown, regularMembers: [] as unknown[]}))
vi.mock('@/store/app.ts', async importOriginal => ({
    ...await importOriginal<object>(),
    useAppStore: (sel: (s: typeof state) => unknown) => sel(state),
}))

import {VereinPage} from '../VereinPage'

const year = new Date().getFullYear()
const member = {is_active: true, is_guest: false, deactivated_at: null}

function renderPage() {
    render(
        <QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
            <VereinPage/>
        </QueryClientProvider>,
    )
}
const rows = () => screen.getAllByRole('button').map(b => b.textContent)

beforeEach(() => {
    vi.clearAllMocks()
    state.user = {id: 1, role: 'member', roles: ['member']}
    state.regularMembers = [member, member, {...member, is_guest: true}]
    api.listAnnouncements.mockResolvedValue([{title: 'Neue Bahn', created_at: `${year}-01-02T10:00:00Z`}])
    api.listTrips.mockResolvedValue([{destination: 'Winterberg', created_at: `${year}-01-03T10:00:00Z`}])
    api.listPolls.mockResolvedValue([])
    api.listEvenings.mockResolvedValue([{date: `${year}-01-09T19:00`}, {date: `${year}-01-16T19:00`}])
    api.listStickers.mockResolvedValue([{place_name: 'Hafen Hamburg', created_at: `${year}-01-01T10:00:00Z`}])
    api.listMyDocumentReviewRequests.mockResolvedValue({requests: [{status: 'open', is_recipient: true, my_response: null}]})
    api.listInventory.mockResolvedValue({can_edit: false, items: [{name: 'Shirts', missing: 0}]})
})

describe('VereinPage', () => {
    it('shows every area with what is new there', async () => {
        renderPage()
        await screen.findByText('Alles vorrätig')
        await waitFor(() => expect(rows()).toEqual([
            'NeuigkeitenWinterberg',
            'Mitglieder2 aktiv, 1 Gast',
            `StatistikenSaison ${year}, 2 Abende`,
            'StickerZuletzt: Hafen Hamburg',
            'Dokumente1 wartet auf deine Bestätigung',
            'ZeugwartAlles vorrätig',
        ]))
    })

    it('uses the accent colour only where the user has to act', async () => {
        renderPage()
        expect(await screen.findByText('1 wartet auf deine Bestätigung')).toHaveClass('text-accent-fg')
        expect(await screen.findByText('Winterberg')).not.toHaveClass('text-accent-fg')
    })

    it('names what the club is short of', async () => {
        api.listInventory.mockResolvedValue({can_edit: true, items: [{name: 'Shirts', missing: 3}]})
        renderPage()
        expect(await screen.findByText('Es fehlt: Shirts')).toBeInTheDocument()
    })

    it('does not wait for slow data', () => {
        for (const fn of Object.values(api)) fn.mockReturnValue(new Promise(() => {}))
        renderPage()
        fireEvent.click(screen.getByRole('button', {name: /Sticker/}))
        expect(navigate).toHaveBeenCalledWith({to: '/stickers'})
    })

    it.each([
        ['nothing to say', () => {
            api.listMyDocumentReviewRequests.mockResolvedValue({requests: []})
            api.listInventory.mockResolvedValue({can_edit: false, items: []})
            for (const fn of [api.listAnnouncements, api.listTrips, api.listEvenings, api.listStickers]) fn.mockResolvedValue([])
        }],
        ['no connection', () => { for (const fn of Object.values(api)) fn.mockRejectedValue(new Error('offline')) }],
    ])('leaves the lines out with %s', async (_, arrange) => {
        arrange()
        state.regularMembers = []
        renderPage()
        await waitFor(() => expect(rows())
            .toEqual(['Neuigkeiten', 'Mitglieder', 'Statistiken', 'Sticker', 'Dokumente', 'Zeugwart']))
        await waitFor(() => expect(document.querySelector('.kce-skeleton')).toBeNull())
    })

    it('ends with the administration for those who may use it', async () => {
        state.user = {id: 1, role: 'member', roles: ['member', 'treasurer']}
        renderPage()
        fireEvent.click(screen.getByRole('button', {name: 'Verwaltung'}))
        expect(navigate).toHaveBeenCalledWith({to: '/club'})
        expect(rows().pop()).toBe('Verwaltung')
        await screen.findByText('Alles vorrätig')
    })
})
