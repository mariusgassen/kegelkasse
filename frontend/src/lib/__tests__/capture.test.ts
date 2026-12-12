import {describe, expect, it} from 'vitest'
import {captureStep, countTray, EMPTY_CAPTURE, type CaptureAction, type CaptureState} from '../capture'

const tap = (penaltyTypeId: number): CaptureAction => ({type: 'penalty', penaltyTypeId})
const person = (playerId: number): CaptureAction => ({type: 'player', playerId})

/** Plays a sequence and returns the final state plus everything that had to be booked. */
function play(...actions: CaptureAction[]) {
    let state: CaptureState = EMPTY_CAPTURE
    const bookings: Array<[number[], number[]]> = []
    for (const action of actions) {
        const result = captureStep(state, action)
        state = result.state
        if (result.booking) bookings.push([result.booking.playerIds, result.booking.penaltyTypeIds])
    }
    return {state, bookings}
}

describe('person first', () => {
    it('books every tap at once and keeps the person selected', () => {
        const {state, bookings} = play(person(1), tap(10), tap(10), tap(11))
        expect(bookings).toEqual([[[1], [10]], [[1], [10]], [[1], [11]]])
        expect(state.selected).toEqual([1])
    })

    it('switches to the next person tapped', () => {
        expect(play(person(1), person(2), tap(10)).bookings).toEqual([[[2], [10]]])
    })

    it('releases on a second tap, so the next penalty is collected instead of booked', () => {
        const {state, bookings} = play(person(1), person(1), tap(10))
        expect(bookings).toEqual([])
        expect(state).toMatchObject({selected: [], tray: [10]})
    })

    it('releases after the pause', () => {
        expect(play(person(1), {type: 'release'}, tap(10)).bookings).toEqual([])
    })
})

describe('penalties first', () => {
    it('saves nothing until a person is tapped, then the whole tray', () => {
        expect(play(tap(10), tap(11), tap(10)).bookings).toEqual([])
        const {state, bookings} = play(tap(10), tap(11), tap(10), person(2))
        expect(bookings).toEqual([[[2], [10, 11, 10]]])
        expect(state).toMatchObject({selected: [], tray: [], applied: []})
    })

    it('does not lose the tray when a selection times out', () => {
        expect(play(tap(10), {type: 'release'}).state.tray).toEqual([10])
    })

    it('can drop single entries or everything', () => {
        expect(play(tap(10), tap(11), {type: 'untray', index: 0}).state.tray).toEqual([11])
        expect(play(tap(10), tap(11), {type: 'discard'}).state.tray).toEqual([])
    })
})

describe('several people', () => {
    const several: CaptureAction = {type: 'toggleMulti'}

    it('books one penalty to everyone selected', () => {
        expect(play(several, person(1), person(2), tap(10)).bookings).toEqual([[[1, 2], [10]]])
    })

    it('hands the tray to each person once', () => {
        const {state, bookings} = play(several, tap(10), person(1), person(2), person(2))
        expect(bookings).toEqual([[[1], [10]], [[2], [10]]])
        expect(state.applied).toEqual([1, 2])
    })

    it('starts a new tray with the first tap after one was handed out', () => {
        const {state, bookings} = play(several, tap(10), person(1), person(2), tap(11), person(1))
        expect(bookings).toEqual([[[1], [10]], [[2], [10]], [[1], [11]]])
        expect(state.tray).toEqual([11])
    })

    it('still collects several penalties before the first person', () => {
        expect(play(several, tap(10), tap(11), person(1)).bookings).toEqual([[[1], [10, 11]]])
    })

    it('does not give the rest of a handed-out tray to the same person again', () => {
        const {bookings} = play(several, tap(10), tap(11), person(1), {type: 'untray', index: 0}, person(1))
        expect(bookings).toEqual([[[1], [10, 11]]])
    })

    it('lets people receive a tray again once exactly that hand-out was taken back', () => {
        const {state} = play(several, tap(10), person(1), person(2))
        const undo = captureStep(state, {type: 'unapply', playerIds: [1], trayNo: state.trayNo}).state
        expect(undo.applied).toEqual([2])
        // The tray before this one: nothing changes
        expect(captureStep(state, {type: 'unapply', playerIds: [1], trayNo: state.trayNo - 1}).state).toBe(state)
    })

    it('still knows the tray after one of its entries was removed', () => {
        const {state} = play(several, tap(10), tap(11), person(1), {type: 'untray', index: 1})
        expect(captureStep(state, {type: 'unapply', playerIds: [1], trayNo: state.trayNo}).state.applied).toEqual([])
    })

    it('numbers a new tray anew, also after leaving "several"', () => {
        const first = play(several, tap(10), person(1))
        const second = play(several, tap(10), person(1), several, several, tap(10))
        expect(second.state.trayNo).toBeGreaterThan(first.state.trayNo)
    })

    it('clears a handed-out tray on leaving, but keeps an untouched one', () => {
        expect(play(several, tap(10), person(1), several).state)
            .toMatchObject({multi: false, selected: [], tray: [], applied: []})
        expect(play(several, tap(10), several).state).toMatchObject({multi: false, tray: [10]})
    })

    it('releases the selection on leaving', () => {
        expect(play(several, person(1), person(2), several).state.selected).toEqual([])
    })
})

