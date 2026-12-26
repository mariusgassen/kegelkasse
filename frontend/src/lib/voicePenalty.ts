/**
 * Turns a spoken (or typed) sentence into penalty bookings: "Hans und Uschi zwei Pudel, Bande für
 * Klaus". Pure matching against tonight's players and the club's penalty types, so it works offline
 * and never invents a name. Whatever it cannot place is reported in `unknown`, never dropped
 * silently: this is about money, and the result is shown for confirmation before it is booked.
 */
import type {Booking} from '@/lib/capture.ts'

export interface VoicePlayer {
    id: number
    /** The name shown in the app; it wins over the other names. */
    name: string
    /** Further names the person may be called by, e.g. the full name. */
    aliases?: string[]
}

export interface VoicePenaltyType {
    id: number
    name: string
}

export interface VoiceVocabulary {
    players: VoicePlayer[]
    types: VoicePenaltyType[]
    /** The signed-in member's player id, for "ich". */
    meId?: number | null
}

export interface VoiceEntry {
    playerIds: number[]
    penaltyTypeId: number
    count: number
}

export interface VoiceResult {
    entries: VoiceEntry[]
    /** Heard, but not understood or without a counterpart (a person without a penalty and vice versa). */
    unknown: string[]
}

/** More of one penalty in one sentence is a misheard number rather than a real booking. */
export const MAX_VOICE_COUNT = 20

const words = (list: string) => new Set(list.split(' '))

const NUMBERS: Record<string, number> = {
    ein: 1, eine: 1, einen: 1, einer: 1, einmal: 1, eins: 1, one: 1, once: 1,
    zwei: 2, zwo: 2, zweimal: 2, two: 2, twice: 2, drei: 3, dreimal: 3, three: 3,
    vier: 4, viermal: 4, four: 4, funf: 5, funfmal: 5, five: 5, sechs: 6, sechsmal: 6, six: 6,
    sieben: 7, seven: 7, acht: 8, eight: 8, neun: 9, nine: 9, zehn: 10, ten: 10,
}
const EVERYONE = words('alle allen jeder jeden jedem all everyone everybody')
const EXCEPT = words('ausser ohne except without')
const ME = words('ich mir mich me myself i')
const FOR = words('fur for an to')
const FILLER = words('und and dann then auch also noch another mal times x bitte please bekommt bekommen kriegt kriegen '
    + 'hat haben has have gets get got strafe strafen penalty penalties der die das den dem the a von vom of am auf im in on at')

