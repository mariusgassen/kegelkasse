import {describe, expect, it} from 'vitest'
import {
    searchNavigation,
    searchSettings,
    searchMembers,
    searchAccounts,
    searchScheduledEvenings,
    searchEvenings,
    searchAnnouncements,
    searchPolls,
    searchTrips,
    searchStickers,
    searchDocuments,
    searchBookings,
    searchInventory,
    searchRoadmap,
    formatSearchDate,
} from '../globalSearch'

const members = [
    {id: 1, name: 'Hans Müller', nickname: 'Hasi'},
    {id: 2, name: 'Peter Schmidt', nickname: null},
    {id: 3, name: 'Anna Weber', nickname: 'Anni'},
]

const evenings = [
    {id: 10, date: '2026-03-15', venue: 'Kegelbahn Nord'},
    {id: 11, date: '2026-04-02', venue: null},
]

const announcements = [
    {id: 20, title: 'Sommerfest 2026', text: 'Details folgen'},
    {id: 21, title: 'Neue Bahnzeiten', text: null},
]

const trips = [
    {id: 30, destination: 'Kegelfahrt Rhein', date: '2026-06-01', note: 'Bus ab 8 Uhr'},
    {id: 31, destination: 'Ausflug Ostsee', date: '2026-08-10', note: null},
]

const payments = [
    {id: 100, member_name: 'Hans Müller', amount: 20, note: 'Eintrittsbeitrag', date: '2026-03-01', created_at: null},
    {id: 101, member_name: 'Peter Schmidt', amount: -15, note: null, date: null, created_at: '2026-05-10T18:00:00Z'},
]

const expenses = [
    {id: 200, description: 'Kegelbahn Miete', amount: 80, date: '2026-03-05', created_at: null},
    {id: 201, description: 'Getränke Nachschub', amount: 40, date: null, created_at: '2026-07-01T10:00:00Z'},
]

describe('searchMembers', () => {
    it('returns [] for an empty/blank query', () => {
        expect(searchMembers('', members)).toEqual([])
        expect(searchMembers('   ', members)).toEqual([])
    })

    it('matches by nickname (case-insensitive)', () => {
        const r = searchMembers('hasi', members)
        expect(r).toHaveLength(1)
        expect(r[0]).toMatchObject({kind: 'member', id: 1, title: 'Hasi'})
    })

    it('matches by full name when no nickname matches', () => {
        const r = searchMembers('schmidt', members)
        expect(r).toHaveLength(1)
        expect(r[0].title).toBe('Peter Schmidt')
    })

    it('prefers the nickname as the display title when both exist', () => {
        const r = searchMembers('anna', members)
        expect(r[0].title).toBe('Anni')
    })

    it('builds a members-page deep-link hash', () => {
        const r = searchMembers('hasi', members)
        expect(r[0].nav).toEqual({to: '/members', search: {memberName: 'Hasi'}})
    })

    it('caps results at 5', () => {
        const many = Array.from({length: 8}, (_, i) => ({id: i, name: `Foo ${i}`, nickname: null}))
        expect(searchMembers('foo', many)).toHaveLength(5)
    })
})

describe('searchAccounts', () => {
    it('targets the treasury accounts deep-link', () => {
        const r = searchAccounts('hasi', members)
        expect(r[0]).toMatchObject({kind: 'account', id: 1, title: 'Hasi'})
        expect(r[0].nav).toEqual({to: '/treasury', search: {tab: 'accounts', member: 1}})
    })
})

describe('formatSearchDate', () => {
    it('formats a date-only string in German', () => {
        expect(formatSearchDate('2026-03-15', 'de')).toBe('15. März 2026')
    })

    it('formats a date-only string in English', () => {
        expect(formatSearchDate('2026-03-15', 'en')).toBe('March 15, 2026')
    })

    it('returns undefined for null/empty input', () => {
        expect(formatSearchDate(null, 'de')).toBeUndefined()
        expect(formatSearchDate(undefined, 'de')).toBeUndefined()
    })

    it('anchors date-only strings to local midnight (no day-shift)', () => {
        // If this were parsed as UTC midnight, a negative-UTC-offset timezone could roll it back a day.
        expect(formatSearchDate('2026-01-01', 'en')).toBe('January 01, 2026')
    })
})

