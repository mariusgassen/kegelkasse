import {useCallback, useEffect, useRef, useState} from 'react'
import {api} from '@/api/client.ts'
import type {WrappedDraft} from '@/types.ts'
import {toastError} from '@/utils/error.ts'

/** How long typing has to pause before the manuscript is saved. */
export const SAVE_DELAY = 800

export type SaveState = 'saved' | 'saving' | 'failed'

/** The drafts of a year review and which one is open. The manuscript saves itself while it is written. */
export function useWrappedDrafts(year: number, initial: WrappedDraft[]) {
    const [drafts, setDrafts] = useState(initial)
    const [currentId, setCurrentId] = useState(initial[0].id)
    const [saveState, setSaveState] = useState<SaveState>('saved')
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
    const unsaved = useRef<{id: number; text: string} | null>(null)
    // One save after the other, so that an older text never overtakes a newer one
    const queue = useRef<Promise<void>>(Promise.resolve())

    const current = drafts.find(d => d.id === currentId) ?? drafts[0]

    const patch = useCallback((id: number, change: Partial<WrappedDraft>) =>
        setDrafts(all => all.map(d => d.id === id ? {...d, ...change} : d)), [])

    /** Saves what is still waiting. */
    const flush = useCallback((): Promise<void> => {
        clearTimeout(timer.current)
        const next = unsaved.current
        unsaved.current = null
        if (next) {
            queue.current = queue.current.then(async () => {
                try {
                    await api.updateWrappedDraft(next.id, {text: next.text})
                    if (!unsaved.current) setSaveState('saved')
                } catch (e) {
                    unsaved.current ??= next // goes along with the next attempt
                    setSaveState('failed')
                    toastError(e)
                }
            })
        }
        return queue.current
    }, [])

    useEffect(() => {
        const retry = () => void flush()
        window.addEventListener('online', retry)
        window.addEventListener('pagehide', retry)
        return () => {
            window.removeEventListener('online', retry)
            window.removeEventListener('pagehide', retry)
            void flush()
        }
    }, [flush])

    function write(text: string) {
        patch(current.id, {text})
        unsaved.current = {id: current.id, text}
        setSaveState('saving')
        clearTimeout(timer.current)
        timer.current = setTimeout(() => void flush(), SAVE_DELAY)
    }

    async function open(id: number) {
        await flush()
        setCurrentId(id)
    }

    async function create(title: string, text = '') {
        await flush()
        const draft = await api.createWrappedDraft(year, {title, text})
        setDrafts(all => [draft, ...all])
        setCurrentId(draft.id)
    }

    async function rename(title: string) {
        const {id, title: before} = current
        patch(id, {title})
        try {
            await api.updateWrappedDraft(id, {title})
        } catch (e) {
            patch(id, {title: before})
            throw e
        }
    }

    /** Deletes the open draft. The last one cannot go. */
    async function remove() {
        await flush()
        unsaved.current = null
        await api.deleteWrappedDraft(current.id)
        const rest = drafts.filter(d => d.id !== current.id)
        setDrafts(rest)
        setCurrentId(rest[0].id)
        setSaveState('saved')
    }

    return {drafts, current, saveState, write, flush, patch, open, create, rename, remove}
}

export type WrappedDrafts = ReturnType<typeof useWrappedDrafts>
