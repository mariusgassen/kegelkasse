import {useEffect, useRef, useState} from 'react'
import {Check, ChevronDown, Copy, NotebookPen, Send, Sparkles, Undo2} from 'lucide-react'
import {api} from '@/api/client.ts'
import {useMediaQuery} from '@/hooks/useMediaQuery.ts'
import {useOnline} from '@/hooks/useOnline.ts'
import type {WrappedDrafts} from '@/hooks/useWrappedDrafts.ts'
import {useT} from '@/i18n'
import type {TranslationKey} from '@/i18n/de'
import {aiErrorKey} from '@/lib/aiErrors.ts'
import type {WrappedMessage} from '@/types.ts'
import {Markdown} from '@/components/ui/Markdown.tsx'

const MESSAGE_MAX = 1500
const STARTERS: TranslationKey[] = [
    'wrapped.prep.starter.funFacts', 'wrapped.prep.starter.surprises', 'wrapped.prep.starter.compare',
    'wrapped.prep.starter.titles', 'wrapped.prep.starter.draft',
]

interface PrepChatProps {
    year: number
    drafts: WrappedDrafts
    /** While an answer is on its way, the draft must not be switched. */
    onBusy: (busy: boolean) => void
}

/** The conversation about the figures. Claude works whatever is useful into the manuscript with one tap. */
export function PrepChat({year, drafts, onBusy}: PrepChatProps) {
    const t = useT()
    const online = useOnline()
    const mouse = useMediaQuery('(pointer: fine)')
    const {current: draft, patch, write, flush, take, replace, markTaken, merging} = drafts
    const {messages} = draft
    const [message, setMessage] = useState('')
    const [pending, setPending] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [extra, setExtra] = useState<string[]>([])
    const [loadingMore, setLoadingMore] = useState(false)
    // The last takeover, as long as the manuscript has not changed since
    const [taken, setTaken] = useState<{index: number; before: string; after: string} | null>(null)
    // The answer being worked in
    const [taking, setTaking] = useState<number | null>(null)
    const logRef = useRef<HTMLDivElement>(null)
    const chipsRef = useRef<HTMLDivElement>(null)
    const inputRef = useRef<HTMLTextAreaElement>(null)

    const latest = messages[messages.length - 1]?.suggestions
    const suggestions = [...extra, ...(latest?.length ? latest : STARTERS.map(k => t(k)))]
    const blocked = pending !== null || merging || !online

    // Newest at the bottom, but a long answer is read from its start
    useEffect(() => {
        const log = logRef.current
        if (!log) return
        const question = log.querySelector<HTMLElement>('[data-latest-question]')
        log.scrollTop = question ? question.offsetTop - 12 : log.scrollHeight
    }, [messages.length, pending])

    // The field grows with its text
    useEffect(() => {
        const el = inputRef.current
        if (!el) return
        el.style.height = 'auto'
        el.style.height = `${Math.min(el.scrollHeight, 140)}px`
    }, [message])

    function fail(e: unknown) {
        const tooLong = e instanceof Error && e.message === 'manuscript_too_long'
        const key = tooLong ? 'wrapped.prep.tooLong' : aiErrorKey(e)
        setError(key ? t(key) : e instanceof Error && e.message ? e.message : t('error.generic'))
    }

    async function ask(text: string) {
        const question = text.trim()
        if (!question || blocked) return
        setPending(question)
        setError(null)
        setMessage('')
        onBusy(true)
        try {
            await flush() // Claude works from the saved manuscript
            const r = await api.askWrappedDraft(draft.id, question)
            patch(draft.id, {messages: r.messages})
            setExtra([])
            const index = r.messages.length - 1
            const change = r.messages[index] && replace(r.messages[index], draft.text)
            if (change) setTaken({index, ...change})
            chipsRef.current?.scrollTo?.({left: 0})
        } catch (e) {
            setMessage(question)
            fail(e)
        } finally {
            setPending(null)
            onBusy(false)
        }
    }

    async function more() {
        setLoadingMore(true)
        setError(null)
        try {
            const r = await api.suggestForWrappedDraft(draft.id, suggestions.slice(0, 40))
            setExtra(old => [...r.suggestions.filter(s => !suggestions.includes(s)), ...old])
            chipsRef.current?.scrollTo?.({left: 0})
        } catch (e) {
            fail(e)
        } finally {
            setLoadingMore(false)
        }
    }

    async function workIn(index: number, m: WrappedMessage) {
        setTaking(index)
        setError(null)
        try {
            const change = await take(m)
            if (change) setTaken({index, ...change})
        } catch (e) {
            fail(e)
        } finally {
            setTaking(null)
        }
    }

    function undo(m: WrappedMessage) {
        if (!taken) return
        write(taken.before)
        markTaken(m, false)
        setTaken(null)
    }

    const lastQuestion = pending === null ? messages.map(m => m.role).lastIndexOf('user') : -1

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div ref={logRef} role="log" aria-label={t('wrapped.prep.chatLog')}
                 className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-4">
                {messages.length === 0 && pending === null && (
                    <div className="m-auto max-w-xs text-center">
                        <p className="font-display text-xl font-bold text-ink">{t('wrapped.prep.greeting').replace('{y}', String(year))}</p>
                        <p className="mt-2 text-sm text-muted">{t('wrapped.prep.greetingHint')}</p>
                    </div>
                )}
                {messages.map((m, i) => m.role === 'user'
                    ? <Question key={i} text={m.text} latest={i === lastQuestion}/>
                    : <Answer key={i} message={m} manuscript={draft.text} onTake={() => void workIn(i, m)}
                              taking={taking === i} disabled={blocked}
                              onUndo={taken?.index === i && taken.after === draft.text ? () => undo(m) : undefined}/>)}
                {pending !== null && <>
                    <Question text={pending} latest/>
                    <p role="status" className="flex items-center gap-2 text-sm text-muted">
                        <Sparkles size={16} aria-hidden="true" className="animate-pulse text-accent-fg"/>
                        {t('ai.search.thinking')}
                    </p>
                </>}
            </div>

            <div className="border-t border-line bg-surface pb-2 pt-2">
                {error && <p role="alert" className="px-4 pb-2 text-sm text-danger-fg">{error}</p>}
                <div ref={chipsRef} style={{scrollbarWidth: 'none'}}
                     className="kce-photos flex gap-2 overflow-x-auto overscroll-x-contain px-4 pb-2">
                    <button type="button" onClick={() => void more()} disabled={blocked || loadingMore}
                            className="chip flex flex-shrink-0 items-center gap-1.5 !text-accent-fg disabled:opacity-50">
                        <Sparkles size={14} aria-hidden="true"/>
                        {t(loadingMore ? 'wrapped.prep.moreLoading' : 'wrapped.prep.more')}
                    </button>
                    {suggestions.map(s => (
                        <button key={s} type="button" className="chip flex-shrink-0 disabled:opacity-50" disabled={blocked}
                                onClick={() => void ask(s)}>{s}</button>
                    ))}
                </div>
                <form className="flex items-end gap-2 px-4" onSubmit={e => { e.preventDefault(); void ask(message) }}>
                    <textarea ref={inputRef} rows={1} maxLength={MESSAGE_MAX} value={message}
                              className="kce-input min-h-11 flex-1 resize-none" aria-label={t('wrapped.prep.ask')}
                              placeholder={t('wrapped.prep.ask')} onChange={e => setMessage(e.target.value)}
                              onKeyDown={e => {
                                  // On a phone, Enter starts a new line
                                  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || !mouse) return
                                  e.preventDefault()
                                  void ask(message)
                              }}/>
                    <button type="submit" aria-label={t('wrapped.prep.send')} disabled={blocked || !message.trim()}
                            className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition-opacity active:opacity-70 disabled:opacity-40">
                        <Send size={18} aria-hidden="true"/>
                    </button>
                </form>
                <p className="px-4 pt-1.5 text-center text-xs text-muted">{t('ai.search.disclaimer')}</p>
            </div>
        </div>
    )
}