describe('prune', () => {
    it('forgets people and penalty types that disappeared', () => {
        const {state} = play({type: 'toggleMulti'}, person(1), person(2),
            {type: 'prune', playerIds: [2], penaltyTypeIds: [10]})
        expect(state.selected).toEqual([2])
        expect(play(tap(10), tap(99), {type: 'prune', playerIds: [], penaltyTypeIds: [10]}).state.tray).toEqual([10])
    })

    it('returns the same state when nothing changed', () => {
        const state = {...EMPTY_CAPTURE, selected: [1]}
        expect(captureStep(state, {type: 'prune', playerIds: [1], penaltyTypeIds: []}).state).toBe(state)
    })
})

describe('countTray', () => {
    it('groups taps by type in first-tapped order', () => {
        expect(countTray([11, 10, 11])).toEqual([{penaltyTypeId: 11, count: 2}, {penaltyTypeId: 10, count: 1}])
    })
})

describe('team quick selection (players action)', () => {
    it('replaces a single selection with the tapped team without forcing "several" mode on', () => {
        const afterPerson = captureStep(EMPTY_CAPTURE, person(3))
        expect(afterPerson.state).toMatchObject({selected: [3], multi: false})

        const afterTeam = captureStep(afterPerson.state, {type: 'players', playerIds: [1, 2]})
        expect(afterTeam.state.selected).toEqual([1, 2])
        expect(afterTeam.state.multi).toBe(false)
        expect(afterTeam.booking).toBeUndefined()

        // Releasing or tapping a single person afterward stays in single-select mode
        const afterNextPerson = captureStep(afterTeam.state, person(3))
        expect(afterNextPerson.state.selected).toEqual([3])
        expect(afterNextPerson.state.multi).toBe(false)

        const released = captureStep(afterTeam.state, {type: 'release'})
        expect(released.state.selected).toEqual([])
        expect(released.state.multi).toBe(false)

        // Tapping the exact same team again clears it
        const toggledOff = captureStep(afterTeam.state, {type: 'players', playerIds: [1, 2]})
        expect(toggledOff.state.selected).toEqual([])
    })

    it('adds and removes teams cleanly when "several" mode is already on', () => {
        const teamA = captureStep({...EMPTY_CAPTURE, multi: true}, {type: 'players', playerIds: [1, 2]})
        expect(teamA.state.selected).toEqual([1, 2])

        const both = captureStep(teamA.state, {type: 'players', playerIds: [3, 4]})
        expect(both.state.selected).toEqual([1, 2, 3, 4])

        const withoutA = captureStep(both.state, {type: 'players', playerIds: [1, 2]})
        expect(withoutA.state.selected).toEqual([3, 4])
    })

    it('hands a collected tray to all eligible members of a team at once', () => {
        const single = play(tap(10), {type: 'players', playerIds: [1, 2]})
        expect(single.bookings).toEqual([[[1, 2], [10]]])
        expect(single.state.tray).toEqual([])

        const multi = play({type: 'toggleMulti'}, tap(10), person(1), {type: 'players', playerIds: [1, 2]})
        expect(multi.bookings).toEqual([
            [[1], [10]],
            [[2], [10]],
        ])
        expect(multi.state.applied).toEqual([1, 2])
    })
})
