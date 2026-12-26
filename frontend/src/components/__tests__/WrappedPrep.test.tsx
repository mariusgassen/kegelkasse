import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key, useI18n: () => 'de'}))
vi.mock('@/api/client.ts', () => ({
    api: {
        getWrappedPrep: vi.fn(), createWrappedDraft: vi.fn(), updateWrappedDraft: vi.fn(), deleteWrappedDraft: vi.fn(),
        askWrappedDraft: vi.fn(), suggestForWrappedDraft: vi.fn(),
        mergeIntoWrappedDraft: vi.fn(), postWrappedDraft: vi.fn(), withdrawWrappedPost: vi.fn(),
    },
}))
let released = false
vi.mock('@/hooks/useWrapped.tsx', () => ({useWrappedReleased: () => () => released}))
let aiEnabled = true
vi.mock('@/hooks/useAiEnabled.ts', () => ({useAiEnabled: () => aiEnabled}))
vi.mock('@/hooks/useOnline.ts', () => ({useOnline: () => true}))
vi.mock('@/hooks/useMediaQuery.ts', () => ({useMediaQuery: () => true}))
vi.mock('@/store/app.ts', () => ({useAppStore: (sel: any) => sel({user: {id: 5}})}))
vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))
vi.mock('@/components/ui/Sheet.tsx', () => ({
    Sheet: ({open, title, children, onSubmit}: any) => open
        ? <div role="dialog" aria-label={title}><form onSubmit={e => { e.preventDefault(); onSubmit?.() }}>{children}</form></div> : null,
}))

import {api} from '@/api/client.ts'
import {WrappedPrep} from '../WrappedPrep'

const CLUB = {
    year: 2026, evening_count: 20, avg_players: 8.5, guest_count: 3, penalty_total: 900, penalty_count: 400,
    top_penalty_type: null, game_count: 60, king_count: 7, total_beers: 200, total_shots: 40,
    total_pins: 0, throw_count: 0, sticker_count: 0, sticker_places: [], trip_destination: 'Pilsen', president: 'Tina',
    absence_total: 30, absence_count: 4, guest_cap: 5, guests_waived: 7, absence_extra: 3, penalties_by_type: [{name: 'Pudel', count: 90, amount: 45}],
    drink_varieties: {}, prediction_tips: 0,
}
const FACTS = {
    year: 2026, club: CLUB, previous_year: {...CLUB, game_count: 55},
    members: [{
        id: 1, name: 'Pudelkönig', status: 'member', memberships: [{from: '2026-04-01', to: null}], absence_total: 5, absence_count: 1,
        penalties_by_type: [], evenings_attended: 18, attendance_pct: 90, penalty_total: 120, penalty_count: 50,
        biggest_penalty: null, top_penalty_type: null, king_count: 4, prediction_tips: 0, prediction_hits: 0,
        prediction_points: 0, game_wins: 9, total_beers: 30, total_shots: 0, avg_pins: null, best_avg_pins: null,
        penalty_rank: 1, title_key: 'sinner', title_icon: '😈', sticker_count: 0, sticker_places: [],
    }],
    guests: [{name: 'Vera', evenings: ['2026-03-10'], penalty_total: 12, pays_total: 5}],
    evenings: [{
        date: '2026-03-10', venue: null, trip: null, player_count: 1, king: 'Tina', penalty_total: 40, absence_total: 0, correction_total: 0,
        players: [{name: 'Vera', guest: true, penalties: 2, beers: 0, shots: 0, wins: 0}], absences: [],
        games: [{name: 'Fuchsjagd', winners: ['Tina'], team: null, scores: {}, minutes: null}], tips: [], highlights: ['Alle Neune'],
    }],
    treasury: {
        opening_cash: 100, deposits: 50, payouts: 0, other_income: 0, expenses: 20, closing_cash: 130, open_now: 12,
        expenses_by_category: [{category: 'lane', amount: 20}], biggest_expenses: [],
    },
    trips: [{destination: 'Pilsen', from: '2026-06-05', to: '2026-06-07', participants: ['Tina', 'Vera']}],
    polls: [],
}
const draft = (id: number, over = {}) => ({
    id, title: `Entwurf ${id}`, text: 'Mein Anfang', messages: [], created_by: 5, created_by_name: 'Tina', post: null, updated_at: null, ...over,
})
const reply = (over = {}) => ({messages: [
    {role: 'user', text: 'Frage'},
    {role: 'assistant', text: 'Hier ist was.', passage: 'Neuer Absatz', replaces: false, suggestions: ['Schluss kürzen'], ...over},
]})

