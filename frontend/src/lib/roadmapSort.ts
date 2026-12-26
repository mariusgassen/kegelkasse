import type {RoadmapItem, RoadmapSort, RoadmapStatus} from '@/types'

export type RoadmapFilterTab = 'all' | RoadmapStatus

const STATUS_SORT_RANK: Record<RoadmapStatus, number> = {
    in_progress: 0,
    planned: 1,
    idea: 2,
    completed: 3,
    rejected: 4,
    duplicate: 5,
}

export function defaultSortForTab(tab: RoadmapFilterTab): RoadmapSort {
    switch (tab) {
        case 'all':
            return 'default'
        case 'completed':
            return 'completed_at'
        case 'rejected':
        case 'duplicate':
            return 'newest'
        case 'idea':
        case 'planned':
        case 'in_progress':
        default:
            return 'votes'
    }
}

export function availableSortsForTab(tab: RoadmapFilterTab): readonly RoadmapSort[] {
    switch (tab) {
        case 'all':
            return ['default', 'votes', 'newest', 'completed_at']
        case 'completed':
            return ['completed_at', 'votes', 'newest']
        case 'rejected':
        case 'duplicate':
            return ['newest', 'votes']
        case 'idea':
        case 'planned':
        case 'in_progress':
        default:
            return ['votes', 'newest']
    }
}

function parseTimestamp(iso: string | null | undefined): number | null {
    if (!iso) return null
    const ms = Date.parse(iso)
    return Number.isNaN(ms) ? null : ms
}

function compareDescTimestamp(a: string | null | undefined, b: string | null | undefined): number {
    const ta = parseTimestamp(a)
    const tb = parseTimestamp(b)
    if (ta !== null && tb !== null) return tb - ta
    if (ta !== null) return -1
    if (tb !== null) return 1
    return 0
}

function compareByVotes(a: RoadmapItem, b: RoadmapItem): number {
    if (b.vote_count !== a.vote_count) return b.vote_count - a.vote_count
    const createdDiff = compareDescTimestamp(a.created_at, b.created_at)
    if (createdDiff !== 0) return createdDiff
    return b.id - a.id
}

function compareByNewest(a: RoadmapItem, b: RoadmapItem): number {
    const createdDiff = compareDescTimestamp(a.created_at, b.created_at)
    if (createdDiff !== 0) return createdDiff
    return b.id - a.id
}

function compareByCompletedAt(a: RoadmapItem, b: RoadmapItem): number {
    const completedDiff = compareDescTimestamp(a.completed_at, b.completed_at)
    if (completedDiff !== 0) return completedDiff
    return compareByNewest(a, b)
}

function compareDefaultAll(a: RoadmapItem, b: RoadmapItem): number {
    const rankDiff = (STATUS_SORT_RANK[a.status] ?? 99) - (STATUS_SORT_RANK[b.status] ?? 99)
    if (rankDiff !== 0) return rankDiff
    if (a.status === 'in_progress' || a.status === 'planned' || a.status === 'idea') {
        return compareByVotes(a, b)
    }
    if (a.status === 'completed') {
        const completedDiff = compareDescTimestamp(
            a.completed_at ?? a.updated_at,
            b.completed_at ?? b.updated_at,
        )
        if (completedDiff !== 0) return completedDiff
        return compareByNewest(a, b)
    }
    return compareByNewest(a, b)
}

/**
 * Sort roadmap items for the active status tab and optional user sort override.
 * Pinned items always remain at the top. Does not mutate the input array.
 */
export function sortRoadmapItems(
    items: readonly RoadmapItem[],
    tab: RoadmapFilterTab,
    sort?: RoadmapSort | null,
): RoadmapItem[] {
    const allowed = availableSortsForTab(tab)
    const effectiveSort: RoadmapSort = sort && allowed.includes(sort) ? sort : defaultSortForTab(tab)

    return [...items].sort((a, b) => {
        if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1
        switch (effectiveSort) {
            case 'votes':
                return compareByVotes(a, b)
            case 'newest':
                return compareByNewest(a, b)
            case 'completed_at':
                return compareByCompletedAt(a, b)
            case 'default':
            default:
                return compareDefaultAll(a, b)
        }
    })
}
