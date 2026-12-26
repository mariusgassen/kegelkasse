import {useCallback, useEffect, useRef, useState} from 'react'
import {api} from '@/api/client.ts'
import type {TvView} from '@/types.ts'

/** The board returns to the evening after five minutes without a word (`TV_TIMEOUT` on the server). */
const REPEAT_MS = 60_000
const RETRY_MS = 5_000

/**
 * Keeps the club's TV board on `view`, and gives it back to the evening once that is null or the component
 * is gone. One request after the other, so that an older view never overtakes a newer one.
 *
 * Returns whether the last attempt failed. It is repeated on its own, presenting goes on without the board.
 */
export function useTvBoard(draftId: number, view: TvView | null): boolean {
    const [failed, setFailed] = useState(false)
    const wanted = useRef<TvView | null>(null)
    const onBoard = useRef(false)
    const running = useRef(false)

    const sync = useCallback(async () => {
        if (running.current) return
        running.current = true
        try {
            let sent
            do {
                sent = wanted.current
                if (sent) {
                    onBoard.current = true // it may arrive even if the answer does not
                    await api.showOnTv(draftId, sent)
                } else if (onBoard.current) {
                    await api.leaveTv(draftId)
                    onBoard.current = false
                }
            } while (sent !== wanted.current)
            setFailed(false)
        } catch {
            setFailed(true)
        } finally {
            running.current = false
        }
    }, [draftId])

    const key = JSON.stringify(view)
    useEffect(() => {
        wanted.current = JSON.parse(key) as TvView | null
        void sync()
    }, [key, sync])

    const active = view !== null || failed
    useEffect(() => {
        if (!active) return
        const id = setInterval(() => void sync(), failed ? RETRY_MS : REPEAT_MS)
        return () => clearInterval(id)
    }, [active, failed, sync])

    useEffect(() => () => {
        wanted.current = null
        void sync()
    }, [sync])

    return failed
}
