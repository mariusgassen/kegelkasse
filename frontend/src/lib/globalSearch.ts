// Pure matching logic for the global search overlay. Each result carries a typed router
// navigation target (`nav: {to, search}`) the destination page already knows how to consume as
// a deep link (memberName on MembersPage, member/q on TreasuryPage's accounts/bookings tabs,
// evening/event on SchedulePage, item on CommitteePage/ZeugwartPage/RoadmapPage, section/anchor
// on ClubAdminPage/ProfilePage) — this module never navigates itself, it only decides what to show.

import type {Locale} from '@/i18n'
import type {RoutePage} from '@/lib/legacyHash'

export type SearchResultKind =
    | 'navigation'
    | 'setting'
    | 'member'
    | 'account'
    | 'schedule'
    | 'evening'
    | 'announcement'
    | 'poll'
    | 'trip'
    | 'sticker'
    | 'document'
    | 'payment'
    | 'expense'
    | 'inventory'
    | 'roadmap'

/** A typed router navigation target — `to` is constrained to a real route path. */
export interface SearchNav {
    to: `/${RoutePage}`
    search: Record<string, string | number>
}

export interface SearchResult {
    kind: SearchResultKind
    id: number
    title: string
    subtitle?: string
    /** Typed router navigation target assigned to the result on selection. */
    nav: SearchNav
}

export interface SearchUserLike {
    role?: string
    roles?: string[]
}

export interface SearchContext {
    locale: Locale
    user?: SearchUserLike | null
    activeEveningId?: number | null
}

export interface MemberLike {
    id: number
    name: string
    nickname?: string | null
}

export interface EveningLike {
    id: number
    date: string
    venue?: string | null
}

export interface ScheduleLike {
    id: number
    scheduled_at: string
    venue?: string | null
    note?: string | null
    evening_id?: number | null
}

export interface AnnouncementLike {
    id: number
    title: string
    text?: string | null
}

export interface PollLike {
    id: number
    title: string
    text?: string | null
    created_by_name?: string | null
    is_closed?: boolean
    options?: { text: string }[]
}

export interface TripLike {
    id: number
    destination: string
    date: string
    note?: string | null
}

export interface DocumentLike {
    id: number
    title: string
    version?: string | null
    document_type?: string
    file_name?: string | null
    summary?: string | null
    change_summary?: string | null
    is_current?: boolean
}

export interface StickerLike {
    id: number
    place_name: string
    caption?: string | null
    created_by_name?: string | null
    stuck_on?: string | null
    created_at?: string | null
}

export interface PaymentLike {
    id: number
    member_name: string
    amount: number
    note?: string | null
    date?: string | null
    created_at?: string | null
}

export interface ExpenseLike {
    id: number
    description: string
    amount: number
    date?: string | null
    created_at?: string | null
}

export interface InventoryLike {
    id: number
    name: string
    icon?: string | null
    stock: number
    target: number
    missing?: number
    note?: string | null
}

export interface RoadmapLike {
    id: number
    number?: number | null
    title: string
    description?: string | null
    status: string
    category?: string | null
    tags?: string[]
    author_name?: string | null
    target_version?: string | null
    admin_notes?: string | null
}

const RESULT_LIMIT = 5

function matches(haystack: string | null | undefined, q: string): boolean {
    return !!haystack && haystack.toLowerCase().includes(q)
}

function displayName(m: MemberLike): string {
    return m.nickname || m.name
}

function toDate(dateStr: string): Date {
    // Date-only strings (YYYY-MM-DD) anchor to local midnight to avoid a UTC/local day shift
    // near midnight; full timestamps parse as-is.
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? `${dateStr}T00:00:00` : dateStr
    return new Date(iso)
}