/** Lower case without accents and punctuation, so that spelling variants compare equal. */
export function normalizeSpeech(text: string): string {
    return text.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function distance(a: string, b: string): number {
    let row = Array.from({length: b.length + 1}, (_, i) => i)
    for (let i = 1; i <= a.length; i++) {
        const next = [i]
        for (let j = 1; j <= b.length; j++) {
            next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
        }
        row = next
    }
    return row[b.length]
}

/** The word without its German plural or case ending. */
const stem = (word: string) => word.length > 5 ? word.replace(/(en|er|es|e|n|s)$/, '') : word

interface Term {
    kind: 'player' | 'type'
    id: number
    /** Without spaces: speech recognition splits and joins compound words as it likes. */
    text: string
    /** Only a part of the full name ("Handy" for "Handy am Tisch"). */
    partial: boolean
}

function buildTerms({players, types}: VoiceVocabulary): Term[] {
    const terms: Term[] = []
    const add = (kind: Term['kind'], id: number, name: string, partial: boolean) => {
        const text = normalizeSpeech(name).replace(/ /g, '')
        if (text.length > 1 && !terms.some(x => x.kind === kind && x.id === id && x.text === text)) {
            terms.push({kind, id, text, partial})
        }
    }
    const reserved = (w: string) => w in NUMBERS || [EVERYONE, EXCEPT, ME, FOR, FILLER].some(s => s.has(w))
    for (const p of players) {
        add('player', p.id, p.name, false)
        for (const alias of p.aliases ?? []) add('player', p.id, alias, true)
        for (const name of [p.name, ...p.aliases ?? []]) {
            for (const part of normalizeSpeech(name).split(' ')) {
                if (part.length > 2 && !reserved(part)) add('player', p.id, part, true)
            }
        }
    }
    for (const type of types) {
        add('type', type.id, type.name, false)
        for (const part of normalizeSpeech(type.name).split(' ')) {
            if (part.length > 3 && !reserved(part)) add('type', type.id, part, true)
        }
    }
    return terms
}

interface Match {
    terms: Term[]
    length: number
    rank: number
}

/** The best reading of the words starting at `from`: closest first, then the longest. */
function matchAt(tokens: string[], from: number, terms: Term[], maxWords: number): Match | null {
    let best: Match | null = null
    for (let length = 1; length <= maxWords && from + length <= tokens.length; length++) {
        const window = tokens.slice(from, from + length)
        const text = window.join('')
        const hasDigit = /\d/.test(text)
        for (const term of terms) {
            let rank: number
            if (text === term.text) rank = 0
            else if (hasDigit) continue
            else if (term.kind === 'type' && stem(text) === stem(term.text)) rank = 0.5
            else {
                const allowed = term.text.length < 5 ? 0 : term.text.length < 10 ? 1 : 2
                if (Math.abs(text.length - term.text.length) > allowed) continue
                const d = distance(text, term.text)
                if (d === 0 || d > allowed) continue
                rank = d
            }
            if (term.partial) rank += 0.4
            if (!best || rank < best.rank || (rank === best.rank && length > best.length)) {
                best = {terms: [term], length, rank}
            } else if (rank === best.rank && length === best.length) best.terms.push(term)
        }
    }
    return best
}

interface Item {
    typeId: number
    count: number
    said: string
}

interface Clause {
    players: number[]
    items: Item[]
    playersFirst: boolean
    said: string[]
}

export function parseVoicePenalties(text: string, vocabulary: VoiceVocabulary): VoiceResult {
    const tokens = normalizeSpeech(text).split(' ').filter(Boolean)
    const terms = buildTerms(vocabulary)
    const maxWords = Math.max(3, ...[...vocabulary.players.flatMap(p => [p.name, ...p.aliases ?? []]),
        ...vocabulary.types.map(x => x.name)].map(n => normalizeSpeech(n).split(' ').length + 1))
    const unknown: string[] = []
    const clauses: Clause[] = []
    let clause: Clause | null = null
    let pending: {count: number; said: string; after: Item | null} | null = null
    let excluding = false
    let addressed = false
    /** The penalty the last word was about; a number right after it may belong to it ("Pudel zweimal"). */
    let openItem: Item | null = null
    let lastPartial: number | null = null

    const start = (playersFirst: boolean) => {
        clause = {players: [], items: [], playersFirst, said: []}
        clauses.push(clause)
        return clause
    }
    /** A number that no penalty followed belongs to the one before it. */
    const settleCount = () => {
        if (pending?.after) pending.after.count = pending.count
        else if (pending && pending.count > 1) unknown.push(pending.said)
        pending = null
        openItem = null
    }

    const addPlayers = (ids: number[], said: string) => {
        settleCount()
        if (excluding && clause) {
            clause.players = clause.players.filter(id => !ids.includes(id))
            return
        }
        let target = clause
        if (target?.playersFirst && target.items.length) {
            // "Hans Pudel, Bande für Klaus": the last penalty is announced for the next person
            const moved = addressed && target.items.length > 1 ? target.items.pop() : undefined
            target = start(!moved)
            if (moved) target.items.push(moved)
        }
        target ??= start(true)
        target.players.push(...ids.filter(id => !target.players.includes(id)))
        target.said.push(said)
    }

    const addType = (typeId: number, said: string) => {
        excluding = false
        let target = clause
        if (target && !target.playersFirst && target.players.length) target = null
        target ??= start(false)
        const item = {typeId, count: pending?.count ?? 1, said}
        // Two numbers around one penalty: the one in front counts
        openItem = pending ? null : item
        pending = null
        target.items.push(item)
    }

    for (let i = 0; i < tokens.length;) {
        const token = tokens[i]
        const match = matchAt(tokens, i, terms, maxWords)
        const digits = /^x?(\d+)(x|mal)?$/.exec(token)
        const number = digits ? Number(digits[1]) : NUMBERS[token]
        const isWord = number !== undefined || [EVERYONE, EXCEPT, ME, FOR, FILLER].some(s => s.has(token))
        // A word with a meaning of its own beats a merely similar name, but not a longer one: a type
        // called "Alle Neune" must not become a penalty for everyone
        if (match && (!isWord || match.rank < 0.5 || match.length > 1)) {
            const said = tokens.slice(i, i + match.length).join(' ')
            i += match.length
            const [term] = match.terms
            if (match.terms.length > 1) {
                // Two people (or penalties) go by this name: better ask than guess
                unknown.push(said)
                settleCount()
                lastPartial = null
            } else if (term.kind === 'player') {
                addPlayers([term.id], said)
                lastPartial = null
            } else {
                // "Handy … Tisch" are two parts of the same penalty's name
                if (!(term.partial && lastPartial === term.id && !pending)) addType(term.id, said)
                lastPartial = term.partial ? term.id : null
            }
            addressed = false
            continue
        }
        i++
        if (number !== undefined) {
            const after: Item | null = openItem
            settleCount()
            if (number < 1 || number > MAX_VOICE_COUNT) unknown.push(token)
            // Whether the number is the next penalty's or the last one's shows with the next word
            else pending = {count: number, said: token, after}
            lastPartial = null
        } else if (EVERYONE.has(token)) addPlayers(vocabulary.players.map(p => p.id), token)
        else if (EXCEPT.has(token)) excluding = clause != null
        else if (ME.has(token) && vocabulary.meId != null) addPlayers([vocabulary.meId], token)
        else if (FOR.has(token)) addressed = true
        else if (!FILLER.has(token)) {
            settleCount()
            unknown.push(token)
            lastPartial = null
        }
    }
    settleCount()

    const entries: VoiceEntry[] = []
    for (const c of clauses) {
        if (!c.players.length || !c.items.length) {
            unknown.push(...(c.items.length ? c.items.map(item => item.said) : c.said))
            continue
        }
        for (const item of c.items) {
            entries.push({playerIds: c.players, penaltyTypeId: item.typeId, count: item.count})
        }
    }
    return {entries, unknown}
}

/** Speech recognition offers several readings of one sentence; takes the one that fits best. */
export function bestVoiceReading(readings: string[], vocabulary: VoiceVocabulary): string {
    const score = (text: string) => {
        const {entries, unknown} = parseVoicePenalties(text, vocabulary)
        return entries.length ? unknown.length : Number.POSITIVE_INFINITY
    }
    let best = readings[0] ?? ''
    for (const reading of readings.slice(1)) if (score(reading) < score(best)) best = reading
    return best
}

/** What the capture controller books, one booking per line of the preview. */
export function voiceBookings(entries: VoiceEntry[]): Booking[] {
    return entries.map(({playerIds, penaltyTypeId, count}) => ({
        playerIds, penaltyTypeIds: Array.from({length: count}, () => penaltyTypeId),
    }))
}
