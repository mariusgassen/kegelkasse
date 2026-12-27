import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key, useI18n: () => 'de'}))
vi.mock('@/api/client.ts', () => ({
    api: {
        getWrappedPrep: vi.fn(), createWrappedDraft: vi.fn(), updateWrappedDraft: vi.fn(), deleteWrappedDraft: vi.fn(),
        askWrappedDraft: vi.fn(), suggestForWrappedDraft: vi.fn(),
        mergeIntoWrappedDraft: vi.fn(), postWrappedDraft: vi.fn(), withdrawWrappedPost: vi.fn(),
        suggestWrappedSlides: vi.fn(), showOnTv: vi.fn(), leaveTv: vi.fn(),
    },
}))
let released = false
vi.mock('@/hooks/useWrapped.tsx', () => ({useWrappedReleased: () => () => released}))
let aiEnabled = true
vi.mock('@/hooks/useClub.ts', () => ({useClub: () => ({data: {settings: {scoreboard_token: 'tv-tok'}}})}))
vi.mock('@/hooks/useAiEnabled.ts', () => ({useAiEnabled: () => aiEnabled}))
vi.mock('@/lib/celebrate.ts', () => ({burstConfetti: vi.fn()}))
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
import type {WrappedSlide} from '@/types.ts'

const CLUB = {
    pays_total: 893,
    year: 2026, evening_count: 20, avg_players: 8.5, guest_count: 3, penalty_total: 900, penalty_count: 400,
    top_penalty_type: null, game_count: 60, king_count: 7, total_beers: 200, total_shots: 40,
    total_pins: 0, throw_count: 0, sticker_count: 0, sticker_places: [], trip_destination: 'Pilsen', president: 'Tina',
    absence_total: 30, absence_count: 4, guest_cap: 5, guests_waived: 7, absence_extra: 3, penalties_by_type: [{name: 'Pudel', count: 90, amount: 45}],
    drink_varieties: {}, prediction_tips: 0,
}
const FACTS = {
    year: 2026, sums: {club: 900, members_and_guests: 900, evenings: 900, types: 900}, club: CLUB, previous_year: {...CLUB, game_count: 55},
    members: [{
        id: 1, name: 'Pudelkönig', status: 'member', memberships: [{from: '2026-04-01', to: null}], absence_total: 5, absence_count: 1,
        penalties_by_type: [], evenings_attended: 18, attendance_pct: 90, penalty_total: 120, penalty_count: 50,
        biggest_penalty: null, top_penalty_type: null, king_count: 4, prediction_tips: 0, prediction_hits: 0,
        prediction_points: 0, game_wins: 9, total_beers: 30, total_shots: 0, avg_pins: null, best_avg_pins: null,
        penalty_rank: 1, title_key: 'sinner', title_icon: '😈', sticker_count: 0, sticker_places: [],
    }],
    guests: [{name: 'Vera', evenings: ['2026-03-10'], penalty_total: 12, pays_total: 5}],
    evenings: [{
        date: '2026-03-10', venue: null, trip: null, player_count: 1, king: 'Tina', penalty_total: 40, absence_total: 0, correction_total: 0, only_sums: false,
        players: [{name: 'Vera', guest: true, penalties: 2, beers: 0, shots: 0, wins: 0}], absences: [],
        games: [{name: 'Fuchsjagd', winners: ['Tina'], team: null, scores: {}, minutes: null}], tips: [], highlights: ['Alle Neune'],
    }],
    treasury: {
        opening_cash: 100, deposits: 50, payouts: 0, other_income: 0, expenses: 20, closing_cash: 130, open_now: 12,
        expenses_by_category: [{category: 'lane', amount: 20}], biggest_expenses: [],
    },
    trips: [{destination: 'Pilsen', from: '2026-06-05', to: '2026-06-07', participants: ['Tina', 'Vera']}],
    pins: [
        {name: 'Präsident', icon: '🎩', president: true, holder: 'Tina', since: '2026-01-09', description: 'Für ein Jahr im Amt', past_holders: [{name: 'Karl', from: null, to: '2026-01-09'}]},
        {name: 'Pechvogel', icon: '🐦', president: false, holder: null, since: null, description: null, past_holders: []},
    ],
    polls: [],
}
const draft = (id: number, over = {}) => ({
    id, title: `Entwurf ${id}`, text: 'Mein Anfang', messages: [], slides: [], created_by: 5, created_by_name: 'Tina', post: null, updated_at: null, ...over,
})
const reply = (over = {}) => ({messages: [
    {role: 'user', text: 'Frage'},
    {role: 'assistant', text: 'Hier ist was.', passage: 'Neuer Absatz', replaces: false, suggestions: ['Schluss kürzen'], ...over},
]})

