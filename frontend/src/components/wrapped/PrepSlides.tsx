import {useState} from 'react'
import {ChevronRight, Sparkles} from 'lucide-react'
import {api} from '@/api/client.ts'
import {useOnline} from '@/hooks/useOnline.ts'
import type {WrappedDrafts} from '@/hooks/useWrappedDrafts.ts'
import {useT} from '@/i18n'
import {aiErrorKey} from '@/lib/aiErrors.ts'
import {matchSlides, type Section, splitSections, stepCount, viewAt} from '@/lib/presentation.ts'
import type {WrappedPhoto, WrappedSlide} from '@/types.ts'
import {Button} from '@/components/ui/Button.tsx'
import {SlideSheet} from '@/components/wrapped/SlideSheet.tsx'
import {SlideView} from '@/components/wrapped/SlideView.tsx'

/** What everybody sees while the manuscript is presented: at most one slide for each of its sections. */
export function PrepSlides({year, drafts, photos, ai, onPresent}: {
    year: number
    drafts: WrappedDrafts
    photos: WrappedPhoto[]
    ai: boolean
    onPresent: () => void
}) {
    const t = useT()
    const online = useOnline()
    const {current, merging} = drafts
    const [editing, setEditing] = useState<number | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const sections = splitSections(current.text)
    const {bySection, left} = matchSlides(sections, current.slides)
    const name = (s: Section) => s.heading || t('presentation.start')
    const suggested = bySection.filter(s => s?.suggested).length

    /** Saves the slides, each with the heading and place its section has now. */
    function save(change: (slide: WrappedSlide | undefined, i: number) => WrappedSlide | undefined, rest = left) {
        drafts.setSlides([
            ...bySection.flatMap((slide, i) => {
                const s = change(slide, i)
                return s ? [{...s, heading: sections[i].heading, position: i}] : []
            }),
            ...rest,
        ])
    }

    async function suggest() {
        setBusy(true)
        setError(null)
        try {
            await drafts.settle() // Claude works from the saved manuscript
            const free = sections.flatMap(({heading}, position) => !bySection[position] || bySection[position].suggested ? [{heading, position}] : [])
            const {slides} = await api.suggestWrappedSlides(current.id, free)
            if (slides.length) save((slide, i) => slides.find(s => s.position === i) ?? slide)
            else setError(t('presentation.noSuggestions'))
        } catch (e) {
            const key = aiErrorKey(e)
            setError(key ? t(key) : e instanceof Error && e.message ? e.message : t('error.generic'))
        } finally {
            setBusy(false)
        }
    }

    if (!sections.length) return <p className="p-4 text-sm text-muted">{t('presentation.noManuscript')}</p>
    const off = busy || merging
    const full = bySection.every(s => s && !s.suggested)
    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4">
                <p className="text-sm text-muted">{t('presentation.hint')}</p>
                {ai && !full && (
                    <Button type="button" block className="flex items-center justify-center gap-2" disabled={off || !online} onClick={() => void suggest()}>
                        <Sparkles size={16} aria-hidden="true"/> {t(busy ? 'presentation.suggesting' : 'presentation.suggest')}
                    </Button>
                )}
                {error && <p role="alert" className="text-sm text-danger-fg">{error}</p>}
                {suggested > 1 && (
                    <Button type="button" block disabled={off} onClick={() => save(s => s && {...s, suggested: false})}>
                        {t('presentation.acceptAll').replace('{n}', String(suggested))}
                    </Button>
                )}
                <ul className="flex flex-col">
                    {sections.map((section, i) => {
                        const slide = bySection[i]
                        return (
                            <li key={i} className="border-b border-line/70 py-3">
                                <button type="button" disabled={off} onClick={() => setEditing(i)}
                                        className="flex w-full items-center gap-3 text-left active:opacity-70">
                                    <span aria-hidden="true" className="block aspect-video w-28 flex-shrink-0 overflow-hidden rounded-lg border border-line bg-surface">
                                        <SlideView view={viewAt(section, i, slide, stepCount(slide) - 1, `${t('wrapped.title')} ${year}`)} photoWidth={480}/>
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className="line-clamp-2 text-base font-bold text-ink">{name(section)}</span>
                                        <span className="block text-sm text-muted">
                                            {slide?.suggested && <span className="font-bold text-accent-fg">{t('presentation.suggested')} · </span>}
                                            {t(slide ? `presentation.kind.${slide.kind}` : 'presentation.kind.title')}
                                        </span>
                                    </span>
                                    <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="flex-shrink-0 text-muted"/>
                                </button>
                                {slide?.suggested && (
                                    <div className="mt-2 flex gap-2">
                                        <Button type="button" size="sm" className="flex-1 justify-center" disabled={off}
                                                onClick={() => save((s, j) => j === i ? undefined : s)}>{t('presentation.discard')}</Button>
                                        <Button type="button" size="sm" variant="primary" className="flex-1" disabled={off}
                                                onClick={() => save((s, j) => j === i && s ? {...s, suggested: false} : s)}>{t('presentation.accept')}</Button>
                                    </div>
                                )}
                            </li>
                        )
                    })}
                    {left.map((slide, i) => (
                        <li key={`left-${i}`} className="flex items-center gap-3 border-b border-line/70 py-3">
                            <span className="min-w-0 flex-1 text-sm text-muted">
                                <span className="block truncate text-base font-bold text-ink">{slide.title}</span>
                                {t('presentation.orphan').replace('{name}', slide.heading)}
                            </span>
                            <Button type="button" size="sm" disabled={off} onClick={() => save(s => s, left.filter(s => s !== slide))}>{t('action.delete')}</Button>
                        </li>
                    ))}
                </ul>
            </div>
            <div className="px-4 py-2">
                <Button type="button" variant="primary" block disabled={off} onClick={onPresent}>{t('presentation.open')}</Button>
            </div>
            {editing !== null && (
                <SlideSheet slide={bySection[editing]} section={name(sections[editing])} photos={photos} onClose={() => setEditing(null)}
                            onSave={slide => {
                                save((s, i) => i === editing ? slide : s)
                                setEditing(null)
                            }}/>
            )}
        </div>
    )
}