function localTodayKey(): string {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Locale-aware long-form date ("15. März 2026" / "March 15, 2026") for display and for matching a written-out month name. */
export function formatSearchDate(dateStr: string | null | undefined, locale: Locale): string | undefined {
    if (!dateStr) return undefined
    const d = toDate(dateStr)
    if (isNaN(d.getTime())) return undefined
    return d.toLocaleDateString(locale === 'de' ? 'de-DE' : 'en-US', {day: '2-digit', month: 'long', year: 'numeric'})
}

function matchesDate(dateStr: string | null | undefined, q: string, locale: Locale): boolean {
    const formatted = formatSearchDate(dateStr, locale)
    return !!formatted && formatted.toLowerCase().includes(q)
}

// Pure role helpers mirroring store/app.ts so this module stays free of Zustand/store imports.
function userRoles(user: SearchUserLike | null | undefined): string[] {
    if (!user) return []
    if (Array.isArray(user.roles) && user.roles.length > 0) return user.roles
    return user.role ? [user.role] : []
}

function userHasRole(user: SearchUserLike | null | undefined, ...roles: string[]): boolean {
    if (!user) return false
    if (roles.includes('member')) return true
    const assigned = userRoles(user)
    if (roles.some(r => assigned.includes(r))) return true
    return assigned.includes('superadmin') && roles.some(r => r !== 'auditor')
}

const isNavAdmin = (ctx: SearchContext) => userHasRole(ctx.user, 'admin')
const isNavItAdmin = (ctx: SearchContext) => userHasRole(ctx.user, 'it_admin')
const isNavTreasurer = (ctx: SearchContext) => userHasRole(ctx.user, 'treasurer')
const isNavSuperadmin = (ctx: SearchContext) => userRoles(ctx.user).includes('superadmin')

interface NavCatalogEntry {
    id: number
    kind: 'navigation' | 'setting'
    title: { de: string; en: string }
    subtitle?: { de: string; en: string }
    keywords: string[]
    nav: SearchNav | ((ctx: SearchContext) => SearchNav)
    visible?: (ctx: SearchContext) => boolean
}

const NAVIGATION_CATALOG: NavCatalogEntry[] = [
    {
        id: 1,
        kind: 'navigation',
        title: {de: 'Start', en: 'Home'},
        subtitle: {de: 'Für dich · Überblick', en: 'For you · Overview'},
        keywords: ['start', 'startseite', 'home', 'für dich', 'fuer dich', 'dashboard', 'übersicht', 'uebersicht'],
        nav: {to: '/home', search: {}},
    },
    {
        id: 2,
        kind: 'navigation',
        title: {de: 'Laufender Abend', en: 'Active evening'},
        subtitle: {de: 'Abend · Live', en: 'Evening · Live'},
        keywords: ['abend', 'kegelabend', 'live', 'aktiv', 'aktuell', 'evening'],
        nav: {to: '/evening', search: {tab: 'live'}},
        visible: ctx => !!ctx.activeEveningId,
    },
    {
        id: 3,
        kind: 'navigation',
        title: {de: 'Abend → Strafen', en: 'Evening → Penalties'},
        subtitle: {de: 'Protokoll & Getränke', en: 'Log & drinks'},
        keywords: ['abend', 'strafen', 'protokoll', 'strafenliste', 'runde', 'getränke', 'getraenke', 'penalties', 'drinks'],
        nav: {to: '/evening', search: {tab: 'penalties'}},
        visible: ctx => !!ctx.activeEveningId,
    },
    {
        id: 4,
        kind: 'navigation',
        title: {de: 'Abend → Spiele', en: 'Evening → Games'},
        subtitle: {de: 'Laufender Abend', en: 'Active evening'},
        keywords: ['abend', 'spiele', 'spiel', 'kegelspiel', 'ergebnisse', 'punkte', 'games'],
        nav: {to: '/evening', search: {tab: 'games'}},
        visible: ctx => !!ctx.activeEveningId,
    },
    {
        id: 5,
        kind: 'navigation',
        title: {de: 'Abend → Highlights', en: 'Evening → Highlights'},
        subtitle: {de: 'Laufender Abend', en: 'Active evening'},
        keywords: ['abend', 'highlights', 'momente', 'fotos', 'bilder'],
        nav: {to: '/evening', search: {tab: 'highlights'}},
        visible: ctx => !!ctx.activeEveningId,
    },
    {
        id: 6,
        kind: 'navigation',
        title: {de: 'Abend → Verwalten', en: 'Evening → Manage'},
        subtitle: {de: 'Spieler, Teams, Beenden', en: 'Players, teams, close'},
        keywords: ['abend verwalten', 'spieler', 'teams', 'gast', 'abend beenden', 'manage evening'],
        nav: {to: '/evening', search: {tab: 'manage'}},
        visible: ctx => !!ctx.activeEveningId,
    },
    {
        id: 33,
        kind: 'navigation',
        title: {de: 'Strafen eintragen', en: 'Record penalties'},
        subtitle: {de: 'Abend · Schnellerfassung', en: 'Evening · Quick entry'},
        keywords: ['strafen eintragen', 'strafe eintragen', 'schnellerfassung', 'strafen', 'abend', 'record penalties', 'capture'],
        nav: {to: '/evening', search: {tab: 'penalties', capture: 'penalty'}},
        visible: ctx => !!ctx.activeEveningId,
    },
    {
        id: 34,
        kind: 'navigation',
        title: {de: 'Strafen einsprechen', en: 'Speak penalties'},
        subtitle: {de: 'Abend · Spracheingabe', en: 'Evening · Voice entry'},
        keywords: ['strafen einsprechen', 'strafe einsprechen', 'sprache', 'mikrofon', 'spracheingabe', 'diktieren', 'voice', 'speak penalties', 'abend'],
        nav: {to: '/evening', search: {tab: 'penalties', capture: 'voice'}},
        visible: ctx => !!ctx.activeEveningId,
    },
    {
        id: 7,
        kind: 'navigation',
        title: {de: 'Kasse → Übersicht', en: 'Treasury → Overview'},
        subtitle: {de: 'Vereinsvermögen & Kassenbestand', en: 'Balance & summary'},
        keywords: ['kasse', 'übersicht', 'uebersicht', 'kassenstand', 'kassenbestand', 'vereinsvermögen', 'finanzen', 'guthaben', 'schulden', 'treasury', 'overview'],
        nav: {to: '/treasury', search: {tab: 'overview'}},
    },
    {
        id: 8,
        kind: 'navigation',
        title: {de: 'Kasse → Konten', en: 'Treasury → Accounts'},
        subtitle: {de: 'Mitgliederkonten', en: 'Member accounts'},
        keywords: ['kasse', 'konten', 'mitgliederkonten', 'einzahlung', 'ausgleich', 'schulden', 'accounts', 'balance'],
        nav: {to: '/treasury', search: {tab: 'accounts'}},
    },
    {
        id: 9,
        kind: 'navigation',
        title: {de: 'Kasse → Buchungen', en: 'Treasury → Bookings'},
        subtitle: {de: 'Kassenbuch, Zahlungen & Ausgaben', en: 'Ledger, payments & expenses'},
        keywords: ['kasse', 'buchungen', 'kassenbuch', 'zahlungen', 'ausgaben', 'transaktionen', 'bookings', 'transactions'],
        nav: {to: '/treasury', search: {tab: 'bookings'}},
    },
    {
        id: 10,
        kind: 'navigation',
        title: {de: 'Kasse → Analyse', en: 'Treasury → Analysis'},
        subtitle: {de: 'Einnahmen & Ausgaben', en: 'Income & expenses'},
        keywords: ['kasse', 'analyse', 'kassenanalyse', 'auswertung', 'einnahmen', 'ausgaben', 'analysis'],
        nav: {to: '/treasury', search: {tab: 'analysis'}},
    },
    {
        id: 11,
        kind: 'navigation',
        title: {de: 'Kasse → Verlauf & Diagramme', en: 'Treasury → Charts'},
        subtitle: {de: 'Kassenentwicklung', en: 'Cashflow charts'},
        keywords: ['kasse', 'diagramme', 'verlauf', 'charts', 'grafik', 'entwicklung'],
        nav: {to: '/treasury', search: {tab: 'charts'}},
    },
    {
        id: 12,
        kind: 'navigation',
        title: {de: 'Kasse → Kassenprüfung', en: 'Treasury → Audit'},
        subtitle: {de: 'Prüfung & Berichte', en: 'Audits & reports'},
        keywords: ['kasse', 'kassenprüfung', 'kassenpruefung', 'prüfung', 'pruefung', 'audit', 'kassenprüfer', 'kassenpruefer'],
        nav: {to: '/treasury', search: {tab: 'audit'}},
    },
    {
        id: 13,
        kind: 'navigation',
        title: {de: 'Termine & Historie', en: 'Schedule & History'},
        subtitle: {de: 'Kommende & vergangene Abende', en: 'Upcoming & past evenings'},
        keywords: ['termine', 'terminplan', 'kalender', 'historie', 'vergangene abende', 'abende', 'rsvp', 'zusage', 'absage', 'ical', 'schedule', 'history', 'calendar'],
        nav: {to: '/schedule', search: {}},
    },
    {
        id: 14,
        kind: 'navigation',
        title: {de: 'Verein → Neuigkeiten', en: 'Club → News'},
        subtitle: {de: 'Ankündigungen, Umfragen, Fahrten', en: 'Announcements, polls, trips'},
        keywords: ['verein', 'neuigkeiten', 'ausschuss', 'vga', 'vergnügungsausschuss', 'feed', 'committee', 'news'],
        nav: {to: '/committee', search: {tab: 'all'}},
    },
    {
        id: 15,
        kind: 'navigation',
        title: {de: 'Neuigkeiten → Ankündigungen', en: 'News → Announcements'},
        subtitle: {de: 'Verein', en: 'Club'},
        keywords: ['ankündigungen', 'ankuendigungen', 'mitteilungen', 'announcements', 'news'],
        nav: {to: '/committee', search: {tab: 'announcements'}},
    },
    {
        id: 16,
        kind: 'navigation',
        title: {de: 'Neuigkeiten → Abstimmungen', en: 'News → Polls'},
        subtitle: {de: 'Verein · Umfragen', en: 'Club · Polls'},
        keywords: ['abstimmungen', 'umfragen', 'voten', 'wahl', 'polls'],
        nav: {to: '/committee', search: {tab: 'polls'}},
    },
    {
        id: 17,
        kind: 'navigation',
        title: {de: 'Neuigkeiten → Kegelfahrten', en: 'News → Trips'},
        subtitle: {de: 'Verein · Ausflüge', en: 'Club · Trips'},
        keywords: ['kegelfahrten', 'fahrten', 'ausflug', 'tour', 'reise', 'trips'],
        nav: {to: '/committee', search: {tab: 'trips'}},
    },
    {
        id: 18,
        kind: 'navigation',
        title: {de: 'Sticker-Wand', en: 'Sticker wall'},
        subtitle: {de: 'Verein · Feed & Weltkarte', en: 'Club · Feed & world map'},
        keywords: ['sticker', 'stickerwand', 'sticker-wand', 'aufkleber', 'feed', 'stickers', 'wall'],
        nav: {to: '/stickers', search: {tab: 'feed'}},
    },
    {
        id: 19,
        kind: 'navigation',
        title: {de: 'Sticker-Weltkarte', en: 'Sticker world map'},
        subtitle: {de: 'Sticker-Wand · Weltkarte', en: 'Sticker wall · World map'},
        keywords: ['weltkarte', 'karte', 'map', 'sticker-weltkarte', 'worldmap', 'sticker'],
        nav: {to: '/stickers', search: {tab: 'map'}},
    },
    {
        id: 20,
        kind: 'navigation',
        title: {de: 'Mitglieder', en: 'Members'},
        subtitle: {de: 'Verein · Stammspieler & Kader', en: 'Club · Roster & members'},
        keywords: ['mitglieder', 'stammspieler', 'kader', 'kegelnamen', 'liste', 'members', 'roster'],
        nav: {to: '/members', search: {}},
    },
    {
        id: 21,
        kind: 'navigation',
        title: {de: 'Statistiken → Abend-Analyse', en: 'Stats → Evening analysis'},
        subtitle: {de: 'Hall of Fame & Verlauf', en: 'Hall of Fame & trends'},
        keywords: ['statistiken', 'statistik', 'abend-analyse', 'hall of fame', 'abendstatistik', 'stats', 'evening'],
        nav: {to: '/stats', search: {tab: 'evening'}},
    },
    {
        id: 22,
        kind: 'navigation',
        title: {de: 'Statistiken → Jahresrückblick', en: 'Stats → Year in review'},
        subtitle: {de: 'Ranking, Podium & König', en: 'Ranking, podium & king'},
        keywords: ['statistiken', 'jahresrückblick', 'jahresrueckblick', 'jahresstatistik', 'podium', 'ranking', 'strafenkaiser', 'könig', 'koenig', 'year'],
        nav: {to: '/stats', search: {tab: 'year'}},
    },
    {
        id: 23,
        kind: 'navigation',
        title: {de: 'Statistiken → Statistik-Labor', en: 'Stats → Stats lab'},
        subtitle: {de: 'Rekorde, Kopf-an-Kopf & Würfe', en: 'Records, head-to-head & throws'},
        keywords: ['statistiken', 'labor', 'statistik-labor', 'rekorde', 'kopf-an-kopf', 'präsidenten', 'korrelation', 'würfe', 'holz', 'lab', 'records'],
        nav: {to: '/stats', search: {tab: 'lab'}},
    },
    {
        id: 24,
        kind: 'navigation',
        title: {de: 'Zeugwart', en: 'Quartermaster'},
        subtitle: {de: 'Verein · Lager & Bestand', en: 'Club · Inventory & stock'},
        keywords: ['zeugwart', 'lager', 'inventar', 'bestand', 'artikel', 'inventory', 'stock'],
        nav: {to: '/zeugwart', search: {}},
    },
    {
        id: 25,
        kind: 'navigation',
        title: {de: 'Dokumente', en: 'Documents'},
        subtitle: {de: 'Verein · Satzung & Protokolle', en: 'Club · Statutes & minutes'},
        keywords: ['dokument', 'dokumente', 'vereinsdokumente', 'satzung', 'geschäftsordnung', 'geschaeftsordnung', 'protokolle', 'unterlagen', 'pdf', 'document', 'documents'],
        nav: {to: '/documents', search: {}},
    },
    {
        id: 26,
        kind: 'navigation',
        title: {de: 'Roadmap', en: 'Roadmap'},
        subtitle: {de: 'Ideen, Wünsche & geplante Features', en: 'Ideas, requests & planned features'},
        keywords: ['roadmap', 'ideen', 'ideenpool', 'vorschläge', 'vorschlaege', 'wünsche', 'wuensche', 'features', 'feedback', 'geplant', 'ideas'],
        nav: {to: '/roadmap', search: {}},
    },
    {
        id: 27,
        kind: 'navigation',
        title: {de: 'Meine Saison', en: 'My season'},
        subtitle: {de: 'Profil · Erfolge & Wrapped', en: 'Profile · Achievements & Wrapped'},
        keywords: ['meine saison', 'saison', 'wrapped', 'erfolge', 'badges', 'trophäen', 'profil', 'season', 'achievements'],
        nav: {to: '/profile', search: {tab: 'season'}},
    },
    {
        id: 28,
        kind: 'navigation',
        title: {de: 'App & Hilfe', en: 'App & help'},
        subtitle: {de: 'Was ist neu, Installieren, Doku', en: "What's new, install, docs"},
        keywords: ['app', 'hilfe', 'was ist neu', 'changelog', 'version', 'installieren', 'pwa', 'dokumentation', 'doku', 'api', 'help', 'whats new', 'docs'],
        nav: {to: '/profile', search: {tab: 'app'}},
    },
    {
        id: 35,
        kind: 'navigation',
        title: {de: 'Erste Schritte', en: 'Getting started'},
        subtitle: {de: 'App & Hilfe · Einstieg & Übersicht', en: 'App & help · Onboarding & overview'},
        keywords: ['erste schritte', 'einstieg', 'hilfe', 'onboarding', 'einrichten', 'getting started', 'wo finde ich was'],
        nav: {to: '/profile', search: {tab: 'app', sheet: 'getting-started'}},
    },
    {
        id: 29,
        kind: 'navigation',
        title: {de: 'Komponenten-Buch', en: 'Component book'},
        subtitle: {de: 'UI & Design-Guide', en: 'UI & design guide'},
        keywords: ['komponenten-buch', 'component book', 'design guide', 'components', 'storybook'],
        nav: {to: '/book', search: {}},
    },
    {
        id: 30,
        kind: 'navigation',
        title: {de: 'Betreiber → Vereine', en: 'Operator → Clubs'},
        subtitle: {de: 'Alle Vereine verwalten', en: 'Manage all clubs'},
        keywords: ['betreiber', 'operator', 'vereine', 'clubs', 'neuer verein'],
        nav: {to: '/operator', search: {tab: 'clubs'}},
        visible: isNavSuperadmin,
    },
    {
        id: 31,
        kind: 'navigation',
        title: {de: 'Betreiber → Rollen & Produktmanager', en: 'Operator → Roles & product managers'},
        subtitle: {de: 'Globale Rollen', en: 'Global roles'},
        keywords: ['betreiber', 'rollen', 'superadmin', 'produktmanager', 'globale rollen', 'operator', 'roles'],
        nav: {to: '/operator', search: {tab: 'roles'}},
        visible: isNavSuperadmin,
    },
    {
        id: 32,
        kind: 'navigation',
        title: {de: 'Betreiber → Backups', en: 'Operator → Backups'},
        subtitle: {de: 'Datenbank-Backups', en: 'Database backups'},
        keywords: ['betreiber', 'backups', 'datenbank', 'pgbackrest', 'sicherung', 'operator'],
        nav: {to: '/operator', search: {tab: 'backups'}},
        visible: isNavSuperadmin,
    },
]

const SETTING_CATALOG: NavCatalogEntry[] = [
    {
        id: 101,
        kind: 'setting',
        title: {de: 'Konto & Profil', en: 'Account & profile'},
        subtitle: {de: 'Profil · Name, E-Mail, Geburtsdatum, Passwort', en: 'Profile · Name, email, birthday, password'},
        keywords: ['konto', 'profil', 'einstellungen', 'settings', 'account', 'name', 'kegelname', 'email', 'e-mail', 'geburtsdatum', 'geburtstag', 'avatar', 'profilbild', 'passwort', 'ausloggen', 'abmelden', 'password', 'logout'],
        nav: {to: '/profile', search: {tab: 'account'}},
    },
    {
        id: 102,
        kind: 'setting',
        title: {de: 'Darstellung, Sprache & Effekte', en: 'Appearance, language & effects'},
        subtitle: {de: 'Profil · Deutsch/Englisch, Theme, Effekte', en: 'Profile · Language, theme, effects'},
        keywords: ['darstellung', 'sprache', 'language', 'deutsch', 'englisch', 'theme', 'dunkel', 'hell', 'dark', 'light', 'system', 'effekte', 'animationen', 'ruhezustand', 'insel', 'appearance', 'idle island', 'einstellungen'],
        nav: {to: '/profile', search: {tab: 'account', anchor: 'profile-appearance'}},
    },
    {
        id: 103,
        kind: 'setting',
        title: {de: 'Passkeys (FaceID / TouchID)', en: 'Passkeys (FaceID / TouchID)'},
        subtitle: {de: 'Profil · Anmeldung ohne Passwort', en: 'Profile · Passwordless sign-in'},
        keywords: ['passkey', 'passkeys', 'faceid', 'touchid', 'biometrie', 'fingerabdruck', 'sicherheit', 'security', 'einstellungen'],
        nav: {to: '/profile', search: {tab: 'account', anchor: 'profile-passkeys'}},
    },
    {
        id: 104,
        kind: 'setting',
        title: {de: 'Aktive Sitzungen', en: 'Active sessions'},
        subtitle: {de: 'Profil · Angemeldete Geräte', en: 'Profile · Signed-in devices'},
        keywords: ['sitzungen', 'aktive sitzungen', 'geräte', 'geraete', 'sessions', 'devices', 'einstellungen'],
        nav: {to: '/profile', search: {tab: 'account', anchor: 'profile-sessions'}},
    },
    {
        id: 105,
        kind: 'setting',
        title: {de: 'Benachrichtigungen', en: 'Notifications'},
        subtitle: {de: 'Profil · Push, E-Mail, Telegram & Erinnerungen', en: 'Profile · Push, email, Telegram & reminders'},
        keywords: ['benachrichtigungen', 'push', 'mitteilungen', 'erinnerungen', 'telegram', 'digest', 'zusammenfassung', 'e-mail', 'notifications', 'einstellungen', 'settings'],
        nav: {to: '/profile', search: {tab: 'notifications'}},
    },
    {
        id: 106,
        kind: 'setting',
        title: {de: 'Verwaltung → Allgemein & Erscheinungsbild', en: 'Admin → General & appearance'},
        subtitle: {de: 'Vereinseinstellungen · Name, Logo, Farben', en: 'Club settings · Name, logo, colors'},
        keywords: ['verwaltung', 'einstellungen', 'vereinseinstellungen', 'allgemein', 'vereinsname', 'stammhaus', 'uhrzeit', 'vereinslogo', 'logo', 'farben', 'farbpalette', 'kartenstil', 'club settings', 'appearance', 'general'],
        nav: {to: '/club', search: {tab: 'settings', section: 'general'}},
        visible: isNavAdmin,
    },
    {
        id: 107,
        kind: 'setting',
        title: {de: 'Verwaltung → Betrieb & Sonderstrafen', en: 'Admin → Operations & special penalties'},
        subtitle: {de: 'Vereinseinstellungen · Gästedeckel, Würfe, Termine', en: 'Club settings · Guest cap, throws, public dates'},
        keywords: ['verwaltung', 'einstellungen', 'betrieb', 'sonderstrafen', 'gästedeckel', 'gaestedeckel', 'versäumniszuschlag', 'nadelstrafe', 'wurferfassung', 'audio-ansagen', 'schnellerfassung', 'öffentliche termine', 'operations', 'special penalties'],
        nav: {to: '/club', search: {tab: 'settings', section: 'operations'}},
        visible: isNavAdmin,
    },
    {
        id: 108,
        kind: 'setting',
        title: {de: 'Verwaltung → Zahlungen (PayPal & IBAN)', en: 'Admin → Payments (PayPal & IBAN)'},
        subtitle: {de: 'Vereinseinstellungen · Bankverbindung & GiroCode', en: 'Club settings · Bank account & GiroCode'},
        keywords: ['zahlungen', 'paypal', 'iban', 'kontoinhaber', 'bankverbindung', 'girocode', 'vereinskonto', 'payments', 'bank', 'verwaltung', 'einstellungen'],
        nav: {to: '/club', search: {tab: 'settings', section: 'operations', anchor: 'club-settings-payments'}},
        visible: isNavAdmin,
    },
    {
        id: 109,
        kind: 'setting',
        title: {de: 'Verwaltung → Integrationen', en: 'Admin → Integrations'},
        subtitle: {de: 'Vereinseinstellungen · E-Mail, Telegram, KI, Export', en: 'Club settings · Email, Telegram, AI, export'},
        keywords: ['verwaltung', 'einstellungen', 'integrationen', 'integrations', 'benachrichtigungen'],
        nav: {to: '/club', search: {tab: 'settings', section: 'integrations'}},
        visible: ctx => isNavAdmin(ctx) || isNavItAdmin(ctx),
    },
    {
        id: 110,
        kind: 'setting',
        title: {de: 'Verwaltung → App-Icon', en: 'Admin → App icon'},
        subtitle: {de: 'Vereinseinstellungen · Eigenes Install-Icon', en: 'Club settings · Branded install icon'},
        keywords: ['app-icon', 'app icon', 'homescreen', 'icon', 'verwaltung', 'einstellungen'],
        nav: {to: '/club', search: {tab: 'settings', section: 'general', anchor: 'club-settings-app-icon'}},
        visible: isNavAdmin,
    },
    {
        id: 111,
        kind: 'setting',
        title: {de: 'Verwaltung → Scoreboard / TV-Modus', en: 'Admin → Scoreboard / TV mode'},
        subtitle: {de: 'Vereinseinstellungen · Live-Anzeigetafel', en: 'Club settings · Live scoreboard'},
        keywords: ['scoreboard', 'anzeigetafel', 'tv', 'fernseher', 'token', 'verwaltung', 'einstellungen'],
        nav: ctx => ({
            to: '/club',
            search: {
                tab: 'settings',
                section: isNavAdmin(ctx) ? 'operations' : 'integrations',
                anchor: 'club-settings-scoreboard',
            },
        }),
        visible: ctx => isNavAdmin(ctx) || isNavItAdmin(ctx),
    },
    {
        id: 112,
        kind: 'setting',
        title: {de: 'Verwaltung → Konfiguration Export / Import', en: 'Admin → Config export / import'},
        subtitle: {de: 'Vereinseinstellungen · Sicherung', en: 'Club settings · Backup'},
        keywords: ['export', 'import', 'konfiguration', 'backup', 'config', 'verwaltung'],
        nav: {to: '/club', search: {tab: 'settings', section: 'integrations', anchor: 'club-settings-config'}},
        visible: ctx => isNavAdmin(ctx) || isNavItAdmin(ctx),
    },
    {
        id: 113,
        kind: 'setting',
        title: {de: 'Verwaltung → E-Mail / SMTP', en: 'Admin → Email / SMTP'},
        subtitle: {de: 'Vereinseinstellungen · Mailversand', en: 'Club settings · Mail server'},
        keywords: ['email', 'e-mail', 'smtp', 'mailserver', 'verwaltung', 'einstellungen'],
        nav: {to: '/club', search: {tab: 'settings', section: 'integrations', anchor: 'club-settings-email'}},
        visible: ctx => isNavAdmin(ctx) || isNavItAdmin(ctx),
    },
    {
        id: 114,
        kind: 'setting',
        title: {de: 'Verwaltung → Telegram Bot', en: 'Admin → Telegram bot'},
        subtitle: {de: 'Vereinseinstellungen · Bot-Anbindung', en: 'Club settings · Bot integration'},
        keywords: ['telegram', 'bot', 'chat', 'verwaltung', 'einstellungen'],
        nav: {to: '/club', search: {tab: 'settings', section: 'integrations', anchor: 'club-settings-telegram'}},
        visible: ctx => isNavAdmin(ctx) || isNavItAdmin(ctx),
    },
    {
        id: 115,
        kind: 'setting',
        title: {de: 'Verwaltung → KI-Einstellungen', en: 'Admin → AI settings'},
        subtitle: {de: 'Vereinseinstellungen · Claude & Modelle', en: 'Club settings · Claude & models'},
        keywords: ['ki', 'ai', 'claude', 'anthropic', 'künstliche intelligenz', 'verwaltung', 'einstellungen'],
        nav: {to: '/club', search: {tab: 'settings', section: 'integrations', anchor: 'club-settings-ai'}},
        visible: ctx => isNavAdmin(ctx) || isNavItAdmin(ctx),
    },
    {
        id: 116,
        kind: 'setting',
        title: {de: 'Verwaltung → Automatische Erinnerungen', en: 'Admin → Automatic reminders'},
        subtitle: {de: 'Vereinseinstellungen · Termine & Zahlungen', en: 'Club settings · Dates & payments'},
        keywords: ['erinnerungen', 'automatische erinnerungen', 'reminders', 'verwaltung', 'einstellungen'],
        nav: {to: '/club', search: {tab: 'settings', section: 'integrations', anchor: 'club-settings-reminders'}},
        visible: isNavAdmin,
    },
    {
        id: 117,
        kind: 'setting',
        title: {de: 'Verwaltung → Broadcast / Rundnachricht', en: 'Admin → Broadcast message'},
        subtitle: {de: 'Vereinseinstellungen · Push an alle', en: 'Club settings · Push to all'},
        keywords: ['broadcast', 'rundnachricht', 'push senden', 'mitteilung an alle', 'verwaltung'],
        nav: {to: '/club', search: {tab: 'settings', section: 'integrations', anchor: 'club-settings-broadcast'}},
        visible: isNavAdmin,
    },
    {
        id: 118,
        kind: 'setting',
        title: {de: 'Mitglieder → Einladungen & Rollen', en: 'Members → Invites & roles'},
        subtitle: {de: 'Rollen, Einladungslinks & Verknüpfung', en: 'Roles, invite links & linking'},
        keywords: ['verwaltung', 'mitglieder', 'einladung', 'einladungslink', 'rollen', 'passwort zurücksetzen', 'invites', 'members'],
        nav: {to: '/members', search: {}},
        visible: ctx => isNavAdmin(ctx) || isNavItAdmin(ctx) || isNavTreasurer(ctx),
    },
    {
        id: 119,
        kind: 'setting',
        title: {de: 'Verwaltung → Strafenarten', en: 'Admin → Penalty types'},
        subtitle: {de: 'Strafenkatalog & Beträge', en: 'Penalty catalog & amounts'},
        keywords: ['strafenarten', 'strafenkatalog', 'strafen verwalten', 'standardbetrag', 'penalty types', 'verwaltung'],
        nav: {to: '/club', search: {tab: 'penalties'}},
        visible: isNavAdmin,
    },
    {
        id: 120,
        kind: 'setting',
        title: {de: 'Verwaltung → Spielvorlagen', en: 'Admin → Game templates'},
        subtitle: {de: 'Spiele & Verlierer-Strafen', en: 'Games & loser penalties'},
        keywords: ['spielvorlagen', 'spiele verwalten', 'eröffnungsspiel', 'präsidentenspiel', 'game templates', 'verwaltung'],
        nav: {to: '/club', search: {tab: 'templates'}},
        visible: isNavAdmin,
    },
    {
        id: 121,
        kind: 'setting',
        title: {de: 'Verwaltung → Vereinsteams', en: 'Admin → Club teams'},
        subtitle: {de: 'Team-Vorlagen für Abende', en: 'Evening team templates'},
        keywords: ['vereinsteams', 'teams verwalten', 'team-vorlagen', 'club teams', 'verwaltung'],
        nav: {to: '/club', search: {tab: 'teams'}},
        visible: isNavAdmin,
    },
    {
        id: 122,
        kind: 'setting',
        title: {de: 'Verwaltung → Nadeln', en: 'Admin → Pins'},
        subtitle: {de: 'Vereinsnadeln verwalten', en: 'Manage club pins'},
        keywords: ['nadeln', 'pins', 'vereinsnadeln', 'club pins', 'verwaltung'],
        nav: {to: '/club', search: {tab: 'pins'}},
        visible: isNavAdmin,
    },
    {
        id: 123,
        kind: 'setting',
        title: {de: 'Kasse → Kassenwart', en: 'Treasury → Treasurer'},
        subtitle: {de: 'Anfragen, Erinnern, Jahr sperren', en: 'Requests, reminders, lock a year'},
        keywords: ['kassenwart', 'jahr sperren', 'saisonabschluss', 'jahresabschluss', 'zahlungsanfragen', 'schuldner erinnern', 'treasurer', 'lock year', 'season close'],
        nav: {to: '/treasury', search: {tab: 'treasurer'}},
        visible: ctx => isNavAdmin(ctx) || isNavTreasurer(ctx),
    },
    {
        id: 124,
        kind: 'setting',
        title: {de: 'Verwaltung → Audit-Log', en: 'Admin → Audit log'},
        subtitle: {de: 'Änderungsprotokoll des Vereins', en: 'Club change log'},
        keywords: ['audit-log', 'audit', 'änderungsprotokoll', 'aenderungsprotokoll', 'protokoll', 'verwaltung'],
        nav: {to: '/club', search: {tab: 'audit'}},
        visible: isNavAdmin,
    },
]

function searchCatalog(query: string, entries: NavCatalogEntry[], ctx: SearchContext): SearchResult[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const words = q.split(/\s+/).filter(Boolean)
    const loc = ctx.locale

    const scored: { score: number; order: number; result: SearchResult }[] = []

    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i]
        if (entry.visible && !entry.visible(ctx)) continue

        const title = entry.title[loc]
        const subtitle = entry.subtitle?.[loc]
        const titleLower = title.toLowerCase()
        const subtitleLower = subtitle?.toLowerCase() ?? ''
        const haystack = [titleLower, subtitleLower, ...entry.keywords].join(' ')

        if (!words.every(w => haystack.includes(w))) continue

        let score = 0
        if (titleLower === q) score = 3
        else if (titleLower.startsWith(q) || words.every(w => titleLower.includes(w))) score = 2
        else if (words.every(w => titleLower.includes(w) || subtitleLower.includes(w))) score = 1

        const nav = typeof entry.nav === 'function' ? entry.nav(ctx) : entry.nav
        scored.push({
            score,
            order: i,
            result: {
                kind: entry.kind,
                id: entry.id,
                title,
                subtitle,
                nav,
            },
        })
    }

    return scored
        .sort((a, b) => b.score - a.score || a.order - b.order)
        .slice(0, RESULT_LIMIT)
        .map(s => s.result)
}

