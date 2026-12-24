/**
 * GiroCode (EPC069-12 "SEPA credit transfer" QR code) for paying into the club's bank account.
 *
 * Pure functions only; `GiroCodeButton` draws the QR code from `epcPayload`.
 */
import type {ClubSettings} from '@/types'

/** IBAN length per EEA country; mirrors `backend/app/core/iban.py` (outside the EEA the code needs a BIC). */
const EEA_IBAN_LENGTHS: Record<string, number> = {
    AT: 20, BE: 16, BG: 22, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18,
    FR: 27, GR: 27, HR: 21, HU: 28, IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20,
    LV: 21, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, SE: 24, SI: 19, SK: 24,
}

/** Longest account holder the EPC code can carry. */
export const MAX_ACCOUNT_HOLDER = 70
/** The standard allows 140 characters; staying shorter keeps the code within its 331 bytes. */
const MAX_REFERENCE = 70

export interface BankAccount {
    iban: string
    holder: string
}

export function normalizeIban(value: string): string {
    return value.replace(/\s/g, '').toUpperCase()
}

/** Checks country, length and check digits (ISO 13616, mod 97). Spaces and case don't matter. */
export function isValidIban(value: string): boolean {
    const iban = normalizeIban(value)
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban) || iban.length !== EEA_IBAN_LENGTHS[iban.slice(0, 2)]) return false
    const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, c => String(parseInt(c, 36)))
    let rest = 0
    for (const d of digits) rest = (rest * 10 + Number(d)) % 97
    return rest === 1
}

/** `DE89 3704 0044 0532 0130 00` */
export function formatIban(value: string): string {
    return normalizeIban(value).replace(/(.{4})(?=.)/g, '$1 ')
}

/** The club's bank account, or null while none is set up. */
export function clubBankAccount(
    settings?: Pick<ClubSettings, 'bank_iban' | 'bank_account_holder'> | null,
): BankAccount | null {
    const {bank_iban: iban, bank_account_holder: holder} = settings ?? {}
    return iban && holder ? {iban, holder} : null
}

/** Banks may drop or replace anything beyond plain letters, so umlauts are spelled out. */
function toSepaText(text: string): string {
    return text
        .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
        .replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss')
        .normalize('NFKD')
        .replace(/[^A-Za-z0-9 .'-]/g, '')
        .replace(/ +/g, ' ')
        .trim()
}

/**
 * The payment reference of every member transfer: `Kegelkasse M12 Hansi`.
 *
 * `M<regular_member_id>` comes first and identifies the member even after a rename or when a bank
 * cuts the text; the name is there for people reading the statement. The bank import (R7) relies
 * on this format, so changing it breaks matching transfers made with an older code.
 */
export function paymentReference(memberId: number, memberName: string): string {
    return `Kegelkasse M${memberId} ${toSepaText(memberName)}`.slice(0, MAX_REFERENCE).trim()
}

/** The text inside the QR code: one field per line, in the order the EPC standard fixes. */
export function epcPayload({iban, holder}: BankAccount, amount: number, reference: string): string {
    return [
        'BCD', // service tag
        '002', // version: BIC optional
        '1', // UTF-8
        'SCT', // SEPA credit transfer
        '', // BIC
        holder,
        normalizeIban(iban),
        `EUR${amount.toFixed(2)}`,
        '', // purpose code
        '', // structured reference
        reference,
    ].join('\n')
}
