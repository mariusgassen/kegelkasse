/** Taking bookings back in the phone sheet, which offers no undo on the island. */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {act, fireEvent, render, screen, within} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {useAppStore} from '@/store/app.ts'
import {HOLD_MS} from '@/lib/capture.ts'
import {toastError} from '@/utils/error.ts'
import {CaptureSheet} from '../CaptureSheet.tsx'

import {offlineQueue} from '@/offlineQueue.ts'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key, t: (key: string) => key}))
vi.mock('@/api/client.ts', () => ({
    api: {addPenalty: vi.fn(), deletePenalty: vi.fn(), getEvening: vi.fn()},
}))
vi.mock('@/offlineQueue.ts', () => ({offlineQueue: {getAll: vi.fn(), remove: vi.fn(), removePlayer: vi.fn()}}))
vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))
vi.mock('@/hooks/useClub.ts', () => ({useAudioCallouts: () => false, useCaptureHoldMs: () => HOLD_MS}))

const evening = {
    id: 42, date: '2026-01-10T00:00:00', is_closed: false, teams: [], games: [], highlights: [],
    players: [
        {id: 11, regular_member_id: 2, name: 'Hansi', nickname: null, is_king: false, team_id: null},
        {id: 12, regular_member_id: 3, name: 'Uschi', nickname: null, is_king: false, team_id: null},
    ],
    penalty_log: [] as object[], drink_rounds: [] as object[],
}

const tap = (element: HTMLElement) => act(async () => { fireEvent.click(element) })
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const person = (name: string) =>
    within(screen.getByRole('group', {name: 'penalty.who'})).getByRole('button', {name: new RegExp(`^${name}`)})
const penalty = (name: string) => screen.getByRole('button', {name: new RegExp(`${name}.*€`)})
const footer = () => within(screen.getByTestId('capture-footer'))
const undo = () => footer().getByRole('button', {name: 'capture.undoLast'})
const removed = () => vi.mocked(api.deletePenalty).mock.calls.map(([, id]) => id).sort()

function open() {
    render(
        <QueryClientProvider client={new QueryClient()}>
            <CaptureSheet evening={evening as never} invalidate={vi.fn()} cancelPendingItem={vi.fn()}
                          onClose={vi.fn()} onCustom={vi.fn()}/>
        </QueryClientProvider>,
    )
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    let id = 100
    vi.mocked(api.addPenalty).mockImplementation((_, body) =>
        Promise.resolve((body.player_ids ?? []).map(() => ({id: ++id}))) as never)
    vi.mocked(api.deletePenalty).mockResolvedValue(undefined)
    useAppStore.setState({
        user: {id: 1, ui_design: 'new', regular_member_id: 1} as never,
        penaltyTypes: [
            {id: 1, icon: '🚫', name: 'Gosse', default_amount: 0.1, sound_key: null},
            {id: 2, icon: '💥', name: 'Bande', default_amount: 0.5, sound_key: null},
        ] as never,
        regularMembers: [],
    })
})

afterEach(() => {
    useAppStore.setState({user: null, penaltyTypes: [], regularMembers: []})
    vi.useRealTimers()
})

