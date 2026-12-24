import {describe, expect, it} from 'vitest'
import {clubBankAccount, epcPayload, formatIban, isValidIban, normalizeIban, paymentReference} from '../girocode'

const ACCOUNT = {iban: 'DE89370400440532013000', holder: 'Kegelclub Gut Holz e. V.'}

describe('IBAN', () => {
    it('normalises and formats', () => {
        expect(normalizeIban(' de89 3704\u00a00044 0532 0130 00 ')).toBe('DE89370400440532013000')
        expect(formatIban('de89370400440532013000')).toBe('DE89 3704 0044 0532 0130 00')
        expect(formatIban('')).toBe('')
    })

    it.each(['DE89 3704 0044 0532 0130 00', 'at611904300234573201', 'NL91ABNA0417164300', 'FR1420041010050500013M02606'])(
        'accepts %s', iban => expect(isValidIban(iban)).toBe(true))

    it.each([
        ['nothing', ''],
        ['wrong check digits', 'DE88370400440532013000'],
        ['a missing digit', 'DE8937040044053201300'],
        ['a letter O instead of a zero', 'DE89370400440532O13000'],
        ['an account outside the EEA', 'CH9300762011623852957'],
    ])('rejects %s', (_, iban) => expect(isValidIban(iban)).toBe(false))
})

describe('clubBankAccount', () => {
    it('needs both the IBAN and the account holder', () => {
        expect(clubBankAccount({bank_iban: ACCOUNT.iban, bank_account_holder: ACCOUNT.holder})).toEqual(ACCOUNT)
        expect(clubBankAccount({bank_iban: ACCOUNT.iban, bank_account_holder: null})).toBeNull()
        expect(clubBankAccount({})).toBeNull()
        expect(clubBankAccount(undefined)).toBeNull()
    })
})

describe('paymentReference', () => {
    it('starts with the member id and spells out umlauts and accents', () => {
        expect(paymentReference(12, 'Jürgen "Käse" Groß')).toBe('Kegelkasse M12 Juergen Kaese Gross')
        expect(paymentReference(3, 'René')).toBe('Kegelkasse M3 Rene')
    })

    it('stays one short line without emoji', () => {
        expect(paymentReference(7, '🎳\nHansi')).toBe('Kegelkasse M7 Hansi')
        expect(paymentReference(7, '🎳')).toBe('Kegelkasse M7')
        expect(paymentReference(7, 'x'.repeat(200))).toHaveLength(70)
    })
})

describe('epcPayload', () => {
    it('writes every field on its line as EPC069-12 fixes it', () => {
        expect(epcPayload(ACCOUNT, 12.5, 'Kegelkasse M12 Hansi')).toBe([
            'BCD',
            '002',
            '1',
            'SCT',
            '',
            'Kegelclub Gut Holz e. V.',
            'DE89370400440532013000',
            'EUR12.50',
            '',
            '',
            'Kegelkasse M12 Hansi',
        ].join('\n'))
    })

    it.each([[0.01, 'EUR0.01'], [7, 'EUR7.00'], [0.1 + 0.2, 'EUR0.30'], [1234.56, 'EUR1234.56']])(
        'writes %f as the exact amount with a point', (amount, line) => {
            expect(epcPayload(ACCOUNT, amount, 'x').split('\n')[7]).toBe(line)
        })

    it('fits the 331 bytes of the standard at its longest', () => {
        const payload = epcPayload({iban: 'MT84MALT011000012345MTLCAST001S', holder: 'ü'.repeat(70)}, 99999.99,
            paymentReference(123456, 'ü'.repeat(100)))
        expect(new TextEncoder().encode(payload).length).toBeLessThanOrEqual(331)
    })
})
