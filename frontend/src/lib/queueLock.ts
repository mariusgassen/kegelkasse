import {t} from '@/i18n'

/** How long someone who taps "undo" or "delete" waits for a running sync before giving up. */
export const QUEUE_WAIT_MS = 5000

export class QueueBusyError extends Error {
    constructor() {
        super(t('sync.busy'))
        this.name = 'QueueBusyError'
    }
}

/** The entry was sent without an answer: taking it out of the queue would not take it back. */
export class SentUnansweredError extends Error {
    constructor() {
        super(t('sync.unanswered'))
        this.name = 'SentUnansweredError'
    }
}

const LOCK_NAME = 'kegelkasse:offline-queue'
let tail: Promise<void> = Promise.resolve()

/**
 * Runs the tasks that work on the offline queue one after another — both within this window and
 * across open tabs/windows on the same device (`navigator.locks`). The sync reads the queue, sends
 * and then removes; taking a queued booking back or another window flushing must not happen in
 * between, or entries disappear or get sent twice.
 *
 * With `maxWaitMs` a task that has not started by then is dropped for good and the call rejects with
 * `QueueBusyError`: a request hanging on a bad connection must not leave the user waiting.
 */
export function withQueueLock<T>(task: () => Promise<T>, maxWaitMs?: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        let dropped = false
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined
        const timer = maxWaitMs === undefined ? undefined : setTimeout(() => {
            dropped = true
            controller?.abort()
            reject(new QueueBusyError())
        }, maxWaitMs)

        const runTask = () => {
            if (dropped) return Promise.resolve()
            clearTimeout(timer)
            return task().then(resolve, reject)
        }

        const runCrossTab = () => {
            const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
            if (!locks?.request) return runTask()
            const options = controller ? {signal: controller.signal} : {}
            return locks.request(LOCK_NAME, options, runTask).catch(err => {
                if (dropped) return
                clearTimeout(timer)
                reject(err)
            })
        }

        tail = tail.then(async () => {
            if (dropped) return
            await runCrossTab()
        })
    })
}
