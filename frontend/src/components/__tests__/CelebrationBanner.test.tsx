import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {render, screen, fireEvent, waitFor} from '@testing-library/react'
import {
    BirthdayRoundSheet,
    CelebrationBanner,
    ScheduleCelebrationNote,
    defaultCelebrationRoundVariety,
    formatCelebrationLine,
    hasCelebrationRound,
} from '../evening/CelebrationBanner'
import type {CelebrationItem, Evening} from '@/types'

vi.mock('@/i18n', () => ({
    useT: () => (key: string) => {
        const map: Record<string, string> = {
            'celebration.bannerTitleToday': 'Alles Gute!',
            'celebration.bannerTitleBirthday': 'Alles Gute zum Geburtstag!',
            'celebration.bannerTitleAnniversary': 'Herzlichen Glückwunsch zum Vereinsjubiläum!',
            'celebration.bannerTitleEvening': 'Was zu feiern!',
            'celebration.birthdayToday': '{name} hat heute Geburtstag!',
            'celebration.birthdayRecent': '{name} hatte am {date} Geburtstag',
            'celebration.birthdayUpcoming': '{name} hat am {date} Geburtstag',
            'celebration.anniversaryToday': '{name}: {years} Jahre im Verein!',
            'celebration.anniversaryDate': '{name}: {years} Jahre im Verein ({date})',
            'celebration.scheduleReminder': 'Anstehende Glückwünsche:',
            'celebration.roundButton': 'Geburtstagsrunde',
            'celebration.anniversaryRoundButton': 'Jubiläumsrunde',
            'celebration.roundTitle': 'Geburtstagsrunde buchen',
            'celebration.anniversaryRoundTitle': 'Jubiläumsrunde buchen',
            'celebration.roundCelebrant': 'Anlass / Jubilar',
            'celebration.roundVariety': 'Bezeichnung / Sorte',
            'celebration.birthdayRoundVariety': 'Geburtstagsrunde · {name}',
            'celebration.anniversaryRoundVariety': 'Jubiläumsrunde · {name}',
            'celebration.roundParticipants': 'Wer trinkt mit?',
            'celebration.roundBooked': 'Geburtstagsrunde gebucht!',
            'celebration.anniversaryRoundBooked': 'Jubiläumsrunde gebucht!',
            'celebration.roundAlreadyBooked': 'Runde bereits gebucht',
            'drinks.title': 'Getränke',
            'drinks.beer': 'Bier',
            'drinks.shots': 'Schnaps',
            'action.cancel': 'Abbrechen',
            'action.saving': 'Speichern…',
            'capture.bookRound': 'Runde buchen',
        }
        return map[key] ?? key
    },
}))

const mockAddDrinkRound = vi.fn()
vi.mock('@/api/client.ts', () => ({
    api: {
        addDrinkRound: (...args: unknown[]) => mockAddDrinkRound(...args),
    },
}))

const mockShowToast = vi.fn()
vi.mock('@/components/ui/Toast.tsx', () => ({
    showToast: (...args: unknown[]) => mockShowToast(...args),
}))

vi.mock('@/utils/error.ts', () => ({
    toastError: vi.fn(),
}))

const birthdayItem: CelebrationItem = {
    kind: 'birthday',
    member_id: 1,
    member_name: 'Max',
    date: '2026-05-10',
    month: 5,
    day: 10,
    is_today: true,
    years: null,
    is_milestone: false,
}

const anniversaryItem: CelebrationItem = {
    kind: 'anniversary',
    member_id: 2,
    member_name: 'Anna',
    date: '2026-05-15',
    month: 5,
    day: 15,
    is_today: false,
    years: 10,
    is_milestone: true,
}

function makeEvening(overrides: Partial<Evening> = {}): Evening {
    return {
        id: 7,
        date: '2026-05-15',
        venue: 'Stammbahn',
        note: null,
        is_closed: false,
        ended_at: null,
        season_closed: false,
        players: [
            {id: 10, name: 'Max', nickname: null, regular_member_id: 1, team_id: null, is_king: false},
            {id: 11, name: 'Anna', nickname: null, regular_member_id: 2, team_id: null, is_king: false},
        ],
        teams: [],
        penalty_log: [],
        games: [],
        drink_rounds: [],
        highlights: [],
        ...overrides,
    }
}

