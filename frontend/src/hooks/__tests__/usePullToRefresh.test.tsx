import {describe, it, expect, vi} from 'vitest'
import {render, screen, act} from '@testing-library/react'
import React from 'react'
import {usePullToRefresh} from '../usePullToRefresh'

// jsdom has no TouchEvent constructor — dispatch a plain Event with a manually attached `touches` array,
// which is all the hook's native addEventListener handlers actually read.
function touchEvent(type: string, clientY: number, clientX = 0): Event {
    const evt = new Event(type, {bubbles: true, cancelable: true})
    Object.defineProperty(evt, 'touches', {value: [{clientY, clientX}], configurable: true})
    return evt
}

function multiTouchEvent(type: string, touches: Array<{clientX?: number; clientY: number}>): Event {
    const evt = new Event(type, {bubbles: true, cancelable: true})
    const touchList = touches.map(t => ({clientX: t.clientX ?? 0, clientY: t.clientY}))
    Object.defineProperty(evt, 'touches', {value: touchList, configurable: true})
    return evt
}

function TestHarness({onRefresh}: { onRefresh: () => void | Promise<void> }) {
    const {containerRef, pullDistance, dragging, refreshing} = usePullToRefresh(onRefresh)
    return (
        <div ref={containerRef as React.RefObject<HTMLDivElement | null>}>
            <div className="page-scroll" data-testid="scroller">
                <button data-testid="target">target</button>
                <div className="leaflet-container" data-testid="map">
                    <div className="leaflet-pane">
                        <div data-testid="map-tile">tile</div>
                    </div>
                </div>
                <div data-no-ptr data-testid="no-ptr-box">
                    <button data-testid="no-ptr-target">no-ptr</button>
                </div>
                <div className="bottom-sheet" data-testid="sheet">
                    <div className="sheet-panel">
                        <div data-testid="sheet-target">sheet</div>
                    </div>
                </div>
                <div role="dialog" aria-modal="true" data-testid="dialog">
                    <div data-testid="dialog-target">dialog</div>
                </div>
                <div data-testid="nested-scroller">
                    <div data-testid="nested-target">nested</div>
                </div>
            </div>
            <div data-testid="state">{JSON.stringify({pullDistance, dragging, refreshing})}</div>
        </div>
    )
}

function readState() {
    return JSON.parse(screen.getByTestId('state').textContent!)
}