/** Search top-level pages and sub-tabs matching the user's query and permissions. */
export function searchNavigation(query: string, ctx: SearchContext): SearchResult[] {
    return searchCatalog(query, NAVIGATION_CATALOG, ctx)
}

/** Search personal and role-permitted club settings matching the user's query. */
export function searchSettings(query: string, ctx: SearchContext): SearchResult[] {
    return searchCatalog(query, SETTING_CATALOG, ctx)
}

export function searchMembers(query: string, members: MemberLike[]): SearchResult[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return members
        .filter(m => matches(m.name, q) || matches(m.nickname, q))
        .slice(0, RESULT_LIMIT)
        .map(m => ({
            kind: 'member' as const,
            id: m.id,
            title: displayName(m),
            nav: {to: '/members', search: {memberName: displayName(m)}},
        }))
}

export function searchAccounts(query: string, members: MemberLike[]): SearchResult[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return members
        .filter(m => matches(m.name, q) || matches(m.nickname, q))
        .slice(0, RESULT_LIMIT)
        .map(m => ({
            kind: 'account' as const,
            id: m.id,
            title: displayName(m),
            nav: {to: '/treasury', search: {tab: 'accounts', member: m.id}},
        }))
}

export function searchScheduledEvenings(
    query: string,
    schedules: ScheduleLike[],
    locale: Locale,
    options?: { activeEveningId?: number | null; today?: string },
): SearchResult[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const today = options?.today ?? localTodayKey()
    const activeId = options?.activeEveningId ?? null

    return schedules
        .filter(s =>
            s.scheduled_at.slice(0, 10) >= today &&
            (s.evening_id == null || s.evening_id === activeId) &&
            (matches(s.scheduled_at, q) || matches(s.venue, q) || matches(s.note, q) || matchesDate(s.scheduled_at, q, locale)),
        )
        .slice(0, RESULT_LIMIT)
        .map(s => {
            const formatted = formatSearchDate(s.scheduled_at, locale) ?? s.scheduled_at.slice(0, 10)
            const time = s.scheduled_at.slice(11, 16)
            const dateWithTime = time ? `${formatted} · ${time}` : formatted
            return {
                kind: 'schedule' as const,
                id: s.id,
                title: s.venue || dateWithTime,
                subtitle: s.venue ? dateWithTime : (s.note || undefined),
                nav: {to: '/schedule', search: {event: s.id}},
            }
        })
}