describe('CelebrationBanner helpers & components', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockAddDrinkRound.mockResolvedValue({id: 55, drink_type: 'shots'})
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    it('formats birthday and anniversary lines without exposing birth year', () => {
        const t = ((k: string) => {
            const m: Record<string, string> = {
                'celebration.birthdayToday': '{name} hat heute Geburtstag!',
                'celebration.birthdayRecent': '{name} hatte am {date} Geburtstag',
                'celebration.birthdayUpcoming': '{name} hat am {date} Geburtstag',
                'celebration.anniversaryToday': '{name}: {years} Jahre im Verein!',
                'celebration.anniversaryDate': '{name}: {years} Jahre im Verein ({date})',
                'celebration.birthdayRoundVariety': 'Geburtstagsrunde · {name}',
                'celebration.anniversaryRoundVariety': 'Jubiläumsrunde · {name}',
            }
            return m[k] ?? k
        }) as never

        expect(formatCelebrationLine(birthdayItem, t, 'today')).toBe('Max hat heute Geburtstag!')
        expect(formatCelebrationLine({...birthdayItem, is_today: false}, t, 'evening')).toBe('Max hatte am 10.05. Geburtstag')
        expect(formatCelebrationLine({...birthdayItem, is_today: false}, t, 'schedule')).toBe('Max hat am 10.05. Geburtstag')
        expect(formatCelebrationLine(anniversaryItem, t, 'schedule')).toBe('Anna: 10 Jahre im Verein (15.05.)')
        expect(defaultCelebrationRoundVariety(birthdayItem, t)).toBe('Geburtstagsrunde · Max')
        expect(defaultCelebrationRoundVariety(anniversaryItem, t)).toBe('Jubiläumsrunde · Anna')
    })

    it('detects an already booked celebration round by variety', () => {
        expect(hasCelebrationRound([], birthdayItem)).toBe(false)
        expect(hasCelebrationRound([
            {id: 1, drink_type: 'beer', variety: 'Geburtstagsrunde · Max', participant_ids: [10], client_timestamp: 1},
        ], birthdayItem)).toBe(true)
    })

    it('renders schedule note only when celebrations are present', () => {
        const {rerender} = render(<ScheduleCelebrationNote celebrations={[]}/>)
        expect(screen.queryByTestId('schedule-celebrations')).not.toBeInTheDocument()

        rerender(<ScheduleCelebrationNote celebrations={[birthdayItem, anniversaryItem]}/>)
        expect(screen.getByTestId('schedule-celebrations')).toBeInTheDocument()
        expect(screen.getByText('Max hat heute Geburtstag!')).toBeInTheDocument()
        expect(screen.getByText('Anna: 10 Jahre im Verein (15.05.)')).toBeInTheDocument()
    })

    it('switches celebrant & drink type in BirthdayRoundSheet and submits', async () => {
        const onBooked = vi.fn()
        render(
            <BirthdayRoundSheet
                evening={makeEvening()}
                celebrations={[birthdayItem, anniversaryItem]}
                onClose={vi.fn()}
                onBooked={onBooked}
            />,
        )

        fireEvent.click(screen.getAllByRole('button', {name: /Anna/})[0])
        fireEvent.click(screen.getByRole('button', {name: /Schnaps/}))
        fireEvent.click(screen.getByRole('button', {name: 'Runde buchen'}))

        await waitFor(() => {
            expect(mockAddDrinkRound).toHaveBeenCalledWith(7, expect.objectContaining({
                drink_type: 'shots',
                variety: 'Jubiläumsrunde · Anna',
                participant_ids: [10, 11],
            }))
        })
        const payload = mockAddDrinkRound.mock.calls[0][1] as {client_timestamp: number}
        expect(payload.client_timestamp).toBeGreaterThan(1_000_000_000_000)
        expect(mockShowToast).toHaveBeenCalledWith('Jubiläumsrunde gebucht!')
        expect(onBooked).toHaveBeenCalled()
    })

    it('hides round CTA when evening is closed', () => {
        render(
            <CelebrationBanner
                celebrations={[birthdayItem]}
                mode="evening"
                evening={makeEvening({is_closed: true})}
            />,
        )
        expect(screen.getByTestId('celebration-banner')).toBeInTheDocument()
        expect(screen.queryByTestId('celebration-round-btn')).not.toBeInTheDocument()
    })
})
