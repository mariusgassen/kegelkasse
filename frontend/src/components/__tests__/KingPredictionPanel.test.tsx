import {beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import React from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import type {Evening, KingPredictionContext} from '@/types.ts'
import {KingPredictionCard, KingPredictionSheet} from '../evening/KingPredictionPanel.tsx'

vi.mock('@/i18n', () => ({useT: () => (k: string) => k}))
vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))
vi.mock('@/components/ui/Toast.tsx', () => ({showToast: vi.fn()}))
vi.mock('@/components/ui/Sheet.tsx', () => ({
    Sheet: ({open, title, children}: { open: boolean; title: string; children: React.ReactNode }) =>
        open ? <div role="dialog" aria-label={title}>{children}</div> : null,
}))

const storeState = {
    user: {id: 1, regular_member_id: 10, role: 'member'} as any,
    regularMembers: [
        {id: 10, name: 'Hans', nickname: 'Hansi', is_active: true, is_guest: false, deactivated_at: null},
        {id: 20, name: 'Franzi', nickname: null, is_active: true, is_guest: false, deactivated_at: null},
        {id: 30, name: 'Gast', nickname: null, is_active: true, is_guest: true, deactivated_at: null},
        {id: 40, name: 'Inaktiv', nickname: null, is_active: false, is_guest: false, deactivated_at: '2025-01-01'},
    ],
}

vi.mock('@/store/app', () => ({
    useAppStore: Object.assign(
        vi.fn((sel: (s: typeof storeState) => unknown) => sel(storeState)),
        {getState: () => storeState},
    ),
}))

const mockApi = vi.hoisted(() => ({
    getEveningKingPrediction: vi.fn(),
    setEveningKingPrediction: vi.fn(),
    deleteEveningKingPrediction: vi.fn(),
    getScheduleKingPrediction: vi.fn(),
    setScheduleKingPrediction: vi.fn(),
    deleteScheduleKingPrediction: vi.fn(),
}))

vi.mock('@/api/client', () => ({api: mockApi}))

const clubState = vi.hoisted(() => ({kingTips: true}))
vi.mock('@/hooks/useClub.ts', () => ({useKingTips: () => clubState.kingTips}))

