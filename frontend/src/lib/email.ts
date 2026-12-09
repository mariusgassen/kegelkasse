/** Accounts without an own address get a generated one on this domain (backend: core/email.py). */
export const PLACEHOLDER_EMAIL_DOMAIN = '@kegelkasse.internal'

export const isPlaceholderEmail = (e?: string | null): boolean => !!e && e.toLowerCase().endsWith(PLACEHOLDER_EMAIL_DOMAIN)

/** The address when it is a real one, else ''. */
export const realEmail = (e?: string | null): string => (e && !isPlaceholderEmail(e) ? e : '')
