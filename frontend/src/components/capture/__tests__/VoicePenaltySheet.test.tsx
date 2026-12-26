/** Saying penalties in the capture sheet: heard, shown, booked only on confirmation. */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {act, fireEvent, render, screen} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {useAppStore} from '@/store/app.ts'
import {CaptureSheet} from '../CaptureSheet.tsx'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key, t: (key: string) => key}))
vi.mock('@/api/client.ts', () => ({api: {addPenalty: vi.fn(), deletePenalty: vi.fn(), getEvening: vi.fn()}}))
vi.mock('@/offlineQueue.ts', () => ({offlineQueue: {getAll: vi.fn(), remove: vi.fn(), removePlayer: vi.fn()}}))
vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))
vi.mock('@/hooks/useClub.ts', () => ({useAudioCallouts: () => false, useCaptureHoldMs: () => 4000}))

class FakeRecognition {
    static last: FakeRecognition
    lang = ''
    interimResults = false
    maxAlternatives = 1
    onresult: ((e: unknown) => void) | null = null
    onerror: ((e: {error: string}) => void) | null = null
    onend: (() => void) | null = null
    start = vi.fn()
    stop = vi.fn(() => this.onend?.())
    abort = vi.fn()
    constructor() { FakeRecognition.last = this }
}
const say = (...readings: string[]) => act(async () => {
    FakeRecognition.last.onresult?.({results: [readings.map(transcript => ({transcript}))]})
    FakeRecognition.last.onend?.()
})

const evening = {
    id: 42, date: '2026-01-10T00:00:00', is_closed: false, teams: [], games: [], highlights: [],
    players: [
        {id: 11, regular_member_id: 2, name: 'Hansi', nickname: null, is_king: false, team_id: null},
        {id: 12, regular_member_id: 3, name: 'Uschi', nickname: null, is_king: false, team_id: null},
    ],
    penalty_log: [], drink_rounds: [],
}
const onClose = vi.fn()

function open(startWithVoice = true) {
    return render(
        <QueryClientProvider client={new QueryClient()}>
            <CaptureSheet evening={evening as never} invalidate={vi.fn()} cancelPendingItem={vi.fn()}
                          onClose={onClose} onCustom={vi.fn()} startWithVoice={startWithVoice}/>
        </QueryClientProvider>,
    )
}
const bookButton = () => screen.queryByRole('button', {name: /^voice\.book/})
const booked = () => vi.mocked(api.addPenalty).mock.calls
    .map(([, b]) => [b.penalty_type_name, b.player_ids, b.amount])

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    vi.mocked(api.addPenalty).mockResolvedValue([{id: 1}] as never)
    useAppStore.setState({
        user: {id: 1, regular_member_id: 1, preferred_locale: 'de'} as never,
        penaltyTypes: [
            {id: 1, icon: '🚫', name: 'Gosse', default_amount: 0.1, sound_key: null},
            {id: 2, icon: '💥', name: 'Bande', default_amount: 0.5, sound_key: null},
        ] as never,
        regularMembers: [],
    })
})
afterEach(() => {
    vi.unstubAllGlobals()
    useAppStore.setState({user: null, penaltyTypes: [], regularMembers: []})
})

describe('VoicePenaltySheet', () => {
    it('listens at once and books what was said only after confirming', async () => {
        open(false)
        fireEvent.click(screen.getByRole('button', {name: 'voice.open'}))
        expect(FakeRecognition.last.start).toHaveBeenCalled()
        expect(FakeRecognition.last.lang).toBe('de-DE')
        await say('Hansi zwei Gosse, Bande für Uschi')
        expect(api.addPenalty).not.toHaveBeenCalled()
        await act(async () => { fireEvent.click(bookButton()!) })
        expect(booked()).toEqual([['Gosse', [11], 2], ['Bande', [12], 1]])
        expect(screen.queryByRole('dialog', {name: 'voice.title'})).not.toBeInTheDocument()
        expect(onClose).not.toHaveBeenCalled()
    })

    it('takes the reading that fits tonight’s names', async () => {
        open()
        await say('Handy Dose', 'Hansi Gosse')
        expect(screen.getByRole('textbox')).toHaveValue('Hansi Gosse')
    })

    it('leaves out a removed line and names what it did not understand', async () => {
        open()
        await say('Hansi Gosse und Bande und Banane')
        expect(screen.getByRole('alert')).toHaveTextContent('voice.unknown: banane')
        fireEvent.click(screen.getByRole('button', {name: 'capture.remove: Gosse (Hansi)'}))
        await act(async () => { fireEvent.click(bookButton()!) })
        expect(booked()).toEqual([['Bande', [11], 1]])
    })

    it('says so when the microphone is refused, and still takes typed text', async () => {
        open()
        await act(async () => { FakeRecognition.last.onerror?.({error: 'not-allowed'}) })
        expect(screen.getByRole('status')).toHaveTextContent('voice.error.permission')
        fireEvent.change(screen.getByRole('textbox'), {target: {value: 'Uschi Gosse'}})
        expect(bookButton()).toBeInTheDocument()
    })

    it('stops listening when someone types, so that speech does not overwrite the text', async () => {
        open()
        fireEvent.change(screen.getByRole('textbox'), {target: {value: 'Uschi Gosse'}})
        expect(FakeRecognition.last.abort).toHaveBeenCalled()
        await say('Hansi Bande')
        expect(screen.getByRole('textbox')).toHaveValue('Uschi Gosse')
        expect(bookButton()).toBeInTheDocument()
    })

    it('offers only the text field where the browser cannot listen', () => {
        vi.stubGlobal('SpeechRecognition', undefined)
        open()
        expect(screen.getByText('voice.unsupported')).toBeInTheDocument()
        expect(screen.queryByRole('button', {name: 'voice.start'})).not.toBeInTheDocument()
    })

    it('stops listening when it closes, and Escape closes only this sheet', () => {
        open()
        fireEvent.keyDown(document, {key: 'Escape'})
        expect(FakeRecognition.last.abort).toHaveBeenCalled()
        expect(screen.queryByRole('dialog', {name: 'voice.title'})).not.toBeInTheDocument()
        expect(onClose).not.toHaveBeenCalled()
    })
})