function renderWithQc(ui: React.ReactElement) {
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
    return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

function makeEvening(overrides: Partial<Evening> = {}): Evening {
    return {
        id: 7,
        date: '2026-04-01T20:00:00Z',
        venue: 'Kegelbahn',
        is_closed: false,
        players: [
            {id: 101, name: 'Hans', nickname: 'Hansi', regular_member_id: 10, is_king: false, team_id: null},
            {id: 102, name: 'Franzi', nickname: null, regular_member_id: 20, is_king: false, team_id: null},
        ],
        teams: [],
        games: [],
        penalty_log: [],
        drink_rounds: [],
        highlights: [],
        ...overrides,
    } as Evening
}

describe('KingPredictionCard & KingPredictionSheet', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storeState.user = {id: 1, regular_member_id: 10, role: 'member'}
        clubState.kingTips = true
    })

    it('stays away, and asks nothing, while the club does not play it', () => {
        clubState.kingTips = false
        renderWithQc(<KingPredictionCard evening={makeEvening()}/>)
        expect(screen.queryByTestId('king-prediction-card')).toBeNull()
        expect(mockApi.getEveningKingPrediction).not.toHaveBeenCalled()
    })

    it('lets a member pick and clear a king tip before the opener starts', async () => {
        const openCtx: KingPredictionContext = {
            evening_id: 7,
            scheduled_evening_id: null,
            locked: false,
            points_per_hit: 3,
            total_tips: 0,
            my_prediction: null,
            actual_king_member_id: null,
            actual_king_name: null,
            predictions: [],
        }
        const savedCtx: KingPredictionContext = {
            ...openCtx,
            total_tips: 1,
            my_prediction: {predicted_member_id: 20, predicted_name: 'Franzi', is_correct: null},
        }
        mockApi.getEveningKingPrediction.mockResolvedValue(openCtx)
        mockApi.setEveningKingPrediction.mockResolvedValue(savedCtx)
        mockApi.deleteEveningKingPrediction.mockResolvedValue(openCtx)

        renderWithQc(<KingPredictionCard evening={makeEvening()}/>)

        const card = await screen.findByTestId('king-prediction-card')
        expect(card).toHaveTextContent('kingTip.openPrompt')

        fireEvent.click(screen.getByRole('button', {name: /kingTip\.pickAction/}))
        const sheet = await screen.findByTestId('king-prediction-sheet')
        expect(sheet).toBeInTheDocument()
        // Current user is sorted first and marked with MeBadge; guest & deactivated members excluded.
        expect(screen.queryByRole('button', {name: 'Gast'})).toBeNull()
        expect(screen.queryByRole('button', {name: 'Inaktiv'})).toBeNull()
        const meBtn = screen.getByRole('button', {name: /Hansi/})
        expect(meBtn).toHaveTextContent('common.me')
        const candidateButtons = sheet.querySelectorAll('button[aria-pressed]')
        expect(candidateButtons[0]).toHaveTextContent('Hansi')

        fireEvent.click(screen.getByRole('button', {name: 'Franzi'}))
        await waitFor(() => expect(mockApi.setEveningKingPrediction).toHaveBeenCalledWith(7, 20))
        await waitFor(() => expect(screen.getByTestId('king-prediction-card')).toHaveTextContent('kingTip.change'))

        // Reopen sheet and clear the tip.
        fireEvent.click(screen.getByRole('button', {name: /kingTip\.change/}))
        const clearBtn = await screen.findByRole('button', {name: 'kingTip.clear'})
        fireEvent.click(clearBtn)
        await waitFor(() => expect(mockApi.deleteEveningKingPrediction).toHaveBeenCalledWith(7))
    })

    it('reveals everyone’s picks and +3 badge once locked with a crowned king', async () => {
        const lockedCtx: KingPredictionContext = {
            evening_id: 7,
            scheduled_evening_id: null,
            locked: true,
            points_per_hit: 3,
            total_tips: 2,
            my_prediction: {predicted_member_id: 20, predicted_name: 'Franzi', is_correct: true},
            actual_king_member_id: 20,
            actual_king_name: 'Franzi',
            predictions: [
                {
                    id: 1,
                    predictor_member_id: 10,
                    predictor_name: 'Hansi',
                    predicted_member_id: 20,
                    predicted_name: 'Franzi',
                    is_correct: true,
                },
                {
                    id: 2,
                    predictor_member_id: 20,
                    predictor_name: 'Franzi',
                    predicted_member_id: 10,
                    predicted_name: 'Hansi',
                    is_correct: false,
                },
            ],
        }
        mockApi.getEveningKingPrediction.mockResolvedValue(lockedCtx)

        renderWithQc(<KingPredictionCard evening={makeEvening({
            games: [{id: 50, name: 'König', is_opener: true, status: 'finished'} as any],
        })}/>)

        const card = await screen.findByTestId('king-prediction-card')
        expect(card).toHaveTextContent('kingTip.actualKing')
        expect(card).toHaveTextContent('Hansi')
        expect(card).toHaveTextContent('Franzi')
        expect(card).toHaveTextContent('+3')
        expect(screen.queryByRole('button', {name: /kingTip\.pickAction|kingTip\.change/})).toBeNull()
    })

    it('stays hidden when locked with zero tips', async () => {
        mockApi.getEveningKingPrediction.mockResolvedValue({
            evening_id: 7,
            scheduled_evening_id: null,
            locked: true,
            points_per_hit: 3,
            total_tips: 0,
            my_prediction: null,
            actual_king_member_id: null,
            actual_king_name: null,
            predictions: [],
        })

        renderWithQc(<KingPredictionCard evening={makeEvening()}/>)
        await waitFor(() => expect(mockApi.getEveningKingPrediction).toHaveBeenCalled())
        expect(screen.queryByTestId('king-prediction-card')).toBeNull()
    })

    it('supports pre-evening tips via schedule endpoints', async () => {
        const schedCtx: KingPredictionContext = {
            evening_id: null,
            scheduled_evening_id: 99,
            locked: false,
            points_per_hit: 3,
            total_tips: 0,
            my_prediction: null,
            actual_king_member_id: null,
            actual_king_name: null,
            predictions: [],
        }
        mockApi.getScheduleKingPrediction.mockResolvedValue(schedCtx)
        mockApi.setScheduleKingPrediction.mockResolvedValue({
            ...schedCtx,
            total_tips: 1,
            my_prediction: {predicted_member_id: 20, predicted_name: 'Franzi', is_correct: null},
        })

        const onClose = vi.fn()
        renderWithQc(<KingPredictionSheet open onClose={onClose} scheduledEveningId={99}/>)

        const sheet = await screen.findByTestId('king-prediction-sheet')
        await screen.findByText('kingTip.noTipsYet')
        expect(sheet).toHaveTextContent('kingTip.noTipsYet')

        fireEvent.click(screen.getByRole('button', {name: 'Franzi'}))
        await waitFor(() => expect(mockApi.setScheduleKingPrediction).toHaveBeenCalledWith(99, 20))
        expect(onClose).toHaveBeenCalled()
    })

    it('invalidates the prediction query and shows localized locked notice on 409', async () => {
        const {showToast} = await import('@/components/ui/Toast.tsx')
        const openCtx: KingPredictionContext = {
            evening_id: 7,
            scheduled_evening_id: null,
            locked: false,
            points_per_hit: 3,
            total_tips: 0,
            my_prediction: null,
            actual_king_member_id: null,
            actual_king_name: null,
            predictions: [],
        }
        const lockedAfter: KingPredictionContext = {
            ...openCtx,
            locked: true,
        }
        mockApi.getEveningKingPrediction
            .mockResolvedValueOnce(openCtx)
            .mockResolvedValueOnce(lockedAfter)
        mockApi.setEveningKingPrediction.mockRejectedValueOnce(Object.assign(new Error('locked'), {status: 409}))

        renderWithQc(<KingPredictionSheet open onClose={vi.fn()} eveningId={7}/>)
        await screen.findByText('kingTip.noTipsYet')

        fireEvent.click(screen.getByRole('button', {name: 'Franzi'}))
        await waitFor(() => expect(showToast).toHaveBeenCalledWith('kingTip.lockedNotice', 'error'))
        await screen.findByText('kingTip.lockedNotice')
    })
})
