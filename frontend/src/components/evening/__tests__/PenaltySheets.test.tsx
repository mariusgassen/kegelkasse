import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import type {ReactElement} from 'react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {api} from '@/api/client.ts'
import {playSound} from '@/lib/soundboard'
import {useAppStore} from '@/store/app.ts'
import {PenaltyAddSheet} from '../PenaltyAddSheet'
import {PenaltyEditSheet} from '../PenaltyEditSheet'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
vi.mock('@/lib/soundboard', () => ({playSound: vi.fn()}))
vi.mock('@/hooks/useClub', () => ({useAudioCallouts: () => true}))
vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))

const START = new Date('2026-03-10T19:00:00Z').getTime()
const LAST_MINUTE = new Date('2026-03-10T23:09:00Z').getTime()
const EVENING = {
    id: 5, date: '2026-03-10T19:00:00Z', ended_at: '2026-03-10T23:10:30Z', is_closed: true,
    players: [{id: 11, name: 'Hans'}, {id: 12, name: 'Klaus', nickname: 'Kläuschen'}], penalty_log: [], games: [],
} as any
const ENTRY = {
    id: 7, player_id: 11, player_name: 'Hans', penalty_type_name: 'Pudel', icon: '🐩', amount: 1, mode: 'count',
    unit_amount: 0.5, game_id: null, client_timestamp: START,
} as any

const onSaved = vi.fn()
const onClose = vi.fn()
const show = (ui: ReactElement) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>)
const press = (name: string) => fireEvent.click(screen.getByRole('button', {name}))

beforeEach(() => {
    useAppStore.setState({penaltyTypes: [
        {id: 1, name: 'Pudel', icon: '🐩', default_amount: 0.5, sound_key: 'bell'},
        {id: 2, name: 'Bande', icon: '🎱', default_amount: 2, sound_key: null},
    ] as any})
    vi.spyOn(api, 'addPenalty').mockResolvedValue([])
    vi.spyOn(api, 'updatePenalty').mockResolvedValue(undefined)
})
afterEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
    useAppStore.setState({penaltyTypes: []})
})

describe('PenaltyAddSheet', () => {
    async function add(evening: any) {
        show(<PenaltyAddSheet evening={evening} onClose={onClose} onSaved={onSaved}/>)
        if (!evening.is_closed) press('penalty.quick')
        press('Hans')
        press('penalty.confirm')
        await waitFor(() => expect(onSaved).toHaveBeenCalled())
        return vi.mocked(api.addPenalty).mock.calls[0]
    }

    it('books into the past evening, silently and not offline', async () => {
        const [id, booking, options] = await add(EVENING)
        expect(id).toBe(5)
        expect(booking).toMatchObject({player_ids: [11], penalty_type_name: 'Pudel', amount: 1, unit_amount: 0.5})
        expect(booking.client_timestamp).toBeGreaterThanOrEqual(LAST_MINUTE)
        expect(booking.client_timestamp).toBeLessThan(LAST_MINUTE + 60_000)
        expect(options).toEqual({noQueue: true})
        expect(playSound).not.toHaveBeenCalled()
        expect(onClose).toHaveBeenCalled()
    })

    it('gives two equal late entries different timestamps, as the server drops a repeated one', async () => {
        vi.spyOn(Math, 'random').mockReturnValueOnce(0.1).mockReturnValueOnce(0.2)
        const [, first] = await add(EVENING)
        vi.mocked(api.addPenalty).mockClear()
        document.body.innerHTML = ''
        const [, second] = await add(EVENING)
        expect(second.client_timestamp).not.toBe(first.client_timestamp)
    })

    it('books now and plays the sound while the evening runs', async () => {
        const before = Date.now()
        const [, booking] = await add({...EVENING, is_closed: false})
        expect(booking.client_timestamp).toBeGreaterThanOrEqual(before)
        expect(playSound).toHaveBeenCalledWith('bell')
        expect(screen.queryByText('penalty.date')).toBeNull()
    })
})

describe('PenaltyEditSheet', () => {
    async function save(entry = ENTRY) {
        press('action.save')
        await waitFor(() => expect(api.updatePenalty).toHaveBeenCalled())
        expect(api.updatePenalty).toHaveBeenCalledWith(5, entry.id, expect.anything(), {noQueue: true})
        return vi.mocked(api.updatePenalty).mock.calls[0][2]
    }
    const edit = (entry = ENTRY) =>
        show(<PenaltyEditSheet evening={EVENING} entry={entry} onClose={onClose} onSaved={onSaved}/>)

    it('brings the price of the new type along', async () => {
        edit()
        press('🎱 Bande')
        expect(await save()).toEqual({penalty_type_name: 'Bande', icon: '🎱', unit_amount: 2})
    })

    it('leaves a frozen price alone when only the person changes', async () => {
        const entry = {...ENTRY, unit_amount: 0.3}
        edit(entry)
        press('Kläuschen')
        expect(await save(entry)).toEqual({player_id: 12})
    })

    it('lets a custom count penalty change its price', async () => {
        const entry = {...ENTRY, penalty_type_name: 'Sonderstrafe'}
        edit(entry)
        fireEvent.change(screen.getByPlaceholderText('0,50'), {target: {value: '1,25'}})
        expect(await save(entry)).toEqual({unit_amount: 1.25})
    })
})