describe('searchEvenings', () => {
    it('matches by venue', () => {
        const r = searchEvenings('nord', evenings, 'de')
        expect(r).toHaveLength(1)
        expect(r[0]).toMatchObject({kind: 'evening', id: 10, title: 'Kegelbahn Nord'})
        expect(r[0].nav).toEqual({to: '/schedule', search: {evening: 10}})
        expect(r[0].subtitle).toBe('15. März 2026')
    })

    it('matches by raw date substring and falls back to the formatted date as title when venue is null', () => {
        const r = searchEvenings('2026-04', evenings, 'de')
        expect(r).toHaveLength(1)
        expect(r[0].title).toBe('02. April 2026')
        expect(r[0].subtitle).toBeUndefined()
    })

    it('matches the written-out month name in the given locale', () => {
        expect(searchEvenings('märz', evenings, 'de')).toHaveLength(1)
        expect(searchEvenings('march', evenings, 'en')).toHaveLength(1)
        // German query does not match in English mode and vice versa
        expect(searchEvenings('märz', evenings, 'en')).toHaveLength(0)
    })

    it('returns [] for empty query', () => {
        expect(searchEvenings('', evenings, 'de')).toEqual([])
    })
})

describe('searchAnnouncements', () => {
    it('matches by title', () => {
        const r = searchAnnouncements('sommerfest', announcements)
        expect(r).toHaveLength(1)
        expect(r[0].nav).toEqual({to: '/committee', search: {tab: 'announcements', item: 20}})
    })

    it('matches by text body', () => {
        const r = searchAnnouncements('folgen', announcements)
        expect(r).toHaveLength(1)
        expect(r[0].id).toBe(20)
    })

    it('does not throw when text is null', () => {
        expect(() => searchAnnouncements('bahnzeiten', announcements)).not.toThrow()
        expect(searchAnnouncements('bahnzeiten', announcements)).toHaveLength(1)
    })
})

describe('searchTrips', () => {
    it('matches by destination and shows a formatted date subtitle', () => {
        const r = searchTrips('rhein', trips, 'de')
        expect(r).toHaveLength(1)
        expect(r[0].nav).toEqual({to: '/committee', search: {tab: 'trips', item: 30}})
        expect(r[0].subtitle).toBe('01. Juni 2026')
    })

    it('matches by note', () => {
        const r = searchTrips('bus', trips, 'de')
        expect(r).toHaveLength(1)
        expect(r[0].id).toBe(30)
    })

    it('matches the written-out month name', () => {
        expect(searchTrips('august', trips, 'en')).toHaveLength(1)
    })

    it('does not throw when note is null', () => {
        expect(searchTrips('ostsee', trips, 'de')).toHaveLength(1)
    })
})

