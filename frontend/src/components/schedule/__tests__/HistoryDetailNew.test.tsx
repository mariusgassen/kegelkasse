import {fireEvent, render, screen, within} from '@testing-library/react'
import {describe, expect, it, vi} from 'vitest'
import {HistoryDetailNew} from '../HistoryDetailNew'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
vi.mock('@/components/ai/AiRecapButton.tsx', () => ({AiRecapButton: () => null}))

const DETAIL = {
    id: 1, date: '2026-03-10T19:00:00', games: [], drink_rounds: [], highlights: [], teams: [],
    players: [
        {id: 11, name: 'Hans', is_king: false, regular_member_id: 1},
        {id: 12, name: 'Klaus', is_king: false, regular_member_id: 2},
    ],
    penalty_log: [
        {id: 1, player_id: 11, player_name: 'Hans', penalty_type_name: 'Klingel', icon: '🔔', amount: 9, mode: 'euro', unit_amount: null},
        {id: 2, player_id: 12, player_name: 'Klaus', penalty_type_name: 'Pudel', icon: '🐩', amount: 2, mode: 'euro', unit_amount: null},
    ],
} as any
const GUEST = {id: 1, is_guest: true, deactivated_at: null, joined_at: null}

const show = (memberId: number | null, guests: any = {cap: null, members: []}) => render(
    <HistoryDetailNew detail={DETAIL} title="Abend" actions={[]} sharing={false} onShare={() => {}} timeline={null}
                      memberId={memberId} guests={guests}/>)

describe('HistoryDetailNew', () => {
    it('puts my penalties first and marks me in the list', () => {
        const {container} = show(1)
        const block = container.querySelector('section')!
        expect(block).toBe(container.firstElementChild!.firstElementChild)
        expect(within(block).getByText('🔔 Klingel')).toBeInTheDocument()
        expect(within(block).queryByText(/Pudel/)).toBeNull()
        expect(screen.getAllByText('common.me')).toHaveLength(1)
        expect(screen.getByText('common.me').parentElement).toHaveTextContent('Hans')
    })

    it('shows the same capped amount in my block and in the list', () => {
        const {container} = show(1, {cap: 5, members: [GUEST]})
        const block = container.querySelector('section')!
        expect(within(block).getByText(/^5,00/)).toBeInTheDocument()
        expect(within(block).getByText('history.guestCap').nextSibling).toHaveTextContent('−4,00')
        expect(screen.getAllByText(/^5,00/)).toHaveLength(2)
        expect(screen.getByText(/^7,00/)).toBeInTheDocument()
    })

    it('offers to add a forgotten penalty, also when none was booked', () => {
        const onAddPenalty = vi.fn()
        render(<HistoryDetailNew detail={{...DETAIL, penalty_log: []}} title="Abend" actions={[]} sharing={false}
                                 onShare={() => {}} timeline={null} memberId={null}
                                 guests={{cap: null, members: []}} onAddPenalty={onAddPenalty}/>)
        fireEvent.click(screen.getByRole('button', {name: 'history.addPenalty'}))
        expect(onAddPenalty).toHaveBeenCalled()
    })

    it.each([[3], [null]])('has no block for member %s', (memberId) => {
        const {container} = show(memberId)
        expect(container.querySelector('section')).toBeNull()
        expect(screen.queryByText('common.me')).toBeNull()
    })
})
