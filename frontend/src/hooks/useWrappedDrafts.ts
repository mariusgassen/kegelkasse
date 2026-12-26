import {useCallback, useEffect, useRef, useState} from 'react'
import {api} from '@/api/client.ts'
import type {WrappedDraft, WrappedMessage, WrappedSlide} from '@/types.ts'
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
    const unsaved = useRef<{id: number; text?: string; slides?: WrappedSlide[]} | null>(null)
    // One save after the other, so that an older text never overtakes a newer one
    const queue = useRef<Promise<void>>(Promise.resolve())
    // While Claude works a text in, the manuscript must not change
    const [merging, setMerging] = useState(false)
    const mounted = useRef(false)

    const current = drafts.find(d => d.id === currentId) ?? drafts[0]
    const latestText = useRef(current.text)
    latestText.current = current.text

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
                    await api.updateWrappedDraft(next.id, {text: next.text, slides: next.slides})
                    if (!unsaved.current) setSaveState('saved')
                } catch (e) {
                    unsaved.current = {...next, ...unsaved.current} // goes along with the next attempt
                    setSaveState('failed')
                    toastError(e)
                }
            })
        }
        return queue.current
    }, [])

    useEffect(() => {
        mounted.current = true
        const retry = () => void flush()
        window.addEventListener('online', retry)
        window.addEventListener('pagehide', retry)
        return () => {
            mounted.current = false
            window.removeEventListener('online', retry)
            window.removeEventListener('pagehide', retry)
            void flush()
        }
    }, [flush])

    function write(text: string) {
        patch(current.id, {text})
        unsaved.current = {...unsaved.current, id: current.id, text}
        setSaveState('saving')
        clearTimeout(timer.current)
        timer.current = setTimeout(() => void flush(), SAVE_DELAY)
    }

    function setSlides(slides: WrappedSlide[]) {
        patch(current.id, {slides})
        unsaved.current = {...unsaved.current, id: current.id, slides}
        setSaveState('saving')
        void flush()
    }

    /** Like `flush`, but fails if the server does not have the latest text afterwards. */
    async function settle() {
        await flush()
        const left = unsaved.current
        if (!left) return
        await api.updateWrappedDraft(left.id, {text: left.text, slides: left.slides})
        unsaved.current = null
        setSaveState('saved')
    }

    /** Works an answer into the manuscript. Returns the text before and after, or null if the view was closed meanwhile. */
    async function take(message: WrappedMessage): Promise<{before: string; after: string} | null> {
        const {id, text: before} = current
        const passage = (message.passage ?? message.text).trim()
        let after = passage
        setMerging(true)
        try {
            if (!message.replaces && before.trim()) {
                await settle()
                after = (await api.mergeIntoWrappedDraft(id, passage)).text
            }
        } finally {
            setMerging(false)
        }
        if (!mounted.current) return null
        write(after)
        markTaken(message, true)
        return {before, after}
    }

    /**
     * Puts a rewrite Claude was asked for in place of the manuscript. Null if that has changed since the question
     * or the view was closed: then the answer waits to be taken over by hand.
     */
    function replace(message: WrappedMessage, before: string): {before: string; after: string} | null {
        const after = message.passage?.trim()
        if (!mounted.current || !message.replaces || !after || latestText.current !== before) return null
        write(after)
        markTaken(message, true)
        return {before, after}
    }

    /** Remembers whether an answer is in the manuscript. */
    function markTaken(message: WrappedMessage, taken: boolean) {
        const {id} = current
        const text = (message.passage ?? message.text).trim()
        setDrafts(all => all.map(d => d.id !== id ? d : {...d, messages: d.messages.map(m =>
            m.role === 'assistant' && (m.passage ?? m.text).trim() === text ? {...m, taken} : m)}))
        queue.current = queue.current.then(async () => {
            try {
                await api.updateWrappedDraft(id, {taken: {text, taken}})
            } catch (e) {
                toastError(e)
            }
        })
    }

    /** Lets the open draft go out as a post, at once without a time. No other draft of the year waits any more. */
    async function publish(title: string, publishAt?: string) {
        await settle()
        const {id, post} = await api.postWrappedDraft(current.id, {title, publish_at: publishAt})
        setDrafts(all => all.map(d => d.id === id ? {...d, post} : d.post?.published ? d : {...d, post: null}))
    }

    async function withdraw() {
        const {id, post} = await api.withdrawWrappedPost(current.id)
        patch(id, {post})
    }

    async function open(id: number) {
        await flush()
        setCurrentId(id)
    }

    async function create(title: string, text = '', slides: WrappedSlide[] = []) {
        await flush()
        const draft = await api.createWrappedDraft(year, {title, text, slides})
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

    return {drafts, current, saveState, merging, write, setSlides, flush, settle, patch, take, replace, markTaken, publish, withdraw, open, create, rename, remove}
}

export type WrappedDrafts = ReturnType<typeof useWrappedDrafts>