describe('searchBookings', () => {
    it('matches a payment by member name', () => {
        const r = searchBookings('hans', payments, [], 'de')
        expect(r).toHaveLength(1)
        expect(r[0]).toMatchObject({kind: 'payment', id: 100, title: 'Eintrittsbeitrag'})
        expect(r[0].nav).toEqual({to: '/treasury', search: {tab: 'bookings', q: 'Eintrittsbeitrag'}})
        expect(r[0].subtitle).toContain('Hans Müller')
    })

    it('matches a payment by note', () => {
        const r = searchBookings('eintrittsbeitrag', payments, [], 'de')
        expect(r).toHaveLength(1)
        expect(r[0].id).toBe(100)
    })

    it('falls back to the member name as title when a payment has no note', () => {
        const r = searchBookings('peter', payments, [], 'de')
        expect(r[0].title).toBe('Peter Schmidt')
    })

    it('matches an expense by description', () => {
        const r = searchBookings('miete', [], expenses, 'de')
        expect(r).toHaveLength(1)
        expect(r[0]).toMatchObject({kind: 'expense', id: 200, title: 'Kegelbahn Miete'})
        expect(r[0].nav).toEqual({to: '/treasury', search: {tab: 'bookings', q: 'Kegelbahn Miete'}})
    })

    it('matches by written-out month across both payments and expenses', () => {
        const r = searchBookings('märz', payments, expenses, 'de')
        expect(r.map(x => x.id).sort()).toEqual([100, 200])
    })

    it('falls back to created_at when date is null', () => {
        const r = searchBookings('juli', [], expenses, 'de')
        expect(r).toHaveLength(1)
        expect(r[0].id).toBe(201)
    })

    it('keeps payment and expense ids distinguishable via kind (no key collisions)', () => {
        const clashingExpenses = [{id: 100, description: 'Zufällig gleiche ID', amount: 5, date: '2026-03-01', created_at: null}]
        const r = searchBookings('2026', payments, clashingExpenses, 'de')
        const keys = r.map(x => `${x.kind}-${x.id}`)
        expect(new Set(keys).size).toBe(keys.length)
    })

    it('caps combined results at 5', () => {
        const manyPayments = Array.from({length: 4}, (_, i) => ({id: i, member_name: `Foo ${i}`, amount: 1, note: 'foo', date: '2026-01-01', created_at: null}))
        const manyExpenses = Array.from({length: 4}, (_, i) => ({id: i, description: 'foo', amount: 1, date: '2026-01-01', created_at: null}))
        expect(searchBookings('foo', manyPayments, manyExpenses, 'de')).toHaveLength(5)
    })

    it('returns [] for empty query', () => {
        expect(searchBookings('', payments, expenses, 'de')).toEqual([])
    })
})

describe('searchStickers', () => {
    const stickers = [
        {id: 7, place_name: 'Lissabon, Portugal', caption: 'Am Tejo', created_by_name: 'Pudel'},
        {id: 8, place_name: 'Wien', caption: null, created_by_name: null},
    ]

    it('matches place, caption and poster and deep-links to the sticker', () => {
        const r = searchStickers('lissa', stickers)
        expect(r).toHaveLength(1)
        expect(r[0].nav).toEqual({to: '/stickers', search: {tab: 'feed', item: 7}})
        expect(r[0].subtitle).toBe('Am Tejo · Pudel')
        expect(searchStickers('tejo', stickers)).toHaveLength(1)
        expect(searchStickers('pudel', stickers)).toHaveLength(1)
    })

    it('handles a null caption and empty queries', () => {
        expect(searchStickers('wien', stickers)[0].subtitle).toBeUndefined()
        expect(searchStickers('  ', stickers)).toEqual([])
    })

    it('matches generic sticker keywords and provides an overview link plus all stickers', () => {
        const r = searchStickers('sticker', stickers, 'de')
        expect(r).toHaveLength(3)
        expect(r[0]).toEqual({
            kind: 'sticker',
            id: 0,
            title: 'Sticker-Wand',
            subtitle: 'Feed & Weltkarte',
            nav: {to: '/stickers', search: {tab: 'feed'}},
        })
        expect(r[1].id).toBe(7)
        expect(r[2].id).toBe(8)

        expect(searchStickers('stickers', stickers, 'en')[0].title).toBe('Sticker wall')
        expect(searchStickers('aufkleber', stickers, 'de')[0].title).toBe('Sticker-Wand')
    })

    it('matches multi-word queries combining sticker keywords with places or names', () => {
        const r = searchStickers('sticker lissa', stickers)
        expect(r).toHaveLength(1)
        expect(r[0].id).toBe(7)
        expect(searchStickers('sticker pudel', stickers)).toHaveLength(1)
    })

    it('matches map keywords and links to the world map tab', () => {
        const r = searchStickers('karte', stickers, 'de')
        expect(r[0]).toEqual({
            kind: 'sticker',
            id: 0,
            title: 'Sticker-Weltkarte',
            subtitle: 'Weltkarte',
            nav: {to: '/stickers', search: {tab: 'map'}},
        })
        expect(searchStickers('map', stickers, 'en')[0].title).toBe('Sticker map')
    })

    it('matches date when stuck_on is provided', () => {
        const datedStickers = [
            {id: 9, place_name: 'Rom', caption: null, created_by_name: null, stuck_on: '2026-03-15'},
        ]
        const r = searchStickers('märz', datedStickers, 'de')
        expect(r).toHaveLength(1)
        expect(r[0].id).toBe(9)
        expect(r[0].subtitle).toBe('15. März 2026')
    })
})

