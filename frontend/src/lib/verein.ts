/** The areas behind "Verein" and what the overview says about each of them. */
import {BarChart2, FileText, Megaphone, Package, Settings, Tag, UserRound, type LucideIcon} from 'lucide-react'
import {hasRole} from '@/store/app'
import type {RoutePage} from '@/lib/legacyHash'
import type {
    ClubAnnouncement, ClubPoll, ClubTrip, DocumentReviewRequest, EveningListItem, InventoryItem, RegularMember,
    Sticker, User,
} from '@/types'

export type VereinAreaId = Extract<RoutePage,
    'committee' | 'members' | 'stats' | 'stickers' | 'documents' | 'zeugwart' | 'club'>

export interface VereinArea {
    id: VereinAreaId
    Icon: LucideIcon
    labelKey: 'nav.committee' | 'nav.members' | 'nav.stats' | 'nav.stickers' | 'nav.documents' | 'nav.zeugwart' | 'nav.manage'
}

const AREAS: VereinArea[] = [
    {id: 'committee', Icon: Megaphone, labelKey: 'nav.committee'},
    {id: 'members', Icon: UserRound, labelKey: 'nav.members'},
    {id: 'stats', Icon: BarChart2, labelKey: 'nav.stats'},
    {id: 'stickers', Icon: Tag, labelKey: 'nav.stickers'},
    {id: 'documents', Icon: FileText, labelKey: 'nav.documents'},
    {id: 'zeugwart', Icon: Package, labelKey: 'nav.zeugwart'},
    {id: 'club', Icon: Settings, labelKey: 'nav.manage'},
]

/** The area a page belongs to, whether or not the user may see it in the list. */
export function vereinArea(page: string): VereinArea | undefined {
    return AREAS.find(a => a.id === page)
}

/** The areas this user sees. Treasurers and IT admins have parts of the administration of their own. */
export function vereinAreas(user: User | null): VereinArea[] {
    return hasRole(user, 'admin', 'it_admin', 'treasurer') ? AREAS : AREAS.filter(a => a.id !== 'club')
}

const time = (iso: string | null | undefined) => Date.parse(iso ?? '') || 0

function newest<T>(items: T[], at: (item: T) => number): T | undefined {
    return items.reduce<T | undefined>((best, item) => (!best || at(item) > at(best) ? item : best), undefined)
}

/** Title of the newest post, by last change like the news feed. Documents have a line of their own. */
export function newestPost(announcements: ClubAnnouncement[], trips: ClubTrip[], polls: ClubPoll[]): string | null {
    return newest([
        ...announcements.map(a => ({title: a.title, at: time(a.updated_at ?? a.created_at)})),
        ...trips.map(x => ({title: x.destination, at: time(x.updated_at ?? x.created_at)})),
        ...polls.map(p => ({title: p.title, at: time(p.updated_at ?? p.created_at)})),
    ], x => x.at)?.title ?? null
}

/** Place of the sticker posted last, whenever it was stuck there. */
export function newestStickerPlace(stickers: Sticker[]): string | null {
    return newest(stickers, s => time(s.created_at))?.place_name ?? null
}

export function memberCounts(members: RegularMember[]): {active: number; guests: number} {
    const current = members.filter(m => m.is_active && !m.deactivated_at)
    const guests = current.filter(m => m.is_guest).length
    return {active: current.length - guests, guests}
}

export function eveningsInYear(evenings: EveningListItem[], year: number): number {
    return evenings.filter(e => new Date(e.date).getFullYear() === year).length
}

/** Open review requests this user has not answered yet. */
export function pendingConfirmations(requests: DocumentReviewRequest[]): number {
    return requests.filter(r => r.status === 'open' && r.is_recipient && !r.my_response).length
}

/** What the club is short of, the biggest gap first. */
export function missingStock(items: InventoryItem[]): string[] {
    return items.filter(i => i.missing > 0).sort((a, b) => b.missing - a.missing).map(i => i.name)
}