export function searchEvenings(query: string, evenings: EveningLike[], locale: Locale): SearchResult[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return evenings
        .filter(e => matches(e.date, q) || matches(e.venue, q) || matchesDate(e.date, q, locale))
        .slice(0, RESULT_LIMIT)
        .map(e => {
            const formatted = formatSearchDate(e.date, locale) ?? e.date
            return {
                kind: 'evening' as const,
                id: e.id,
                title: e.venue || formatted,
                subtitle: e.venue ? formatted : undefined,
                nav: {to: '/schedule', search: {evening: e.id}},
            }
        })
}

export function searchAnnouncements(query: string, items: AnnouncementLike[]): SearchResult[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return items
        .filter(a => matches(a.title, q) || matches(a.text, q))
        .slice(0, RESULT_LIMIT)
        .map(a => ({
            kind: 'announcement' as const,
            id: a.id,
            title: a.title,
            nav: {to: '/committee', search: {tab: 'announcements', item: a.id}},
        }))
}

export function searchPolls(query: string, items: PollLike[]): SearchResult[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return items
        .filter(p =>
            matches(p.title, q) ||
            matches(p.text, q) ||
            matches(p.created_by_name, q) ||
            (p.options?.some(o => matches(o.text, q)) ?? false),
        )
        .slice(0, RESULT_LIMIT)
        .map(p => ({
            kind: 'poll' as const,
            id: p.id,
            title: p.title,
            subtitle: p.created_by_name ?? undefined,
            nav: {to: '/committee', search: {tab: 'polls', item: p.id}},
        }))
}

