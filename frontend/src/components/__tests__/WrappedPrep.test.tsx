import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
vi.mock('@/api/client.ts', () => ({api: {getWrappedPrep: vi.fn(), saveWrappedPrep: vi.fn(), askWrappedPrep: vi.fn(), createAnnouncement: vi.fn()}}))
let released = false
vi.mock('@/hooks/useWrapped.tsx', () => ({useWrappedReleased: () => () => released}))
let aiEnabled = true
vi.mock('@/hooks/useAiEnabled.ts', () => ({useAiEnabled: () => aiEnabled}))
vi.mock('@/hooks/useOnline.ts', () => ({useOnline: () => true}))
vi.mock('@/components/ui/Toast.tsx', () => ({showToast: vi.fn()}))
vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))
vi.mock('@/components/ui/Sheet.tsx', () => ({
    Sheet: ({open, title, children}: any) => open ? <div role="dialog" aria-label={title}>{children}</div> : null,
}))

import {api} from '@/api/client.ts'
import {showToast} from '@/components/ui/Toast.tsx'
import {WrappedPrep} from '../WrappedPrep'

const CLUB = {
    year: 2026, evening_count: 20, avg_players: 8.5, guest_count: 3, penalty_total: 900, penalty_count: 400,
    top_penalty_type: {name: 'Pudel', icon: '🐩', count: 90}, game_count: 60, king_count: 7, total_beers: 200, total_shots: 40,
    total_pins: 0, throw_count: 0, sticker_count: 0, sticker_places: [], trip_destination: 'Mallorca', president: 'Tina',
}
const PREP = {
    facts: {
        year: 2026, club: CLUB, previous_year: {...CLUB, game_count: 55},
        members: [{
            id: 1, name: 'Pudelkönig', evenings_attended: 18, attendance_pct: 90, penalty_total: 120, penalty_count: 50,
            biggest_penalty: null, top_penalty_type: null, king_count: 4, prediction_tips: 0, prediction_hits: 0,
            prediction_points: 0, game_wins: 9, total_beers: 30, total_shots: 0, avg_pins: null, best_avg_pins: null,
            penalty_rank: 1, title_key: 'sinner', title_icon: '😈', sticker_count: 0, sticker_places: [],
        }],
        evenings: [{date: '2026-03-10', venue: null, player_count: 8, king: 'Tina', penalty_total: 40, top_payer: null, highlights: ['Alle Neune']}],
    },
    text: 'Mein Anfang',
}

async function openPrep() {
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
    render(<QueryClientProvider client={qc}><WrappedPrep year={2026}/></QueryClientProvider>)
    fireEvent.click(screen.getByRole('button', {name: /wrapped\.prep\.title 2026/}))
    await screen.findByText('wrapped.prep.manuscript')
}

beforeEach(() => {
    vi.mocked(api.getWrappedPrep).mockResolvedValue(structuredClone(PREP) as any)
    vi.mocked(api.saveWrappedPrep).mockImplementation(async (_y, text) => ({text}))
})
afterEach(() => {
    vi.clearAllMocks()
    aiEnabled = true
    released = false
})