describe('CaptureSheet — undo last', () => {
    it('is not offered before anything was booked', () => {
        open()
        expect(footer().queryByRole('button')).not.toBeInTheDocument()
    })

    it('takes back a whole collected tray after a tap on a person', async () => {
        open()
        await tap(penalty('Gosse'))
        await tap(penalty('Bande'))
        await tap(person('Hansi'))
        expect(footer().getByText(/capture\.last: Hansi · Gosse, Bande/)).toBeInTheDocument()
        await tap(undo())
        expect(removed()).toEqual([101, 102])
        expect(footer().queryByRole('button', {name: 'capture.undoLast'})).not.toBeInTheDocument()
    })

    it('takes back a penalty for everybody it was booked to', async () => {
        open()
        await tap(screen.getByRole('switch', {name: 'capture.several'}))
        await tap(person('Hansi'))
        await tap(person('Uschi'))
        await tap(penalty('Gosse'))
        await tap(undo())
        expect(removed()).toEqual([101, 102])
    })

    it('stays after the selection was released, and goes back one booking at a time', async () => {
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await tap(penalty('Bande'))
        await wait(HOLD_MS + 100)
        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'false')
        await tap(undo())
        expect(removed()).toEqual([102])
        await tap(undo())
        expect(removed()).toEqual([101, 102])
    })

    it('ignores a second tap while it is still taking the booking back', async () => {
        let done!: () => void
        vi.mocked(api.deletePenalty).mockReturnValue(new Promise<void>(r => { done = r }) as never)
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await tap(penalty('Bande'))
        await tap(undo())
        await tap(undo())
        expect(removed()).toEqual([102])
        await act(async () => { done() })
        expect(undo()).toBeEnabled()
    })

    it('means the same booking again after it could not be taken back', async () => {
        vi.mocked(api.deletePenalty).mockRejectedValueOnce(new Error('offline'))
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await tap(penalty('Bande'))
        await wait(HOLD_MS + 100)
        await tap(undo())
        expect(toastError).toHaveBeenCalledWith(new Error('offline'))
        expect(footer().getByText(/capture\.last: Hansi · Bande/)).toBeInTheDocument()
        await tap(undo())
        expect(removed()).toEqual([102, 102])
        expect(footer().getByText(/capture\.last: Hansi · Gosse/)).toBeInTheDocument()
    })

    it('keeps only what is still charged of a partly taken back tray', async () => {
        vi.mocked(api.deletePenalty).mockImplementation((_, id) =>
            id === 102 ? Promise.reject(new Error('offline')) : Promise.resolve(undefined as never))
        open()
        await tap(penalty('Gosse'))
        await tap(penalty('Bande'))
        await tap(person('Hansi'))
        await tap(undo())
        expect(footer().getByText(/capture\.last: Hansi · Bande$/)).toBeInTheDocument()
    })

    it('can take back a handed-out tray while it is still collected', async () => {
        open()
        await tap(screen.getByRole('switch', {name: 'capture.several'}))
        await tap(penalty('Gosse'))
        await tap(person('Hansi'))
        await tap(undo())
        expect(removed()).toEqual([101])
        await tap(person('Hansi'))
        expect(api.addPenalty).toHaveBeenCalledTimes(2)
    })

    it('lets you remove a single penalty or cancel the running selection', async () => {
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await tap(penalty('Bande'))
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(1)
        await tap(footer().getByRole('button', {name: 'capture.remove: Gosse'}))
        expect(removed()).toEqual([101])
        expect(footer().queryByRole('button', {name: 'capture.remove: Gosse'})).not.toBeInTheDocument()
        await tap(footer().getByRole('button', {name: 'action.cancel'}))
        expect(removed()).toEqual([101, 102])
        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'false')
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(0)
    })

    it('does not show the hold bar when nobody is selected', async () => {
        open()
        await tap(penalty('Gosse'))
        await tap(person('Hansi'))
        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'false')
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(0)
    })

    it('removes a multi-player offline chip cleanly without resurrecting it', async () => {
        vi.mocked(api.addPenalty).mockResolvedValue(null as never)
        vi.mocked(offlineQueue.getAll).mockImplementation(async () => {
            const ts = vi.mocked(api.addPenalty).mock.calls[0]?.[1].client_timestamp
            return ts ? [{id: 7, method: 'POST', path: '/evening/42/penalties', body: {client_timestamp: ts, player_ids: [11, 12]}, timestamp: 0}] : []
        })
        vi.mocked(offlineQueue.removePlayer).mockResolvedValue(true)
        open()
        await tap(screen.getByRole('switch', {name: 'capture.several'}))
        await tap(person('Hansi'))
        await tap(person('Uschi'))
        await tap(penalty('Gosse'))

        await tap(footer().getByRole('button', {name: 'capture.remove: Gosse (Hansi)'}))
        expect(offlineQueue.removePlayer).toHaveBeenCalledWith(7, 11)
        expect(footer().queryByRole('button', {name: 'capture.remove: Gosse (Hansi)'})).not.toBeInTheDocument()
        expect(footer().getByRole('button', {name: 'capture.remove: Gosse (Uschi)'})).toBeInTheDocument()

        await tap(footer().getByRole('button', {name: 'capture.remove: Gosse (Uschi)'}))
        expect(footer().queryByRole('button', {name: /capture\.remove: Gosse/})).not.toBeInTheDocument()
        expect(footer().queryByRole('button', {name: 'capture.undoLast'})).not.toBeInTheDocument()
    })

    it('removes a rejected booking from "last" so undo is not offered for it (#47)', async () => {
        vi.mocked(api.addPenalty)
            .mockResolvedValueOnce([{id: 101}] as never)
            .mockRejectedValueOnce(new Error('rejected'))
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        await wait(HOLD_MS + 100)
        expect(footer().getByText(/capture\.last: Hansi · Gosse/)).toBeInTheDocument()

        await tap(person('Hansi'))
        await tap(penalty('Bande'))
        await wait(HOLD_MS + 100)
        expect(toastError).toHaveBeenCalledWith(new Error('rejected'))
        // Last remains the successful booking, not the rejected Bande
        expect(footer().getByText(/capture\.last: Hansi · Gosse/)).toBeInTheDocument()

        await tap(undo())
        expect(removed()).toEqual([101])
        expect(footer().queryByRole('button', {name: 'capture.undoLast'})).not.toBeInTheDocument()
    })

    it('confirms the active selection immediately with Done without waiting for the timer', async () => {
        open()
        await tap(person('Hansi'))
        await tap(penalty('Gosse'))
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(1)

        await tap(footer().getByRole('button', {name: 'action.done'}))

        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'false')
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(0)
        expect(api.deletePenalty).not.toHaveBeenCalled()
        expect(footer().getByText(/capture\.last: Hansi · Gosse/)).toBeInTheDocument()
    })

    it('finishes a handed-out tray in Several mode with Done while keeping booked entries', async () => {
        open()
        await tap(screen.getByRole('switch', {name: 'capture.several'}))
        await tap(penalty('Gosse'))
        expect(footer().getByRole('button', {name: 'capture.discard'})).toBeInTheDocument()

        await tap(person('Hansi'))
        expect(footer().queryByRole('button', {name: 'capture.discard'})).not.toBeInTheDocument()
        await tap(footer().getByRole('button', {name: 'action.done'}))

        expect(api.deletePenalty).not.toHaveBeenCalled()
        expect(footer().queryByRole('button', {name: 'action.done'})).not.toBeInTheDocument()
        expect(footer().getByText(/capture\.last: Hansi · Gosse/)).toBeInTheDocument()
    })

    it('starts the hold timer only after the first penalty and places queued chips below the Done button', async () => {
        open()
        await tap(person('Hansi'))
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(0)
        await wait(HOLD_MS + 100)
        expect(person('Hansi')).toHaveAttribute('aria-pressed', 'true')

        await tap(penalty('Gosse'))
        expect(document.querySelectorAll('.kce-hold')).toHaveLength(1)

        const doneBtn = footer().getByRole('button', {name: 'action.done'})
        const chipsList = footer().getByRole('list', {name: 'capture.penalties'})
        expect(doneBtn.compareDocumentPosition(chipsList) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
})
