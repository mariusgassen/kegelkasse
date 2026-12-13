import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {render, screen, fireEvent, waitFor} from '@testing-library/react'
import React from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))

const mockNavigate = vi.fn((..._args: unknown[]) => Promise.resolve())
vi.mock('@/router', () => ({
    router: {navigate: (...args: unknown[]) => mockNavigate(...args)},
}))

vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))

const queued = vi.fn((): Promise<unknown[]> => Promise.resolve([]))
vi.mock('@/offlineQueue.ts', () => ({
    offlineQueue: {getAll: () => queued()}, SYNC_FLUSHED_EVENT: 'kegelkasse:sync-flushed',
}))

const CLASSIC_USER = {club_id: 1, regular_member_id: 7, name: 'Rudi', preferred_locale: 'de', ui_design: 'classic' as const}

const storeState = {
    user: {...CLASSIC_USER} as any,
    activeEveningId: null as number | null,
    regularMembers: [{id: 7, name: 'Rudi Ratlos', nickname: 'Rudi'}] as any[],
}
vi.mock('@/store/app.ts', () => ({
    useAppStore: vi.fn((sel: any) => sel(storeState)),
    isAdmin: (u: any) => u?.role === 'admin' || u?.role === 'superadmin',
}))

const throwTrackingMock = vi.fn(() => true)
vi.mock('@/hooks/useClub.ts', () => ({useThrowTracking: () => throwTrackingMock()}))

const api = {
    listScheduledEvenings: vi.fn(),
    getMyBalance: vi.fn(),
    listAnnouncements: vi.fn(),
    listTrips: vi.fn(),
    listStickers: vi.fn(),
    listClubDocuments: vi.fn(),
    getMyThrowStats: vi.fn(),
    getMemberPenalties: vi.fn(),
    setRsvp: vi.fn(),
    removeRsvp: vi.fn(),
    getEvening: vi.fn(),
    getCelebrations: vi.fn(),
}
vi.mock('@/api/client.ts', () => ({api: {
    listScheduledEvenings: (...a: unknown[]) => api.listScheduledEvenings(...a),
    getMyBalance: (...a: unknown[]) => api.getMyBalance(...a),
    listAnnouncements: (...a: unknown[]) => api.listAnnouncements(...a),
    listTrips: (...a: unknown[]) => api.listTrips(...a),
    listStickers: (...a: unknown[]) => api.listStickers(...a),
    listClubDocuments: (...a: unknown[]) => api.listClubDocuments(...a),
    getMyThrowStats: (...a: unknown[]) => api.getMyThrowStats(...a),
    getMemberPenalties: (...a: unknown[]) => api.getMemberPenalties(...a),
    setRsvp: (...a: unknown[]) => api.setRsvp(...a),
    removeRsvp: (...a: unknown[]) => api.removeRsvp(...a),
    getEvening: (...a: unknown[]) => api.getEvening(...a),
    getCelebrations: (...a: unknown[]) => api.getCelebrations(...a),
}}))

function se(overrides: Record<string, unknown> = {}) {
    return {
        id: 1, scheduled_at: '2999-01-01T20:00', venue: 'Kegelbahn', note: null, created_at: null,
        attending_count: 3, absent_count: 0, my_rsvp: null, guests: [], evening_id: null, ...overrides,
    }
}

async function renderHome() {
    const {HomePage} = await import('../HomePage')
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
    return render(<QueryClientProvider client={qc}><HomePage/></QueryClientProvider>)
}

