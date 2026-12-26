import {useCallback, useEffect, useRef, useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {useT} from '@/i18n'
import {offlineQueue} from '@/offlineQueue.ts'
import {QUEUE_WAIT_MS, SentUnansweredError, withQueueLock} from '@/lib/queueLock.ts'
import {captureStep, countTray, EMPTY_CAPTURE, HOLD_MS, type Booking, type CaptureAction, type CaptureState} from '@/lib/capture.ts'
import {announceQuickEntryEvent} from '@/lib/quickEntryEvents.ts'
import {playSound} from '@/lib/soundboard'
import {haptic} from '@/lib/haptics.ts'
import {useAudioCallouts, useCaptureHoldMs} from '@/hooks/useClub.ts'
import {toastError} from '@/utils/error.ts'
import {showToast} from '@/components/ui/Toast.tsx'
import {
    formatCustomPenaltyReceipt,
    saveCustomPenaltyTemplate,
    type CustomPenaltyPayload,
} from '@/lib/customPenalty.ts'
import type {Evening, EveningPlayer, PenaltyType} from '@/types.ts'

export type DrinkKind = 'beer' | 'shots'

/** A booking younger than this was never announced to the member, so removing it needs no question
 *  (mirrors `QUICK_CORRECTION_SECONDS` on the server). */
export const FRESH_MS = 60_000

/** A booking that has been sent but is not part of the evening data yet. */
export interface SavingBooking {
    ts: number
    playerIds: number[]
    type: PenaltyType
    count: number
}

/** `null`: queued offline. `'failed'`: never saved. */
type SaveResult = number[] | null | 'failed'

interface Sent {
    /** Kept per request: another evening may be open by the time it is taken back. */
    eveningId: number
    ts: number
    kind: 'penalties' | 'drinks'
    done: Promise<SaveResult>
    /** The server's ids once saved, one per player in the booking's order. */
    ids?: number[]
    /** Positions (among the booking's players) of entries that were removed one by one. */
    removed?: Set<number>
    /** The server refused it: nothing was charged. */
    failed?: boolean
    /** Taken back, or on its way to being taken back. */
    undone?: boolean
}

/** Everything one tap booked, so that it can be taken back as a whole. */
export interface PenaltyBooking {
    sent: Sent[]
    playerIds: number[]
    items: Array<{type: PenaltyType; count: number}>
    /** Set when a collected tray was handed out. */
    trayNo?: number
}

export interface CaptureControllerOptions {
    eveningId: number
    evening: Evening | null | undefined
    invalidate: () => Promise<unknown> | void
    cancelPendingItem: (id: number, type: 'penalty' | 'drink') => Promise<void>
    players: EveningPlayer[]
    penaltyTypes: PenaltyType[]
    displayName: (p: EveningPlayer) => string
    /** Format an amount in euros. */
    money: (amount: number) => string
    /** Whether the island's summary offers to take the bookings back (default yes). */
    receiptUndo?: boolean
}

let lastTimestamp = 0
/** Strictly increasing, so that every booking can be found again by its client timestamp. */
function nextTimestamp(): number {
    lastTimestamp = Math.max(Date.now(), lastTimestamp + 1)
    return lastTimestamp
}

/**
 * Everything behind the new capture screens: the selection model with its hold timer, saving each
 * booking the moment it is made (taps are never dropped while another is still saving), and taking
 * bookings back — whether they already reached the server, are still on their way or wait offline.
 */
export function useCaptureController(options: CaptureControllerOptions) {
    const t = useT()
    const qc = useQueryClient()
    const audioCallouts = useAudioCallouts()
    const holdMs = useCaptureHoldMs() ?? HOLD_MS
    const optionsRef = useRef(options)
    optionsRef.current = options

    const [state, setState] = useState<CaptureState>(EMPTY_CAPTURE)
    // Mirrors `state` synchronously: two taps can arrive before React has rendered the first
    const stateRef = useRef(state)
    /** Changes with every tap on a selection; restarts the hold timer and its bar. */
    const [holdKey, setHoldKey] = useState(0)
    const [saving, setSaving] = useState<SavingBooking[]>([])
    /** Client timestamps booked to the current selection, newest last. */
    const [session, setSession] = useState<number[]>([])
    const sessionRef = useRef<number[]>([])
    /** Penalty bookings made here and not taken back, newest last. */
    const [history, setHistory] = useState<PenaltyBooking[]>([])
    const historyRef = useRef<PenaltyBooking[]>([])
    const removingRef = useRef(new Set<string>())
    const [undoing, setUndoing] = useState(false)
    /** Bookings made since the last pause, which the island has not summed up yet. */
    const pendingRef = useRef<PenaltyBooking[]>([])
    const [summing, setSumming] = useState(false)
    const setPending = useCallback((bookings: PenaltyBooking[]) => {
        pendingRef.current = bookings
        setSumming(bookings.length > 0)
    }, [])

    const commit = useCallback((next: CaptureState) => {
        stateRef.current = next
        setState(next)
    }, [])

    const refresh = useCallback(async () => {
        await optionsRef.current.invalidate()
        qc.invalidateQueries({queryKey: ['member-balances']})
        qc.invalidateQueries({queryKey: ['guest-balances']})
    }, [qc])

    /** Whom a booking went to, for the receipt. */
    const nameOf = useCallback((ids: number[]) => {
        if (ids.length > 1) return `${ids.length} ${t('capture.people')}`
        const p = optionsRef.current.players.find(pl => pl.id === ids[0])
        return p ? optionsRef.current.displayName(p) : '?'
    }, [t])

    const dropHistorySent = useCallback((shouldDrop: (s: Sent) => boolean) => {
        const removedStamps = new Set<number>()
        const nextHistory = historyRef.current.flatMap(b => {
            const keptSent: Sent[] = []
            const keptItems: typeof b.items = []
            b.sent.forEach((s, i) => {
                if (shouldDrop(s)) {
                    removedStamps.add(s.ts)
                } else {
                    keptSent.push(s)
                    keptItems.push(b.items[i])
                }
            })
            return keptSent.length ? [{...b, sent: keptSent, items: keptItems}] : []
        })
        historyRef.current = nextHistory
        setHistory(nextHistory)
        if (removedStamps.size) {
            sessionRef.current = sessionRef.current.filter(ts => !removedStamps.has(ts))
            setSession(sessionRef.current)
        }
    }, [])

    /** Takes one sent request back, wherever it is by now. Returns false when nothing was booked. */
    const takeBack = useCallback(async (sent: Sent): Promise<boolean> => {
        const ids = await sent.done
        if (ids === 'failed') return false
        const {eveningId, kind, ts} = sent
        const remove = (id: number) => kind === 'penalties'
            ? api.deletePenalty(eveningId, id)
            : api.deleteDrinkRound(eveningId, id)
        if (ids) {
            const remainingIds = kind === 'penalties'
                ? ids.filter((_, pos) => !sent.removed?.has(pos))
                : ids
            if (remainingIds.length) await Promise.all(remainingIds.map(remove))
        } else {
            // Queued offline. Waits for a running sync and keeps the next one off the queue meanwhile
            const dequeued = await withQueueLock(async () => {
                const queued = (await offlineQueue.getAll()).filter(q =>
                    q.path === `/evening/${eveningId}/${kind}`
                    && (q.body as {client_timestamp?: number}).client_timestamp === ts)
                if (queued.some(q => q.unanswered)) throw new SentUnansweredError()
                for (const q of queued) await offlineQueue.remove(q.id!)
                return queued.length
            }, QUEUE_WAIT_MS)
            if (dequeued) {
                window.dispatchEvent(new CustomEvent('kegelkasse:queue-changed'))
            } else {
                // Synced in the meantime. Only the server knows the ids: the cached evening may be
                // older than the sync
                const evening = await api.getEvening(eveningId)
                const entries = (kind === 'penalties' ? evening.penalty_log : evening.drink_rounds)
                    .filter(e => e.client_timestamp === ts)
                // Never report "taken back" for something that could not be found
                if (!entries.length) throw new Error(t('capture.undoNotFound'))
                await Promise.all(entries.map(e => remove(e.id)))
            }
        }
        qc.invalidateQueries({queryKey: ['evening', eveningId]})
        await refresh()
        return true
    }, [qc, refresh, t])

    /** Takes back the given bookings as one; what fails stays booked. */
    const announceUndo = useCallback((targets: Array<Pick<PenaltyBooking, 'sent'> & Partial<PenaltyBooking>>) => async () => {
        const sent = targets.flatMap(b => b.sent)
        const targetedSent = new Set(sent)
        // Not to be summed up while it is being taken back
        setPending(pendingRef.current.flatMap(b => {
            const keptSent: Sent[] = []
            const keptItems: typeof b.items = []
            b.sent.forEach((s, i) => {
                if (!targetedSent.has(s)) {
                    keptSent.push(s)
                    keptItems.push(b.items[i])
                }
            })
            return keptSent.length ? [{...b, sent: keptSent, items: keptItems}] : []
        }))
        sent.forEach(s => { s.undone = true })
        const results = await Promise.allSettled(sent.map(takeBack))
        const failed = new Set(sent.filter((_, i) => results[i].status === 'rejected'))
        failed.forEach(s => { s.undone = false })
        // What could not be taken back stays the booking "undo last" means, so a retry hits it again
        dropHistorySent(s => targetedSent.has(s) && !failed.has(s))
        const failure = results.find(r => r.status === 'rejected')
        if (failure) {
            toastError(failure.reason)
            return
        }
        if (!results.some(r => r.status === 'fulfilled' && r.value)) return
        for (const b of targets) {
            if (b.trayNo === undefined || !b.playerIds) continue
            commit(captureStep(stateRef.current, {type: 'unapply', playerIds: b.playerIds, trayNo: b.trayNo}).state)
        }
        announceQuickEntryEvent({kind: 'undo', icon: '↩️', title: t('capture.undone'), subtitle: '', badge: '✕'})
    }, [commit, dropHistorySent, setPending, takeBack, t])

    /** Shows on the island what of these bookings is charged; false when nothing is. */
    const receipt = useCallback((bookings: PenaltyBooking[], offerUndo: boolean) => {
        const people = new Set<number>()
        const types = new Map<number, PenaltyType>()
        let pieces = 0
        let total = 0
        for (const b of bookings) {
            b.items.forEach(({type, count}, i) => {
                const sent = b.sent[i]
                if (sent.failed || sent.undone) return
                const receivers = b.playerIds.filter((_, position) => !sent.removed?.has(position))
                if (!receivers.length) return
                pieces += count * receivers.length
                total += type.default_amount * count * receivers.length
                types.set(type.id, type)
                receivers.forEach(id => people.add(id))
            })
        }
        if (!pieces) return false
        const only = types.size === 1 ? [...types.values()][0] : null
        const ids = [...people]
        announceQuickEntryEvent({
            kind: 'penalty',
            icon: only ? only.icon : '🎳',
            title: only ? `${only.name}${pieces > 1 ? ` ×${pieces}` : ''}` : `${pieces} ${t('capture.penalties')}`,
            subtitle: ids.length > 1 && ids.length <= 3 ? ids.map(id => nameOf([id])).join(', ') : nameOf(ids),
            badge: `+${optionsRef.current.money(total)}`,
            undo: offerUndo ? announceUndo(bookings) : undefined,
        })
        return true
    }, [announceUndo, nameOf, t])

    /** The island's full receipt: everything booked since the last pause, to confirm or take back. */
    const summarise = useCallback((offerUndo: boolean) => {
        const bookings = pendingRef.current
        if (!bookings.length) return
        setPending([])
        const sent = bookings.flatMap(b => b.sent)
        const refused = new Set(sent.filter(s => s.failed))
        receipt(bookings, offerUndo)
        // One still on its way may yet be refused: the figures must not stay wrong then
        Promise.all(sent.map(s => s.done)).then(() => {
            if (!sent.some(s => s.failed && !refused.has(s)) || sent.some(s => s.undone)) return
            if (!receipt(bookings, offerUndo)) {
                announceQuickEntryEvent({kind: 'undo', icon: '⚠️', title: t('capture.lost'), subtitle: '', badge: '✕'})
            }
        })
    }, [receipt, setPending, t])

    const book = useCallback((booking: Booking) => {
        const {eveningId, penaltyTypes, money} = optionsRef.current
        const items = countTray(booking.penaltyTypeIds).flatMap(({penaltyTypeId, count}) => {
            const type = penaltyTypes.find(pt => pt.id === penaltyTypeId)
            return type ? [{type, count}] : []
        })
        if (!items.length) return [] as number[]
        const sent: Sent[] = items.map(({type, count}) => {
            const ts = nextTimestamp()
            setSaving(list => [...list, {ts, playerIds: booking.playerIds, type, count}])
            const done: Promise<SaveResult> = api.addPenalty(eveningId, {
                player_ids: booking.playerIds,
                penalty_type_name: type.name,
                icon: type.icon,
                amount: count,
                mode: 'count',
                unit_amount: type.default_amount,
                client_timestamp: ts,
            }).then(
                created => created ? created.map(c => c.id) : null,
                (e: unknown) => {
                    toastError(e)
                    return 'failed' as const
                },
            )
            done.then(refresh).catch(() => {}).finally(() => setSaving(list => list.filter(s => s.ts !== ts)))
            const entry: Sent = {eveningId, ts, kind: 'penalties', done}
            done.then(result => {
                if (result === 'failed') {
                    entry.failed = true
                    dropHistorySent(s => s === entry)
                } else if (result) {
                    entry.ids = result
                }
            })
            return entry
        })
        const booked: PenaltyBooking = {sent, items, playerIds: booking.playerIds, trayNo: booking.trayNo}
        historyRef.current = [...historyRef.current, booked]
        setHistory(historyRef.current)
        setPending([...pendingRef.current, booked])
        if (audioCallouts) playSound(items[items.length - 1].type.sound_key)
        haptic('success')
        const total = items.reduce((sum, i) => sum + i.type.default_amount * i.count, 0) * booking.playerIds.length
        const one = items.length === 1 && items[0].count === 1
        const pieces = items.reduce((sum, i) => sum + i.count, 0)
        // Small, so that it covers nothing: the next tap usually follows at once. The full receipt
        // comes after the pause
        announceQuickEntryEvent({
            kind: 'penalty',
            icon: items.length === 1 ? items[0].type.icon : '🎳',
            title: one || items.length === 1
                ? `${items[0].type.name}${items[0].count > 1 ? ` ×${items[0].count}` : ''}`
                : `${pieces} ${t('capture.penalties')}`,
            subtitle: nameOf(booking.playerIds),
            badge: `+${money(total)}`,
        })
        return sent.map(s => s.ts)
    }, [audioCallouts, dropHistorySent, nameOf, refresh, setPending, t])

    // `useT` is new on every render, and so is `book`. `dispatch` must not be: the hold timer below
    // depends on it and would start over whenever anything re-renders the page
    const bookRef = useRef(book)
    bookRef.current = book

    const dispatch = useCallback((action: CaptureAction) => {
        const before = stateRef.current
        const result = captureStep(before, action)
        commit(result.state)
        if (action.type !== 'prune') setHoldKey(k => k + 1)
        const sameSelection = before.selected.join() === result.state.selected.join()
        if (!sameSelection) {
            sessionRef.current = []
            setSession([])
        }
        if (result.booking) {
            const stamps = bookRef.current(result.booking)
            // Only what was booked to a standing selection belongs to its list
            if (result.state.selected.length && sameSelection) {
                sessionRef.current = [...sessionRef.current, ...stamps]
                setSession(sessionRef.current)
            }
        }
    }, [commit])

    // Collected penalties that nobody received are gone when the screen closes under the user's hands
    // (the evening was ended elsewhere, "back" in the browser): say which, so they can be re-entered.
    // Closing on purpose discards them first
    const tRef = useRef(t)
    tRef.current = t
    const summariseRef = useRef(summarise)
    summariseRef.current = summarise
    useEffect(() => () => {
        // Whatever covered the island is gone with this screen, so the undo is offered in any case
        summariseRef.current(true)
        const {tray, applied} = stateRef.current
        if (!tray.length || applied.length) return
        const names = countTray(tray).flatMap(({penaltyTypeId, count}) => {
            const type = optionsRef.current.penaltyTypes.find(pt => pt.id === penaltyTypeId)
            return type ? [`${type.name}${count > 1 ? ` ×${count}` : ''}`] : []
        })
        if (names.length) showToast(`${tRef.current('capture.lost')}: ${names.join(', ')}`, 'error')
    }, [])

    // One timer for the whole screen: starts only after the first penalty is booked (not merely on
    // selecting a person, so scrolling to find a penalty on mobile never times out), then summarises
    // and releases the selection.
    const waiting = summing
    const holdActive = state.selected.length > 0 && session.length > 0
    useEffect(() => {
        if (!waiting) return
        const timer = setTimeout(() => {
            summariseRef.current(optionsRef.current.receiptUndo !== false)
            if (stateRef.current.selected.length && sessionRef.current.length > 0) {
                dispatch({type: 'release'})
            }
        }, holdMs)
        return () => clearTimeout(timer)
    }, [waiting, holdKey, holdMs, dispatch])

    const playerIds = options.players.map(p => p.id).join()
    const typeIds = options.penaltyTypes.map(pt => pt.id).join()
    useEffect(() => {
        const {players, penaltyTypes} = optionsRef.current
        if (!players.length || !penaltyTypes.length) return  // still loading
        dispatch({type: 'prune', playerIds: players.map(p => p.id), penaltyTypeIds: penaltyTypes.map(pt => pt.id)})
    }, [playerIds, typeIds, dispatch])

    /** Books several finished bookings at once, whoever is selected right now (voice capture). */
    const bookAll = useCallback((bookings: Booking[]) => {
        if (stateRef.current.selected.length) dispatch({type: 'release'})
        bookings.forEach(booking => { bookRef.current(booking) })
        setHoldKey(k => k + 1)
    }, [dispatch])

    const bookDrinks = useCallback((kind: DrinkKind, participantIds: number[], variety?: string) => {
        const {eveningId} = optionsRef.current
        const ts = nextTimestamp()
        const cleanVariety = variety?.trim() || undefined
        const done: Promise<SaveResult> = api.addDrinkRound(eveningId, {
            drink_type: kind,
            participant_ids: participantIds,
            client_timestamp: ts,
            ...(cleanVariety ? {variety: cleanVariety} : {}),
        }).then(
            round => round ? [round.id] : null,
            (e: unknown) => {
                toastError(e)
                return 'failed' as const
            },
        )
        done.then(refresh).catch(() => {})
        // A round is activity too: the penalties' summary must not push its receipt aside early
        setHoldKey(k => k + 1)
        haptic('success')
        announceQuickEntryEvent({
            kind: 'drink',
            icon: kind === 'beer' ? '🍺' : '🥃',
            title: cleanVariety || t(kind === 'beer' ? 'drinks.beer' : 'drinks.shots'),
            subtitle: nameOf(participantIds),
            badge: `${participantIds.length}×`,
            undo: announceUndo([{sent: [{eveningId, ts, kind: 'drinks', done}]}]),
        })
    }, [announceUndo, nameOf, refresh, t])

    const bookCustom = useCallback(async (payload: CustomPenaltyPayload) => {
        const {eveningId, money} = optionsRef.current
        const ts = nextTimestamp()
        let ids: number[] | null = null
        try {
            const created = await api.addPenalty(eveningId, {
                player_ids: payload.playerIds,
                penalty_type_name: payload.name,
                icon: payload.icon,
                amount: payload.amount,
                mode: payload.mode,
                unit_amount: payload.unitAmount,
                client_timestamp: ts,
            })
            ids = created ? created.map(c => c.id) : null
        } catch (e: unknown) {
            toastError(e)
            throw e
        }
        // Booking is now persisted or queued offline: template save must never trigger a retry of addPenalty.
        if (payload.saveAsTemplate) {
            void saveCustomPenaltyTemplate(payload, qc)
        }
        const sent: Sent = {eveningId, ts, kind: 'penalties', done: Promise.resolve(ids), ids: ids ?? undefined}
        const syntheticType: PenaltyType = {
            id: -ts,
            icon: payload.icon,
            name: payload.name,
            default_amount: payload.mode === 'euro' ? payload.amount : (payload.unitAmount ?? 0),
            sound_key: null,
        }
        const booked: PenaltyBooking = {
            sent: [sent],
            items: [{type: syntheticType, count: payload.mode === 'count' ? payload.amount : 1}],
            playerIds: payload.playerIds,
        }
        historyRef.current = [...historyRef.current, booked]
        setHistory(historyRef.current)
        if (stateRef.current.selected.length) dispatch({type: 'release'})
        void refresh()
        const {title, badge} = formatCustomPenaltyReceipt(payload, money)
        haptic('success')
        setHoldKey(k => k + 1)
        announceQuickEntryEvent({
            kind: 'penalty',
            icon: payload.icon,
            title,
            subtitle: nameOf(payload.playerIds),
            badge,
            undo: optionsRef.current.receiptUndo !== false ? announceUndo([booked]) : undefined,
        })
    }, [announceUndo, dispatch, nameOf, qc, refresh])

    /** Marks one removed penalty player across `pendingRef`, `historyRef`, and `sessionRef`. */
    const syncRemovedPenalty = useCallback((
        match: (b: PenaltyBooking, s: Sent) => number,
        clearPendingIfUnmatched = false,
    ) => {
        let matchedPending = false
        const nextPending = pendingRef.current.flatMap(b => {
            const keptSent: Sent[] = []
            const keptItems: typeof b.items = []
            b.sent.forEach((s, idx) => {
                const position = match(b, s)
                if (position >= 0) {
                    matchedPending = true
                    s.removed = new Set([...s.removed ?? [], position])
                }
                if (!s.undone && !s.failed && (s.removed?.size ?? 0) < b.playerIds.length) {
                    keptSent.push(s)
                    keptItems.push(b.items[idx])
                }
            })
            return keptSent.length ? [{...b, sent: keptSent, items: keptItems}] : []
        })
        if (clearPendingIfUnmatched && !matchedPending) setPending([])
        else setPending(nextPending)

        const clearedStamps = new Set<number>()
        const nextHistory = historyRef.current.flatMap(b => {
            const keptSent: Sent[] = []
            const keptItems: typeof b.items = []
            b.sent.forEach((s, idx) => {
                const position = match(b, s)
                if (position >= 0) s.removed = new Set([...s.removed ?? [], position])
                if (!s.undone && !s.failed && (s.removed?.size ?? 0) < b.playerIds.length) {
                    keptSent.push(s)
                    keptItems.push(b.items[idx])
                } else {
                    clearedStamps.add(s.ts)
                }
            })
            return keptSent.length ? [{...b, sent: keptSent, items: keptItems}] : []
        })
        historyRef.current = nextHistory
        setHistory(nextHistory)
        if (clearedStamps.size) {
            sessionRef.current = sessionRef.current.filter(ts => !clearedStamps.has(ts))
            setSession(sessionRef.current)
        }
        if (stateRef.current.selected.length) setHoldKey(k => k + 1)
    }, [setPending])

    /** Removes one saved or queued entry (the list rows' ✕). */
    const removeEntry = useCallback(async (
        id: number,
        kind: 'penalty' | 'drink',
        hint?: {ts?: number; playerId?: number | null},
    ) => {
        const {eveningId, evening, cancelPendingItem} = optionsRef.current
        const logEntry = kind === 'penalty' ? evening?.penalty_log.find(l => l.id === id) : undefined
        const ts = hint?.ts ?? logEntry?.client_timestamp
        const playerId = hint?.playerId ?? logEntry?.player_id
        const matchBooking = (b: PenaltyBooking, s: Sent) => {
            const byId = id > 0 ? (s.ids?.indexOf(id) ?? -1) : -1
            if (byId >= 0) return byId
            if (ts != null && playerId != null && s.ts === ts) return b.playerIds.indexOf(playerId)
            return -1
        }
        try {
            if (id < 0) {
                await cancelPendingItem(id, kind)
                // Keep pendingRef/history/session accurate when we can match the queued entry
                if (kind === 'penalty') syncRemovedPenalty(matchBooking, true)
            } else {
                await (kind === 'penalty' ? api.deletePenalty(eveningId, id) : api.deleteDrinkRound(eveningId, id))
                if (kind === 'penalty') syncRemovedPenalty(matchBooking)
                await refresh()
            }
            announceQuickEntryEvent({kind: 'undo', icon: '↩️', title: t('capture.undone'), subtitle: '', badge: '✕'})
        } catch (e: unknown) {
            toastError(e)
        }
    }, [refresh, syncRemovedPenalty, t])

    const last = history.length ? history[history.length - 1] : null

    /** Takes back everything the latest tap booked; again for the one before. */
    const undoLast = () => {
        if (!last || undoing) return  // a double tap must not take back two bookings
        setUndoing(true)
        announceUndo([last])().finally(() => setUndoing(false))
    }

    /** Confirms the current selection (or a handed-out tray) immediately without waiting for the hold timer. */
    const finish = useCallback(() => {
        if (!stateRef.current.selected.length && !(stateRef.current.tray.length && stateRef.current.applied.length)) return
        summariseRef.current(optionsRef.current.receiptUndo !== false)
        if (stateRef.current.selected.length) dispatch({type: 'release'})
        else dispatch({type: 'discard'})
    }, [dispatch])

    /** Cancels the standing selection: takes back its booked penalties (if any) and releases it. */
    const cancel = useCallback(async () => {
        if (!stateRef.current.selected.length || undoing) return
        const stamps = new Set(sessionRef.current)
        const targets = historyRef.current.filter(b => b.sent.some(s => stamps.has(s.ts)))
        dispatch({type: 'release'})
        if (!targets.length) return
        setUndoing(true)
        try {
            await announceUndo(targets)()
        } finally {
            setUndoing(false)
        }
    }, [announceUndo, dispatch, undoing])

    /** Removes a single player's booking for a session timestamp (handles both saved and offline entries). */
    const removeBookingPlayer = useCallback(async (ts: number, playerId: number) => {
        const key = `${ts}:${playerId}`
        if (removingRef.current.has(key)) return
        const booking = historyRef.current.find(b => b.sent.some(s => s.ts === ts))
        const idx = booking ? booking.sent.findIndex(s => s.ts === ts) : -1
        if (!booking || idx < 0) return
        const sent = booking.sent[idx]
        const position = booking.playerIds.indexOf(playerId)
        if (position < 0) return
        const serverId = sent.ids?.[position]
        removingRef.current.add(key)
        try {
            if (serverId != null) {
                await removeEntry(serverId, 'penalty', {ts, playerId})
                return
            }
            // Still offline-queued (or single-player takeBack): undo that single Sent item
            const remaining = booking.playerIds.filter((_, pos) => pos !== position && !sent.removed?.has(pos))
            if (remaining.length === 0) {
                await announceUndo([{...booking, sent: [sent], items: [booking.items[idx]]}])()
                return
            }
            // Multi-player offline booking: remove only this player from the queued request
            const dequeued = await withQueueLock(async () => {
                const queued = (await offlineQueue.getAll()).filter(q =>
                    q.path === `/evening/${sent.eveningId}/penalties`
                    && (q.body as {client_timestamp?: number}).client_timestamp === ts)
                if (queued.some(q => q.unanswered)) throw new SentUnansweredError()
                let changed = false
                for (const q of queued) {
                    if (q.id != null && await offlineQueue.removePlayer(q.id, playerId)) changed = true
                }
                return changed
            }, QUEUE_WAIT_MS)
            if (dequeued) {
                syncRemovedPenalty((b, s) => s.ts === ts ? b.playerIds.indexOf(playerId) : -1)
                window.dispatchEvent(new CustomEvent('kegelkasse:queue-changed'))
                await refresh()
                announceQuickEntryEvent({kind: 'undo', icon: '↩️', title: t('capture.undone'), subtitle: '', badge: '✕'})
            } else {
                const evening = await api.getEvening(sent.eveningId)
                const match = evening.penalty_log.find(e => e.client_timestamp === ts && e.player_id === playerId)
                if (!match) throw new Error(t('capture.undoNotFound'))
                await removeEntry(match.id, 'penalty', {ts, playerId})
            }
        } catch (e: unknown) {
            toastError(e)
        } finally {
            removingRef.current.delete(key)
        }
    }, [announceUndo, refresh, removeEntry, syncRemovedPenalty, t])

    return {
        last,
        history,
        undoLast,
        undoing,
        state,
        holdKey,
        holdMs,
        holdActive,
        waiting,
        saving,
        session,
        tapPenalty: (penaltyTypeId: number) => dispatch({type: 'penalty', penaltyTypeId}),
        tapPlayer: (playerId: number) => dispatch({type: 'player', playerId}),
        tapTeam: (playerIds: number[]) => dispatch({type: 'players', playerIds}),
        toggleMulti: () => dispatch({type: 'toggleMulti'}),
        release: () => dispatch({type: 'release'}),
        finish,
        cancel,
        discard: () => dispatch({type: 'discard'}),
        untray: (index: number) => dispatch({type: 'untray', index}),
        bookAll,
        bookDrinks,
        bookCustom,
        removeEntry,
        removeBookingPlayer,
    }
}

export type CaptureController = ReturnType<typeof useCaptureController>