async function openPrep(drafts: unknown[] = [draft(1)]) {
    vi.mocked(api.getWrappedPrep).mockResolvedValue(structuredClone({facts: FACTS, drafts, photos: [{url: '/uploads/media/a.jpg', caption: 'Pokal', date: '2026-03-10'}]}) as any)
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
        fireEvent.click(button(/pin\.title/))
        expect(screen.getByText(/Tina \(wrapped\.prep\.since\)/)).toBeInTheDocument()
        expect(screen.getByText('Für ein Jahr im Amt')).toBeInTheDocument()
        expect(screen.getByText('pin.pastHolders: Karl (pin.until 09.01.2026)')).toBeInTheDocument()
        expect(screen.getByText('wrapped.prep.noHolder')).toBeInTheDocument()
        fireEvent.click(button(/Pilsen/))
        expect(screen.getByText('Tina, Vera')).toBeInTheDocument()
    })

    it('says which evenings are incomplete and when the totals disagree', async () => {
        await openPrep()
        fireEvent.click(button('wrapped.prep.tab.figures'))
        fireEvent.click(button(/stats\.evenings/))
        expect(screen.queryByText(/wrapped.prep.onlySums/)).toBeNull()
        expect(screen.queryByRole('alert')).toBeNull()
        cleanup()
        FACTS.evenings[0].only_sums = true
        FACTS.sums.types = 890
        try {
            await openPrep()
            fireEvent.click(button('wrapped.prep.tab.figures'))
        fireEvent.click(button(/stats\.evenings/))
            expect(screen.getByText(/wrapped.prep.onlySums/)).toBeInTheDocument()
            expect(screen.getByRole('alert')).toHaveTextContent('wrapped.prep.sumsMismatch')
        } finally {
            FACTS.evenings[0].only_sums = false
            FACTS.sums.types = 900
        }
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

    it('changes the manuscript right away when asked to, and can undo it', async () => {
        vi.mocked(api.askWrappedDraft).mockResolvedValue(reply({passage: 'Alles neu', replaces: true}) as any)
        await openPrep()
        fireEvent.click(button('wrapped.prep.starter.draft'))
        expect(await screen.findByText('wrapped.prep.changed')).toBeInTheDocument()
        expect(screen.queryByText('Alles neu')).toBeNull()
        await waitFor(() => expect(api.updateWrappedDraft).toHaveBeenCalledWith(1, {taken: {text: 'Alles neu', taken: true}}))
        expect(manuscript()).toHaveValue('Alles neu')
        fireEvent.click(button('wrapped.prep.tab.chat'))
        fireEvent.click(button('action.undo'))
        expect(manuscript()).toHaveValue('Mein Anfang')
    })

    it('does not overwrite what was written while Claude was thinking', async () => {
        let answer = (_: unknown) => {}
        vi.mocked(api.askWrappedDraft).mockReturnValue(new Promise(r => { answer = r }) as any)
        await openPrep()
        fireEvent.click(button('wrapped.prep.starter.draft'))
        fireEvent.change(manuscript(), {target: {value: 'Meine Änderung'}})
        await waitFor(() => expect(api.askWrappedDraft).toHaveBeenCalled())
        answer(reply({passage: 'Alles neu', replaces: true}))
        fireEvent.click(button('wrapped.prep.tab.chat'))
        expect(await screen.findByRole('button', {name: 'wrapped.prep.take'})).toBeInTheDocument()
        expect(manuscript()).toHaveValue('Meine Änderung')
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
        await waitFor(() => expect(api.createWrappedDraft).toHaveBeenCalledWith(2026, {title: 'wrapped.prep.draftName', text: '', slides: []}))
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

const SCRIPT = '# Strafen\nTeures Jahr\n# Ende\nProst'
const slide = (over = {}) => ({
    heading: 'Strafen', position: 0, kind: 'ranking', title: 'Teuerste Kegler', value: '', caption: '',
    rows: [{name: 'Eva', value: '90 €'}, {name: 'Udo', value: '50 €'}], media_url: null, basis: '', suggested: false, replaces: null, ...over,
})
const SAVED = {basis: expect.stringMatching(/./)}
const lastSlides = () => vi.mocked(api.updateWrappedDraft).mock.lastCall![1].slides

describe('slides', () => {
    it('takes over what Claude suggests only on request', async () => {
        vi.mocked(api.suggestWrappedSlides).mockResolvedValue({slides: [
            slide({suggested: true}), slide({heading: 'Ende', position: 1, kind: 'number', value: '20', rows: [], suggested: true})] as any, reply: ''})
        await openPrep([draft(1, {text: SCRIPT})])
        fireEvent.click(button('wrapped.prep.tab.slides'))
        fireEvent.click(button('presentation.suggest'))
        const [first, second] = await screen.findAllByRole('button', {name: 'presentation.accept'})
        expect(api.suggestWrappedSlides).toHaveBeenCalledWith(1, [{heading: 'Strafen', position: 0}, {heading: 'Ende', position: 1}], undefined)
        expect(second).toBeInTheDocument()
        fireEvent.click(first)
        fireEvent.click(button('presentation.discard'))
        await waitFor(() => expect(lastSlides()).toEqual([slide(SAVED)]))
    })

    it('notices when the text changes, and keeps the old slide until a new one is accepted', async () => {
        const old = slide({basis: 'old'})
        vi.mocked(api.suggestWrappedSlides).mockResolvedValue({slides: [slide({title: 'Neu', suggested: true})] as any, reply: ''})
        await openPrep([draft(1, {text: SCRIPT, slides: [old, slide({heading: 'Ende', position: 1})]})])
        fireEvent.click(button('wrapped.prep.tab.slides (1)'))
        fireEvent.click(button('presentation.refresh'))
        await waitFor(() => expect(lastSlides()![0]).toMatchObject({title: 'Neu', suggested: true, replaces: old}))
        expect(api.suggestWrappedSlides).toHaveBeenCalledWith(1, [{heading: 'Strafen', position: 0}], undefined)
        fireEvent.click(button('presentation.discard'))
        await waitFor(() => expect(lastSlides()![0]).toEqual({...old, ...SAVED}))
        expect(button('wrapped.prep.tab.slides')).toBeInTheDocument()
    })

    it('takes several questions, and drops them with the kind', async () => {
        await openPrep([draft(1, {text: SCRIPT, slides: [slide({kind: 'question', title: 'Wer?', value: 'Eva', rows: []})]})])
        fireEvent.click(button('wrapped.prep.tab.slides'))
        fireEvent.click(button(/1\. Strafen/))
        fireEvent.click(button('presentation.addQuestion'))
        fireEvent.change(screen.getByLabelText('presentation.question 2'), {target: {value: 'Wann?'}})
        expect(button('action.save')).toBeDisabled() // no answer yet
        fireEvent.change(screen.getByLabelText('presentation.answerField 2'), {target: {value: 'Mai'}})
        fireEvent.click(button('action.save'))
        await waitFor(() => expect(lastSlides()![0]).toMatchObject({title: 'Wer?', value: 'Eva', rows: [{name: 'Wann?', value: 'Mai'}]}))
        fireEvent.click(button(/1\. Strafen/))
        fireEvent.change(screen.getByLabelText('presentation.kind'), {target: {value: 'number'}})
        fireEvent.click(button('action.save'))
        await waitFor(() => expect(lastSlides()![0]).toMatchObject({kind: 'number', rows: []}))
    })

    it('edits a slide by hand and drops what belongs to another kind', async () => {
        await openPrep([draft(1, {text: SCRIPT, slides: [slide()]})])
        fireEvent.click(button('wrapped.prep.tab.slides'))
        fireEvent.click(button(/1\. Strafen/))
        fireEvent.change(screen.getByLabelText('presentation.kind'), {target: {value: 'photo'}})
        expect(button('action.save')).toBeDisabled()
        fireEvent.click(button(/Pokal/))
        fireEvent.click(button('action.save'))
        await waitFor(() => expect(lastSlides()).toEqual([slide({kind: 'photo', rows: [], media_url: '/uploads/media/a.jpg', ...SAVED})]))
        fireEvent.click(button(/1\. Strafen/))
        fireEvent.click(button('presentation.remove'))
        await waitFor(() => expect(lastSlides()).toEqual([]))
    })
})

describe('arranging slides', () => {
    const lastChange = () => vi.mocked(api.updateWrappedDraft).mock.lastCall![1]
    async function openSlides(slides: unknown[], text = SCRIPT) {
        await openPrep([draft(1, {text, slides})])
        fireEvent.click(button(/^wrapped\.prep\.tab\.slides/))
    }
    function menu(name: string, action: string) {
        fireEvent.click(button(`action.more: ${name}`))
        fireEvent.click(button(action))
    }

    it('changes slides on request, one or all of them', async () => {
        vi.mocked(api.suggestWrappedSlides).mockResolvedValue({
            slides: [slide({kind: 'number', value: '140 €', rows: [], suggested: true})] as any, reply: 'Jetzt eine Zahl.'})
        await openSlides([slide()])
        menu('Strafen', 'presentation.askClaude')
        const field = screen.getByLabelText('presentation.wishOne')
        fireEvent.change(field, {target: {value: 'Lieber eine Zahl'}})
        fireEvent.keyDown(field, {key: 'Enter'})
        expect(await screen.findByText('Jetzt eine Zahl.')).toBeInTheDocument()
        expect(api.suggestWrappedSlides).toHaveBeenLastCalledWith(1, [{heading: 'Strafen', position: 0, slide: slide()}], 'Lieber eine Zahl')
        expect(lastSlides()![0]).toMatchObject({kind: 'number', suggested: true, replaces: slide()})
        fireEvent.change(screen.getByLabelText('presentation.wish'), {target: {value: 'Mehr Witz'}})
        fireEvent.click(screen.getAllByRole('button', {name: 'wrapped.prep.send'})[1]) // the first is the chat's
        await waitFor(() => expect(vi.mocked(api.suggestWrappedSlides).mock.lastCall![1]).toHaveLength(2))
    })

    it('keeps the wish when Claude fails', async () => {
        vi.mocked(api.suggestWrappedSlides).mockRejectedValue(new Error('ai_unavailable:api_error'))
        await openSlides([])
        fireEvent.change(screen.getByLabelText('presentation.wish'), {target: {value: 'Mehr Witz'}})
        fireEvent.click(screen.getAllByRole('button', {name: 'wrapped.prep.send'})[1]) // the first is the chat's
        expect(await screen.findByRole('alert')).toHaveTextContent('ai.error.unavailable')
        expect(screen.getByLabelText('presentation.wish')).toHaveValue('Mehr Witz')
    })

    it('keeps what was written while Claude was thinking', async () => {
        let answer = (_: unknown) => {}
        vi.mocked(api.suggestWrappedSlides).mockReturnValue(new Promise(r => { answer = r }) as any)
        await openSlides([])
        fireEvent.click(button('presentation.suggest'))
        await waitFor(() => expect(api.suggestWrappedSlides).toHaveBeenCalled())
        fireEvent.change(manuscript(), {target: {value: '# Neu\n# Bußgelder\nTeures Jahr\n# Ende'}})
        answer({slides: [slide({suggested: true})], reply: ''})
        await waitFor(() => expect(lastSlides()).toMatchObject([{heading: 'Bußgelder', position: 1, suggested: true}]))
        expect(screen.getByLabelText('wrapped.prep.manuscript')).toHaveValue('# Neu\n# Bußgelder\nTeures Jahr\n# Ende')
    })

    it('moves a slide to another heading', async () => {
        await openSlides([slide()])
        menu('Strafen', 'presentation.moveTo')
        fireEvent.click(within(screen.getByRole('dialog', {name: 'Teuerste Kegler'})).getByRole('button', {name: /2\. Ende/}))
        await waitFor(() => expect(lastSlides()).toEqual([slide({heading: 'Ende', position: 1, detached: false, ...SAVED})]))
    })

    it('detaches a slide and gives it to another heading, whose slide is detached then', async () => {
        const other = slide({heading: 'Ende', position: 1, title: 'Andere'})
        await openSlides([slide(), other])
        menu('Strafen', 'presentation.detach')
        await waitFor(() => expect(lastSlides()).toMatchObject([{title: 'Andere'}, {title: 'Teuerste Kegler', detached: true}]))
        fireEvent.click(button('presentation.assign'))
        fireEvent.click(within(screen.getByRole('dialog', {name: 'Teuerste Kegler'})).getByRole('button', {name: /2\. Ende/}))
        await waitFor(() => expect(lastSlides()).toMatchObject([
            {title: 'Teuerste Kegler', heading: 'Ende', detached: false}, {title: 'Andere', detached: true}]))
    })

    it('moves a section with its text and slide', async () => {
        await openSlides([slide()])
        menu('Strafen', 'presentation.down')
        await waitFor(() => expect(lastChange()).toMatchObject({
            text: '# Ende\nProst\n\n# Strafen\nTeures Jahr', slides: [{heading: 'Strafen', position: 1, title: 'Teuerste Kegler'}]}))
    })

    it('creates a slide as a new heading, whose title it shows without one of its own', async () => {
        await openSlides([slide({heading: 'Ende', position: 1})])
        menu('Strafen', 'presentation.addAfter')
        fireEvent.change(screen.getByLabelText('presentation.heading'), {target: {value: '# Rekorde'}})
        fireEvent.click(button('presentation.create'))
        const sheet = within(await screen.findByRole('dialog', {name: 'Rekorde'}))
        expect(sheet.getByLabelText('presentation.heading')).toHaveAttribute('placeholder', 'Rekorde')
        fireEvent.change(sheet.getByLabelText('presentation.kind.number'), {target: {value: '9'}})
        fireEvent.click(sheet.getByRole('button', {name: 'action.save'}))
        await waitFor(() => expect(lastSlides()).toMatchObject([
            {heading: 'Rekorde', position: 1, title: '', value: '9'}, {heading: 'Ende', position: 2}]))
        expect(manuscript()).toHaveValue('# Strafen\nTeures Jahr\n\n# Rekorde\n\n# Ende\nProst')
    })

    it('leads from a slide to its heading in the manuscript', async () => {
        await openSlides([slide()])
        menu('Ende', 'presentation.toManuscript')
        const field = screen.getByLabelText<HTMLTextAreaElement>('wrapped.prep.manuscript')
        expect(field.value.slice(field.selectionStart)).toBe('# Ende\nProst')
    })

    it('starts without a manuscript', async () => {
        await openSlides([], '')
        fireEvent.click(button('presentation.add'))
        fireEvent.change(screen.getByLabelText('presentation.heading'), {target: {value: 'Los'}})
        fireEvent.click(button('presentation.create'))
        await waitFor(() => expect(lastChange()).toEqual({text: '# Los'}))
    })

    it('keeps the slide while its heading is retyped in the manuscript', async () => {
        await openPrep([draft(1, {text: SCRIPT, slides: [slide({basis: 'old'}), slide({heading: 'Ende', position: 1})]})])
        const field = manuscript()
        for (const line of ['# S', '# ', '# B', '# Bußen']) fireEvent.change(field, {target: {value: SCRIPT.replace('# Strafen', line)}})
        fireEvent.click(button(/^wrapped\.prep\.tab\.slides/))
        expect(screen.queryByText('presentation.loose')).toBeNull()
        await waitFor(() => expect(lastSlides()).toMatchObject([{heading: 'Bußen', position: 0}, {heading: 'Ende', position: 1}]), {timeout: 2000})
    })

    it('shows in the manuscript what each heading puts on a slide, and leads there', async () => {
        await openPrep([draft(1, {text: SCRIPT, slides: [slide()]})])
        fireEvent.click(button('wrapped.prep.tab.manuscript'))
        expect(button(/presentation\.slide.*presentation\.kind\.title/)).toBeInTheDocument()
        fireEvent.click(button(/presentation\.slide.*presentation\.kind\.ranking/))
        expect(screen.getByRole('dialog', {name: 'Strafen'})).toBeInTheDocument()
    })
})

describe('presenting', () => {
    async function present(last: Partial<WrappedSlide> = {suggested: true}) {
        vi.mocked(api.showOnTv).mockResolvedValue(undefined)
        vi.mocked(api.leaveTv).mockResolvedValue(undefined)
        await openPrep([draft(1, {text: SCRIPT, slides: [slide(), slide({heading: 'Ende', position: 1, ...last})]})])
        fireEvent.click(button('wrapped.prep.tab.slides'))
        fireEvent.click(button('presentation.open'))
        return within(screen.getByRole('dialog', {name: 'presentation.title'}))
    }

    it('goes section by section and uncovers a ranking bit by bit', async () => {
        const view = await present()
        const seen = within(view.getByTestId('slide-preview'))
        expect(view.getByText('Teures Jahr')).toBeInTheDocument()
        expect(seen.queryByText('Udo')).toBeNull()
        expect(view.getByText('2. Udo (50 €)')).toBeInTheDocument()
        fireEvent.click(view.getByRole('button', {name: 'presentation.uncover'}))
        expect(seen.getByText('Udo')).toBeInTheDocument()
        expect(seen.queryByText('Eva')).toBeNull()
        fireEvent.keyDown(document, {key: 'PageDown'})
        expect(seen.getByText('Eva')).toBeInTheDocument()
        fireEvent.click(view.getByRole('button', {name: 'presentation.next'}))
        expect(view.getByText('Prost')).toBeInTheDocument()
        fireEvent.keyDown(document, {key: 'ArrowLeft'}) // back, with everything uncovered
        expect(seen.getByText('Eva')).toBeInTheDocument()
        fireEvent.keyDown(document, {key: 'ArrowRight'})
        fireEvent.click(view.getByRole('button', {name: 'presentation.finish'}))
        expect(screen.queryByRole('dialog', {name: 'presentation.title'})).toBeNull()
        expect(api.showOnTv).not.toHaveBeenCalled() // rehearsing gives nothing away
    })

    it('takes the TV board along and gives it back', async () => {
        const view = await present()
        fireEvent.click(view.getByRole('switch', {name: 'presentation.tv'}))
        await waitFor(() => expect(api.showOnTv).toHaveBeenCalledTimes(1))
        expect(JSON.stringify(vi.mocked(api.showOnTv).mock.calls[0])).not.toMatch(/Eva|Udo|Teures Jahr/)
        fireEvent.click(view.getByRole('button', {name: 'presentation.uncover'}))
        await waitFor(() => expect(vi.mocked(api.showOnTv).mock.lastCall![1].rows).toEqual([
            {name: null, value: null}, {name: 'Udo', value: '50 €'}]))
        fireEvent.keyDown(document, {key: 'Escape'})
        await waitFor(() => expect(api.leaveTv).toHaveBeenCalledWith(1))
    })

    it('asks one question after the other', async () => {
        const view = await present({kind: 'question', title: 'Wer?', value: 'Eva', rows: [{name: 'Wann?', value: 'Mai'}]})
        for (let i = 0; i < 3; i++) fireEvent.keyDown(document, {key: 'ArrowRight'})
        const preview = within(view.getByTestId('slide-preview'))
        expect(preview.getByText('Wer?')).toBeInTheDocument()
        fireEvent.click(view.getByRole('button', {name: 'presentation.answer'}))
        expect(preview.getByText('Eva')).toBeInTheDocument()
        expect(view.getByText('Wann?')).toBeInTheDocument() // the cue
        fireEvent.click(view.getByRole('button', {name: 'presentation.next'}))
        expect(preview.getByText('Wann?')).toBeInTheDocument()
        expect(preview.queryByText('Eva')).toBeNull()
        fireEvent.click(view.getByRole('button', {name: 'presentation.answer'}))
        expect(preview.getByText('Mai')).toBeInTheDocument()
        expect(view.getByRole('button', {name: 'presentation.finish'})).toBeInTheDocument()
    })

    it('tells the TV board which photos to load ahead', async () => {
        const photo = '/uploads/media/media_1_a.jpg'
        const view = await present({kind: 'photo', media_url: photo})
        fireEvent.click(view.getByRole('switch', {name: 'presentation.tv'}))
        await waitFor(() => expect(vi.mocked(api.showOnTv).mock.lastCall?.[1]).toMatchObject({media_url: null, preload: [photo]}))
    })

    it('shows the slides big on this device, notes only on request', async () => {
        await openPrep([draft(1, {text: SCRIPT, slides: [slide()]})])
        fireEvent.click(button('wrapped.prep.tab.slides'))
        fireEvent.click(button('presentation.big'))
        const view = within(screen.getByRole('dialog', {name: 'presentation.title'}))
        const big = view.getByTestId('slide-big')
        expect(view.queryByText('Teures Jahr')).toBeNull()
        big.getBoundingClientRect = () => ({left: 0, width: 300}) as DOMRect
        fireEvent.click(big, {clientX: 200})
        expect(view.getByText('Udo')).toBeInTheDocument()
        fireEvent.click(big, {clientX: 20})
        expect(view.queryByText('Udo')).toBeNull()
        fireEvent.click(view.getByRole('button', {name: 'presentation.notes'}))
        expect(screen.getByText('Teures Jahr')).toBeInTheDocument()
    })

    it('hands out the link for a second screen', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        vi.stubGlobal('navigator', {...navigator, clipboard: {writeText}})
        try {
            const view = await present()
            fireEvent.click(view.getByRole('button', {name: 'presentation.screen'}))
            fireEvent.click(button('scoreboard.copyLink'))
            expect(await screen.findByText('ai.copied')).toBeInTheDocument()
            expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/tv/tv-tok`)
            expect(screen.getByRole('img', {name: 'scoreboard.qr'})).toBeInTheDocument()
        } finally {
            vi.unstubAllGlobals()
        }
    })

    it('goes on when the TV board cannot be reached', async () => {
        const view = await present()
        vi.mocked(api.showOnTv).mockRejectedValue(new Error('offline'))
        fireEvent.click(view.getByRole('switch', {name: 'presentation.tv'}))
        expect(await view.findByText('presentation.tvFailed')).toBeInTheDocument()
        fireEvent.click(view.getByRole('button', {name: 'presentation.uncover'}))
        expect(within(view.getByTestId('slide-preview')).getByText('Udo')).toBeInTheDocument()
    })
})
