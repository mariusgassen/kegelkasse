import type {ExpenseCategory, ReceiptSuggestion} from '@/types.ts'
import {parseAmount} from '@/utils/parse.ts'

export const EXPENSE_CATEGORIES: ExpenseCategory[] = ['lane', 'trip', 'catering', 'material', 'other']

/** Same limit as the server. */
export const MAX_RECEIPT_BYTES = 15 * 1024 * 1024

/** The fields of an expense form a receipt can speak to, as they stand in the inputs. */
export interface ReceiptFormValues {
    amount: string
    date: string
    description: string
    category: ExpenseCategory | null
}

export type ReceiptFormField = keyof ReceiptFormValues

const FIELDS: ReceiptFormField[] = ['amount', 'date', 'description', 'category']

function asFormValues(s: ReceiptSuggestion): Partial<ReceiptFormValues> {
    const out: Partial<ReceiptFormValues> = {}
    if (s.amount != null) out.amount = s.amount.toFixed(2).replace('.', ',')
    if (s.date) out.date = s.date
    if (s.description) out.description = s.description
    if (s.category) out.category = s.category
    return out
}

function same(field: ReceiptFormField, a: ReceiptFormValues[ReceiptFormField], b: ReceiptFormValues[ReceiptFormField]) {
    if (field === 'amount') return parseAmount(String(a)) === parseAmount(String(b))
    return typeof a === 'string' && typeof b === 'string' ? a.trim() === b.trim() : a === b
}

/**
 * Sort what the AI read into fields it may fill and fields it may only offer. It fills a field that
 * is empty or still holds what nobody typed (`untouched`: a default, or an earlier suggestion).
 * Whatever a person entered stays; a different reading is offered instead.
 */
export function mergeSuggestion(
    values: ReceiptFormValues, untouched: Partial<ReceiptFormValues>, suggestion: ReceiptSuggestion,
): { fill: Partial<ReceiptFormValues>; offer: Partial<ReceiptFormValues>; matches: boolean } {
    const read = asFormValues(suggestion)
    const fill: Record<string, unknown> = {}
    const offer: Record<string, unknown> = {}
    let matches = false
    for (const field of FIELDS) {
        const value = read[field]
        if (value === undefined) continue
        const now = values[field]
        if (!now || (field in untouched && now === untouched[field])) fill[field] = value
        else if (same(field, now, value)) matches = true
        else offer[field] = value
    }
    return {fill, offer, matches}
}
