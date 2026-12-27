import {useRef, useState} from 'react'
import {ArrowDown, ArrowRightLeft, ArrowUp, ChevronRight, MonitorSmartphone, NotebookPen, Plus, Sparkles, Unlink, X} from 'lucide-react'
import {api} from '@/api/client.ts'
import {useOnline} from '@/hooks/useOnline.ts'
import type {WrappedDrafts} from '@/hooks/useWrappedDrafts.ts'
import {useT} from '@/i18n'
import {aiErrorKey} from '@/lib/aiErrors.ts'
import {
    acceptedSlide, addSuggestions, bindSlides, fingerprint, insertSection, isOutdated, matchSlides, moved, moveSection, type Section,
    splitSections, stepCount, viewAt,
} from '@/lib/presentation.ts'
import type {WrappedPhoto, WrappedSlide} from '@/types.ts'
import {CardActionMenu, type SheetAction} from '@/components/ui/ActionSheet.tsx'
import {Button} from '@/components/ui/Button.tsx'
import type {PresentMode} from '@/components/wrapped/Presenter.tsx'
import {PromptForm} from '@/components/wrapped/PromptForm.tsx'
import {ScreenSheet} from '@/components/wrapped/ScreenSheet.tsx'
import {NewSlideSheet, SectionPicker} from '@/components/wrapped/SectionSheets.tsx'
import {SlideSheet} from '@/components/wrapped/SlideSheet.tsx'
import {SlideView} from '@/components/wrapped/SlideView.tsx'

/** Claude working on the slides, and what came of it last time. */
export interface SlideTalk {
    busy: boolean
    note: {text: string; failed: boolean} | null
}