beforeEach(() => {
    vi.clearAllMocks()
    throwTrackingMock.mockReturnValue(true)
    queued.mockResolvedValue([])
    storeState.activeEveningId = null
    storeState.user = {...CLASSIC_USER} as any
    api.listScheduledEvenings.mockResolvedValue([])
    api.getMyBalance.mockResolvedValue({regular_member_id: 7, penalty_total: 0, payments_total: 0, balance: 0})
    api.listAnnouncements.mockResolvedValue([])
    api.listTrips.mockResolvedValue([])
    api.listStickers.mockResolvedValue([])
    api.listClubDocuments.mockResolvedValue({documents: []})
    api.getCelebrations.mockResolvedValue({today: [], upcoming: []})
    api.getMyThrowStats.mockResolvedValue({
        regular_member_id: 7, year: 2026, total_pins: 0, throw_count: 0,
        avg_pins: null, best_avg: null, worst_avg: null, evenings: [],
    })
    api.getMemberPenalties.mockResolvedValue([])
})

// ── tests ─────────────────────────────────────────────────────────────────────

describe('HomePage', () => {
    it('greets the member by nickname', async () => {
        await renderHome()
        await waitFor(() => expect(screen.getByText('home.greeting')).toBeInTheDocument())
    })

    it('shows the empty-appointment state when no upcoming evening', async () => {
        await renderHome()
        await waitFor(() => expect(screen.getByText('home.noAppointment')).toBeInTheDocument())
    })

    it('renders the next appointment when one is upcoming', async () => {
        api.listScheduledEvenings.mockResolvedValue([se()])
        await renderHome()
        await waitFor(() => expect(screen.getByText('🏠 Kegelbahn')).toBeInTheDocument())
    })

    it('prompts for RSVP and marks the evening as attending', async () => {
        api.listScheduledEvenings.mockResolvedValue([se()])
        api.setRsvp.mockResolvedValue({status: 'attending'})
        await renderHome()
        await waitFor(() => screen.getByText('home.rsvp.prompt'))
        fireEvent.click(screen.getByText('home.rsvp.accept'))
        await waitFor(() => expect(api.setRsvp).toHaveBeenCalledWith(1, 'attending'))
    })

    it('shows the attending state and offers a single decline action', async () => {
        api.listScheduledEvenings.mockResolvedValue([se({my_rsvp: 'attending'})])
        api.setRsvp.mockResolvedValue({status: 'absent'})
        await renderHome()
        await waitFor(() => screen.getByText('home.rsvp.attendingState'))
        // The prompt and the "accept" choice are gone; only the opposite action remains.
        expect(screen.queryByText('home.rsvp.prompt')).not.toBeInTheDocument()
        fireEvent.click(screen.getByText('home.rsvp.decline'))
        await waitFor(() => expect(api.setRsvp).toHaveBeenCalledWith(1, 'absent'))
    })

    it('shows the absent state and offers a single accept action', async () => {
        api.listScheduledEvenings.mockResolvedValue([se({my_rsvp: 'absent'})])
        api.setRsvp.mockResolvedValue({status: 'attending'})
        await renderHome()
        await waitFor(() => screen.getByText('home.rsvp.absentState'))
        fireEvent.click(screen.getByText('home.rsvp.accept'))
        await waitFor(() => expect(api.setRsvp).toHaveBeenCalledWith(1, 'attending'))
    })

    it('shows the active-evening callout and navigates to /evening', async () => {
        storeState.activeEveningId = 42
        await renderHome()
        await waitFor(() => screen.getByText('home.eveningLive.title'))
        fireEvent.click(screen.getByText('home.eveningLive.title'))
        expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({to: '/evening', search: {tab: 'manage'}}))
    })

    it('shows the balance and its state label', async () => {
        api.getMyBalance.mockResolvedValue({regular_member_id: 7, penalty_total: 10, payments_total: 0, balance: -10})
        await renderHome()
        await waitFor(() => expect(screen.getByText('home.balance.owed')).toBeInTheDocument())
    })

    it('lists community news and deep-links on click', async () => {
        api.listAnnouncements.mockResolvedValue([{
            id: 5, title: 'Sommerfest', text: null, media_url: null, created_by_name: null,
            created_at: '2026-07-20T10:00', comment_count: 2, reaction_count: 4, last_activity_at: '2026-07-22T12:00',
        }])
        await renderHome()
        await waitFor(() => screen.getByText('Sommerfest'))
        expect(screen.getByText('❤️ 4')).toBeInTheDocument()
        expect(screen.getByText('💬 2')).toBeInTheDocument()
        expect(screen.getByText(/22\./)).toBeInTheDocument()
        fireEvent.click(screen.getByText('Sommerfest'))
        expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({
            to: '/committee', search: {tab: 'announcements', item: 5},
        }))
    })

    it('renders Markdown formatting cleanly in community news subtitles', async () => {
        api.listAnnouncements.mockResolvedValue([{
            id: 5, title: 'Sommerfest', text: '## Programm\n**Grill** startet um *18 Uhr*\n- Bier',
            media_url: null, created_by_name: null, created_at: '2026-07-20T10:00',
        }])
        await renderHome()
        await waitFor(() => screen.getByText('Sommerfest'))
        const inline = screen.getByTestId('inline-markdown')
        expect(inline.textContent).toBe('Programm Grill startet um 18 Uhr • Bier')
        expect(screen.getByText('Grill').tagName).toBe('STRONG')
        expect(screen.getByText('18 Uhr').tagName).toBe('EM')
    })

    it('orders stickers by stuck_on date and bubbles posts with recent activity', async () => {
        api.listAnnouncements.mockResolvedValue([{
            id: 1, title: 'Ankündigung', text: null, media_url: null, created_by_name: null,
            created_at: '2026-07-10T10:00',
        }])
        api.listStickers.mockResolvedValue([
            {
                id: 10, media_url: '', media_urls: [], place_name: 'Alter Sticker',
                latitude: 0, longitude: 0, caption: null, stuck_on: '2024-05-01',
                created_by_name: null, created_at: '2026-07-20T10:00', can_edit: false,
            },
            {
                id: 11, media_url: '', media_urls: [], place_name: 'Aktiver Sticker',
                latitude: 0, longitude: 0, caption: null, stuck_on: '2025-06-01',
                created_by_name: null, created_at: '2026-07-01T10:00', can_edit: false,
                comment_count: 1, reaction_count: 0, last_activity_at: '2026-07-25T10:00',
            },
        ])
        await renderHome()
        const active = await screen.findByText('Aktiver Sticker')
        const ann = screen.getByText('Ankündigung')
        const old = screen.getByText('Alter Sticker')
        expect(active.compareDocumentPosition(ann) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(ann.compareDocumentPosition(old) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('shows the season metric when the member has throws', async () => {
        api.getMyThrowStats.mockResolvedValue({
            regular_member_id: 7, year: 2026, total_pins: 100, throw_count: 20,
            avg_pins: 5.5, best_avg: 7, worst_avg: 4,
            evenings: [
                {evening_id: 1, date: '2026-01-01', location: null, total_pins: 0, throw_count: 0, avg_pins: 5},
                {evening_id: 2, date: '2026-02-01', location: null, total_pins: 0, throw_count: 0, avg_pins: 6},
            ],
        })
        await renderHome()
        await waitFor(() => expect(screen.getByText('5.5')).toBeInTheDocument())
        expect(screen.getByText('home.avgPins')).toBeInTheDocument()
    })

    it('hides the season throw metric when throw tracking is disabled', async () => {
        throwTrackingMock.mockReturnValue(false)
        api.getMyThrowStats.mockResolvedValue({
            regular_member_id: 7, year: 2026, total_pins: 100, throw_count: 20,
            avg_pins: 5.5, best_avg: 7, worst_avg: 4, evenings: [],
        })
        await renderHome()
        await waitFor(() => expect(screen.getByText('home.greeting')).toBeInTheDocument())
        expect(screen.queryByText('home.avgPins')).not.toBeInTheDocument()
    })

    it('hides the account section for a member without a linked regular member', async () => {
        storeState.user = {regular_member_id: null, name: 'Gast', preferred_locale: 'de', ui_design: 'classic'} as any
        await renderHome()
        await waitFor(() => screen.getByText('home.noAppointment'))
        expect(screen.queryByText('profile.myBalance')).not.toBeInTheDocument()
    })

    it('does not render duplicate quick-action navigation tiles', async () => {
        await renderHome()
        await waitFor(() => expect(screen.getByText('home.greeting')).toBeInTheDocument())
        // The bottom nav already covers these; the dashboard must not duplicate them.
        expect(screen.queryByText('nav.treasury')).not.toBeInTheDocument()
        expect(screen.queryByText('nav.stats')).not.toBeInTheDocument()
    })

    it('lists the member’s recent penalties and deep-links to the account', async () => {
        api.getMemberPenalties.mockResolvedValue([
            {id: 11, amount: 2.5, icon: '🍺', penalty_type_name: 'Pudel', evening_id: 3,
                evening_date: '2026-07-20', is_absence: false, created_at: '2026-07-20T21:00'},
        ])
        await renderHome()
        await waitFor(() => expect(screen.getByText('Pudel')).toBeInTheDocument())
        expect(screen.getByText('home.recentPenalties')).toBeInTheDocument()
    })

    it('groups an evening’s penalties, shows the total and an "and N more" summary', async () => {
        api.getMemberPenalties.mockResolvedValue([
            {id: 11, amount: 2, icon: '🍺', penalty_type_name: 'Pudel', evening_id: 3,
                evening_date: '2026-07-20', is_absence: false, created_at: '2026-07-20T21:00'},
            {id: 12, amount: 3, icon: '🎯', penalty_type_name: 'Fehlwurf', evening_id: 3,
                evening_date: '2026-07-20', is_absence: false, created_at: '2026-07-20T21:05'},
            {id: 13, amount: 1, icon: '🥃', penalty_type_name: 'Schnaps', evening_id: 3,
                evening_date: '2026-07-20', is_absence: false, created_at: '2026-07-20T21:10'},
            {id: 14, amount: 4, icon: '💸', penalty_type_name: 'Extra', evening_id: 3,
                evening_date: '2026-07-20', is_absence: false, created_at: '2026-07-20T21:15'},
        ])
        await renderHome()
        // Evening total (2+3+1+4 = 10 €) is shown, not just the last penalty.
        await waitFor(() => expect(screen.getByText('10,00 €')).toBeInTheDocument())
        // Only 3 of 4 penalties are listed individually; the 4th folds into "and 1 more".
        expect(screen.getByText('home.penaltyMore')).toBeInTheDocument()
    })

    it('hides the recent-penalties section when there are none', async () => {
        await renderHome()
        await waitFor(() => expect(screen.getByText('home.greeting')).toBeInTheDocument())
        expect(screen.queryByText('home.recentPenalties')).not.toBeInTheDocument()
    })
})

describe('HomePage — new design', () => {
    afterEach(() => {
        storeState.user = {...CLASSIC_USER}
        storeState.activeEveningId = null
    })

    const newDesign = () => { storeState.user = {...storeState.user, ui_design: 'new'} }

    it('lists my account and my latest penalties, each leading to the treasury', async () => {
        newDesign()
        api.getMyBalance.mockResolvedValue({regular_member_id: 7, penalty_total: 18, payments_total: 42, balance: 23.8})
        api.getMemberPenalties.mockResolvedValue([
            {id: 1, icon: '🎳', penalty_type_name: 'Pudel', amount: 0.2, evening_date: '2026-01-10', created_at: '2026-01-10T20:00:00'},
            {id: 2, icon: '🎳', penalty_type_name: 'Gosse', amount: 0.1, evening_date: '2026-01-10', created_at: '2026-01-10T21:00:00'},
        ])
        await renderHome()
        expect(await screen.findByText('+23,80 €')).toBeInTheDocument()
        expect(screen.getByText('home.balance.credit')).toBeInTheDocument()
        const latest = screen.getByRole('button', {name: /home\.lastPenalties/})
        expect(latest.textContent).toMatch(/0,30\s€/)
        fireEvent.click(latest)
        expect(mockNavigate).toHaveBeenCalledWith({to: '/treasury', search: {tab: 'accounts', member: 7}})
    })

    it('shows what I have collected tonight while an evening runs', async () => {
        newDesign()
        storeState.activeEveningId = 5
        api.getEvening.mockResolvedValue({
            id: 5, teams: [], games: [], drink_rounds: [],
            players: [{id: 1, name: 'Rudi', nickname: null, regular_member_id: 7, team_id: null},
                {id: 2, name: 'Bine', nickname: null, regular_member_id: 8, team_id: null}],
            penalty_log: [{id: 1, player_id: 1, amount: 2, unit_amount: 0.5}, {id: 2, player_id: 2, amount: 9, unit_amount: null}],
        })
        await renderHome()
        const row = await screen.findByRole('button', {name: /home\.myPenaltiesToday/})
        expect(row.textContent).toMatch(/1,00\s€/)
        expect(row.textContent).toContain('treasury.statement.penaltyCountOne')
        expect(screen.queryByText('home.greeting')).not.toBeInTheDocument()
        fireEvent.click(row)
        expect(mockNavigate).toHaveBeenCalledWith({to: '/evening', search: {tab: 'penalties'}})
    })

    // Booked at the lane without a connection: the page must agree with the protocol
    it('counts penalties that still wait to be synced', async () => {
        newDesign()
        storeState.activeEveningId = 5
        api.getEvening.mockResolvedValue({
            id: 5, teams: [], games: [], drink_rounds: [], penalty_log: [],
            players: [{id: 1, name: 'Rudi', nickname: null, regular_member_id: 7, team_id: null}],
        })
        queued.mockResolvedValue([{
            id: 4, method: 'POST', path: '/evening/5/penalties', timestamp: 0,
            body: {player_ids: [1], penalty_type_name: 'Pudel', icon: '🐩', amount: 2, mode: 'count', unit_amount: 0.5, client_timestamp: 1},
        }])
        await renderHome()
        await waitFor(() => expect(screen.getByRole('button', {name: /home\.myPenaltiesToday/}).textContent).toMatch(/1,00\s€/))
        expect(screen.getByTestId('live-hero').textContent).toMatch(/1,00\s€/)
        expect(screen.getByRole('heading', {level: 1}).textContent).toContain('home.eveningLive.title')
    })

    it.each([['classic'], ['new']])('says how many come to the next date, guests included (%s)', async design => {
        if (design === 'new') newDesign()
        api.listScheduledEvenings.mockResolvedValue([se({
            attending_count: 7, absent_count: 2,
            guests: [{id: 1, name: 'Uli', regular_member_id: null}, {id: 2, name: 'Mo', regular_member_id: null}],
        })])
        await renderHome()
        expect(await screen.findByText('schedule.totalCount')).toBeInTheDocument()
        expect(screen.getByText('schedule.attendingCount')).toBeInTheDocument()
        expect(screen.getByText('schedule.guestCount')).toBeInTheDocument()
        expect(screen.getByText('schedule.absentCount')).toBeInTheDocument()
    })

    it('answers the next date with a two-way switch that cannot be cleared by accident', async () => {
        newDesign()
        api.listScheduledEvenings.mockResolvedValue([se({my_rsvp: 'absent'})])
        api.setRsvp.mockResolvedValue({})
        await renderHome()
        const declined = await screen.findByRole('button', {name: 'home.rsvp.noState'})
        expect(declined).toHaveAttribute('aria-pressed', 'true')
        fireEvent.click(declined)
        expect(api.removeRsvp).not.toHaveBeenCalled()
        expect(api.setRsvp).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', {name: 'home.rsvp.yes'}))
        await waitFor(() => expect(api.setRsvp).toHaveBeenCalledWith(1, 'attending'))
    })

    it('opens a news item from its row and keeps the filters', async () => {
        newDesign()
        api.listAnnouncements.mockResolvedValue([{id: 4, title: 'Kegeltour', text: 'Mosel', created_at: '2026-01-10T10:00:00', updated_at: null}])
        await renderHome()
        fireEvent.click(await screen.findByRole('button', {name: /Kegeltour/}))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/committee', search: {tab: 'announcements', item: 4}})
        fireEvent.click(screen.getByRole('button', {name: 'nav.stickers'}))
        expect(screen.getByText('home.newsEmpty')).toBeInTheDocument()
    })

    it('opens on the running evening with its total and leads to the protocol', async () => {
        storeState.user = {...storeState.user, ui_design: 'new'}
        storeState.activeEveningId = 5
        api.getEvening.mockResolvedValue({
            id: 5, players: [{id: 1, name: 'Bine', nickname: null, team_id: null}], teams: [], games: [], drink_rounds: [],
            penalty_log: [{id: 1, player_id: 1, amount: 3, unit_amount: 0.5}, {id: 2, player_id: 1, amount: 2, unit_amount: null}],
        })
        await renderHome()
        expect(await screen.findByText('3,50 €')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', {name: 'home.openEvening'}))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/evening', search: {tab: 'penalties'}})
    })
})

describe('HomePage — documents in the news', () => {
    const doc = (id: number, title: string, is_current: boolean) => ({
        id, title, is_current, summary: 'Neue **Beiträge**', change_summary: null,
        uploaded_at: '2026-01-1' + id + 'T10:00:00', decision_date: null, effective_date: null,
    })

    afterEach(() => { storeState.user = {...CLASSIC_USER} })

    it.each(['classic', 'new'])('lists the current documents with their text formatted (%s)', async design => {
        storeState.user = {...storeState.user, ui_design: design}
        api.listClubDocuments.mockResolvedValue({documents: [doc(1, 'Satzung alt', false), doc(2, 'Satzung neu', true)]})
        await renderHome()
        // Documents alone are news too
        expect(await screen.findByText('Satzung neu')).toBeInTheDocument()
        expect(screen.queryByText('Satzung alt')).not.toBeInTheDocument()
        expect(screen.getByText('Beiträge').tagName).toBe('STRONG')
        fireEvent.click(screen.getByText('Satzung neu'))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/documents', search: {item: 2}})
    })

    it('leads from all news to the whole feed', async () => {
        api.listClubDocuments.mockResolvedValue({documents: [doc(2, 'Satzung neu', true)]})
        await renderHome()
        await screen.findByText('Satzung neu')
        fireEvent.click(screen.getByRole('button', {name: /home\.allNews/}))
        expect(mockNavigate).toHaveBeenCalledWith({to: '/committee', search: {tab: undefined}})
    })
})

describe('HomePage — celebrations & schedule reminders', () => {
    afterEach(() => { storeState.user = {...CLASSIC_USER} })

    it.each(['classic', 'new'])('shows celebration banner for today and reminder on next appointment (%s)', async design => {
        storeState.user = {...CLASSIC_USER, ui_design: design}
        api.getCelebrations.mockResolvedValue({
            today: [{kind: 'birthday', member_id: 7, member_name: 'Rudi', date: '2026-05-10', month: 5, day: 10, is_today: true, years: null, is_milestone: false}],
            upcoming: [],
        })
        api.listScheduledEvenings.mockResolvedValue([
            se({
                celebrations: [{kind: 'anniversary', member_id: 8, member_name: 'Klara', date: '2026-05-15', month: 5, day: 15, is_today: false, years: 5, is_milestone: true}],
            }),
        ])
        await renderHome()
        expect(await screen.findByTestId('celebration-banner')).toBeInTheDocument()
        expect(await screen.findByTestId('schedule-celebrations')).toBeInTheDocument()
    })
})

