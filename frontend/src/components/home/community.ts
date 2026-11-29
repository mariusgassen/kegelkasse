import {router} from '@/router'
import type {CommunityItem, CommunityKind} from '@/lib/dashboard.ts'
import type {useT} from '@/i18n'

type TKey = Parameters<ReturnType<typeof useT>>[0]

export const NEWS_FILTERS: {id: CommunityKind | undefined; label: TKey}[] = [
    {id: undefined, label: 'home.filter.all'},
    {id: 'announcement', label: 'committee.tab.announcements'},
    {id: 'trip', label: 'committee.tab.trips'},
    {id: 'sticker', label: 'nav.stickers'},
    {id: 'document', label: 'nav.documents'},
]

export const COMMUNITY_ICON: Record<CommunityKind, string> = {announcement: '📣', trip: '🚌', sticker: '📍', document: '📄'}

/** Opens a news item where it lives. */
export function openCommunityItem(item: CommunityItem) {
    const nav = item.kind === 'sticker'
        ? router.navigate({to: '/stickers', search: {tab: 'feed', item: item.id}})
        : item.kind === 'document'
            ? router.navigate({to: '/documents', search: {item: item.id}})
            : router.navigate({
                to: '/committee',
                search: {tab: item.kind === 'trip' ? 'trips' : 'announcements', item: item.id},
            })
    nav.catch(() => {})
}

/** Opens the full list behind the current news filter. */
export function openAllNews(filter: CommunityKind | undefined) {
    const nav = filter === 'sticker'
        ? router.navigate({to: '/stickers', search: {tab: 'feed'}})
        : filter === 'document'
            ? router.navigate({to: '/documents'})
            // Without a filter the whole feed, documents included
            : router.navigate({to: '/committee', search: {tab: filter === 'trip' ? 'trips' : filter ? 'announcements' : undefined}})
    nav.catch(() => {})
}