describe('WrappedPrep', () => {
    it('shows the figures in detail', async () => {
        await openPrep()
        fireEvent.click(screen.getByRole('button', {name: /wrapped\.prep\.clubFigures/}))
        expect(screen.getByText('60 (wrapped.prep.before 55)')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', {name: /wrapped\.prep\.members/}))
        expect(screen.getByText(/wrapped\.title\.sinner/)).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', {name: /stats\.evenings/}))
        expect(screen.getByText(/✨ Alle Neune/)).toBeInTheDocument()
    })

    it('sends a suggestion, takes over the new manuscript and can undo it', async () => {
        vi.mocked(api.askWrappedPrep).mockResolvedValue({reply: 'Entwurf steht.', text: 'Neuer Text', suggestions: ['Schluss kürzen']})
        await openPrep()
        fireEvent.click(screen.getByRole('button', {name: 'wrapped.prep.starter.draft'}))
        expect(await screen.findByText('Neuer Text')).toBeInTheDocument()
        expect(api.askWrappedPrep).toHaveBeenCalledWith(2026, {message: 'wrapped.prep.starter.draft', text: 'Mein Anfang', history: []})
        expect(screen.getByText('Entwurf steht.')).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', {name: 'Schluss kürzen'}))
        await waitFor(() => expect(vi.mocked(api.askWrappedPrep).mock.calls[1][1].history).toHaveLength(2))
        await waitFor(() => expect(screen.getByRole('button', {name: 'action.undo'})).toBeEnabled())
    })

    it('restores the manuscript from before the last change', async () => {
        vi.mocked(api.askWrappedPrep).mockResolvedValue({reply: 'ok', text: 'Neuer Text', suggestions: []})
        await openPrep()
        fireEvent.click(screen.getByRole('button', {name: 'wrapped.prep.starter.draft'}))
        await screen.findByText('Neuer Text')
        fireEvent.click(screen.getByRole('button', {name: 'action.undo'}))
        expect(await screen.findByText('Mein Anfang')).toBeInTheDocument()
        expect(api.saveWrappedPrep).toHaveBeenCalledWith(2026, 'Mein Anfang')
    })

    it('keeps the manuscript when only a question was answered', async () => {
        vi.mocked(api.askWrappedPrep).mockResolvedValue({reply: 'Karl.', text: null, suggestions: []})
        await openPrep()
        fireEvent.change(screen.getByLabelText('wrapped.prep.ask'), {target: {value: 'Wer?'}})
        fireEvent.click(screen.getByRole('button', {name: 'wrapped.prep.send'}))
        expect(await screen.findByText('Karl.')).toBeInTheDocument()
        expect(screen.getByText('Mein Anfang')).toBeInTheDocument()
        expect(screen.queryByRole('button', {name: 'action.undo'})).toBeNull()
    })

    it('keeps the question when the AI fails', async () => {
        vi.mocked(api.askWrappedPrep).mockRejectedValue(new Error('ai_unavailable:api_error'))
        await openPrep()
        fireEvent.change(screen.getByLabelText('wrapped.prep.ask'), {target: {value: 'Wer?'}})
        fireEvent.click(screen.getByRole('button', {name: 'wrapped.prep.send'}))
        await waitFor(() => expect(showToast).toHaveBeenCalledWith('ai.error.unavailable', 'error'))
        expect(screen.getByLabelText('wrapped.prep.ask')).toHaveValue('Wer?')
    })

    it('posts the manuscript to the news, but not before the review is out', async () => {
        await openPrep()
        expect(screen.queryByRole('button', {name: /wrapped\.prep\.post/})).toBeNull()
        expect(screen.getByText('wrapped.prep.postLater')).toBeInTheDocument()

        cleanup()
        released = true
        vi.mocked(api.createAnnouncement).mockResolvedValue({} as any)
        await openPrep()
        fireEvent.click(screen.getByRole('button', {name: /wrapped\.prep\.post/}))
        await waitFor(() => expect(api.createAnnouncement).toHaveBeenCalledWith({title: 'wrapped.prep.postTitle', text: 'Mein Anfang'}))
        await waitFor(() => expect(showToast).toHaveBeenCalledWith('wrapped.prep.posted 📣'))
    })

    it('works by hand without the AI', async () => {
        aiEnabled = false
        await openPrep()
        expect(screen.queryByText('wrapped.prep.chat')).toBeNull()
        fireEvent.click(screen.getByRole('button', {name: 'action.edit'}))
        fireEvent.change(screen.getByLabelText('wrapped.prep.manuscript'), {target: {value: 'Von Hand'}})
        fireEvent.click(screen.getByRole('button', {name: 'action.save'}))
        await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
        expect(screen.getByText('Von Hand')).toBeInTheDocument()
        expect(api.saveWrappedPrep).toHaveBeenCalledWith(2026, 'Von Hand')
    })
})
