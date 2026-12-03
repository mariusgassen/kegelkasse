import {useState} from 'react'
import {Deco} from '@/components/ui/Deco.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {ProportionBar} from '@/components/ui/ProportionBar.tsx'
import {useT} from '@/i18n'
import {euro as fe} from '@/lib/format.ts'
import {fill, penaltySegments} from '@/lib/treasuryBars.ts'
import {paidShare} from '@/lib/treasurySummary.ts'
import type {ClubTrip} from '@/types.ts'

// Shared pieces of the treasury page (formatters, row types, small bars) — split out of
// TreasuryPage.tsx so the page file only holds the page itself.

export {fe}

export function fDate(iso: string | null) {
    if (!iso) return ''
    return new Date(iso).toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: '2-digit'})
}

export type Balance = {
    regular_member_id: number; name: string; nickname: string | null;
    penalty_total: number; payments_total: number; writeoff_total?: number; balance: number
}

export type Payment = {
    id: number; regular_member_id: number; member_name: string;
    amount: number; note: string | null; created_at: string | null; updated_at: string | null; date: string | null;
    is_writeoff?: boolean; club_expense?: boolean
}

export type MemberPayment = {
    id: number; amount: number; note: string | null; created_at: string | null; updated_at: string | null; date: string | null
    club_expense?: boolean
}

export type Expense = {
    id: number; amount: number; description: string; created_at: string | null; updated_at: string | null; date: string | null
    trip_id?: number | null
}

// Unified booking entry for the Buchungen tab
export type BookingEntry =
    | { kind: 'payment'; data: Payment }
    | { kind: 'expense'; data: Expense }

// Booking being edited in the edit sheet
export type EditTarget =
    | { kind: 'payment'; id: number; memberId: number; label: string }
    | { kind: 'expense'; id: number }

// Optional Kegelfahrt a club expense paid for — the trip card sums what is linked here.
export function TripPicker({trips, value, onChange}: {
    trips: ClubTrip[]; value: number | null; onChange: (v: number | null) => void
}) {
    const t = useT()
    // Used about once a year, so it stays a small link until someone asks for it
    const [open, setOpen] = useState(false)
    if (trips.length === 0 && value == null) return null
    if (!open && value == null) {
        return (
            <button type="button" className="text-xs text-muted underline self-start" data-testid="booking-trip-link"
                    onClick={() => setOpen(true)}>
                <Deco>🚌 </Deco>{t('treasury.booking.assignTrip')}
            </button>
        )
    }
    return (
        <Field label={t('treasury.booking.trip')} htmlFor="booking-trip">
            <select id="booking-trip" className="kce-input" value={value ?? ''}
                    onChange={e => onChange(e.target.value ? Number(e.target.value) : null)}>
                <option value="">{t('treasury.booking.noTrip')}</option>
                {trips.map(tr => (
                    <option key={tr.id} value={tr.id}>🚌 {tr.destination} · {tr.date.slice(0, 10).split('-').reverse().join('.')}</option>
                ))}
            </select>
        </Field>
    )
}

// Penalty bar for a list row: paid (green) and open (red) parts, on a scale shared by the
// whole list so a longer bar means more penalties. Replaces the per-row 0–100 % PaidShareBar
// where rows are compared against each other.
export function PenaltyBar({b, scale}: { b: Pick<Balance, 'balance' | 'penalty_total'>; scale: number }) {
    const t = useT()
    const [paid, open] = penaltySegments(b)
    return (
        <ProportionBar className="mt-1.5" height={6} total={scale} data-testid="penalty-bar"
                       ariaLabel={fill(t('treasury.bar.penaltyAria'), {paid: fe(paid.value), open: fe(open.value)})}
                       segments={[
                           {key: 'paid', value: paid.value, color: 'var(--positive)'},
                           {key: 'open', value: open.value, color: 'var(--danger)'},
                       ]}/>
    )
}

// Thin progress bar: how much of the accrued penalties is already paid.
// Makes the "Strafen vs. Bezahlt" relation tangible at a glance.
export function PaidShareBar({b}: { b: Pick<Balance, 'payments_total' | 'penalty_total'> }) {
    const share = paidShare(b)
    if (share === null) return null
    return (
        <div className="h-1 rounded-full bg-surface-2 border border-line mt-1.5 overflow-hidden">
            <div className="h-full rounded-full"
                 style={{
                     width: `${Math.round(share * 100)}%`,
                     background: share >= 1 ? 'var(--positive)' : 'var(--accent)',
                 }}/>
        </div>
    )
}
