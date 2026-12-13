/** Parse a decimal string that may use either "." or "," as decimal separator. */
export function parseAmount(s: string): number {
    return parseFloat(s.replace(',', '.')) || 0
}

/** A money amount as it is being typed on a number pad: decimal comma and €, a dash while nothing is typed. */
export function showAmountEntry(typed: string): string {
    return typed ? `${typed.replace('.', ',')} €` : '–'
}
