import {describe, it, expect, vi, beforeEach} from 'vitest'
import {render, screen, fireEvent, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {AuditLogTab, diffSnapshotKeys} from '../club/AuditLogTab'
import type {AuditLogListResponse} from '@/types'

vi.mock('@/i18n', () => ({
    useT: () => (key: string) => key,
    useI18n: <T,>(selector: (s: {locale: string}) => T) => selector({locale: 'de'}),
}))
vi.mock('@/lib/design', () => ({useUiDesign: () => 'new'}))
vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))

const mockListAuditLog = vi.fn()
const mockExportAuditLog = vi.fn()

vi.mock('@/api/client.ts', () => ({
    api: {
        listAuditLog: (...args: unknown[]) => mockListAuditLog(...args),
        exportAuditLog: (...args: unknown[]) => mockExportAuditLog(...args),
    },
}))

function renderTab() {
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
    return render(
        <QueryClientProvider client={qc}>
            <AuditLogTab/>
        </QueryClientProvider>,
    )
}

const sampleResponse: AuditLogListResponse = {
    total: 2,
    limit: 50,
    offset: 0,
    actors: [{id: 1, name: 'Cheffe'}],
    items: [
        {
            id: 10,
            club_id: 1,
            actor_user_id: 1,
            actor_name: 'Cheffe',
            category: 'treasury',
            action: 'payment.update',
            entity_type: 'member_payment',
            entity_id: 42,
            summary: 'Buchung Lukas geändert: 10,00 € → 15,00 €',
            before_data: {amount: 10, note: 'Alt'},
            after_data: {amount: 15, note: 'Alt'},
            created_at: '2026-12-13T20:00:00+00:00',
        },
        {
            id: 11,
            club_id: 1,
            actor_user_id: 1,
            actor_name: 'Cheffe',
            category: 'settings',
            action: 'settings.update',
            entity_type: 'club_settings',
            entity_id: 1,
            summary: 'Vereinseinstellungen aktualisiert',
            before_data: {home_venue: 'Alte Bahn'},
            after_data: {home_venue: 'Neue Bahn'},
            created_at: '2026-12-13T19:00:00+00:00',
        },
    ],
}

describe('AuditLogTab', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockListAuditLog.mockResolvedValue(sampleResponse)
        mockExportAuditLog.mockResolvedValue(undefined)
    })

    it('diffs before and after snapshot keys cleanly', () => {
        const diff = diffSnapshotKeys({amount: 10, note: 'Same'}, {amount: 20, note: 'Same'})
        expect(diff).toEqual([
            {key: 'amount', before: '10', after: '20', changed: true},
            {key: 'note', before: 'Same', after: 'Same', changed: false},
        ])
    })

    it('renders entries, opens detail sheet with before/after diff, and triggers CSV export', async () => {
        renderTab()
        expect(await screen.findByText('Buchung Lukas geändert: 10,00 € → 15,00 €')).toBeInTheDocument()

        fireEvent.click(screen.getByTestId('audit-entry-10'))
        expect(screen.getByText('auditLog.detailTitle')).toBeInTheDocument()
        expect(screen.getByText('10')).toBeInTheDocument()
        expect(screen.getByText('15')).toBeInTheDocument()

        fireEvent.click(screen.getByTestId('audit-export-btn'))
        await waitFor(() => {
            expect(mockExportAuditLog).toHaveBeenCalledWith({})
        })
    })

    it('filters by category, search, actor, and resets filters', async () => {
        renderTab()
        await screen.findByTestId('audit-entry-10')

        fireEvent.click(screen.getByRole('button', {name: /auditLog\.category\.treasury/}))
        await waitFor(() => {
            expect(mockListAuditLog).toHaveBeenLastCalledWith(expect.objectContaining({category: 'treasury'}))
        })

        fireEvent.change(screen.getByPlaceholderText('auditLog.searchPlaceholder'), {target: {value: 'Lukas'}})
        await waitFor(() => {
            expect(mockListAuditLog).toHaveBeenLastCalledWith(expect.objectContaining({
                category: 'treasury',
                search: 'Lukas',
            }))
        })

        fireEvent.click(screen.getByRole('button', {name: 'auditLog.filtersReset'}))
        await waitFor(() => {
            expect(mockListAuditLog).toHaveBeenLastCalledWith({limit: 50, offset: 0})
        })
    })

    it('paginates with offset instead of raising limit above 200', async () => {
        mockListAuditLog
            .mockResolvedValueOnce({
                ...sampleResponse,
                total: 75,
            })
            .mockResolvedValueOnce({
                ...sampleResponse,
                total: 75,
                offset: 50,
                items: [{
                    ...sampleResponse.items[0],
                    id: 99,
                    summary: 'Zweite Seite Eintrag',
                }],
            })

        renderTab()
        await screen.findByTestId('audit-entry-10')

        fireEvent.click(screen.getByRole('button', {name: 'auditLog.loadMore'}))
        await waitFor(() => {
            expect(mockListAuditLog).toHaveBeenLastCalledWith({limit: 50, offset: 2})
        })
        expect(await screen.findByText('Zweite Seite Eintrag')).toBeInTheDocument()
    })
})