function Question({text, latest}: {text: string; latest: boolean}) {
    return (
        <p data-latest-question={latest || undefined}
           className="max-w-[85%] self-end whitespace-pre-wrap rounded-2xl rounded-br-md bg-accent-tint px-4 py-2 text-sm text-accent-tint-fg">
            {text}
        </p>
    )
}

function Answer({message, manuscript, taking, disabled, onTake, onUndo}: {
    message: WrappedMessage
    manuscript: string
    /** Being worked into the manuscript right now. */
    taking: boolean
    disabled: boolean
    onTake: () => void
    /** Set right after taking the text over. */
    onUndo?: () => void
}) {
    const t = useT()
    const [copied, setCopied] = useState(false)
    const [open, setOpen] = useState(false)
    const {passage, replaces} = message
    const text = passage ?? message.text
    const inManuscript = !!manuscript.trim() && (!!message.taken || manuscript.includes(text.trim()))
    const action = 'flex min-h-11 items-center gap-1.5 text-sm font-bold active:opacity-60 disabled:opacity-50'

    async function copy() {
        try {
            await navigator.clipboard.writeText(text)
            setCopied(true)
        } catch {
            setCopied(false)
        }
    }

    return (
        <div className="text-sm text-ink">
            <Markdown text={message.text}/>
            {/* The whole manuscript has a tab of its own */}
            {passage && replaces && (
                <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
                        className="flex min-h-11 items-center gap-1 text-sm font-bold text-muted active:opacity-60">
                    {t('wrapped.prep.fullText')}
                    <ChevronDown size={16} aria-hidden="true" className={open ? 'rotate-180' : ''}/>
                </button>
            )}
            {passage && (!replaces || open) && (
                <div className="mt-2 rounded-xl border border-line bg-surface p-3">
                    <Markdown text={passage}/>
                </div>
            )}
            <div className="flex flex-wrap items-center gap-x-5">
                {inManuscript ? (
                    <span className={`${action} text-positive-fg`}><Check size={16} aria-hidden="true"/>{t(replaces ? 'wrapped.prep.changed' : 'wrapped.prep.taken')}</span>
                ) : taking ? (
                    <span role="status" className={`${action} text-muted`}>
                        <Sparkles size={16} aria-hidden="true" className="animate-pulse text-accent-fg"/>{t('wrapped.prep.taking')}
                    </span>
                ) : (
                    <button type="button" className={`${action} text-accent-fg`} disabled={disabled} onClick={onTake}>
                        <NotebookPen size={16} aria-hidden="true"/>{t('wrapped.prep.take')}
                    </button>
                )}
                {onUndo && (
                    <button type="button" className={`${action} text-muted`} onClick={onUndo}>
                        <Undo2 size={16} aria-hidden="true"/>{t('action.undo')}
                    </button>
                )}
                <button type="button" className={`${action} text-muted`} onClick={() => void copy()}>
                    {copied ? <Check size={16} aria-hidden="true"/> : <Copy size={16} aria-hidden="true"/>}{t('ai.copy')}
                </button>
            </div>
            {replaces && !inManuscript && manuscript && <p className="text-xs text-muted">{t('wrapped.prep.takeReplaces')}</p>}
        </div>
    )
}
