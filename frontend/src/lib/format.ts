const EURO = new Intl.NumberFormat('de-DE', {style: 'currency', currency: 'EUR'})

/** The minus sign amounts are written with. */
export const MINUS = '\u2212'

/** An amount as the app writes it everywhere: `-7,50 €` with a real minus sign, not a hyphen. */
export function euro(v: number | null | undefined): string {
    return EURO.format(v ?? 0).replace('-', MINUS)
}