describe('searchDocuments', () => {
    const docs = [
        {id: 1, title: 'Satzung', version: '1.0', document_type: 'satzung', file_name: 'Satzung_KCE.pdf', summary: '- Beitrag **60 €**', is_current: false},
        {id: 2, title: 'Satzung', version: '2.0', document_type: 'satzung', file_name: 'Satzung_KCE_v2.pdf', summary: null, is_current: true},
        {id: 3, title: 'Kassenordnung', version: null, document_type: 'geschaeftsordnung', file_name: 'Kasse.pdf', summary: null, is_current: true},
    ]

    it('matches title, file name, version and summary and lists current versions first', () => {
        const r = searchDocuments('satzung', docs)
        expect(r.map(x => x.id)).toEqual([2, 1])
        expect(r[0].subtitle).toBe('v2.0')
        expect(r[0].nav).toEqual({to: '/documents', search: {item: 2}})
        expect(searchDocuments('beitrag', docs).map(x => x.id)).toEqual([1])
        expect(searchDocuments('kasse.pdf', docs).map(x => x.id)).toEqual([3])
    })

    it('matches the document type word', () => {
        expect(searchDocuments('geschäftsordnung', docs).map(x => x.id)).toEqual([3])
    })

    it('a bare "dokumente" lists the current documents only', () => {
        expect(searchDocuments('Dokumente', docs).map(x => x.id)).toEqual([2, 3])
    })

    it('returns [] for an empty query or no match', () => {
        expect(searchDocuments('', docs)).toEqual([])
        expect(searchDocuments('xyz', docs)).toEqual([])
    })
})

describe('searchScheduledEvenings', () => {
    const schedules = [
        {id: 40, scheduled_at: '2026-06-20T20:00:00', venue: 'Krone Saal', note: 'Sommerabend', evening_id: null},
        {id: 41, scheduled_at: '2026-02-01T19:30:00', venue: 'Alte Bahn', note: null, evening_id: null},
        {id: 42, scheduled_at: '2026-07-05T19:00:00', venue: null, note: 'Ohne Ort', evening_id: null},
        {id: 43, scheduled_at: '2026-06-25T20:00:00', venue: 'Laufend', note: null, evening_id: 99},
    ]

    it('matches upcoming schedules by venue, note, and locale month and excludes past or already-closed evenings', () => {
        const r = searchScheduledEvenings('krone', schedules, 'de', {today: '2026-06-01'})
        expect(r).toHaveLength(1)
        expect(r[0]).toMatchObject({
            kind: 'schedule',
            id: 40,
            title: 'Krone Saal',
            subtitle: '20. Juni 2026 · 20:00',
            nav: {to: '/schedule', search: {event: 40}},
        })

        expect(searchScheduledEvenings('alte', schedules, 'de', {today: '2026-06-01'})).toEqual([])
        expect(searchScheduledEvenings('sommerabend', schedules, 'de', {today: '2026-06-01'})).toHaveLength(1)
        expect(searchScheduledEvenings('july', schedules, 'en', {today: '2026-06-01'})[0].id).toBe(42)
        // Excluded unless linked to activeEveningId
        expect(searchScheduledEvenings('laufend', schedules, 'de', {today: '2026-06-01', activeEveningId: null})).toEqual([])
        expect(searchScheduledEvenings('laufend', schedules, 'de', {today: '2026-06-01', activeEveningId: 99})).toHaveLength(1)
    })
})