describe('usePullToRefresh', () => {
    it('does nothing on a short drag below the threshold', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const target = screen.getByTestId('target')

        await act(async () => { target.dispatchEvent(touchEvent('touchstart', 100)) })
        await act(async () => { target.dispatchEvent(touchEvent('touchmove', 130)) }) // delta 30
        expect(readState().pullDistance).toBe(30)
        expect(readState().dragging).toBe(true)
        await act(async () => { target.dispatchEvent(touchEvent('touchend', 130)) })

        expect(onRefresh).not.toHaveBeenCalled()
        expect(readState().pullDistance).toBe(0)
        expect(readState().dragging).toBe(false)
    })

    it('triggers onRefresh once the drag passes the threshold, parking until it resolves', async () => {
        let resolveRefresh: () => void = () => {}
        const onRefresh = vi.fn(() => new Promise<void>(r => { resolveRefresh = r }))
        render(<TestHarness onRefresh={onRefresh}/>)
        const target = screen.getByTestId('target')

        await act(async () => { target.dispatchEvent(touchEvent('touchstart', 100)) })
        await act(async () => { target.dispatchEvent(touchEvent('touchmove', 190)) }) // delta 90 > threshold
        await act(async () => { target.dispatchEvent(touchEvent('touchend', 190)) })

        expect(onRefresh).toHaveBeenCalledTimes(1)
        expect(readState().refreshing).toBe(true)
        // Parks at a resting offset instead of snapping to 0 immediately, so the
        // indicator/content don't jump twice (once on release, once when data arrives).
        expect(readState().pullDistance).toBe(50)
        expect(readState().dragging).toBe(false)

        await act(async () => { resolveRefresh() })
        expect(readState().refreshing).toBe(false)
        expect(readState().pullDistance).toBe(0)
    })

    it('caps the visible pull distance', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const target = screen.getByTestId('target')

        await act(async () => { target.dispatchEvent(touchEvent('touchstart', 0)) })
        await act(async () => { target.dispatchEvent(touchEvent('touchmove', 500)) }) // delta 500
        expect(readState().pullDistance).toBe(100)
    })

    it('ignores upward drags', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const target = screen.getByTestId('target')

        await act(async () => { target.dispatchEvent(touchEvent('touchstart', 100)) })
        await act(async () => { target.dispatchEvent(touchEvent('touchmove', 50)) }) // delta -50
        expect(readState().pullDistance).toBe(0)
    })

    it('ignores drags that start while the page is already scrolled down', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const target = screen.getByTestId('target')
        const scroller = screen.getByTestId('scroller') as HTMLDivElement
        scroller.scrollTop = 50

        await act(async () => { target.dispatchEvent(touchEvent('touchstart', 100)) })
        await act(async () => { target.dispatchEvent(touchEvent('touchmove', 200)) })
        expect(readState().pullDistance).toBe(0)
    })

    it('does not treat a horizontal swipe (e.g. scrolling a tab strip) as a pull', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const target = screen.getByTestId('target')

        await act(async () => { target.dispatchEvent(touchEvent('touchstart', 100, 100)) })
        // Mostly horizontal movement, small vertical component
        await act(async () => { target.dispatchEvent(touchEvent('touchmove', 105, 160)) })
        expect(readState().pullDistance).toBe(0)
        expect(readState().dragging).toBe(false)

        // Further vertical movement after the horizontal lock is still ignored for this gesture
        await act(async () => { target.dispatchEvent(touchEvent('touchmove', 150, 160)) })
        expect(readState().pullDistance).toBe(0)

        await act(async () => { target.dispatchEvent(touchEvent('touchend', 150, 160)) })
        expect(onRefresh).not.toHaveBeenCalled()
    })

    it('waits for enough movement before committing to a direction (ignores tiny jitter)', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const target = screen.getByTestId('target')

        await act(async () => { target.dispatchEvent(touchEvent('touchstart', 100, 100)) })
        await act(async () => { target.dispatchEvent(touchEvent('touchmove', 102, 101)) }) // 2px — below slop
        expect(readState().pullDistance).toBe(0)
        expect(readState().dragging).toBe(false)

        await act(async () => { target.dispatchEvent(touchEvent('touchmove', 130, 101)) }) // now clearly vertical
        expect(readState().dragging).toBe(true)
        expect(readState().pullDistance).toBe(30)
    })

    it('touchcancel resets an in-progress drag without triggering a refresh', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const target = screen.getByTestId('target')

        await act(async () => { target.dispatchEvent(touchEvent('touchstart', 100)) })
        await act(async () => { target.dispatchEvent(touchEvent('touchmove', 190)) }) // past threshold
        await act(async () => { target.dispatchEvent(touchEvent('touchcancel', 190)) })

        expect(onRefresh).not.toHaveBeenCalled()
        expect(readState().pullDistance).toBe(0)
        expect(readState().dragging).toBe(false)
    })

    it('does not trigger pull to refresh when scrolling/dragging on a map (.leaflet-container)', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const mapTile = screen.getByTestId('map-tile')

        await act(async () => { mapTile.dispatchEvent(touchEvent('touchstart', 100)) })
        await act(async () => { mapTile.dispatchEvent(touchEvent('touchmove', 190)) }) // delta 90 (past threshold)
        expect(readState().pullDistance).toBe(0)
        expect(readState().dragging).toBe(false)

        await act(async () => { mapTile.dispatchEvent(touchEvent('touchend', 190)) })
        expect(onRefresh).not.toHaveBeenCalled()
        expect(readState().pullDistance).toBe(0)
    })

    it('does not trigger pull to refresh when scrolling/dragging on an element with data-no-ptr', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const noPtrTarget = screen.getByTestId('no-ptr-target')

        await act(async () => { noPtrTarget.dispatchEvent(touchEvent('touchstart', 100)) })
        await act(async () => { noPtrTarget.dispatchEvent(touchEvent('touchmove', 190)) })
        expect(readState().pullDistance).toBe(0)
        expect(readState().dragging).toBe(false)

        await act(async () => { noPtrTarget.dispatchEvent(touchEvent('touchend', 190)) })
        expect(onRefresh).not.toHaveBeenCalled()
        expect(readState().pullDistance).toBe(0)
    })

    it('ignores multi-touch gestures such as pinch-to-zoom', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const target = screen.getByTestId('target')

        // 2 fingers down
        await act(async () => {
            target.dispatchEvent(multiTouchEvent('touchstart', [{clientY: 100}, {clientY: 120}]))
        })
        await act(async () => {
            target.dispatchEvent(multiTouchEvent('touchmove', [{clientY: 190}, {clientY: 210}]))
        })
        expect(readState().pullDistance).toBe(0)
        expect(readState().dragging).toBe(false)

        await act(async () => { target.dispatchEvent(touchEvent('touchend', 190)) })
        expect(onRefresh).not.toHaveBeenCalled()
    })

    it('cancels pull if a second touch appears during an in-progress drag', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const target = screen.getByTestId('target')

        await act(async () => { target.dispatchEvent(touchEvent('touchstart', 100)) })
        await act(async () => { target.dispatchEvent(touchEvent('touchmove', 140)) })
        expect(readState().dragging).toBe(true)
        expect(readState().pullDistance).toBe(40)

        // Second finger appears (e.g. user begins pinching)
        await act(async () => {
            target.dispatchEvent(multiTouchEvent('touchmove', [{clientY: 180}, {clientY: 200}]))
        })
        expect(readState().dragging).toBe(false)
        expect(readState().pullDistance).toBe(0)

        await act(async () => { target.dispatchEvent(touchEvent('touchend', 180)) })
        expect(onRefresh).not.toHaveBeenCalled()
    })

    it('does not trigger pull to refresh when scrolling/dragging inside a sheet (.bottom-sheet)', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const sheetTarget = screen.getByTestId('sheet-target')

        await act(async () => { sheetTarget.dispatchEvent(touchEvent('touchstart', 100)) })
        await act(async () => { sheetTarget.dispatchEvent(touchEvent('touchmove', 190)) })
        expect(readState().pullDistance).toBe(0)
        expect(readState().dragging).toBe(false)

        await act(async () => { sheetTarget.dispatchEvent(touchEvent('touchend', 190)) })
        expect(onRefresh).not.toHaveBeenCalled()
        expect(readState().pullDistance).toBe(0)
    })

    it('does not trigger pull to refresh when scrolling/dragging inside a modal dialog', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const dialogTarget = screen.getByTestId('dialog-target')

        await act(async () => { dialogTarget.dispatchEvent(touchEvent('touchstart', 100)) })
        await act(async () => { dialogTarget.dispatchEvent(touchEvent('touchmove', 190)) })
        expect(readState().pullDistance).toBe(0)
        expect(readState().dragging).toBe(false)

        await act(async () => { dialogTarget.dispatchEvent(touchEvent('touchend', 190)) })
        expect(onRefresh).not.toHaveBeenCalled()
    })

    it('ignores drags inside a nested scrollable container that is already scrolled down', async () => {
        const onRefresh = vi.fn()
        render(<TestHarness onRefresh={onRefresh}/>)
        const nestedScroller = screen.getByTestId('nested-scroller') as HTMLDivElement
        const nestedTarget = screen.getByTestId('nested-target')
        nestedScroller.scrollTop = 40

        await act(async () => { nestedTarget.dispatchEvent(touchEvent('touchstart', 100)) })
        await act(async () => { nestedTarget.dispatchEvent(touchEvent('touchmove', 190)) })
        expect(readState().pullDistance).toBe(0)
        expect(readState().dragging).toBe(false)

        await act(async () => { nestedTarget.dispatchEvent(touchEvent('touchend', 190)) })
        expect(onRefresh).not.toHaveBeenCalled()
    })
})
