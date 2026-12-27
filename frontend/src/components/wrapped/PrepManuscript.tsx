import {useState} from 'react'
import {ChevronRight} from 'lucide-react'
import type {WrappedDrafts} from '@/hooks/useWrappedDrafts.ts'
import {useT} from '@/i18n'
import type {TranslationKey} from '@/i18n/de'
import {acceptedSlide, countOutdated, matchSlides, sectionTexts, splitSections} from '@/lib/presentation.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Markdown} from '@/components/ui/Markdown.tsx'
import {ModeToggle} from '@/components/ui/ModeToggle.tsx'
import {PrepPublish} from '@/components/wrapped/PrepPublish.tsx'

const TEXT_MAX = 20000

/** The text for presenting: written here, read from here on the evening. */
export function PrepManuscript({year, drafts, ai, onPresent, onSlides}: {
    year: number
    drafts: WrappedDrafts
    ai: boolean
    onPresent: () => void
    /** Goes to the slides, and right into one of them if given. */
    onSlides: (index?: number) => void
}) {
    const t = useT()
    const {text, slides} = drafts.current
    const {bySection} = matchSlides(splitSections(text), slides)
    const outdated = countOutdated(text, slides)
    const plain = bySection.filter(s => !acceptedSlide(s)).length
    const summary: [TranslationKey, number][] = [['presentation.count', bySection.length],
        ...(plain ? [['presentation.countPlain', plain] as [TranslationKey, number]] : []),
        ...(outdated ? [['presentation.countOutdated', outdated] as [TranslationKey, number]] : [])]
    const [mode, setMode] = useState(text ? 'read' : 'write')
    // Shown here: the view covers the island that renders toasts
    const [note, setNote] = useState<{text: string; failed?: boolean} | null>(null)

    async function copy() {
        try {
            await navigator.clipboard.writeText(text)
            setNote({text: t('ai.copied')})
        } catch (e) {
            setNote({text: e instanceof Error && e.message ? e.message : t('error.generic'), failed: true})
        }
    }

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 pb-2 pt-3">
            <ModeToggle value={mode} onChange={v => { setMode(v); setNote(null) }} options={[
                {value: 'write', label: t('wrapped.prep.write')},
                {value: 'read', label: t('wrapped.prep.read')},
            ]}/>
            {mode === 'write' ? (
                <textarea className="kce-input min-h-0 w-full flex-1 resize-none leading-relaxed" maxLength={TEXT_MAX} value={text}
                          readOnly={drafts.merging} aria-label={t('wrapped.prep.manuscript')} placeholder={t(ai ? 'wrapped.prep.empty' : 'wrapped.prep.emptyNoAi')}
                          onChange={e => drafts.write(e.target.value)}/>
            ) : (
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain text-lg text-ink">
                    {text ? sectionTexts(text).map((part, i) => (
                        <section key={i} className="mb-6">
                            <button type="button" onClick={() => onSlides(i)}
                                    className="flex min-h-11 w-full items-center gap-1 border-t border-line text-left text-sm text-muted active:opacity-60">
                                <span className="flex-1">
                                    <span className="font-bold text-accent-fg">{t('presentation.slide').replace('{n}', String(i + 1))}</span>
                                    {' · '}{bySection[i]?.suggested && `${t('presentation.suggested')} · `}{t(`presentation.kind.${bySection[i]?.kind ?? 'title'}`)}
                                </span>
                                <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="flex-shrink-0"/>
                            </button>
                            <Markdown text={part}/>
                        </section>
                    ))
                        : <p className="text-sm text-muted">{t(ai ? 'wrapped.prep.empty' : 'wrapped.prep.emptyNoAi')}</p>}
                </div>
            )}
            <div role="status" className={`text-sm ${note?.failed ? 'text-danger-fg' : 'text-positive-fg'}`}>
                {drafts.merging ? t('wrapped.prep.taking') : note?.text}
            </div>
            {mode === 'write' && <p className="text-sm text-muted">{t('presentation.headingHint')}</p>}
            {bySection.length > 0 && (
                <button type="button" onClick={() => onSlides()} className="flex min-h-11 items-center gap-1 text-left text-sm font-bold text-accent-fg active:opacity-60">
                    <span className="flex-1">{summary.map(([key, n]) => t(key).replace('{n}', String(n))).join(', ')}</span>
                    <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="flex-shrink-0"/>
                </button>
            )}
            {text && (
                <div className="flex gap-2">
                    <Button type="button" className="flex-1 justify-center" onClick={() => void copy()}>{t('ai.copy')}</Button>
                    <Button type="button" className="flex-1 justify-center" disabled={drafts.merging || !text.trim()} onClick={onPresent}>{t('presentation.open')}</Button>
                </div>
            )}
            {(text || drafts.current.post) && <PrepPublish year={year} drafts={drafts}/>}
        </div>
    )
}