describe('searchPolls', () => {
    const polls = [
        {id: 50, title: 'Neues Trikot', text: 'Welche Farbe?', created_by_name: 'Hasi', options: [{text: 'Blau'}, {text: 'Grün'}]},
        {id: 51, title: 'Termin Herbst', text: null, created_by_name: null, options: [{text: 'Oktober'}]},
    ]

    it('matches poll title, text, creator, and options and deep-links to committee polls', () => {
        expect(searchPolls('trikot', polls)[0]).toMatchObject({
            kind: 'poll',
            id: 50,
            title: 'Neues Trikot',
            nav: {to: '/committee', search: {tab: 'polls', item: 50}},
        })
        expect(searchPolls('farbe', polls)[0].id).toBe(50)
        expect(searchPolls('grün', polls)[0].id).toBe(50)
        expect(searchPolls('hasi', polls)[0].id).toBe(50)
        expect(searchPolls('oktober', polls)[0].id).toBe(51)
        expect(searchPolls('  ', polls)).toEqual([])
    })
})

describe('searchInventory', () => {
    const items = [
        {id: 60, name: 'Vereinsnadeln', icon: '📌', stock: 12, target: 30, note: 'Im Schrank'},
        {id: 61, name: 'Polo-Shirts', icon: null, stock: 20, target: 20, note: null},
    ]

    it('matches inventory name and note and deep-links to zeugwart item', () => {
        expect(searchInventory('nadel', items)[0]).toMatchObject({
            kind: 'inventory',
            id: 60,
            title: '📌 Vereinsnadeln',
            subtitle: '12/30 · Im Schrank',
            nav: {to: '/zeugwart', search: {item: 60}},
        })
        expect(searchInventory('schrank', items)[0].id).toBe(60)
        expect(searchInventory('polo', items)[0]).toMatchObject({
            title: 'Polo-Shirts',
            subtitle: '20/20',
        })
        expect(searchInventory('', items)).toEqual([])
    })
})

describe('searchRoadmap', () => {
    const items = [
        {id: 70, number: 12, title: 'Königs-Tippspiel', description: 'Vor jedem Abend tippen', status: 'idea', category: 'evening', tags: ['tippspiel', 'spass'], author_name: 'Hasi', target_version: null},
        {id: 71, number: 13, title: 'Desktop-Ansicht', description: null, status: 'planned', category: 'design', tags: ['ui'], author_name: 'Team', target_version: '2.1'},
    ]

    it('matches title, number (#N, RN, N), description, tags, status and author', () => {
        expect(searchRoadmap('tippspiel', items, 'de')[0]).toMatchObject({
            kind: 'roadmap',
            id: 70,
            title: '#12 Königs-Tippspiel',
            subtitle: 'Ideenpool',
            nav: {to: '/roadmap', search: {item: 70}},
        })
        expect(searchRoadmap('#12', items, 'de')[0].id).toBe(70)
        expect(searchRoadmap('r12', items, 'de')[0].id).toBe(70)
        expect(searchRoadmap('12', items, 'de')[0].id).toBe(70)
        expect(searchRoadmap('planned', items, 'en')[0]).toMatchObject({id: 71, subtitle: 'Planned · v2.1'})
        expect(searchRoadmap('geplant', items, 'de')[0].id).toBe(71)
        expect(searchRoadmap('2.1', items, 'de')[0].id).toBe(71)
        expect(searchRoadmap('', items, 'de')).toEqual([])
    })
})