async function openPrep(drafts: unknown[] = [draft(1)]) {
    vi.mocked(api.getWrappedPrep).mockResolvedValue(structuredClone({facts: FACTS, drafts}) as any)
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
    render(<QueryClientProvider client={qc}><WrappedPrep year={2026}/></QueryClientProvider>)
    fireEvent.click(screen.getByRole('button', {name: /wrapped\.prep\.title 2026/}))
    await screen.findByText('wrapped.prep.tab.figures')
}
const button = (name: string | RegExp) => screen.getByRole('button', {name})
const manuscript = () => {
    fireEvent.click(button('wrapped.prep.tab.manuscript'))
    fireEvent.click(screen.getByText('wrapped.prep.write'))
    return screen.getByLabelText('wrapped.prep.manuscript')
}

beforeEach(() => {
    vi.mocked(api.updateWrappedDraft).mockResolvedValue({} as any)
    vi.mocked(api.createWrappedDraft).mockImplementation(async (_y, d) => draft(9, {title: d.title, text: d.text ?? ''}) as any)
})
afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    aiEnabled = true
    released = false
})

describe('WrappedPrep', () => {
    it('shows the raw figures', async () => {
        await openPrep()
        fireEvent.click(button('wrapped.prep.tab.figures'))
        fireEvent.click(button(/wrapped\.prep\.clubFigures/))
        expect(screen.getByText('60 (wrapped.prep.before 55)')).toBeInTheDocument()
        fireEvent.click(button(/wrapped\.prep\.members/))
        expect(screen.getByText('wrapped.prep.joined 01.04.2026')).toBeInTheDocument()
        fireEvent.click(button(/wrapped\.prep\.guests /))
        expect(screen.getByText(/5,00.*\(wrapped\.prep\.booked 12,00/)).toBeInTheDocument()
        fireEvent.click(button(/stats\.evenings/))
        expect(screen.getByText(/Vera \(wrapped\.prep\.guest\)/)).toBeInTheDocument()
        expect(screen.getByText('🏆 Fuchsjagd: Tina')).toBeInTheDocument()
        fireEvent.click(button(/wrapped\.prep\.treasury/))
        expect(screen.getByText(/treasury\.category\.lane/)).toBeInTheDocument()
        fireEvent.click(button(/Pilsen/))
        expect(screen.getByText('Tina, Vera')).toBeInTheDocument()
    })

    it('starts a first draft', async () => {
        await openPrep([])
        expect(api.createWrappedDraft).toHaveBeenCalledWith(2026, {title: 'wrapped.prep.draftName'})
    })

    it('works an answer into the manuscript only on request, and can undo it', async () => {
        vi.mocked(api.askWrappedDraft).mockResolvedValue(reply() as any)
        await openPrep()
        fireEvent.click(button('wrapped.prep.starter.draft'))
        await screen.findByText('Neuer Absatz')
        expect(api.askWrappedDraft).toHaveBeenCalledWith(1, 'wrapped.prep.starter.draft')
        expect(button('Schluss kürzen')).toBeInTheDocument()
        expect(manuscript()).toHaveValue('Mein Anfang')

        fireEvent.click(button('wrapped.prep.tab.chat'))
        let finish = (_: {text: string}) => {}
        vi.mocked(api.mergeIntoWrappedDraft).mockReturnValue(new Promise(r => { finish = r }))
        fireEvent.click(button('wrapped.prep.take'))
        expect(await screen.findByText('wrapped.prep.taking')).toBeInTheDocument()
        expect(manuscript()).toHaveAttribute('readonly')
        finish({text: 'Mein Anfang mit neuem Absatz'})
        await waitFor(() => expect(manuscript()).toHaveValue('Mein Anfang mit neuem Absatz'))
        expect(api.mergeIntoWrappedDraft).toHaveBeenCalledWith(1, 'Neuer Absatz')
        fireEvent.click(button('wrapped.prep.tab.chat'))
        expect(screen.getByText('wrapped.prep.taken')).toBeInTheDocument()
        await waitFor(() => expect(api.updateWrappedDraft).toHaveBeenCalledWith(1, {taken: {text: 'Neuer Absatz', taken: true}}))

        fireEvent.click(button('wrapped.prep.tab.chat'))
        fireEvent.click(button('action.undo'))
        expect(manuscript()).toHaveValue('Mein Anfang')
        await waitFor(() => expect(api.updateWrappedDraft).toHaveBeenCalledWith(1, {taken: {text: 'Neuer Absatz', taken: false}}))
        fireEvent.click(button('wrapped.prep.tab.chat'))
        expect(button('wrapped.prep.take')).toBeInTheDocument()
    })

    it('leaves the manuscript alone when working in fails', async () => {
        vi.mocked(api.mergeIntoWrappedDraft).mockRejectedValue(new Error('ai_unavailable:api_error'))
        await openPrep([draft(1, {messages: reply().messages})])
        fireEvent.click(button('wrapped.prep.take'))
        expect(await screen.findByRole('alert')).toHaveTextContent('ai.error.unavailable')
        expect(button('wrapped.prep.take')).toBeEnabled()
        expect(manuscript()).toHaveValue('Mein Anfang')
    })

    it('offers plain answers for the manuscript too, and replaces it when the answer is a rewrite', async () => {
        await openPrep([draft(1, {text: '', messages: [
            ...reply({passage: null}).messages, ...reply({passage: 'Alles neu', replaces: true}).messages]})])
        const [plain, rewrite] = screen.getAllByRole('button', {name: 'wrapped.prep.take'})
        fireEvent.click(plain)
        await waitFor(() => expect(rewrite).toBeEnabled())
        fireEvent.click(rewrite)
        await waitFor(() => expect(manuscript()).toHaveValue('Alles neu'))
        expect(api.mergeIntoWrappedDraft).not.toHaveBeenCalled()
    })

    it('fetches more suggestions and passes on the ones shown', async () => {
        vi.mocked(api.suggestForWrappedDraft).mockResolvedValue({suggestions: ['Ganz was Neues']})
        await openPrep()
        fireEvent.click(button('wrapped.prep.more'))
        await screen.findByRole('button', {name: 'Ganz was Neues'})
        expect(vi.mocked(api.suggestForWrappedDraft).mock.calls[0][1]).toContain('wrapped.prep.starter.titles')
        expect(button('wrapped.prep.starter.titles')).toBeInTheDocument()
    })

    it('saves by itself, at the latest before Claude reads the manuscript', async () => {
        vi.mocked(api.askWrappedDraft).mockResolvedValue(reply() as any)
        await openPrep()
        fireEvent.change(manuscript(), {target: {value: 'A'}})
        fireEvent.change(screen.getByLabelText('wrapped.prep.manuscript'), {target: {value: 'AB'}})
        expect(screen.getByText('wrapped.prep.saving')).toBeInTheDocument()
        fireEvent.click(button('wrapped.prep.tab.chat'))
        fireEvent.click(button('wrapped.prep.starter.draft'))
        await waitFor(() => expect(api.askWrappedDraft).toHaveBeenCalled())
        expect(vi.mocked(api.updateWrappedDraft).mock.calls).toEqual([[1, {text: 'AB'}]])
        expect(vi.mocked(api.updateWrappedDraft).mock.invocationCallOrder[0])
            .toBeLessThan(vi.mocked(api.askWrappedDraft).mock.invocationCallOrder[0])
        await screen.findByText('wrapped.prep.saved')
    })

    it('says so when saving fails, and saves on closing again', async () => {
        vi.mocked(api.updateWrappedDraft).mockRejectedValueOnce(new Error('offline'))
        await openPrep()
        fireEvent.change(manuscript(), {target: {value: 'Neu'}})
        await screen.findByText('wrapped.prep.saveFailed', {}, {timeout: 2000})
        fireEvent.click(button('action.close'))
        await waitFor(() => expect(api.updateWrappedDraft).toHaveBeenCalledTimes(2))
        expect(api.updateWrappedDraft).toHaveBeenLastCalledWith(1, {text: 'Neu'})
    })

    it('keeps the question when the AI fails', async () => {
        vi.mocked(api.askWrappedDraft).mockRejectedValue(new Error('ai_unavailable:api_error'))
        await openPrep()
        const input = screen.getByLabelText('wrapped.prep.ask')
        fireEvent.change(input, {target: {value: 'Wer?'}})
        fireEvent.keyDown(input, {key: 'Enter'})
        expect(await screen.findByRole('alert')).toHaveTextContent('ai.error.unavailable')
        expect(input).toHaveValue('Wer?')
    })

    it('switches, creates and deletes drafts and names their author', async () => {
        await openPrep([draft(1), draft(2, {text: 'Zweiter', created_by_name: 'Karl'})])
        fireEvent.click(button('Entwurf 1'))
        const sheet = screen.getByRole('dialog', {name: 'wrapped.prep.drafts'})
        expect(within(sheet).getAllByText('wrapped.prep.createdBy')).toHaveLength(2)
        expect(within(sheet).getAllByText('common.me')).toHaveLength(2)
        fireEvent.click(within(sheet).getByText('Entwurf 2'))
        await waitFor(() => expect(screen.queryByRole('dialog', {name: 'wrapped.prep.drafts'})).toBeNull())
        expect(manuscript()).toHaveValue('Zweiter')

        fireEvent.click(button('Entwurf 2'))
        fireEvent.click(button('wrapped.prep.newDraft'))
        await waitFor(() => expect(api.createWrappedDraft).toHaveBeenCalledWith(2026, {title: 'wrapped.prep.draftName', text: ''}))
        await waitFor(() => expect(screen.queryByRole('dialog', {name: 'wrapped.prep.drafts'})).toBeNull())

        fireEvent.click(button('wrapped.prep.draftName'))
        fireEvent.click(button('wrapped.prep.deleteDraft'))
        fireEvent.click(within(screen.getByRole('dialog', {name: 'wrapped.prep.deleteDraft'})).getByRole('button', {name: 'action.confirmDelete'}))
        await waitFor(() => expect(api.deleteWrappedDraft).toHaveBeenCalledWith(9))
        expect(await screen.findByRole('button', {name: 'Entwurf 1'})).toBeInTheDocument()
    })

    it('schedules a draft, moves it and takes it back', async () => {
        const post = (at: string, over = {}) => draft(1, {post: {id: 3, title: 'Titel', published: false, at, ...over}}) as any
        vi.mocked(api.postWrappedDraft).mockResolvedValue(post('2099-01-05T19:00:00Z'))
        vi.mocked(api.withdrawWrappedPost).mockResolvedValue(draft(1) as any)
        await openPrep()
        fireEvent.change(manuscript(), {target: {value: 'Fertig'}})
        fireEvent.click(button('wrapped.prep.publish'))
        // Not presented yet: a time is suggested, publishing at once comes with a warning
        expect(button('publish.schedule')).toBeDisabled()
        fireEvent.click(button('publish.now'))
        expect(screen.getByText('wrapped.prep.publishEarly')).toBeInTheDocument()
        fireEvent.click(button('publish.later'))
        fireEvent.change(screen.getByLabelText('publish.at'), {target: {value: '2099-01-05T20:00'}})
        fireEvent.click(button('publish.schedule'))
        await screen.findByText('wrapped.prep.scheduled')
        expect(api.postWrappedDraft).toHaveBeenCalledWith(1, {
            title: 'wrapped.prep.postTitle', publish_at: new Date('2099-01-05T20:00').toISOString()})
        expect(vi.mocked(api.updateWrappedDraft).mock.calls[0]).toEqual([1, {text: 'Fertig'}])

        fireEvent.click(button('wrapped.prep.withdraw'))
        expect(await screen.findByRole('button', {name: 'wrapped.prep.publish'})).toBeInTheDocument()
    })

    it('publishes at once when the review is out', async () => {
        released = true
        vi.mocked(api.postWrappedDraft).mockResolvedValue(
            draft(1, {post: {id: 3, title: 'Titel', published: true, at: '2027-01-05T19:00:00Z'}}) as any)
        await openPrep()
        manuscript()
        fireEvent.click(button('wrapped.prep.publish'))
        fireEvent.click(screen.getAllByRole('button', {name: 'publish.now'})[1])
        expect(await screen.findByText('wrapped.prep.published')).toBeInTheDocument()
        expect(api.postWrappedDraft).toHaveBeenCalledWith(1, {title: 'wrapped.prep.postTitle', publish_at: undefined})
    })

    it('works by hand without the AI', async () => {
        aiEnabled = false
        await openPrep()
        expect(screen.queryByRole('button', {name: 'wrapped.prep.tab.chat'})).toBeNull()
        expect(manuscript()).toHaveValue('Mein Anfang')
    })
})
