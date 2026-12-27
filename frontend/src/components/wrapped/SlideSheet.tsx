import {useState} from 'react'
import {Plus, X} from 'lucide-react'
import {useI18n, useT} from '@/i18n'
import {formatShortDate} from '@/lib/datetime.ts'
import {thumbUrl} from '@/lib/mediaUrl.ts'
import {TITLE_MAX} from '@/lib/presentation.ts'
import type {WrappedPhoto, WrappedSlide} from '@/types.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {MediaUploadButton} from '@/components/ui/MediaUploadButton.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'

const VALUE_MAX = 60
const CAPTION_MAX = 240
const ROWS_MAX = 8
const KINDS = ['number', 'ranking', 'question', 'photo'] as const
const EMPTY: WrappedSlide = {
    heading: '', position: 0, kind: 'number', title: '', value: '', caption: '', rows: [{name: '', value: ''}], media_url: null, basis: '', suggested: false, replaces: null,
}

/** Edits the slide of a section. Without one, the section shows its heading. */
export function SlideSheet({slide, section, fallback, photos, onSave, onClose}: {
    slide: WrappedSlide | undefined
    section: string
    /** Shown on the slide when it has no title of its own. */
    fallback: string
    photos: WrappedPhoto[]
    /** With undefined the slide goes. */
    onSave: (slide: WrappedSlide | undefined) => void
    onClose: () => void
}) {
    const t = useT()
    const locale = useI18n(s => s.locale)
    const [form, setForm] = useState<WrappedSlide>(() => ({...EMPTY, ...slide, rows: slide?.kind === 'ranking' ? slide.rows : EMPTY.rows}))
    /** Questions after the first one. */
    const [more, setMore] = useState(() => slide?.kind === 'question' ? slide.rows : [])
    const patch = (p: Partial<WrappedSlide>) => setForm(f => ({...f, ...p}))
    const {kind} = form
    const trimmed = (list: typeof more) => list.map(r => ({name: r.name.trim(), value: r.value.trim()}))
    const rows = trimmed(form.rows).filter(r => r.name)
    const questions = trimmed(more).filter(q => q.name || q.value)
    const ready = kind === 'photo' ? !!form.media_url : (kind === 'ranking' ? rows.length > 0 : !!form.value.trim())
        && (kind !== 'question' || !!form.title.trim() && questions.every(q => q.name && q.value))

    function submit() {
        if (!ready) return
        // Only what belongs to the kind: a picked photo must not stay behind a number
        onSave({
            ...form, title: form.title.trim(), caption: form.caption.trim(), suggested: false,
            value: kind === 'number' || kind === 'question' ? form.value.trim() : '',
            rows: kind === 'ranking' ? rows : kind === 'question' ? questions : [],
            media_url: kind === 'photo' ? form.media_url : null,
        })
    }

    return (
        <Sheet open onClose={onClose} title={section} onSubmit={submit}>
            <div className="flex flex-col gap-3">
                <Field label={t('presentation.kind')} htmlFor="slide-kind" hint={t(`presentation.kindHint.${kind}`)}>
                    <select id="slide-kind" className="kce-input" value={kind} onChange={e => patch({kind: e.target.value as WrappedSlide['kind']})}>
                        {KINDS.map(k => <option key={k} value={k}>{t(`presentation.kind.${k}`)}</option>)}
                    </select>
                </Field>
                <Field label={t(kind === 'question' ? 'presentation.question' : 'presentation.heading')} htmlFor="slide-title">
                    <input id="slide-title" className="kce-input" maxLength={TITLE_MAX} placeholder={kind === 'question' ? undefined : fallback} value={form.title} onChange={e => patch({title: e.target.value})}/>
                </Field>
                {(kind === 'number' || kind === 'question') && (
                    <Field label={t(kind === 'question' ? 'presentation.answerField' : 'presentation.kind.number')} htmlFor="slide-value">
                        <input id="slide-value" className="kce-input" maxLength={VALUE_MAX} value={form.value} onChange={e => patch({value: e.target.value})}/>
                    </Field>
                )}
                {kind === 'question' && more.map((q, i) => {
                    const change = (p: Partial<typeof q>) => setMore(list => list.map((x, j) => j === i ? {...x, ...p} : x))
                    const label = `${t('presentation.question')} ${i + 2}`
                    return (
                        <div key={i} className="flex flex-col gap-3 border-t border-line pt-3">
                            <Field label={label} htmlFor={`slide-question-${i}`}>
                                <div className="flex items-center gap-2">
                                    <input id={`slide-question-${i}`} className="kce-input min-w-0 flex-1" maxLength={TITLE_MAX} value={q.name}
                                           onChange={e => change({name: e.target.value})}/>
                                    <button type="button" aria-label={`${t('action.delete')}: ${label}`}
                                            className="flex h-11 w-8 flex-shrink-0 items-center justify-center text-muted"
                                            onClick={() => setMore(list => list.filter((_, j) => j !== i))}>
                                        <X size={16} strokeWidth={2} aria-hidden="true"/>
                                    </button>
                                </div>
                            </Field>
                            <Field label={`${t('presentation.answerField')} ${i + 2}`} htmlFor={`slide-answer-${i}`}>
                                <input id={`slide-answer-${i}`} className="kce-input" maxLength={VALUE_MAX} value={q.value} onChange={e => change({value: e.target.value})}/>
                            </Field>
                        </div>
                    )
                })}
                {kind === 'question' && more.length < ROWS_MAX && (
                    <Button type="button" size="sm" className="flex items-center gap-1 self-start" onClick={() => setMore([...more, {name: '', value: ''}])}>
                        <Plus size={16} strokeWidth={2} aria-hidden="true"/> {t('presentation.addQuestion')}
                    </Button>
                )}
                {kind === 'ranking' && (
                    <div className="flex flex-col gap-2">
                        {form.rows.map((row, i) => {
                            const change = (p: Partial<typeof row>) => patch({rows: form.rows.map((r, j) => j === i ? {...r, ...p} : r)})
                            const place = t('presentation.place').replace('{n}', String(i + 1))
                            return (
                                <div key={i} className="flex items-center gap-2">
                                    <span className="w-5 flex-shrink-0 text-right text-sm font-bold text-muted">{i + 1}</span>
                                    <input className="kce-input min-w-0 flex-[2]" maxLength={TITLE_MAX} value={row.name}
                                           aria-label={`${place}: ${t('presentation.rowName')}`} placeholder={t('presentation.rowName')}
                                           onChange={e => change({name: e.target.value})}/>
                                    <input className="kce-input min-w-0 flex-1" maxLength={VALUE_MAX} value={row.value}
                                           aria-label={`${place}: ${t('presentation.rowValue')}`} placeholder={t('presentation.rowValue')}
                                           onChange={e => change({value: e.target.value})}/>
                                    <button type="button" aria-label={`${t('action.delete')}: ${place}`} disabled={form.rows.length === 1}
                                            className="flex h-11 w-8 flex-shrink-0 items-center justify-center text-muted disabled:opacity-40"
                                            onClick={() => patch({rows: form.rows.filter((_, j) => j !== i)})}>
                                        <X size={16} strokeWidth={2} aria-hidden="true"/>
                                    </button>
                                </div>
                            )
                        })}
                        {form.rows.length < ROWS_MAX && (
                            <Button type="button" size="sm" className="flex items-center gap-1 self-start"
                                    onClick={() => patch({rows: [...form.rows, {name: '', value: ''}]})}>
                                <Plus size={16} strokeWidth={2} aria-hidden="true"/> {t('presentation.addRow')}
                            </Button>
                        )}
                    </div>
                )}
                {kind === 'photo' && (
                    <div className="flex flex-col gap-3">
                        <div className="flex items-center gap-3 text-sm text-muted">
                            <MediaUploadButton value={form.media_url} onUploaded={url => patch({media_url: url})} onRemove={() => patch({media_url: null})}/>
                            {t(photos.length ? 'presentation.pickPhoto' : 'presentation.noPhotos')}
                        </div>
                        <div className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto">
                            {photos.map(p => (
                                <button key={p.url} type="button" aria-pressed={form.media_url === p.url}
                                        aria-label={[formatShortDate(p.date, locale), p.caption].filter(Boolean).join(' ')}
                                        onClick={() => patch({media_url: p.url, title: form.title || p.caption.slice(0, TITLE_MAX)})}
                                        className={`aspect-square overflow-hidden rounded-lg border-2 ${form.media_url === p.url ? 'border-accent' : 'border-transparent'}`}>
                                    <img src={thumbUrl(p.url, 240)} alt="" loading="lazy" className="h-full w-full object-cover"/>
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                <Field label={t('presentation.caption')} htmlFor="slide-caption">
                    <input id="slide-caption" className="kce-input" maxLength={CAPTION_MAX} value={form.caption} onChange={e => patch({caption: e.target.value})}/>
                </Field>
                <Button type="submit" variant="primary" block disabled={!ready}>{t('action.save')}</Button>
                {slide && <Button type="button" block onClick={() => onSave(undefined)}>{t('presentation.remove')}</Button>}
            </div>
        </Sheet>
    )
}
