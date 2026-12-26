import {describe, expect, it} from 'vitest'
import {mergeSuggestion, type ReceiptFormValues} from '../receiptSuggestion'
import type {ReceiptSuggestion} from '@/types'

const EMPTY: ReceiptFormValues = {amount: '', date: '2026-12-26', description: '', category: null}
const READ: ReceiptSuggestion = {amount: 48.5, date: '2026-12-20', description: 'Bahnmiete, Krone', category: 'lane'}

describe('mergeSuggestion', () => {
    it('fills an untouched form, today counting as untouched', () => {
        expect(mergeSuggestion(EMPTY, {date: '2026-12-26'}, READ)).toEqual({
            fill: {amount: '48,50', date: '2026-12-20', description: 'Bahnmiete, Krone', category: 'lane'}, offer: {}, matches: false,
        })
    })

    it('never overwrites what a person entered, only offers it', () => {
        const values: ReceiptFormValues = {amount: '50', date: '2026-12-24', description: 'Bahn', category: 'other'}
        expect(mergeSuggestion(values, {date: '2026-12-26'}, READ)).toEqual({
            fill: {}, offer: {amount: '48,50', date: '2026-12-20', description: 'Bahnmiete, Krone', category: 'lane'}, matches: false,
        })
    })

    it('says nothing about equal values, however the amount is written', () => {
        const values: ReceiptFormValues = {amount: '48.5', date: '2026-12-20', description: 'Bahnmiete, Krone ', category: 'lane'}
        expect(mergeSuggestion(values, {}, READ)).toEqual({fill: {}, offer: {}, matches: true})
    })

    it('leaves fields alone the receipt says nothing about', () => {
        expect(mergeSuggestion(EMPTY, {}, {amount: null, date: null, description: null, category: null}))
            .toEqual({fill: {}, offer: {}, matches: false})
    })

    it('refreshes its own earlier suggestion for a second photo, but not one edited since', () => {
        const values: ReceiptFormValues = {...EMPTY, amount: '12,00', description: 'Von Hand'}
        const {fill, offer} = mergeSuggestion(values, {amount: '12,00', description: 'KI-Text'}, {...READ, date: null, category: null})
        expect(fill).toEqual({amount: '48,50'})
        expect(offer).toEqual({description: 'Bahnmiete, Krone'})
    })
})