/** What everybody sees while the manuscript is presented: one slide for each of its sections, at least with the heading. */
export function PrepSlides({year, drafts, photos, ai, start, talk, onTalk, onManuscript, onPresent}: {
    year: number
    drafts: WrappedDrafts
    photos: WrappedPhoto[]
    ai: boolean
    /** The section whose slide is opened right away. */
    start: number | null
    talk: SlideTalk
    onTalk: (talk: SlideTalk) => void
    /** Goes to a section in the manuscript. */
    onManuscript: (index: number) => void
    onPresent: (mode: PresentMode) => void
}) {
    const t = useT()
    const online = useOnline()
    const {current, merging} = drafts
    const [editing, setEditing] = useState(start)
    const [screens, setScreens] = useState(false)
    const [moving, setMoving] = useState<WrappedSlide | null>(null)
    /** The place of a slide about to be created. */
    const [adding, setAdding] = useState<number | null>(null)
    const [wish, setWish] = useState('')
    /** The one section the wish is about; without it, all of them. */
    const [target, setTarget] = useState<number | null>(null)
    const wishRef = useRef<HTMLTextAreaElement>(null)
    const {busy, note} = talk

    const sections = splitSections(current.text)
    const {bySection, left} = matchSlides(sections, current.slides)
    const name = (s: Section) => s.heading || t('presentation.start')
    const suggested = bySection.filter(s => s?.suggested).length
    const outdated = sections.map((s, i) => isOutdated(s, bySection[i]))
    /** The slide as one that goes with the section as it reads now. */
    const settled = (slide: WrappedSlide | undefined, i: number) =>
        slide && {...slide, basis: fingerprint(sections[i].body), suggested: false, replaces: null}

    function save(change: (slide: WrappedSlide | undefined, i: number) => WrappedSlide | undefined, rest = left) {
        drafts.setSlides(bindSlides(sections, bySection.map(change), rest))
    }

    /** Changes the manuscript, too: its sections and their slides move together. */
    function rearrange(text: string, slides: (WrappedSlide | undefined)[]) {
        drafts.write(text, bindSlides(splitSections(text), slides, left))
        setTarget(null)
    }

    /** Gives a slide to another section. The slide there goes the other way. */
    function give(slide: WrappedSlide, to: number) {
        const from = bySection.indexOf(slide)
        const there = bySection[to]
        const placed = (s: WrappedSlide | undefined, i: number) => s && {...s, detached: false, basis: fingerprint(sections[i].body)}
        save((s, i) => i === to ? placed(slide, i) : i === from ? placed(there, i) : s,
            from >= 0 ? left : [...left.filter(s => s !== slide), ...(there ? [{...there, detached: true}] : [])])
        setMoving(null)
    }

    /** Lets Claude suggest slides for some sections. With a wish, it changes the ones that are there. */
    async function suggest(asked: number[], request?: string) {
        onTalk({busy: true, note: null})
        try {
            await drafts.settle() // Claude works from the saved manuscript
            const {slides, reply} = await api.suggestWrappedSlides(current.id,
                asked.map(i => ({heading: sections[i].heading, position: i, ...(request && {slide: bySection[i]})})), request)
            const now = drafts.latest()
            if (now && slides.length) drafts.setSlides(addSuggestions(current.text, now, slides))
            if (request) {
                setWish('')
                setTarget(null)
            }
            onTalk({busy: false, note: request && reply ? {text: reply, failed: false}
                : slides.length ? null : {text: t('presentation.noSuggestions'), failed: true}})
        } catch (e) {
            const key = aiErrorKey(e)
            onTalk({busy: false, note: {text: key ? t(key) : e instanceof Error && e.message ? e.message : t('error.generic'), failed: true}})
        }
    }

    function actions(i: number): SheetAction[] {
        const slide = bySection[i]
        // Text before the first heading has to stay there: anywhere else it would join another section
        const canSwap = (a: number, b: number) => !!sections[a]?.heading && !!sections[b]?.heading
        const shift = (to: number) => rearrange(moveSection(current.text, i, to), moved(bySection, i, to))
        return [
            ...(ai ? [{icon: <Sparkles size={18}/>, label: t('presentation.askClaude'), disabled: !online, onClick: () => {
                setTarget(i)
                // After the menu has closed and given the focus back
                setTimeout(() => wishRef.current?.focus())
            }}] : []),
            {icon: <NotebookPen size={18}/>, label: t('presentation.toManuscript'), onClick: () => onManuscript(i)},
            ...(slide ? [
                ...(sections.length > 1 ? [{icon: <ArrowRightLeft size={18}/>, label: t('presentation.moveTo'), onClick: () => setMoving(slide)}] : []),
                {icon: <Unlink size={18}/>, label: t('presentation.detach'),
                    onClick: () => save((s, j) => j === i ? undefined : s, [...left, {...slide, detached: true}])},
            ] : []),
            ...(canSwap(i, i - 1) ? [{icon: <ArrowUp size={18}/>, label: t('presentation.up'), onClick: () => shift(i - 1)}] : []),
            ...(canSwap(i, i + 1) ? [{icon: <ArrowDown size={18}/>, label: t('presentation.down'), onClick: () => shift(i + 1)}] : []),
            {icon: <Plus size={18}/>, label: t('presentation.addAfter'), onClick: () => setAdding(i + 1)},
        ]
    }

    const all = sections.map((_, i) => i)
    const off = busy || merging
    const full = bySection.every((s, i) => s && !s.suggested && !outdated[i])
    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4">
                <p className="text-sm text-muted">{t(!sections.length ? 'presentation.noManuscript' : ai ? 'presentation.hint' : 'presentation.hintNoAi')}</p>
                {ai && !full && (
                    <Button type="button" block className="flex items-center justify-center gap-2" disabled={off || !online}
                            onClick={() => void suggest(all.filter(i => !bySection[i] || bySection[i].suggested || outdated[i]))}>
                        <Sparkles size={16} aria-hidden="true"/> {t(busy ? 'presentation.suggesting' : outdated.includes(true) ? 'presentation.refresh' : 'presentation.suggest')}
                    </Button>
                )}
                {suggested > 1 && (
                    <Button type="button" block disabled={off} onClick={() => save((s, i) => s?.suggested ? settled(s, i) : s)}>
                        {t('presentation.acceptAll').replace('{n}', String(suggested))}
                    </Button>
                )}
                <ul className="flex flex-col">
                    {sections.map((section, i) => {
                        const slide = bySection[i]
                        return (
                            <li key={i} className="border-b border-line/70 py-3">
                                <div className="flex items-center gap-1">
                                    <button type="button" disabled={off} onClick={() => setEditing(i)}
                                            className="flex min-w-0 flex-1 items-center gap-3 text-left active:opacity-70">
                                        <span aria-hidden="true" className={`block aspect-video w-28 flex-shrink-0 overflow-hidden rounded-lg border border-line ${slide ? 'bg-surface' : 'border-dashed'}`}>
                                            <SlideView view={viewAt(section, i, slide, slide?.kind === 'question' ? 1 : stepCount(slide) - 1, `${t('wrapped.title')} ${year}`)} photoWidth={480}/>
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="line-clamp-2 text-base font-bold text-ink">{i + 1}. {name(section)}</span>
                                            <span className="block text-sm text-muted">
                                                {slide?.suggested && <span className="font-bold text-accent-fg">{t('presentation.suggested')} · </span>}
                                                {outdated[i] && <span className="font-bold text-accent-fg">{t('presentation.outdated')} · </span>}
                                                {slide?.kind === 'question' && slide.rows.length > 0
                                                    ? t('presentation.questions').replace('{n}', String(slide.rows.length + 1))
                                                    : slide ? t(`presentation.kind.${slide.kind}`)
                                                        : `${t('presentation.kind.title')}, ${t('presentation.tapToDesign')}`}
                                            </span>
                                        </span>
                                        <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="flex-shrink-0 text-muted"/>
                                    </button>
                                    {!off && <CardActionMenu title={name(section)} label={`${t('action.more')}: ${name(section)}`} actions={actions(i)}/>}
                                </div>
                                {slide?.suggested && (
                                    <div className="mt-2 flex gap-2">
                                        <Button type="button" size="sm" className="flex-1 justify-center" disabled={off}
                                                onClick={() => save((s, j) => j === i ? settled(acceptedSlide(s), i) : s)}>{t('presentation.discard')}</Button>
                                        <Button type="button" size="sm" variant="primary" className="flex-1" disabled={off}
                                                onClick={() => save((s, j) => j === i ? settled(s, i) : s)}>{t('presentation.accept')}</Button>
                                    </div>
                                )}
                                {outdated[i] && (
                                    <Button type="button" size="sm" className="mt-2" disabled={off}
                                            onClick={() => save((s, j) => j === i ? settled(s, i) : s)}>{t('presentation.stillFits')}</Button>
                                )}
                            </li>
                        )
                    })}
                </ul>
                <Button type="button" className="flex items-center gap-2 self-start" disabled={off} onClick={() => setAdding(sections.length)}>
                    <Plus size={16} aria-hidden="true"/> {t('presentation.add')}
                </Button>
                {left.length > 0 && (
                    <section>
                        <h3 className="text-base font-bold text-ink">{t('presentation.loose')}</h3>
                        <p className="text-sm text-muted">{t('presentation.looseHint')}</p>
                        <ul className="flex flex-col">
                            {left.map((slide, i) => (
                                <li key={i} className="flex flex-col gap-2 border-b border-line/70 py-3">
                                    <span className="min-w-0 text-sm text-muted">
                                        <span className="block truncate text-base font-bold text-ink">{slide.title || slide.heading || t(`presentation.kind.${slide.kind}`)}</span>
                                        {t(`presentation.kind.${slide.kind}`)} · {slide.detached ? t('presentation.detached')
                                            : t('presentation.orphan').replace('{name}', slide.heading || t('presentation.start'))}
                                    </span>
                                    <span className="flex gap-2">
                                        <Button type="button" size="sm" disabled={off || !sections.length} onClick={() => setMoving(slide)}>{t('presentation.assign')}</Button>
                                        <Button type="button" size="sm" disabled={off} onClick={() => save(s => s, left.filter(s => s !== slide))}>{t('action.delete')}</Button>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>
            <div className="flex flex-col gap-2 border-t border-line bg-surface py-2">
                {busy ? <p role="status" className="px-4 text-sm text-muted">{t('presentation.suggesting')}</p>
                    : note && <p role={note.failed ? 'alert' : 'status'} className={`px-4 text-sm ${note.failed ? 'text-danger-fg' : 'text-ink'}`}>{note.text}</p>}
                {ai && sections.length > 0 && <>
                    {target !== null && sections[target] && (
                        <button type="button" disabled={busy} onClick={() => setTarget(null)}
                                className="chip mx-4 flex max-w-full items-center gap-1.5 self-start !text-accent-fg">
                            <span className="min-w-0 truncate">
                                {t('presentation.wishFor').replace('{n}', String(target + 1)).replace('{name}', name(sections[target]))}
                            </span>
                            <span className="sr-only">{t('presentation.wishAll')}</span>
                            <X size={14} aria-hidden="true" className="flex-shrink-0"/>
                        </button>
                    )}
                    <PromptForm value={wish} onChange={setWish} disabled={off || !online} inputRef={wishRef}
                                label={t(target === null ? 'presentation.wish' : 'presentation.wishOne')}
                                onSend={() => {
                                    if (!off && online && wish.trim()) void suggest(target === null ? all : [target], wish.trim())
                                }}/>
                </>}
                <div className="flex gap-2 px-4">
                    <Button type="button" aria-label={t('presentation.screen')} onClick={() => setScreens(true)}>
                        <MonitorSmartphone size={18} aria-hidden="true"/>
                    </Button>
                    <Button type="button" className="flex-1 justify-center" disabled={off || !sections.length} onClick={() => onPresent('slides')}>{t('presentation.big')}</Button>
                    <Button type="button" variant="primary" className="flex-1" disabled={off || !sections.length} onClick={() => onPresent('notes')}>{t('presentation.open')}</Button>
                </div>
            </div>
            {moving && (
                <SectionPicker title={moving.title || moving.heading || t(`presentation.kind.${moving.kind}`)} loose={left.includes(moving)}
                               sections={sections.map((s, i) => ({name: name(s), kind: bySection[i]?.kind, own: bySection[i] === moving}))}
                               onPick={to => give(moving, to)} onClose={() => setMoving(null)}/>
            )}
            {adding !== null && (
                <NewSlideSheet sections={sections.map(name)} at={adding} canBeFirst={!!sections[0]?.heading} onClose={() => setAdding(null)}
                               onCreate={(heading, at) => {
                                   rearrange(insertSection(current.text, at, heading), [...bySection.slice(0, at), undefined, ...bySection.slice(at)])
                                   setAdding(null)
                                   setEditing(at)
                               }}/>
            )}
            {screens && <ScreenSheet onClose={() => setScreens(false)}/>}
            {editing !== null && sections[editing] && (
                <SlideSheet slide={bySection[editing]} section={name(sections[editing])} photos={photos}
                            fallback={sections[editing].heading || `${t('wrapped.title')} ${year}`} onClose={() => setEditing(null)}
                            onSave={slide => {
                                save((s, i) => i === editing ? settled(slide, i) : s)
                                setEditing(null)
                            }}/>
            )}
        </div>
    )
}