const DOCUMENT_KEYWORDS = ['dokument', 'dokumente', 'document', 'documents', 'unterlagen']
const DOCUMENT_TYPE_WORDS: Record<string, string[]> = {
    satzung: ['satzung', 'statutes'],
    geschaeftsordnung: ['geschäftsordnung', 'geschaeftsordnung', 'rules of procedure'],
    protokoll: ['protokoll', 'minutes'],
}

/** Club documents (Satzung, Geschäftsordnung, ...): title, file name, version, type word or summary text. A bare "Dokumente" lists the current ones. */
export function searchDocuments(query: string, items: DocumentLike[]): SearchResult[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const listAll = DOCUMENT_KEYWORDS.includes(q)
    return items
        .filter(d => listAll
            ? d.is_current !== false
            : matches(d.title, q) || matches(d.file_name, q) || matches(d.version, q) || matches(d.summary, q)
                || matches(d.change_summary, q)
                || (DOCUMENT_TYPE_WORDS[d.document_type ?? '']?.some(w => w.includes(q)) ?? false))
        .sort((a, b) => Number(b.is_current !== false) - Number(a.is_current !== false))
        .slice(0, RESULT_LIMIT)
        .map(d => ({
            kind: 'document' as const,
            id: d.id,
            title: d.title,
            subtitle: d.version ? `v${d.version}` : undefined,
            nav: {to: '/documents', search: {item: d.id}},
        }))
}

