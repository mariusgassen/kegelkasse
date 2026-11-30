import {afterEach, describe, expect, it, vi} from 'vitest'
import {QueueBusyError, withQueueLock} from '../queueLock'

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

/** A task that runs until `finish` is called. */
function held() {
    let finish!: () => void
    const promise = new Promise<void>(resolve => { finish = resolve })
    return {task: () => promise, finish}
}

describe('withQueueLock', () => {
    it('runs one task after the other, also after one has failed', async () => {
        const first = held()
        const second = vi.fn(async () => 'done')
        const failing = withQueueLock(async () => { await first.task(); throw new Error('boom') })
        const next = withQueueLock(second)
        await Promise.resolve()
        expect(second).not.toHaveBeenCalled()
        first.finish()
        await expect(failing).rejects.toThrow('boom')
        await expect(next).resolves.toBe('done')
    })

    it('gives up after the waiting time and never runs the dropped task', async () => {
        vi.useFakeTimers()
        const first = held()
        const late = vi.fn(async () => {})
        const running = withQueueLock(first.task)
        const waiting = expect(withQueueLock(late, 1000)).rejects.toBeInstanceOf(QueueBusyError)
        await vi.advanceTimersByTimeAsync(1000)
        await waiting
        first.finish()
        await running
        await withQueueLock(async () => {})
        expect(late).not.toHaveBeenCalled()
    })

    it('does not time out a task that has started', async () => {
        vi.useFakeTimers()
        const slow = held()
        const result = withQueueLock(slow.task, 1000)
        await vi.advanceTimersByTimeAsync(5000)
        slow.finish()
        await expect(result).resolves.toBeUndefined()
    })

    it('acquires the cross-tab navigator lock when available', async () => {
        const request = vi.fn(async (_name: string, _opts: unknown, cb: () => Promise<void>) => {
            await cb()
        })
        vi.stubGlobal('navigator', {locks: {request}})
        const result = await withQueueLock(async () => 'cross-tab-ok')
        expect(result).toBe('cross-tab-ok')
        expect(request).toHaveBeenCalledWith('kegelkasse:offline-queue', expect.any(Object), expect.any(Function))
    })

    it('aborts waiting on a busy cross-tab lock when maxWaitMs expires', async () => {
        vi.useFakeTimers()
        let capturedSignal: AbortSignal | undefined
        const request = vi.fn((_name: string, opts: {signal?: AbortSignal}) => {
            capturedSignal = opts.signal
            return new Promise<void>((_resolve, reject) => {
                opts.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
            })
        })
        vi.stubGlobal('navigator', {locks: {request}})
        const late = vi.fn(async () => {})
        const waiting = expect(withQueueLock(late, 500)).rejects.toBeInstanceOf(QueueBusyError)
        await vi.advanceTimersByTimeAsync(500)
        await waiting
        expect(capturedSignal?.aborted).toBe(true)
        expect(late).not.toHaveBeenCalled()
    })
})
