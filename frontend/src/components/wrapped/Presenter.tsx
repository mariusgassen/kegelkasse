import {type TouchEvent, useEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {ChevronLeft, Maximize2, MonitorSmartphone, NotebookPen, X} from 'lucide-react'
import {useTvBoard} from '@/hooks/useTvBoard.ts'
import {useWakeLock} from '@/hooks/useWakeLock.ts'
import {useT} from '@/i18n'
import {burstConfetti} from '@/lib/celebrate.ts'
import {preloadImage} from '@/lib/mediaUrl.ts'
import {flourishEnabled} from '@/lib/motion.ts'
import {acceptedSlide, matchSlides, questionsOf, splitSections, stepCount, viewAt} from '@/lib/presentation.ts'
import type {WrappedDraft} from '@/types.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Markdown} from '@/components/ui/Markdown.tsx'
import {Switch} from '@/components/ui/Switch.tsx'
import {ScreenSheet} from '@/components/wrapped/ScreenSheet.tsx'
import {SlideView} from '@/components/wrapped/SlideView.tsx'

const SWIPE = 60

/** What this device shows: the notes for whoever presents, or the slides for everybody around it. */
export type PresentMode = 'notes' | 'slides'

/**
 * Presenting the manuscript section by section. On its own, with the slides on this device, or as the remote
 * of the TV board, which can just as well be a tablet.
 */
export function Presenter({draft, year, start, onClose}: {draft: WrappedDraft; year: number; start: PresentMode; onClose: () => void}) {
    const t = useT()
    // As it was on opening: nothing may shift while somebody is presenting
    const [show] = useState(() => {
        const found = splitSections(draft.text)
        const sections = found.length ? found : [{heading: '', body: draft.text}]
        return {sections, slides: matchSlides(sections, draft.slides.flatMap(s => acceptedSlide(s) ?? [])).bySection}
    })
    const [at, setAt] = useState({section: 0, step: 0, back: false})
    const [mode, setMode] = useState(start)
    const [tv, setTv] = useState(false)
    const [screens, setScreens] = useState(false)
    const closeRef = useRef<HTMLButtonElement>(null)
    const touch = useRef<{x: number; y: number} | null>(null)
    useWakeLock()

    const {sections, slides} = show
    const section = sections[at.section]
    const slide = slides[at.section]
    const steps = stepCount(slide)
    const shown = viewAt(section, at.section, slide, at.step, `${t('wrapped.title')} ${year}`)
    const view = {...shown, celebrate: shown.celebrate && !at.back}
    const nextPhoto = slides.slice(at.section + 1).find(s => s?.kind === 'photo' && s.media_url)?.media_url ?? null
    const failed = useTvBoard(draft.id, tv ? {...view, next_photo: nextPhoto} : null)
    const last = at.section === sections.length - 1 && at.step === steps - 1

    function next() {
        if (at.step < steps - 1) setAt({section: at.section, step: at.step + 1, back: false})
        else if (!last) setAt({section: at.section + 1, step: 0, back: false})
    }

    /** Back to the section before, with everything still uncovered. */
    function prev() {
        if (at.step > 0) setAt({section: at.section, step: at.step - 1, back: true})
        else if (at.section > 0) setAt({section: at.section - 1, step: stepCount(slides[at.section - 1]) - 1, back: true})
    }

    // Presentation remotes send Page Up and Page Down
    const keys = useRef((_: KeyboardEvent) => {})
    keys.current = e => {
        if (screens) return // the sheet's turn
        if (e.key === 'Escape') onClose()
        else if (e.key === 'ArrowRight' || e.key === 'PageDown') next()
        else if (e.key === 'ArrowLeft' || e.key === 'PageUp') prev()
        else return
        e.preventDefault()
    }
    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null
        closeRef.current?.focus()
        const onKey = (e: KeyboardEvent) => keys.current(e)
        document.addEventListener('keydown', onKey)
        return () => {
            document.removeEventListener('keydown', onKey)
            opener?.focus()
        }
    }, [])

    // The room may be out of reach of the network by then
    useEffect(() => slides.forEach(s => preloadImage(s?.media_url ?? undefined, mode === 'slides' ? 1600 : 960)), [slides, mode])

    useEffect(() => {
        if (view.celebrate && flourishEnabled()) burstConfetti()
    }, [view.celebrate, at.section])

    const covered = slide?.kind === 'ranking' ? slide.rows[slide.rows.length - 1 - at.step] : undefined
    const question = slide?.kind === 'question' ? questionsOf(slide)[Math.floor(at.step / 2)] : undefined
    const answered = at.step % 2 === 1
    const nextSection = sections[at.section + 1]
    const cue = covered ? `${slide!.rows.length - at.step}. ${covered.name}${covered.value ? ` (${covered.value})` : ''}`
        : question && !answered ? question.value
            : question && at.step < steps - 1 ? questionsOf(slide!)[(at.step + 1) / 2].name
                : nextSection ? nextSection.heading || '…' : t('presentation.end')
    const action = at.step === steps - 1 || (question && answered) ? 'presentation.next' : question ? 'presentation.answer' : 'presentation.uncover'

    const swipe = {
        onTouchStart: (e: TouchEvent) => { touch.current = {x: e.touches[0].clientX, y: e.touches[0].clientY} },
        onTouchEnd: (e: TouchEvent) => {
            if (!touch.current) return
            const dx = e.changedTouches[0].clientX - touch.current.x
            const dy = e.changedTouches[0].clientY - touch.current.y
            touch.current = null
            if (Math.abs(dx) < SWIPE || Math.abs(dx) < 2 * Math.abs(dy)) return
            if (dx < 0) next()
            else prev()
        },
    }

    if (mode === 'slides') return createPortal(
        <div role="dialog" aria-modal="true" aria-label={t('presentation.title')} data-no-ptr
             className="fixed inset-0 z-50 flex flex-col bg-canvas"
             style={{paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)'}}>
            {/* Like a story: the left third goes back, the rest goes on */}
            <div className="min-h-0 flex-1 cursor-pointer select-none" data-testid="slide-big" {...swipe}
                 onClick={e => {
                     const {left, width} = e.currentTarget.getBoundingClientRect()
                     if (e.clientX - left < width / 3) prev()
                     else next()
                 }}>
                <SlideView view={view}/>
            </div>
            <footer className="flex items-center gap-2 px-3 pb-2 text-muted">
                <Button type="button" size="sm" className="flex items-center gap-2" onClick={() => setMode('notes')}>
                    <NotebookPen size={16} aria-hidden="true"/> {t('presentation.notes')}
                </Button>
                <span className="flex-1 text-center text-sm tabular-nums">{at.section + 1}/{sections.length}</span>
                <button type="button" onClick={onClose} aria-label={t('action.close')}
                        className="flex h-11 w-11 flex-shrink-0 items-center justify-center active:opacity-60">
                    <X size={18} strokeWidth={2} aria-hidden="true"/>
                </button>
            </footer>
        </div>,
        document.body,
    )

    return createPortal(
        <div role="dialog" aria-modal="true" aria-label={t('presentation.title')} data-no-ptr
             className="fixed inset-0 z-50 flex flex-col bg-canvas animate-fade-in"
             style={{paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)'}}>
            <header className="mx-auto flex w-full max-w-3xl items-center gap-3 py-2 pl-4 pr-2">
                <span className="text-sm font-bold tabular-nums text-ink">{at.section + 1}/{sections.length}</span>
                <Clock/>
                <div className="flex flex-1 justify-end">
                    <Switch checked={tv} onChange={setTv} label={t('presentation.tv')}/>
                </div>
                <button type="button" onClick={() => setScreens(true)} aria-label={t('presentation.screen')}
                        className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted active:opacity-60">
                    <MonitorSmartphone size={18} strokeWidth={2} aria-hidden="true"/>
                </button>
                <button ref={closeRef} type="button" onClick={onClose} aria-label={t('action.close')}
                        className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted active:opacity-60">
                    <X size={18} strokeWidth={2} aria-hidden="true"/>
                </button>
            </header>
            {(tv || failed) && (
                <p role="status" className={`mx-auto w-full max-w-3xl px-4 pb-2 text-sm ${failed ? 'text-danger-fg' : 'text-muted'}`}>
                    {t(failed ? 'presentation.tvFailed' : 'presentation.tvOn')}
                </p>
            )}
            <div key={at.section} className="mx-auto min-h-0 w-full max-w-3xl flex-1 overflow-y-auto overscroll-contain px-4 pb-4 text-xl text-ink" {...swipe}>
                {section.heading && <h2 className="mb-3 font-display text-2xl font-bold">{section.heading}</h2>}
                <Markdown text={section.body}/>
            </div>
            <footer className="mx-auto flex w-full max-w-3xl flex-col gap-3 border-t border-line px-4 py-3">
                <div className="flex items-center gap-3">
                    <div className="relative aspect-video w-40 flex-shrink-0 overflow-hidden rounded-lg border border-line bg-surface" data-testid="slide-preview">
                        <SlideView view={view} photoWidth={960}/>
                        <button type="button" onClick={() => setMode('slides')} aria-label={t('presentation.big')}
                                className="absolute inset-0 flex items-end justify-end p-1.5 text-muted active:opacity-60">
                            <Maximize2 size={16} strokeWidth={2} aria-hidden="true"/>
                        </button>
                    </div>
                    <p className="min-w-0 flex-1 text-sm text-muted">
                        {t('presentation.then')}
                        <span className="line-clamp-3 text-base font-bold text-ink">{cue}</span>
                    </p>
                </div>
                <div className="flex gap-2">
                    <Button type="button" aria-label={t('presentation.back')} disabled={at.section === 0 && at.step === 0} onClick={prev}>
                        <ChevronLeft size={20} strokeWidth={2} aria-hidden="true"/>
                    </Button>
                    <Button type="button" variant="primary" className="flex-1" onClick={last ? onClose : next}>
                        {t(last ? 'presentation.finish' : action)}
                    </Button>
                </div>
            </footer>
            {screens && <ScreenSheet onClose={() => setScreens(false)}/>}
        </div>,
        document.body,
    )
}

/** Minutes and seconds since presenting began. */
function Clock() {
    const t = useT()
    const [start] = useState(() => Date.now())
    const [now, setNow] = useState(start)
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(id)
    }, [])
    const seconds = Math.floor((now - start) / 1000)
    return (
        <span role="timer" aria-label={t('presentation.time')} className="text-sm tabular-nums text-muted">
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </span>
    )
}
