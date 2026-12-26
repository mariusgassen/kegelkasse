import {describe, it, expect} from 'vitest'
import type {RoadmapItem} from '@/types'
import {
    availableSortsForTab,
    defaultSortForTab,
    sortRoadmapItems,
} from '../roadmapSort'

function makeItem(overrides: Partial<RoadmapItem> & {id: number; title: string}): RoadmapItem {
    return {
        number: overrides.id,
        club_id: 1,
        created_by_user_id: 1,
        author_name: 'Hansi',
        description: null,
        status: 'idea',
        category: 'feature',
        tags: [],
        is_pinned: false,
        duplicate_of_id: null,
        duplicate_of_title: null,
        admin_notes: null,
        target_version: null,
        is_official: false,
        vote_count: 0,
        has_voted: false,
        completed_at: null,
        created_at: '2026-10-01T10:00:00Z',
        updated_at: '2026-10-01T10:00:00Z',
        ...overrides,
    }
}

describe('roadmapSort', () => {
    it('picks sensible defaults and available sorts per tab', () => {
        expect(defaultSortForTab('all')).toBe('default')
        expect(defaultSortForTab('idea')).toBe('votes')
        expect(defaultSortForTab('planned')).toBe('votes')
        expect(defaultSortForTab('in_progress')).toBe('votes')
        expect(defaultSortForTab('completed')).toBe('completed_at')
        expect(defaultSortForTab('rejected')).toBe('newest')
        expect(defaultSortForTab('duplicate')).toBe('newest')

        expect(availableSortsForTab('all')).toEqual(['default', 'votes', 'newest', 'completed_at'])
        expect(availableSortsForTab('completed')).toEqual(['completed_at', 'votes', 'newest'])
        expect(availableSortsForTab('idea')).toEqual(['votes', 'newest'])
        expect(availableSortsForTab('rejected')).toEqual(['newest', 'votes'])
    })

    it('sorts ideas/planned/in_progress by pinned, then votes desc, then newer created_at desc', () => {
        const items = [
            makeItem({id: 1, title: 'Low', vote_count: 2, created_at: '2026-11-10T10:00:00Z'}),
            makeItem({id: 2, title: 'Tie Old', vote_count: 5, created_at: '2026-11-01T10:00:00Z'}),
            makeItem({id: 3, title: 'Tie New', vote_count: 5, created_at: '2026-11-08T10:00:00Z'}),
            makeItem({id: 4, title: 'Pinned', vote_count: 0, is_pinned: true, created_at: '2026-09-01T10:00:00Z'}),
            makeItem({id: 5, title: 'Top', vote_count: 10, created_at: '2026-10-01T10:00:00Z'}),
        ]

        const sorted = sortRoadmapItems(items, 'idea')
        expect(sorted.map(x => x.title)).toEqual(['Pinned', 'Top', 'Tie New', 'Tie Old', 'Low'])
        // Input array is not mutated
        expect(items[0].title).toBe('Low')
    })

    it('sorts completed by pinned, then completed_at desc (ignoring updated_at and votes)', () => {
        const items = [
            makeItem({
                id: 1,
                title: 'Old Done High Votes',
                status: 'completed',
                vote_count: 50,
                completed_at: '2026-10-01T10:00:00Z',
                updated_at: '2026-12-20T10:00:00Z',
            }),
            makeItem({
                id: 2,
                title: 'No CompletedAt',
                status: 'completed',
                vote_count: 99,
                completed_at: null,
            }),
            makeItem({
                id: 3,
                title: 'Recent Done',
                status: 'completed',
                vote_count: 1,
                completed_at: '2026-12-15T10:00:00Z',
            }),
            makeItem({
                id: 4,
                title: 'Pinned Done',
                status: 'completed',
                is_pinned: true,
                completed_at: '2026-08-01T10:00:00Z',
            }),
        ]

        expect(sortRoadmapItems(items, 'completed').map(x => x.title)).toEqual([
            'Pinned Done',
            'Recent Done',
            'Old Done High Votes',
            'No CompletedAt',
        ])

        // Manual override to votes works while keeping pinned on top
        expect(sortRoadmapItems(items, 'completed', 'votes').map(x => x.title)).toEqual([
            'Pinned Done',
            'No CompletedAt',
            'Old Done High Votes',
            'Recent Done',
        ])
    })

    it('sorts rejected and duplicate by created_at desc by default', () => {
        const items = [
            makeItem({id: 1, title: 'Old Rej', status: 'rejected', vote_count: 20, created_at: '2026-09-01T10:00:00Z'}),
            makeItem({id: 2, title: 'New Rej', status: 'rejected', vote_count: 1, created_at: '2026-12-01T10:00:00Z'}),
        ]

        expect(sortRoadmapItems(items, 'rejected').map(x => x.title)).toEqual(['New Rej', 'Old Rej'])
        expect(sortRoadmapItems(items, 'rejected', 'votes').map(x => x.title)).toEqual(['Old Rej', 'New Rej'])
    })

    it('sorts all tab by pinned, then active statuses before completed and rejected/duplicate', () => {
        const items = [
            makeItem({id: 1, title: 'Dup', status: 'duplicate', vote_count: 99, created_at: '2026-12-20T10:00:00Z'}),
            makeItem({id: 2, title: 'Rej', status: 'rejected', vote_count: 80, created_at: '2026-12-21T10:00:00Z'}),
            makeItem({id: 3, title: 'Done', status: 'completed', completed_at: '2026-12-10T10:00:00Z'}),
            makeItem({id: 4, title: 'Idea', status: 'idea', vote_count: 15}),
            makeItem({id: 5, title: 'Planned', status: 'planned', vote_count: 4}),
            makeItem({id: 6, title: 'WIP', status: 'in_progress', vote_count: 2}),
            makeItem({id: 7, title: 'Pinned Rej', status: 'rejected', is_pinned: true}),
        ]

        expect(sortRoadmapItems(items, 'all').map(x => x.title)).toEqual([
            'Pinned Rej',
            'WIP',
            'Planned',
            'Idea',
            'Done',
            'Rej',
            'Dup',
        ])
    })
})