const STICKER_KEYWORDS = ['sticker', 'stickers', 'aufkleber', 'stickerwand', 'sticker-wand']
const MAP_KEYWORDS = ['karte', 'map', 'weltkarte', 'worldmap']

function isStickerKeyword(w: string): boolean {
    const s = w.toLowerCase()
    return STICKER_KEYWORDS.some(k => k.startsWith(s) || s.startsWith(k))
}

function isMapKeyword(w: string): boolean {
    const s = w.toLowerCase()
    return MAP_KEYWORDS.some(k => k.startsWith(s) || s.startsWith(k))
}

export function searchStickers(query: string, items: StickerLike[], locale?: Locale): SearchResult[] {
    const q = query.trim().toLowerCase()
    if (!q) return []

    const words = q.split(/\s+/).filter(Boolean)
    const hasStickerWord = words.some(isStickerKeyword)
    const hasMapWord = words.some(isMapKeyword)
    const remainingWords = words.filter(w => !isStickerKeyword(w) && !isMapKeyword(w))

    let matchingItems: StickerLike[] = []
    if (remainingWords.length > 0) {
        matchingItems = items.filter(s =>
            remainingWords.every(w =>
                matches(s.place_name, w) ||
                matches(s.caption, w) ||
                matches(s.created_by_name, w) ||
                (locale && matchesDate(s.stuck_on ?? s.created_at, w, locale))
            )
        )
    } else if (hasStickerWord || hasMapWord) {
        matchingItems = items
    } else {
        matchingItems = items.filter(s =>
            matches(s.place_name, q) ||
            matches(s.caption, q) ||
            matches(s.created_by_name, q) ||
            (locale && matchesDate(s.stuck_on ?? s.created_at, q, locale))
        )
    }

    const results: SearchResult[] = []

    if ((hasStickerWord || hasMapWord) && remainingWords.length === 0) {
        const isMap = hasMapWord && !hasStickerWord
        const title = isMap
            ? (locale === 'en' ? 'Sticker map' : 'Sticker-Weltkarte')
            : (locale === 'en' ? 'Sticker wall' : 'Sticker-Wand')
        const subtitle = isMap
            ? (locale === 'en' ? 'World map' : 'Weltkarte')
            : (locale === 'en' ? 'Feed & map' : 'Feed & Weltkarte')
        results.push({
            kind: 'sticker',
            id: 0,
            title,
            subtitle,
            nav: {to: '/stickers', search: {tab: isMap ? 'map' : 'feed'}},
        })
    }

    const stickerResults: SearchResult[] = matchingItems
        .slice(0, RESULT_LIMIT - results.length)
        .map(s => ({
            kind: 'sticker' as const,
            id: s.id,
            title: s.place_name,
            subtitle: [
                s.caption,
                s.created_by_name,
                locale ? formatSearchDate(s.stuck_on ?? s.created_at, locale) : undefined,
            ].filter(Boolean).join(' · ') || undefined,
            nav: {to: '/stickers', search: {tab: 'feed', item: s.id}},
        }))

    return [...results, ...stickerResults].slice(0, RESULT_LIMIT)
}

