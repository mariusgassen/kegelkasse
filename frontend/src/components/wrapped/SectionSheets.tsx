import {useState} from 'react'
import {ChevronRight} from 'lucide-react'
import {useT} from '@/i18n'
import {TITLE_MAX} from '@/lib/presentation.ts'
import type {WrappedSlide} from '@/types.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'

/** Chooses the section a slide goes to. */
export function SectionPicker({title, loose, sections, onPick, onClose}: {
    title: string
    /** The slide belongs to no section yet. */
    loose: boolean
    /** `own` is where the slide is now. */
    sections: {name: string; kind?: WrappedSlide['kind']; own: boolean}[]
    onPick: (index: number) => void
    onClose: () => void
}) {
    const t = useT()
    return (
        <Sheet open onClose={onClose} title={title}>
            <p className="text-sm text-muted">{t(loose ? 'presentation.assignHint' : 'presentation.moveHint')}</p>
            <ul className="flex flex-col">
                {sections.map((s, i) => !s.own && (
                    <li key={i}>
                        <button type="button" onClick={() => onPick(i)}
                                className="flex min-h-14 w-full items-center gap-3 border-b border-line/70 py-2 text-left active:opacity-70">
                            <span className="min-w-0 flex-1">
                                <span className="line-clamp-2 text-base font-bold text-ink">{i + 1}. {s.name}</span>
                                <span className="block text-sm text-muted">{t(`presentation.kind.${s.kind ?? 'title'}`)}</span>
                            </span>
                            <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="flex-shrink-0 text-muted"/>
                        </button>
                    </li>
                ))}
            </ul>
        </Sheet>
    )
}

/** Creates a slide: a new heading in the manuscript. */
export function NewSlideSheet({sections, at, canBeFirst, onCreate, onClose}: {
    sections: string[]
    at: number
    /** Text before the first heading would end up under the new one. */
    canBeFirst: boolean
    onCreate: (heading: string, at: number) => void
    onClose: () => void
}) {
    const t = useT()
    const [heading, setHeading] = useState('')
    const [place, setPlace] = useState(at)
    // Without markup, it would not be found again
    const clean = heading.replace(/[*`]/g, '').replace(/^[#\s]+/, '').trim()
    return (
        <Sheet open onClose={onClose} title={t('presentation.add')} onSubmit={() => { if (clean) onCreate(clean, place) }}>
            <div className="flex flex-col gap-3">
                <p className="text-sm text-muted">{t('presentation.addHint')}</p>
                <Field label={t('presentation.heading')} htmlFor="new-slide-heading">
                    <input id="new-slide-heading" className="kce-input" maxLength={TITLE_MAX} value={heading} onChange={e => setHeading(e.target.value)}/>
                </Field>
                {sections.length > 0 && (
                    <Field label={t('presentation.after')} htmlFor="new-slide-after">
                        <select id="new-slide-after" className="kce-input" value={place} onChange={e => setPlace(Number(e.target.value))}>
                            {canBeFirst && <option value={0}>{t('presentation.first')}</option>}
                            {sections.map((name, i) => <option key={i} value={i + 1}>{i + 1}. {name}</option>)}
                        </select>
                    </Field>
                )}
                <Button type="submit" variant="primary" block disabled={!clean}>{t('presentation.create')}</Button>
            </div>
        </Sheet>
    )
}
