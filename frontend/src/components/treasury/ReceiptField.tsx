import {useEffect, useRef, useState} from 'react'
import {FileText, Loader2, Paperclip} from 'lucide-react'
import {useT} from '@/i18n'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {ZoomableImage} from '@/components/ui/ZoomableImage.tsx'
import type {ReceiptDraft} from '@/hooks/useReceiptDraft.ts'
import {EXPENSE_CATEGORIES, type ReceiptFormField, type ReceiptFormValues} from '@/lib/receiptSuggestion.ts'
import {euro} from '@/lib/format.ts'
import {parseAmount} from '@/utils/parse.ts'
import type {ExpenseCategory} from '@/types.ts'

/** What the expense was for. Tapping the chosen one again clears it. */
export function CategoryField({value, onChange}: {
    value: ExpenseCategory | null; onChange: (v: ExpenseCategory | null) => void
}) {
    const t = useT()
    return (
        <Field label={t('treasury.category')}>
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('treasury.category')} data-testid="expense-category">
                {EXPENSE_CATEGORIES.map(c => (
                    <button key={c} type="button" className={`chip ${value === c ? 'active' : ''}`} aria-pressed={value === c}
                            onClick={() => onChange(value === c ? null : c)}>
                        {t(`treasury.category.${c}`)}
                    </button>
                ))}
            </div>
        </Field>
    )
}

/** The photo as picked. Only Safari can show HEIC, so elsewhere the file name has to do. */
function Preview({file}: { file: File }) {
    const [url, setUrl] = useState<string | null>(null)
    const isPhoto = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    useEffect(() => {
        if (!isPhoto) return
        const next = URL.createObjectURL(file)
        setUrl(next)
        return () => URL.revokeObjectURL(next)
    }, [file, isPhoto])
    return isPhoto && url
        ? <ZoomableImage src={url} className="h-14 w-14 rounded border border-line object-cover" buttonClassName="flex-shrink-0"/>
        : <FileText size={24} strokeWidth={2} aria-hidden="true" className="flex-shrink-0 text-muted"/>
}

/** Attach a receipt to an expense form, and see what the AI made of it. */
export function ReceiptField({draft, onView}: {
    draft: ReceiptDraft
    /** Open the receipt already on file. */
    onView?: () => void
}) {
    const t = useT()
    const input = useRef<HTMLInputElement>(null)
    const {file, current, removed, reading, offers} = draft
    const stored = !file && !removed ? current : null

    const show = (field: ReceiptFormField, value: ReceiptFormValues[ReceiptFormField]) => {
        if (field === 'amount') return euro(parseAmount(String(value)))
        if (field === 'date') return String(value).split('-').reverse().join('.')
        if (field === 'category') return t(`treasury.category.${value as ExpenseCategory}`)
        return String(value)
    }
    const status = reading.state === 'reading' ? t('receipt.reading')
        : reading.state === 'failed' ? t('receipt.readFailed')
            : reading.state !== 'done' ? null
                : reading.filled.length > 0
                    ? t('receipt.filled').replace('{fields}', reading.filled.map(f => t(`receipt.field.${f}`)).join(', '))
                    : Object.keys(offers).length > 0 ? null
                        : t(reading.matches ? 'receipt.matches' : 'receipt.nothingRead')

    return (
        <Field label={t('receipt.label')}>
            <input ref={input} type="file" accept="image/*,application/pdf" className="hidden" data-testid="receipt-input"
                   aria-label={t('receipt.label')}
                   onChange={e => {
                       const picked = e.target.files?.[0]
                       e.target.value = '' // so the same file can be picked again
                       if (picked) void draft.pick(picked)
                   }}/>
            {!file && !stored ? (
                <Button type="button" variant="secondary" block className="flex items-center justify-center gap-2"
                        onClick={() => input.current?.click()}>
                    <Paperclip size={18} strokeWidth={2} aria-hidden="true"/>
                    {t(draft.ai ? 'receipt.attachAi' : 'receipt.attach')}
                </Button>
            ) : (
                <div className="flex items-center gap-3">
                    {file ? <Preview file={file}/>
                        : <Paperclip size={20} strokeWidth={2} aria-hidden="true" className="flex-shrink-0 text-muted"/>}
                    <div className="min-w-0 flex-1">
                        <p className="mb-1 truncate text-sm text-ink">{file ? file.name : t('receipt.stored')}</p>
                        <div className="flex flex-wrap gap-2">
                            {stored?.can_view && onView && (
                                <Button type="button" size="xs" onClick={onView}>{t('receipt.view')}</Button>
                            )}
                            <Button type="button" size="xs" onClick={() => input.current?.click()}>{t('receipt.replace')}</Button>
                            <Button type="button" size="xs" onClick={draft.discard}>{t('receipt.remove')}</Button>
                        </div>
                    </div>
                </div>
            )}
            {removed && !file && (
                <p className="mt-1 text-xs text-muted">
                    {t('receipt.willRemove')}{' '}
                    <button type="button" className="font-bold text-accent-fg underline" onClick={draft.keep}>
                        {t('receipt.undoRemove')}
                    </button>
                </p>
            )}
            <div aria-live="polite" data-testid="receipt-status">
                {status && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
                        {reading.state === 'reading' && <Loader2 size={14} strokeWidth={2} className="animate-spin" aria-hidden="true"/>}
                        {status}
                    </p>
                )}
                {Object.keys(offers).length > 0 && (
                    <div className="mt-2 text-xs text-muted">
                        <p>{t('receipt.offer')}</p>
                        {(Object.keys(offers) as ReceiptFormField[]).map(f => (
                            <div key={f} className="mt-1 flex items-center justify-between gap-2">
                                <span className="min-w-0">
                                    {t(`receipt.field.${f}`)}: <span className="font-bold text-ink">{show(f, offers[f] ?? null)}</span>
                                </span>
                                <Button type="button" size="xs" className="flex-shrink-0"
                                        aria-label={`${t('receipt.accept')}: ${t(`receipt.field.${f}`)}`}
                                        onClick={() => draft.accept(f)}>
                                    {t('receipt.accept')}
                                </Button>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </Field>
    )
}