export function searchTrips(query: string, items: TripLike[], locale: Locale): SearchResult[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return items
        .filter(t => matches(t.destination, q) || matches(t.note, q) || matchesDate(t.date, q, locale))
        .slice(0, RESULT_LIMIT)
        .map(t => ({
            kind: 'trip' as const,
            id: t.id,
            title: t.destination,
            subtitle: formatSearchDate(t.date, locale) ?? t.date,
            nav: {to: '/committee', search: {tab: 'trips', item: t.id}},
        }))
}

/** Member payments and club expenses (the "Kassenbuch"), combined and capped like every other category. */
export function searchBookings(query: string, payments: PaymentLike[], expenses: ExpenseLike[], locale: Locale): SearchResult[] {
    const q = query.trim().toLowerCase()
    if (!q) return []

    const paymentResults: SearchResult[] = payments
        .filter(p => matches(p.member_name, q) || matches(p.note, q) || matchesDate(p.date ?? p.created_at, q, locale))
        .map(p => ({
            kind: 'payment' as const,
            id: p.id,
            title: p.note || p.member_name,
            subtitle: [p.member_name, formatSearchDate(p.date ?? p.created_at, locale)].filter(Boolean).join(' · '),
            nav: {to: '/treasury', search: {tab: 'bookings', q: p.note || p.member_name}},
        }))

    const expenseResults: SearchResult[] = expenses
        .filter(e => matches(e.description, q) || matchesDate(e.date ?? e.created_at, q, locale))
        .map(e => ({
            kind: 'expense' as const,
            id: e.id,
            title: e.description,
            subtitle: formatSearchDate(e.date ?? e.created_at, locale),
            nav: {to: '/treasury', search: {tab: 'bookings', q: e.description}},
        }))

    return [...paymentResults, ...expenseResults].slice(0, RESULT_LIMIT)
}