describe('searchNavigation & searchSettings', () => {
    const memberCtx = {locale: 'de' as const, user: {role: 'member'}, activeEveningId: null}
    const adminCtx = {locale: 'de' as const, user: {role: 'admin'}, activeEveningId: 5}
    const itAdminCtx = {locale: 'de' as const, user: {role: 'it_admin'}, activeEveningId: null}
    const superCtx = {locale: 'de' as const, user: {role: 'superadmin'}, activeEveningId: null}

    it('finds roadmap, stats, zeugwart, and treasury tabs in navigation', () => {
        expect(searchNavigation('roadmap', memberCtx)[0]).toMatchObject({
            kind: 'navigation',
            title: 'Roadmap',
            nav: {to: '/roadmap', search: {}},
        })
        expect(searchNavigation('kassenprüfung', memberCtx)[0].nav).toEqual({to: '/treasury', search: {tab: 'audit'}})
        expect(searchNavigation('labor', memberCtx)[0].nav).toEqual({to: '/stats', search: {tab: 'lab'}})
        expect(searchNavigation('zeugwart', memberCtx)[0].nav).toEqual({to: '/zeugwart', search: {}})
    })

    it('shows active evening navigation and quick capture entries only when an evening is active', () => {
        expect(searchNavigation('strafen', memberCtx).some(r => r.nav.to === '/evening')).toBe(false)
        expect(searchNavigation('einsprechen', memberCtx)).toEqual([])
        expect(searchNavigation('strafen', adminCtx).some(r => r.nav.to === '/evening' && r.nav.search.tab === 'penalties')).toBe(true)
        expect(searchNavigation('strafen eintragen', adminCtx)[0]).toMatchObject({
            title: 'Strafen eintragen',
            nav: {to: '/evening', search: {tab: 'penalties', capture: 'penalty'}},
        })
        expect(searchNavigation('spracheingabe', adminCtx)[0]).toMatchObject({
            title: 'Strafen einsprechen',
            nav: {to: '/evening', search: {tab: 'penalties', capture: 'voice'}},
        })
    })

    it('finds getting started in navigation', () => {
        expect(searchNavigation('erste schritte', memberCtx)[0]).toMatchObject({
            title: 'Erste Schritte',
            nav: {to: '/profile', search: {tab: 'app', sheet: 'getting-started'}},
        })
        expect(searchNavigation('onboarding', memberCtx)[0].title).toBe('Erste Schritte')
    })

    it('gates operator routes to superadmins', () => {
        expect(searchNavigation('backups', memberCtx)).toEqual([])
        expect(searchNavigation('backups', adminCtx)).toEqual([])
        expect(searchNavigation('backups', superCtx)[0].nav).toEqual({to: '/operator', search: {tab: 'backups'}})
    })

    it('finds personal settings for members and hides admin settings from non-admins', () => {
        expect(searchSettings('passkey', memberCtx)[0]).toMatchObject({
            kind: 'setting',
            nav: {to: '/profile', search: {tab: 'account', anchor: 'profile-passkeys'}},
        })
        expect(searchSettings('telegram', memberCtx).map(r => r.nav.to)).toEqual(['/profile'])
        expect(searchSettings('strafenarten', memberCtx)).toEqual([])
        expect(searchSettings('telegram', adminCtx).some(r => r.nav.to === '/club' && r.nav.search.anchor === 'club-settings-telegram')).toBe(true)
    })

    it('routes scoreboard to operations for admins and integrations for it_admins', () => {
        expect(searchSettings('scoreboard', adminCtx)[0].nav).toEqual({
            to: '/club',
            search: {tab: 'settings', section: 'operations', anchor: 'club-settings-scoreboard'},
        })
        expect(searchSettings('scoreboard', itAdminCtx)[0].nav).toEqual({
            to: '/club',
            search: {tab: 'settings', section: 'integrations', anchor: 'club-settings-scoreboard'},
        })
    })

    it('supports English titles and multi-word queries', () => {
        const r = searchNavigation('world map', {locale: 'en', user: {role: 'member'}})
        expect(r[0]).toMatchObject({title: 'Sticker world map', nav: {to: '/stickers', search: {tab: 'map'}}})
    })
})
