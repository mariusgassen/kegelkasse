import {describe, expect, it} from 'vitest'
import {bestVoiceReading, normalizeSpeech, parseVoicePenalties, voiceBookings} from '../voicePenalty'

const HANS = 1, USCHI = 2, KLAUS = 3, JUERGEN = 4
const PUDEL = 10, BANDE = 11, HANDY = 12, KRANZ = 13, NEUNE = 14

const vocabulary = {
    players: [
        {id: HANS, name: 'Hansi', aliases: ['Hans Müller']},
        {id: USCHI, name: 'Uschi', aliases: ['Ursula Schmidt']},
        {id: KLAUS, name: 'Klaus', aliases: ['Klaus Weber']},
        {id: JUERGEN, name: 'Kugelblitz', aliases: ['Jürgen Weber']},
    ],
    types: [
        {id: PUDEL, name: 'Pudel'},
        {id: BANDE, name: 'Bande'},
        {id: HANDY, name: 'Handy am Tisch'},
        {id: KRANZ, name: 'Kranz'},
        {id: NEUNE, name: 'Alle Neune'},
    ],
    meId: USCHI,
}

const parse = (text: string) => parseVoicePenalties(text, vocabulary)
/** "1,2:10x2" — players, penalty, count. */
const short = (text: string) => parse(text).entries.map(e => `${e.playerIds}:${e.penaltyTypeId}x${e.count}`)

describe('parseVoicePenalties', () => {
    it.each([
        ['Hansi Pudel', ['1:10x1']],
        ['Hansi und Uschi zwei Pudel', ['1,2:10x2']],
        ['zwei Pudel für Hansi und Uschi', ['1,2:10x2']],
        ['Hansi Pudel, Uschi Bande', ['1:10x1', '2:11x1']],
        ['Pudel für Hansi, Bande für Uschi', ['1:10x1', '2:11x1']],
        ['Hansi Pudel, Bande für Uschi', ['1:10x1', '2:11x1']],
        ['Hansi Pudel und eine Bande', ['1:10x1', '1:11x1']],
        ['Hansi Pudel zweimal', ['1:10x2']],
        ['Hansi Pudel zweimal Uschi Bande', ['1:10x2', '2:11x1']],
        ['Hansi Pudel zwei Bande', ['1:10x1', '1:11x2']],
        ['Hansi 3 x Pudel', ['1:10x3']],
        ['Hansi 3x Pudel', ['1:10x3']],
        ['ich bekomme einen Pudel', ['2:10x1']],
    ])('reads "%s"', (text, expected) => {
        expect(short(text)).toEqual(expected)
    })

    it('knows everyone, and everyone but some', () => {
        expect(short('alle eine Bande')).toEqual(['1,2,3,4:11x1'])
        expect(short('alle außer Hansi und Klaus eine Bande')).toEqual(['2,4:11x1'])
    })

    it('does not take a penalty that starts with "alle" for everyone', () => {
        expect(short('Klaus alle Neune')).toEqual(['3:14x1'])
        expect(short('Klaus alle Neuner')).toEqual(['3:14x1'])
    })

    it('forgives split words, plurals and small mishearings', () => {
        expect(short('Kugel Blitz Pudel')).toEqual(['4:10x1'])
        expect(short('Klaus zwei Kränze')).toEqual(['3:13x2'])
        expect(short('Jürgen Pudl')).toEqual(['4:10x1'])
    })

    it('knows full names, first names and parts of a penalty once', () => {
        expect(short('Hans Müller Handy')).toEqual(['1:12x1'])
        expect(short('Hans Handy auf Tisch')).toEqual(['1:12x1'])
    })

    it('does not guess between two people of the same name', () => {
        expect(parse('Weber Pudel')).toEqual({entries: [], unknown: ['weber', 'pudel']})
    })

    it('reports what it did not understand instead of dropping it', () => {
        expect(parse('Hansi Pudel und Banane').unknown).toEqual(['banane'])
        expect(parse('Hansi').unknown).toEqual(['hansi'])
        expect(parse('zwei Pudel')).toEqual({entries: [], unknown: ['pudel']})
        expect(parse('Hansi 200 Pudel')).toEqual({
            entries: [{playerIds: [HANS], penaltyTypeId: PUDEL, count: 1}], unknown: ['200'],
        })
    })

    it('has nothing to say about silence', () => {
        expect(parse('')).toEqual({entries: [], unknown: []})
    })
})

describe('helpers', () => {
    it('normalizes umlauts, sharp s and punctuation', () => {
        expect(normalizeSpeech('  Jürgen, Groß! ')).toBe('jurgen gross')
    })

    it('prefers the reading that can be booked completely', () => {
        expect(bestVoiceReading(['Hansi Strudel', 'Hansi Pudel'], vocabulary)).toBe('Hansi Pudel')
        expect(bestVoiceReading(['unverständlich', 'auch nicht'], vocabulary)).toBe('unverständlich')
        expect(bestVoiceReading([], vocabulary)).toBe('')
    })

    it('turns the count into one collected penalty each', () => {
        expect(voiceBookings([{playerIds: [HANS], penaltyTypeId: PUDEL, count: 2}]))
            .toEqual([{playerIds: [HANS], penaltyTypeIds: [PUDEL, PUDEL]}])
    })
})