export function searchInventory(query: string, items: InventoryLike[]): SearchResult[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return items
        .filter(it => matches(it.name, q) || matches(it.note, q))
        .slice(0, RESULT_LIMIT)
        .map(it => ({
            kind: 'inventory' as const,
            id: it.id,
            title: it.icon ? `${it.icon} ${it.name}` : it.name,
            subtitle: `${it.stock}/${it.target}${it.note ? ` · ${it.note}` : ''}`,
            nav: {to: '/zeugwart', search: {item: it.id}},
        }))
}

const ROADMAP_STATUS_LABELS: Record<Locale, Record<string, string>> = {
    de: {
        idea: 'Ideenpool',
        planned: 'Geplant',
        in_progress: 'In Arbeit',
        completed: 'Abgeschlossen',
        rejected: 'Verworfen',
        duplicate: 'Duplikat',
    },
    en: {
        idea: 'Idea Pool',
        planned: 'Planned',
        in_progress: 'In Progress',
        completed: 'Completed',
        rejected: 'Rejected',
        duplicate: 'Duplicate',
    },
}

export function searchRoadmap(query: string, items: RoadmapLike[], locale: Locale = 'de'): SearchResult[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const words = q.split(/\s+/).filter(Boolean)
    const statusMap = ROADMAP_STATUS_LABELS[locale]

    return items
        .filter(it => {
            const numStr = it.number != null ? String(it.number) : ''
            if (numStr && (q === numStr || q === `#${numStr}` || q === `r${numStr}`)) return true
            const statusLabel = statusMap[it.status] ?? it.status
            const haystack = [
                it.title,
                it.description,
                it.author_name,
                it.category,
                it.target_version,
                it.admin_notes,
                statusLabel,
                it.status,
                ...(it.tags ?? []),
                numStr ? `#${numStr}` : '',
            ].filter(Boolean).join(' ').toLowerCase()
            return words.every(w => haystack.includes(w))
        })
        .slice(0, RESULT_LIMIT)
        .map(it => {
            const statusLabel = statusMap[it.status] ?? it.status
            const subtitle = [statusLabel, it.target_version ? `v${it.target_version}` : undefined]
                .filter(Boolean)
                .join(' · ')
            return {
                kind: 'roadmap' as const,
                id: it.id,
                title: it.number != null ? `#${it.number} ${it.title}` : it.title,
                subtitle: subtitle || undefined,
                nav: {to: '/roadmap', search: {item: it.id}},
            }
        })
}
