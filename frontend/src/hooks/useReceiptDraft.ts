import {useRef, useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {useT} from '@/i18n'
import {useAiEnabled} from '@/hooks/useAiEnabled.ts'
import {useOnline} from '@/hooks/useOnline.ts'
import {showToast} from '@/components/ui/Toast.tsx'
import {
    MAX_RECEIPT_BYTES, mergeSuggestion, type ReceiptFormField, type ReceiptFormValues,
} from '@/lib/receiptSuggestion.ts'
import type {ExpenseReceipt} from '@/types.ts'

/** Everything that shows a receipt or whether there is one. */
const AFFECTED = ['club-expenses', 'all-payments', 'member-payments', 'trip-expenses', 'expense-receipts', 'treasury-audits', 'treasury-audit']

export type ReceiptReading =
    | { state: 'idle' | 'reading' | 'failed' }
    | { state: 'done'; filled: ReceiptFormField[]; matches: boolean }

const IDLE: ReceiptReading = {state: 'idle'}

/**
 * The receipt of an expense form. Nothing is stored before the expense itself is saved: picking a
 * file only lets the AI suggest values, `save` then uploads (or removes) the receipt.
 */
export function useReceiptDraft({values, onFill, suggestCategory = true}: {
    values: ReceiptFormValues
    /** Write these values into the form. */
    onFill: (patch: Partial<ReceiptFormValues>) => void
    /** Off where the category is already clear, e.g. for a Kegelfahrt. */
    suggestCategory?: boolean
}) {
    const t = useT()
    const qc = useQueryClient()
    const online = useOnline()
    const ai = useAiEnabled('receipts') && online
    const [current, setCurrent] = useState<ExpenseReceipt | null>(null)
    const [file, setFile] = useState<File | null>(null)
    const [removed, setRemoved] = useState(false)
    const [reading, setReading] = useState<ReceiptReading>(IDLE)
    const [offers, setOffers] = useState<Partial<ReceiptFormValues>>({})
    // The answer comes seconds later: compare it with what the form holds then, not when it was asked
    const latest = useRef({values, onFill})
    latest.current = {values, onFill}
    const untouched = useRef<Partial<ReceiptFormValues>>({})
    const run = useRef(0)

    /** Start over for a form that was just opened, with the values nobody typed (e.g. today's date). */
    function reset(receipt: ExpenseReceipt | null = null, defaults: Partial<ReceiptFormValues> = {}) {
        run.current++
        untouched.current = defaults
        setCurrent(receipt)
        setFile(null)
        setRemoved(false)
        setReading(IDLE)
        setOffers({})
    }

    async function pick(picked: File) {
        if (picked.size > MAX_RECEIPT_BYTES) {
            showToast(t('receipt.tooLarge'), 'error')
            return
        }
        const id = ++run.current
        setFile(picked)
        setRemoved(false)
        setOffers({})
        setReading(IDLE)
        if (!ai) return
        setReading({state: 'reading'})
        try {
            const read = await api.analyzeReceipt(picked)
            if (id !== run.current) return
            const {fill, offer, matches} = mergeSuggestion(
                latest.current.values, untouched.current, suggestCategory ? read : {...read, category: null})
            untouched.current = {...untouched.current, ...fill}
            latest.current.onFill(fill)
            setOffers(offer)
            setReading({state: 'done', filled: Object.keys(fill) as ReceiptFormField[], matches})
        } catch {
            // The receipt stays attached and the form works by hand, so a line in the form is enough
            if (id === run.current) setReading({state: 'failed'})
        }
    }

    function discard() {
        run.current++
        if (file) setFile(null)
        else setRemoved(true)
        setReading(IDLE)
        setOffers({})
    }

    function accept(field: ReceiptFormField) {
        onFill({[field]: offers[field]})
        setOffers(({[field]: _, ...rest}) => rest)
    }

    /** Call once the expense is saved. A failure keeps the expense and says so. */
    async function save(expenseId: number | null | undefined) {
        run.current++
        const change = file ? 'upload' : removed && current ? 'remove' : null
        if (!change) return
        try {
            if (expenseId == null) throw new Error('no expense')
            if (file) await api.uploadReceipt(expenseId, file)
            else await api.removeReceipt(expenseId)
        } catch {
            showToast(t('receipt.saveFailed'), 'error')
        }
        for (const key of AFFECTED) void qc.invalidateQueries({queryKey: [key]})
    }

    return {
        ai, current, file, removed, reading, offers,
        reset, pick, discard, keep: () => setRemoved(false), accept, save,
    }
}

export type ReceiptDraft = ReturnType<typeof useReceiptDraft>
