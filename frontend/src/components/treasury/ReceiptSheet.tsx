import {useEffect, useMemo, useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {ChevronRight, FileText, Paperclip} from 'lucide-react'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton.tsx'
import {ZoomableImage} from '@/components/ui/ZoomableImage.tsx'
import {deliverFile} from '@/lib/deliverFile.ts'
import type {ExpenseReceiptVersion} from '@/types.ts'

export interface ReceiptTarget {
    expenseId: number
    /** What was bought, as the sheet's title. */
    title: string
    /** Open this one rather than the current receipt, e.g. the one an audit froze. */
    receiptId?: number
}

function fDate(iso: string | null) {
    return iso ? new Date(iso).toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: 'numeric'}) : ''
}

function ReceiptFile({receipt}: { receipt: ExpenseReceiptVersion }) {
    const t = useT()
    // Private: dropped from memory as soon as nobody looks at it
    const {data: blob, isError} = useQuery({
        queryKey: ['receipt-file', receipt.id], queryFn: () => api.getReceiptFile(receipt.id), gcTime: 0, staleTime: Infinity,
    })
    const url = useMemo(() => blob && receipt.content_type !== 'application/pdf' ? URL.createObjectURL(blob) : null, [blob, receipt.content_type])
    useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

    if (isError) return <p className="text-sm text-danger-fg" role="alert">{t('error.network')}</p>
    if (!blob) return <SkeletonRows rows={3}/>
    if (url) {
        return <ZoomableImage src={url} alt={t('receipt.title')} buttonClassName="mx-auto"
                              className="max-h-[60vh] rounded-lg border border-line object-contain"/>
    }
    return (
        <Button type="button" variant="primary" block className="flex items-center justify-center gap-2"
                onClick={() => deliverFile(blob, receipt.file_name ?? `beleg-${receipt.id}.pdf`)}>
            <FileText size={18} strokeWidth={2} aria-hidden="true"/> {t('receipt.openPdf')}
        </Button>
    )
}

/** The receipt of an expense, and every one it had before. For treasurer, admin and auditors. */
export function ReceiptSheet({target, onClose}: { target: ReceiptTarget | null; onClose: () => void }) {
    const t = useT()
    const [picked, setPicked] = useState<number | null>(null)
    useEffect(() => setPicked(target?.receiptId ?? null), [target])
    const {data: receipts, isError} = useQuery({
        queryKey: ['expense-receipts', target?.expenseId],
        queryFn: () => api.listReceipts(target!.expenseId),
        enabled: target != null,
    })
    const shown = receipts?.find(r => r.id === picked) ?? receipts?.find(r => !r.superseded_at)

    const line = (r: ExpenseReceiptVersion) => [
        t('receipt.uploaded').replace('{date}', fDate(r.uploaded_at)).replace('{name}', r.uploaded_by_name ?? '–'),
        r.superseded_at && t('receipt.superseded').replace('{date}', fDate(r.superseded_at)).replace('{name}', r.superseded_by_name ?? '–'),
    ].filter(Boolean).join('. ')

    return (
        <Sheet open={target != null} onClose={onClose} title={target ? `${t('receipt.title')}: ${target.title}` : t('receipt.title')}>
            {isError ? <p className="text-sm text-danger-fg" role="alert">{t('error.network')}</p>
                : !receipts ? <SkeletonRows rows={3}/> : (
                    <div className="space-y-3" data-testid="receipt-sheet">
                        {shown ? (
                            <>
                                <ReceiptFile key={shown.id} receipt={shown}/>
                                <p className="text-xs text-muted">{line(shown)}</p>
                            </>
                        ) : <p className="text-sm text-muted">{t('receipt.none')}</p>}
                        {receipts.length > (shown ? 1 : 0) && (
                            <div data-testid="receipt-versions">
                                <p className="field-label">{t('receipt.versions')}</p>
                                {receipts.filter(r => r !== shown).map(r => (
                                    <button key={r.id} type="button" onClick={() => setPicked(r.id)}
                                            className="flex !min-h-11 w-full items-center gap-2 border-b border-line py-1.5 text-left last:border-b-0">
                                        <span className="min-w-0 flex-1 text-xs text-muted">
                                            {!r.superseded_at && <span className="block font-bold text-ink">{t('receipt.current')}</span>}
                                            {line(r)}
                                        </span>
                                        <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="flex-shrink-0 text-muted"/>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}
        </Sheet>
    )
}

/** Paperclip beside a row, for those who may open the receipt but not edit the booking. */
export function ReceiptButton({title, onClick}: { title: string; onClick: () => void }) {
    const t = useT()
    return (
        <button type="button" onClick={onClick} aria-label={`${t('receipt.view')}: ${title}`}
                className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-muted active:opacity-60">
            <Paperclip size={18} strokeWidth={2} aria-hidden="true"/>
        </button>
    )
}
