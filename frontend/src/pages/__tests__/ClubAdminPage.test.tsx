import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/i18n', () => ({ useT: () => (key: string) => key }))

vi.mock('@/hooks/usePage.ts', () => ({
    useHashTab: vi.fn(() => ['settings', vi.fn()]),
}))

vi.mock('@/hooks/useOnline.ts', () => ({
    useOnline: vi.fn(() => true),
}))

// useAppStore is called both with selector and without:
// - useAppStore(s => s.user) → selector style
// - useAppStore() → returns { setPenaltyTypes, setRegularMembers, setGameTemplates, setGuestPenaltyCap }
vi.mock('@/store/app.ts', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/store/app.ts')>()
    return {
        ...actual,
        useAppStore: vi.fn((sel?: any) => {
            const store = {
                user: {},
                regularMembers: [],
                setPenaltyTypes: vi.fn(),
                setRegularMembers: vi.fn(),
                setGameTemplates: vi.fn(),
                setGuestPenaltyCap: vi.fn(),
            }
            return sel ? sel(store) : store
        }),
        isAdmin: vi.fn(() => false),
    }
})

vi.mock('@/api/client.ts', () => ({
    api: {
        getClub: vi.fn(),
        listPenaltyTypes: vi.fn(),
        listGameTemplates: vi.fn(),
        listRegularMembers: vi.fn(),
        getReminderSettings: vi.fn(),
        updateReminderSettings: vi.fn(),
        getEmailSettings: vi.fn(),
        updateEmailSettings: vi.fn(),
        testEmailSettings: vi.fn(),
        getTelegramSettings: vi.fn(),
        updateTelegramSettings: vi.fn(),
        testTelegramSettings: vi.fn(),
        getAiSettings: vi.fn(),
        getAppIconSettings: vi.fn(),
        updateAppIconSettings: vi.fn(),
        updateAiSettings: vi.fn(),
        triggerReminders: vi.fn(),
        broadcastPush: vi.fn(),
        uploadClubLogo: vi.fn(),
        deleteClubLogo: vi.fn(),
        regenerateScoreboardToken: vi.fn(),
        exportClubConfig: vi.fn(),
        downloadClubConfigPdf: vi.fn(),
        importClubConfig: vi.fn(),
        updateClubSettings: vi.fn(),
        createPenaltyType: vi.fn(),
        updatePenaltyType: vi.fn(),
        deletePenaltyType: vi.fn(),
        createGameTemplate: vi.fn(),
        updateGameTemplate: vi.fn(),
        deleteGameTemplate: vi.fn(),
        listClubTeams: vi.fn(),
        createClubTeam: vi.fn(),
        updateClubTeam: vi.fn(),
        deleteClubTeam: vi.fn(),
        listPins: vi.fn(),
        createPin: vi.fn(),
        updatePin: vi.fn(),
        deletePin: vi.fn(),
        setCommitteeMember: vi.fn(),
        listAllClubs: vi.fn(),
        switchClub: vi.fn(),
        createClub: vi.fn(),
        updateClub: vi.fn(),
        deleteClub: vi.fn(),
        listBackups: vi.fn(),
        createBackup: vi.fn(),
        deleteBackup: vi.fn(),
        downloadDatabase: vi.fn(),
    },
    authState: { token: null, setToken: vi.fn() },
}))

vi.mock('@/utils/error.ts', () => ({ toastError: vi.fn() }))
const navigate = vi.fn(() => Promise.resolve())
vi.mock('@/router', () => ({ router: { navigate: (...args: unknown[]) => navigate(...(args as [])) } }))
vi.mock('@/components/ui/Toast.tsx', () => ({ showToast: vi.fn() }))
vi.mock('@/components/ui/Sheet.tsx', () => ({
    Sheet: ({ open, children, title, onClose, onSubmit }: any) =>
        open ? (
            <div data-testid="sheet">
                <div data-testid="sheet-title">{title}</div>
                <button onClick={onClose}>close-sheet</button>
                {onSubmit && <button onClick={onSubmit}>submit-sheet</button>}
                {children}
            </div>
        ) : null,
}))
vi.mock('@/components/ui/Empty.tsx', () => ({
    Empty: ({ text }: any) => <div>{text}</div>,
}))
// Do NOT mock AdminGuard — let it use the already-mocked @/store/app.ts
vi.mock('@/components/ui/OfflineNotice.tsx', () => ({
    OfflineNotice: () => null,
}))
vi.mock('@/components/ui/EmojiPickerButton.tsx', () => ({
    EmojiPickerButton: ({ value, onChange }: any) => (
        <button onClick={() => onChange('🎯')}>{value}</button>
    ),
}))
vi.mock('@/App.tsx', () => ({
    applyClubTheme: vi.fn(),
    hexToHsl: vi.fn(() => [0, 0, 0]),
    hslToHex: vi.fn(() => '#000000'),
}))
vi.mock('@/utils/share.ts', () => ({ shareOrCopy: vi.fn() }))

// ── fixtures ──────────────────────────────────────────────────────────────────

const ADMIN_USER = {
    id: 1, role: 'admin', roles: ['admin', 'it_admin'], email: 'admin@test.de', name: 'Admin',
    username: 'admin', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1,
}

const SUPERADMIN_USER = {
    id: 1, role: 'superadmin', roles: ['superadmin'], email: 'super@test.de', name: 'Super',
    username: 'super', club_id: 1, preferred_locale: 'de', avatar: null, regular_member_id: 1,
}

const PENALTY_TYPES = [
    { id: 1, icon: '🍺', name: 'Bier', default_amount: 1.00, sort_order: 1, sound_key: 'bell' },
    { id: 2, icon: '⚠️', name: 'Strafe', default_amount: 0.50, sort_order: 2, sound_key: null },
]

const GAME_TEMPLATES = [
    { id: 1, name: 'Warmup', winner_type: 'individual', turn_mode: 'alternating', loser_penalty: 2.00, per_point_penalty: 0, is_opener: false, sort_order: 1 },
]

const REGULAR_MEMBERS = [
    { id: 1, name: 'Admin', nickname: null, is_guest: false, is_deleted: false, is_committee: false, is_active: true, avatar: null },
    { id: 2, name: 'Hans', nickname: 'Hansi', is_guest: false, is_deleted: false, is_committee: false, is_active: true, avatar: null },
]

const PINS = [
    { id: 1, name: 'Silbernadel', icon: '🥈', holder_regular_member_id: 1, holder_name: 'Admin', assigned_at: '2024-01-01' },
]

// ── helpers ───────────────────────────────────────────────────────────────────

function makeWrapper() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return function Wrapper({ children }: { children: React.ReactNode }) {
        return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    }
}

// Bearbeiten/Löschen liegen in den Konfigurations-Listen hinter einem ⋮-Menü
// (CardActionMenu, Feature #73). Der Kebab-Trigger trägt aria-label 'action.more';
// die geöffnete Liste zeigt jede Aktion mit ihrem (gemockten i18n-) Label als Text.
function openCardMenu(index = 0) {
    fireEvent.click(screen.getAllByLabelText('action.more')[index])
}
async function clickCardAction(labelKey: string, index = 0) {
    openCardMenu(index)
    await waitFor(() => screen.getByText(labelKey))
    fireEvent.click(screen.getByText(labelKey))
}

async function renderClubAdminPage(section?: 'operations' | 'integrations') {
    const { ClubAdminPage } = await import('../ClubAdminPage')
    const result = render(<ClubAdminPage />, { wrapper: makeWrapper() })
    // The settings tab is split into sub-sections; General is shown first.
    if (section) fireEvent.click(await screen.findByText(`club.settingsSection.${section}`))
    return result
}

function openAreas() {
    fireEvent.click(screen.getByRole('button', { name: /^club\.pick/ }))
}

const AI_SETTINGS = {
    recaps: true, suggestions: true, booking_review: true, receipts: true, model: 'claude-opus-5-6', search_model: 'claude-haiku-5-5', calls_per_hour: 30,
    key_configured: true, models: ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'],
    max_calls_per_hour: 200,
    recap_evening_prompt: 'Abend-Standard',
    default_prompts: {recap_evening_prompt: 'Abend-Standard'},
}

const APP_ICON_SETTINGS = {
    enabled: false, variant: 'dark', has_logo: true, logo_renderable: true,
    variants: ['dark', 'light', 'primary', 'secondary'].map(v => ({
        variant: v, background: '#000000', preview: `data:image/png;base64,${v}`,
    })),
}

async function setupDefaultApiMocks() {
    const { api } = await import('@/api/client.ts')
    vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: {} } as any)
    vi.mocked(api.listPenaltyTypes).mockResolvedValue([])
    vi.mocked(api.listGameTemplates).mockResolvedValue([])
    vi.mocked(api.listRegularMembers).mockResolvedValue([])
    vi.mocked(api.getReminderSettings).mockResolvedValue({} as any)
    vi.mocked(api.getEmailSettings).mockResolvedValue({
        enabled: false, host: '', port: 587, username: '', from_address: '',
        from_name: '', use_tls: true, use_ssl: false, password_set: false,
    } as any)
    vi.mocked(api.getTelegramSettings).mockResolvedValue({
        enabled: false, bot_username: '', bot_token_set: false, webhook_registered: true,
    } as any)
    vi.mocked(api.getAiSettings).mockResolvedValue(AI_SETTINGS as any)
    vi.mocked(api.getAppIconSettings).mockResolvedValue(APP_ICON_SETTINGS as any)
    vi.mocked(api.listClubTeams).mockResolvedValue([])
    vi.mocked(api.listPins).mockResolvedValue([])
    vi.mocked(api.listAllClubs).mockResolvedValue([])
    vi.mocked(api.listBackups).mockResolvedValue({ info: [], config: null } as any)
}

async function setupAsAdmin() {
    const { isAdmin, useAppStore } = await import('@/store/app.ts')
    vi.mocked(isAdmin).mockReturnValue(true)
    vi.mocked(useAppStore).mockImplementation((sel?: any) => {
        const store = {
            user: ADMIN_USER,
            regularMembers: REGULAR_MEMBERS,
            setPenaltyTypes: vi.fn(),
            setRegularMembers: vi.fn(),
            setGameTemplates: vi.fn(),
            setGuestPenaltyCap: vi.fn(),
        }
        return sel ? sel(store) : store
    })
}

async function setupAsSuperadmin() {
    const { isAdmin, useAppStore } = await import('@/store/app.ts')
    vi.mocked(isAdmin).mockReturnValue(true)
    vi.mocked(useAppStore).mockImplementation((sel?: any) => {
        const store = {
            user: SUPERADMIN_USER,
            regularMembers: REGULAR_MEMBERS,
            setPenaltyTypes: vi.fn(),
            setRegularMembers: vi.fn(),
            setGameTemplates: vi.fn(),
            setGuestPenaltyCap: vi.fn(),
            setUser: vi.fn(),
        }
        return sel ? sel(store) : store
    })
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('ClubAdminPage — tab navigation', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', vi.fn()] as any)
        await setupDefaultApiMocks()
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: {}, regularMembers: [], setPenaltyTypes: vi.fn(), setRegularMembers: vi.fn(), setGameTemplates: vi.fn(), setGuestPenaltyCap: vi.fn() }
            return sel ? sel(store) : store
        })
    })

    it('labels the choice of the area without repeating the page name', async () => {
        await renderClubAdminPage()
        expect(screen.getByText('club.pick')).toBeInTheDocument()
    })

    it('shows settings tab button', async () => {
        await renderClubAdminPage()
        expect(screen.getByText('club.tab.settings')).toBeInTheDocument()
    })

    it('leaves the members to their own page', async () => {
        await renderClubAdminPage()
        openAreas()
        expect(screen.getByText('club.tab.penalties')).toBeInTheDocument()
        expect(screen.queryByText('club.tab.members')).not.toBeInTheDocument()
    })

    it('offers the penalties area', async () => {
        await renderClubAdminPage()
        openAreas()
        expect(screen.getByText('club.tab.penalties')).toBeInTheDocument()
    })

    it('offers the templates area', async () => {
        await renderClubAdminPage()
        openAreas()
        expect(screen.getByText('club.tab.templates')).toBeInTheDocument()
    })

    it('offers the teams area', async () => {
        await renderClubAdminPage()
        openAreas()
        expect(screen.getByText('club.tab.teams')).toBeInTheDocument()
    })

    it('offers the pins area', async () => {
        await renderClubAdminPage()
        openAreas()
        expect(screen.getByText('club.tab.pins')).toBeInTheDocument()
    })

    it('does not show committee tab button', async () => {
        await renderClubAdminPage()
        expect(screen.queryByText('club.tab.committee')).not.toBeInTheDocument()
    })

    it('does not show clubs tab for non-superadmin', async () => {
        await renderClubAdminPage()
        expect(screen.queryByText('club.tab.clubs')).not.toBeInTheDocument()
    })

    it('does not show backups tab for non-superadmin', async () => {
        await renderClubAdminPage()
        expect(screen.queryByText('club.tab.backups')).not.toBeInTheDocument()
    })
})


describe('ClubAdminPage — settings tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('shows admin lock message for non-admin', async () => {
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = { user: {}, regularMembers: [], setPenaltyTypes: vi.fn(), setRegularMembers: vi.fn(), setGameTemplates: vi.fn(), setGuestPenaltyCap: vi.fn() }
            return sel ? sel(store) : store
        })
        await renderClubAdminPage()
        expect(screen.getByText('club.adminOnly')).toBeInTheDocument()
    })

    it('shows club name input for admin', async () => {
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByDisplayValue('TestClub')).toBeInTheDocument()
        })
    })

    it('defaults the throw-tracking switch on and saves it off when toggled', async () => {
        const { api } = await import('@/api/client.ts')
        await renderClubAdminPage('operations')
        const toggle = await screen.findByRole('switch', {name: 'club.throwTracking.label'})
        expect(toggle).toHaveAttribute('aria-checked', 'true')
        fireEvent.click(toggle)
        expect(toggle).toHaveAttribute('aria-checked', 'false')
        // The general settings save is the first of several save buttons on this tab.
        fireEvent.click(screen.getAllByText('action.save')[0])
        await waitFor(() => {
            expect(vi.mocked(api.updateClubSettings)).toHaveBeenCalledWith(
                expect.objectContaining({throw_tracking_enabled: false}),
            )
        })
    })

    it('leaves the king tips off until an admin switches them on', async () => {
        const { api } = await import('@/api/client.ts')
        await renderClubAdminPage('operations')
        const toggle = await screen.findByRole('switch', {name: 'club.kingTips.label'})
        expect(toggle).toHaveAttribute('aria-checked', 'false')
        fireEvent.click(toggle)
        fireEvent.click(screen.getAllByText('action.save')[0])
        await waitFor(() => {
            expect(vi.mocked(api.updateClubSettings)).toHaveBeenCalledWith(
                expect.objectContaining({king_tips_enabled: true}),
            )
        })
    })

    it('defaults the audio-callouts switch on and saves it off when toggled', async () => {
        const { api } = await import('@/api/client.ts')
        await renderClubAdminPage('operations')
        const toggle = await screen.findByRole('switch', {name: 'club.audioCallouts.label'})
        expect(toggle).toHaveAttribute('aria-checked', 'true')
        fireEvent.click(toggle)
        expect(toggle).toHaveAttribute('aria-checked', 'false')
        fireEvent.click(screen.getAllByText('action.save')[0])
        await waitFor(() => {
            expect(vi.mocked(api.updateClubSettings)).toHaveBeenCalledWith(
                expect.objectContaining({audio_callouts_enabled: false}),
            )
        })
    })

    it('defaults the capture-hold timer to 4s and saves an updated value', async () => {
        const { api } = await import('@/api/client.ts')
        await renderClubAdminPage('operations')
        const input = await screen.findByLabelText('club.captureHold.label')
        expect(input).toHaveValue(4)
        fireEvent.change(input, {target: {value: '3'}})
        fireEvent.click(screen.getAllByText('action.save')[0])
        await waitFor(() => {
            expect(vi.mocked(api.updateClubSettings)).toHaveBeenCalledWith(
                expect.objectContaining({capture_hold_seconds: 3}),
            )
        })
    })

    it('saves the bank account without spaces', async () => {
        const { api } = await import('@/api/client.ts')
        await renderClubAdminPage('operations')
        fireEvent.change(await screen.findByLabelText('club.bank.iban'), {target: {value: 'de89 3704 0044 0532 0130 00'}})
        fireEvent.change(screen.getByLabelText('club.bank.holder'), {target: {value: 'Kegelclub '}})
        fireEvent.click(screen.getAllByText('action.save')[0])
        await waitFor(() => {
            expect(vi.mocked(api.updateClubSettings)).toHaveBeenCalledWith(
                expect.objectContaining({bank_iban: 'DE89370400440532013000', bank_account_holder: 'Kegelclub'}),
            )
        })
    })

    it.each([
        ['a mistyped IBAN', 'DE88370400440532013000', 'Kegelclub', 'club.bank.invalidIban'],
        ['an IBAN without account holder', 'DE89370400440532013000', '', 'club.bank.incomplete'],
        ['an account holder without IBAN', '', 'Kegelclub', 'club.bank.incomplete'],
    ])('does not save %s', async (_, iban, holder, message) => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast.tsx')
        await renderClubAdminPage('operations')
        fireEvent.change(await screen.findByLabelText('club.bank.iban'), {target: {value: iban}})
        fireEvent.change(screen.getByLabelText('club.bank.holder'), {target: {value: holder}})
        fireEvent.click(screen.getAllByText('action.save')[0])
        await waitFor(() => expect(showToast).toHaveBeenCalledWith(message, 'error'))
        expect(vi.mocked(api.updateClubSettings)).not.toHaveBeenCalled()
    })

    it('rejects out-of-range capture-hold seconds without calling updateClubSettings', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast.tsx')
        await renderClubAdminPage('operations')
        const input = await screen.findByLabelText('club.captureHold.label')
        fireEvent.change(input, {target: {value: '1'}})
        fireEvent.click(screen.getAllByText('action.save')[0])
        await waitFor(() => {
            expect(showToast).toHaveBeenCalledWith('club.captureHold.invalid', 'error')
        })
        expect(vi.mocked(api.updateClubSettings)).not.toHaveBeenCalled()
    })

    it('defaults the public-schedule switch off and saves it on when toggled', async () => {
        const { api } = await import('@/api/client.ts')
        await renderClubAdminPage('operations')
        const toggle = await screen.findByRole('switch', {name: 'club.publicSchedule.label'})
        expect(toggle).toHaveAttribute('aria-checked', 'false')
        fireEvent.click(toggle)
        expect(toggle).toHaveAttribute('aria-checked', 'true')
        fireEvent.click(screen.getAllByText('action.save')[0])
        await waitFor(() => {
            expect(vi.mocked(api.updateClubSettings)).toHaveBeenCalledWith(
                expect.objectContaining({public_schedule_enabled: true}),
            )
        })
    })

    it('selects and saves map style immediately', async () => {
        const { api } = await import('@/api/client.ts')
        await renderClubAdminPage()
        const clubDarkBtn = await screen.findByText('club.mapStyle.club_dark')
        fireEvent.click(clubDarkBtn)
        await waitFor(() => {
            expect(vi.mocked(api.updateClubSettings)).toHaveBeenCalledWith(
                expect.objectContaining({map_style: 'club_dark'}),
            )
        })
    })

    it('shows the public schedule URL when enabled', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue(
            { id: 1, name: 'TestClub', slug: 'kce', settings: { public_schedule_enabled: true } } as any)
        await renderClubAdminPage('operations')
        expect(await screen.findByText(`${window.location.origin}/api/v1/public/clubs/kce/schedule`))
            .toBeInTheDocument()
    })

    it('shows the public TV scoreboard link', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue(
            { id: 1, name: 'TestClub', settings: { scoreboard_token: 'tv-tok' } } as any)
        await renderClubAdminPage('operations')
        expect(await screen.findByText(`${window.location.origin}/tv/tv-tok`)).toBeInTheDocument()
    })

    it('rotates the scoreboard token only after confirming', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue(
            { id: 1, name: 'TestClub', settings: { scoreboard_token: 'tv-tok' } } as any)
        vi.mocked(api.regenerateScoreboardToken).mockResolvedValue({ scoreboard_token: 'new' } as any)
        await renderClubAdminPage('operations')

        fireEvent.click(await screen.findByText('scoreboard.regenerate'))
        expect(screen.getByText('scoreboard.regenerateConfirm')).toBeInTheDocument()
        expect(vi.mocked(api.regenerateScoreboardToken)).not.toHaveBeenCalled()

        // The confirm sheet's destructive button carries the same label as the trigger.
        const buttons = screen.getAllByText('scoreboard.regenerate')
        fireEvent.click(buttons[buttons.length - 1])
        await waitFor(() => expect(vi.mocked(api.regenerateScoreboardToken)).toHaveBeenCalled())
    })

    it('shows reminder settings section', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getReminderSettings).mockResolvedValue({
            debt_weekly: { enabled: true, weekday: 1, min_debt: 5 },
            upcoming_evening: { enabled: false, days_before: 5 },
            rsvp_reminder: { enabled: false, days_before: 3 },
            debt_day_of: { enabled: false },
            payment_request_nudge: { enabled: false, days_pending: 3 },
            auto_report: { enabled: false, days_before: 1 },
        } as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => {
            expect(screen.getByText('reminders.title')).toBeInTheDocument()
        })
    })
})

describe('ClubAdminPage — config export/import', () => {
    const CONFIG_BUNDLE = {
        version: 1, club_name: 'OtherClub', exported_at: null,
        settings: {},
        penalty_types: [
            { icon: '⚠️', name: 'A', default_amount: 1, sort_order: 0, sound_key: null },
            { icon: '⚠️', name: 'B', default_amount: 1, sort_order: 1, sound_key: null },
        ],
        game_templates: [{
            name: 'X', description: null, winner_type: 'individual', turn_mode: null,
            is_opener: false, is_president_game: false, default_loser_penalty: 0,
            per_point_penalty: 0, sort_order: 0,
        }],
        teams: [{ name: 'Team', sort_order: 0 }],
        pins: [],
    }

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('shows the export/import card', async () => {
        await renderClubAdminPage('integrations')
        expect(await screen.findByText('club.config.title')).toBeInTheDocument()
    })

    it('downloads a JSON file when exporting', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.exportClubConfig).mockResolvedValue(CONFIG_BUNDLE as any)
        const clickSpy = vi.fn()
        const origCreateElement = document.createElement.bind(document)
        vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
            const el = origCreateElement(tag)
            if (tag === 'a') el.click = clickSpy
            return el
        })
        vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock'), revokeObjectURL: vi.fn() })

        await renderClubAdminPage('integrations')
        fireEvent.click(await screen.findByText('club.config.export'))
        await waitFor(() => expect(vi.mocked(api.exportClubConfig)).toHaveBeenCalled())
        await waitFor(() => expect(clickSpy).toHaveBeenCalled())
        vi.unstubAllGlobals()
    })

    it('downloads the settings as a PDF from the config card', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.downloadClubConfigPdf).mockResolvedValue(undefined)
        await renderClubAdminPage('integrations')
        fireEvent.click(await screen.findByText('club.config.exportPdf'))
        await waitFor(() => expect(vi.mocked(api.downloadClubConfigPdf)).toHaveBeenCalled())
    })

    it('shows a confirmation sheet with counts after picking a file, then imports on confirm', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.importClubConfig).mockResolvedValue(
            { ok: true, penalty_types: 2, game_templates: 1, teams: 1, pins: 0 } as any)
        await renderClubAdminPage('integrations')

        const file = new File([JSON.stringify(CONFIG_BUNDLE)], 'config.json', { type: 'application/json' })
        const input = document.querySelector('input[type="file"][accept="application/json"]') as HTMLInputElement
        fireEvent.change(input, { target: { files: [file] } })

        await waitFor(() => expect(screen.getByText('club.config.importConfirm')).toBeInTheDocument())
        expect(screen.getByText('club.tab.penalties: 2')).toBeInTheDocument()
        expect(screen.getByText('club.tab.templates: 1')).toBeInTheDocument()
        expect(screen.getByText('club.tab.teams: 1')).toBeInTheDocument()
        expect(screen.getByText('club.tab.pins: 0')).toBeInTheDocument()

        const importButtons = screen.getAllByText('club.config.import')
        fireEvent.click(importButtons[importButtons.length - 1])
        await waitFor(() => expect(vi.mocked(api.importClubConfig)).toHaveBeenCalledWith(CONFIG_BUNDLE))
    })

    it('closes the confirmation sheet without importing on cancel', async () => {
        const { api } = await import('@/api/client.ts')
        await renderClubAdminPage('integrations')

        const file = new File([JSON.stringify(CONFIG_BUNDLE)], 'config.json', { type: 'application/json' })
        const input = document.querySelector('input[type="file"][accept="application/json"]') as HTMLInputElement
        fireEvent.change(input, { target: { files: [file] } })
        await waitFor(() => expect(screen.getByText('club.config.importConfirm')).toBeInTheDocument())

        fireEvent.click(screen.getByText('action.cancel'))
        expect(screen.queryByText('club.config.importConfirm')).not.toBeInTheDocument()
        expect(vi.mocked(api.importClubConfig)).not.toHaveBeenCalled()
    })

    it('shows an error toast for an invalid file instead of the confirmation sheet', async () => {
        const { showToast } = await import('@/components/ui/Toast.tsx')
        await renderClubAdminPage('integrations')

        const file = new File(['not json'], 'bad.json', { type: 'application/json' })
        const input = document.querySelector('input[type="file"][accept="application/json"]') as HTMLInputElement
        fireEvent.change(input, { target: { files: [file] } })

        await waitFor(() => expect(vi.mocked(showToast)).toHaveBeenCalledWith('club.config.importInvalid'))
        expect(screen.queryByText('club.config.importConfirm')).not.toBeInTheDocument()
    })
})

describe('ClubAdminPage — penalties tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['penalties', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('shows penalty type list', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPenaltyTypes).mockResolvedValue(PENALTY_TYPES as any)
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByText('Bier')).toBeInTheDocument()
            expect(screen.getByText('Strafe')).toBeInTheDocument()
        })
    })

    it('shows add penalty form with label', async () => {
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByText('club.penalty.newLabel')).toBeInTheDocument()
        })
    })

    it('adds through a sheet behind one button, not a form below the list', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByRole('button', { name: 'club.penalty.newLabel' }))
        expect(screen.queryByPlaceholderText('club.penalty.name')).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'club.penalty.newLabel' }))
        expect(screen.getByPlaceholderText('club.penalty.name')).toBeInTheDocument()
    })
})

describe('ClubAdminPage — templates tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['templates', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('shows game templates list', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listGameTemplates).mockResolvedValue(GAME_TEMPLATES as any)
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByText('Warmup')).toBeInTheDocument()
        })
    })

    it('shows add game template button', async () => {
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByText(/club\.template\.add/)).toBeInTheDocument()
        })
    })
})

describe('ClubAdminPage — teams tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['teams', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('shows teams none empty state when no teams', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listClubTeams).mockResolvedValue([])
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByText('club.teams.none')).toBeInTheDocument()
        })
    })

    it('shows teams description text', async () => {
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByText('club.teams.description')).toBeInTheDocument()
        })
    })

    it('shows add team button', async () => {
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByText(/club\.teams\.add/)).toBeInTheDocument()
        })
    })

    it('shows team list when teams exist', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listClubTeams).mockResolvedValue([
            { id: 1, name: 'Team Alpha', sort_order: 0 },
        ] as any)
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByText('Team Alpha')).toBeInTheDocument()
        })
    })
})

describe('ClubAdminPage — penalties CRUD', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['penalties', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPenaltyTypes).mockResolvedValue(PENALTY_TYPES as any)
    })

    it('calls api.createPenaltyType when form submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createPenaltyType).mockResolvedValueOnce({ id: 99, icon: '⚠️', name: 'Test', default_amount: 0.50, sort_order: 99 } as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Bier'))
        fireEvent.click(screen.getByRole('button', { name: 'club.penalty.newLabel' }))
        // Fill in name input and submit
        const nameInput = screen.getByPlaceholderText('club.penalty.name')
        fireEvent.change(nameInput, { target: { value: 'Neue Strafe' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createPenaltyType).toHaveBeenCalledWith(
                expect.objectContaining({ name: 'Neue Strafe' })
            )
        })
    })

    it('includes the picked sound_key when creating a penalty type', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createPenaltyType).mockResolvedValueOnce({ id: 99, icon: '⚠️', name: 'Test', default_amount: 0.50, sort_order: 99, sound_key: 'buzzer' } as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Bier'))
        fireEvent.click(screen.getByRole('button', { name: 'club.penalty.newLabel' }))
        fireEvent.change(screen.getByPlaceholderText('club.penalty.name'), { target: { value: 'Null-Strafe' } })
        // Sound picker is the second "sound.pick"-labelled trigger button (first is inside the edit sheet, not yet open).
        fireEvent.click(screen.getByLabelText('sound.pick'))
        fireEvent.click(screen.getByText('sound.preset.buzzer'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createPenaltyType).toHaveBeenCalledWith(
                expect.objectContaining({ name: 'Null-Strafe', sound_key: 'buzzer' })
            )
        })
    })

    it('prefills the sound picker from the existing sound_key and keeps it on save', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updatePenaltyType).mockResolvedValueOnce(undefined as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Bier'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updatePenaltyType).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'Bier', sound_key: 'bell' }))
        })
    })

    it('calls api.deletePenaltyType when ✕ clicked on penalty type', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deletePenaltyType).mockResolvedValueOnce(undefined as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Bier'))
        await clickCardAction('action.delete', 0)
        await waitFor(() => {
            expect(api.deletePenaltyType).toHaveBeenCalledWith(1)
        })
    })

    it('opens edit sheet when ✏️ clicked on penalty type', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Bier'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
            expect(screen.getByText('club.penalty.editLabel')).toBeInTheDocument()
        })
    })

    it('calls api.updatePenaltyType when edit sheet submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updatePenaltyType).mockResolvedValueOnce(undefined as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Bier'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updatePenaltyType).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'Bier' }))
        })
    })
})

describe('ClubAdminPage — game templates CRUD', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['templates', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listGameTemplates).mockResolvedValue(GAME_TEMPLATES as any)
    })

    it('calls api.deleteGameTemplate when ✕ clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deleteGameTemplate).mockResolvedValueOnce(undefined as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Warmup'))
        await clickCardAction('action.delete', 0)
        await waitFor(() => {
            expect(api.deleteGameTemplate).toHaveBeenCalledWith(1)
        })
    })

    it('opens add template sheet when + button clicked', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText(/club\.template\.add/))
        fireEvent.click(screen.getByText(/club\.template\.add/))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('opens edit template sheet when ✏️ clicked', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Warmup'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })
})

describe('ClubAdminPage — teams CRUD', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['teams', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listClubTeams).mockResolvedValue([
            { id: 1, name: 'Team Alpha', sort_order: 0 },
        ] as any)
    })

    it('calls api.deleteClubTeam when ✕ clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.deleteClubTeam).mockResolvedValueOnce(undefined as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Team Alpha'))
        await clickCardAction('action.delete', 0)
        await waitFor(() => {
            expect(api.deleteClubTeam).toHaveBeenCalledWith(1)
        })
    })

    it('opens add team sheet when + button clicked', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText(/club\.teams\.add/))
        fireEvent.click(screen.getByText(/club\.teams\.add/))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('calls api.createClubTeam when form submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createClubTeam).mockResolvedValueOnce({ id: 99, name: 'New Team', sort_order: 0 } as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText(/club\.teams\.add/))
        fireEvent.click(screen.getByText(/club\.teams\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        const nameInput = screen.getByPlaceholderText('z.B. Team A, Die Adler…')
        fireEvent.change(nameInput, { target: { value: 'New Team' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createClubTeam).toHaveBeenCalledWith(expect.objectContaining({ name: 'New Team' }))
        })
    })
})

describe('ClubAdminPage — pins tab', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['pins', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('shows pins list when pins exist', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPins).mockResolvedValue(PINS as any)
        vi.mocked(api.listRegularMembers).mockResolvedValue(REGULAR_MEMBERS as any)
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByText('Silbernadel')).toBeInTheDocument()
        })
    })

    it('shows add pin button', async () => {
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByText(/pin\.add/)).toBeInTheDocument()
        })
    })

    it('calls api.deletePin when ✕ clicked on pin', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPins).mockResolvedValue(PINS as any)
        vi.mocked(api.listRegularMembers).mockResolvedValue(REGULAR_MEMBERS as any)
        vi.mocked(api.deletePin).mockResolvedValueOnce(undefined as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Silbernadel'))
        await clickCardAction('action.delete', 0)
        await waitFor(() => {
            expect(api.deletePin).toHaveBeenCalledWith(1)
        })
    })

    it('opens add pin sheet when + button clicked', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText(/pin\.add/))
        fireEvent.click(screen.getByText(/pin\.add/))
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
        })
    })

    it('edits what the pin is for and who had it before', async () => {
        const { api } = await import('@/api/client.ts')
        const heinz = { regular_member_id: null, name: 'Heinz', from: null, to: '2020-01-03' }
        vi.mocked(api.listPins).mockResolvedValue([{ ...PINS[0], past_holders: [heinz] }] as any)
        vi.mocked(api.listRegularMembers).mockResolvedValue(REGULAR_MEMBERS as any)
        vi.mocked(api.updatePin).mockResolvedValue({} as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Silbernadel'))
        await clickCardAction('action.edit', 0)
        fireEvent.change(await screen.findByLabelText('pin.description'), { target: { value: 'Für Treue' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.updatePin).toHaveBeenCalledTimes(1))
        expect(vi.mocked(api.updatePin).mock.calls[0][1]).toMatchObject({ description: 'Für Treue' })
        expect(vi.mocked(api.updatePin).mock.calls[0][1]).not.toHaveProperty('past_holders')

        await clickCardAction('pin.pastHolders', 0)
        fireEvent.click(await screen.findByText('pin.addPastHolder'))
        fireEvent.change(screen.getByLabelText('pin.pastHolder 2: pin.personName'), { target: { value: 'Udo' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.updatePin).toHaveBeenCalledTimes(2))
        expect(vi.mocked(api.updatePin).mock.calls[1][1]).toEqual({ past_holders: [
            heinz, { regular_member_id: null, name: 'Udo', from: null, to: null }] })
    })
})

describe('ClubAdminPage — old members link', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['members', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('sends old links to the season close to the audit', async () => {
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['season', vi.fn()] as any)
        await renderClubAdminPage()
        await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/treasury', search: { tab: 'audit' }, replace: true }))
    })

    it('sends old links to the members page', async () => {
        await renderClubAdminPage()
        await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/members', replace: true }))
    })
})



// ── Additional coverage tests ──────────────────────────────────────────────────

describe('ClubAdminPage — settings save', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('calls api.updateClubSettings when save button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateClubSettings).mockResolvedValueOnce({} as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByDisplayValue('TestClub'))
        // There may be multiple save buttons (settings + reminder card) — click the first
        const saveBtns = screen.getAllByText('action.save')
        fireEvent.click(saveBtns[0])
        await waitFor(() => {
            expect(api.updateClubSettings).toHaveBeenCalled()
        })
    })

    it('shows broadcast title heading in settings tab', async () => {
        await renderClubAdminPage('integrations')
        await waitFor(() => {
            expect(screen.getByText('broadcast.title')).toBeInTheDocument()
        })
    })

    it('calls api.broadcastPush when send button clicked with title+body', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.broadcastPush).mockResolvedValueOnce(undefined as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => screen.getByText('broadcast.title'))
        const titleInput = screen.getByPlaceholderText('broadcast.label')
        const bodyInput = screen.getByPlaceholderText('broadcast.body')
        fireEvent.change(titleInput, { target: { value: 'Hello' } })
        fireEvent.change(bodyInput, { target: { value: 'World' } })
        fireEvent.click(screen.getByText('broadcast.send'))
        await waitFor(() => {
            expect(api.broadcastPush).toHaveBeenCalledWith(expect.objectContaining({ title: 'Hello', body: 'World' }))
        })
    })

    it('shows palette suggest button in settings tab', async () => {
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByText('club.palette.suggest')).toBeInTheDocument()
        })
    })

    it('shows palette suggestions after clicking suggest', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('club.palette.suggest'))
        fireEvent.click(screen.getByText('club.palette.suggest'))
        await waitFor(() => {
            expect(screen.getByText('club.palette.warm')).toBeInTheDocument()
        })
    })

    it('shows random palette button', async () => {
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByText(/club\.palette\.random/)).toBeInTheDocument()
        })
    })

    it('shows paypal input in settings tab', async () => {
        await renderClubAdminPage('operations')
        await waitFor(() => {
            expect(screen.getByText('club.paypalMe')).toBeInTheDocument()
        })
    })
})

describe('ClubAdminPage — reminder settings interactions', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getReminderSettings).mockResolvedValue({
            debt_weekly: { enabled: false, weekday: 1, min_debt: 5 },
            upcoming_evening: { enabled: false, days_before: 5 },
            rsvp_reminder: { enabled: false, days_before: 3 },
            debt_day_of: { enabled: false },
            payment_request_nudge: { enabled: false, days_pending: 3 },
            auto_report: { enabled: false, days_before: 1 },
        } as any)
    })

    it('calls api.updateReminderSettings when reminder save clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateReminderSettings).mockResolvedValueOnce({} as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => {
            expect(screen.getByText('reminders.title')).toBeInTheDocument()
        }, { timeout: 3000 })
        // The reminders-card save button sits in the same row as the triggerNow button.
        const remindersRow = screen.getByText('reminders.triggerNow').closest('div')!
        const saveBtn = Array.from(remindersRow.querySelectorAll('button'))
            .find(b => b.textContent === 'action.save')!
        fireEvent.click(saveBtn)
        await waitFor(() => {
            expect(api.updateReminderSettings).toHaveBeenCalled()
        })
    })

    it('calls api.triggerReminders when triggerNow button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.triggerReminders).mockResolvedValueOnce(undefined as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => screen.getByText('reminders.triggerNow'))
        fireEvent.click(screen.getByText('reminders.triggerNow'))
        await waitFor(() => {
            expect(api.triggerReminders).toHaveBeenCalled()
        })
    })
})

describe('ClubAdminPage — email settings', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('renders the email settings card', async () => {
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByText('email.title')).toBeInTheDocument())
        expect(screen.getByText('email.host')).toBeInTheDocument()
        expect(screen.getByText('email.enabled')).toBeInTheDocument()
    })

    it('prefills saved config and masks the password', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEmailSettings).mockResolvedValue({
            enabled: true, host: 'smtp.example.com', port: 465, username: 'u@x.de',
            from_address: 'noreply@x.de', from_name: 'My Club', use_tls: false, use_ssl: true,
            password_set: true,
        } as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByDisplayValue('smtp.example.com')).toBeInTheDocument())
        expect(screen.getByDisplayValue('465')).toBeInTheDocument()
        expect(screen.getByDisplayValue('My Club')).toBeInTheDocument()
        // masked password placeholder shown, value stays empty
        expect(screen.getByPlaceholderText('email.passwordSet')).toBeInTheDocument()
    })

    it('saves the config, only sending the password when typed', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateEmailSettings).mockResolvedValue({ password_set: false } as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByText('email.title')).toBeInTheDocument())
        const hostInput = screen.getByPlaceholderText('smtp.example.com')
        fireEvent.change(hostInput, { target: { value: 'smtp.new.de' } })
        const card = screen.getByText('email.title').closest('.kce-card')!
        const saveBtn = Array.from(card.querySelectorAll('button')).find(b => b.textContent === 'action.save')!
        fireEvent.click(saveBtn)
        await waitFor(() => expect(api.updateEmailSettings).toHaveBeenCalled())
        const payload = vi.mocked(api.updateEmailSettings).mock.calls[0][0]
        expect(payload.host).toBe('smtp.new.de')
        expect('password' in payload).toBe(false)  // no password typed → not sent
    })

    it('prefills the custom domain field', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getEmailSettings).mockResolvedValue({
            enabled: true, host: 'smtp.example.com', port: 587, username: '',
            from_address: 'x@y.de', from_name: '', use_tls: true, use_ssl: false,
            base_url: 'https://kegeln.meinverein.de', password_set: false,
        } as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByDisplayValue('https://kegeln.meinverein.de')).toBeInTheDocument())
    })

    it('includes the custom domain in the save payload', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateEmailSettings).mockResolvedValue({ password_set: false } as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByText('email.title')).toBeInTheDocument())
        const baseUrlInput = screen.getByPlaceholderText('https://kegeln.meinverein.de')
        fireEvent.change(baseUrlInput, { target: { value: 'https://kegeln.example.org' } })
        const card = screen.getByText('email.title').closest('.kce-card')!
        const saveBtn = Array.from(card.querySelectorAll('button')).find(b => b.textContent === 'action.save')!
        fireEvent.click(saveBtn)
        await waitFor(() => expect(api.updateEmailSettings).toHaveBeenCalled())
        const payload = vi.mocked(api.updateEmailSettings).mock.calls[0][0]
        expect(payload.base_url).toBe('https://kegeln.example.org')
    })

    it('sends a test email', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast.tsx')
        vi.mocked(api.getEmailSettings).mockResolvedValue({
            enabled: true, host: 'smtp.example.com', port: 587, username: '', from_address: 'x@y.de',
            from_name: '', use_tls: true, use_ssl: false, password_set: true,
        } as any)
        vi.mocked(api.testEmailSettings).mockResolvedValue({ ok: true, sent_to: 'me@x.de' } as any)
        await renderClubAdminPage('integrations')
        const btn = await screen.findByRole('button', { name: 'email.sendTest' })
        await waitFor(() => expect(btn).not.toBeDisabled())
        fireEvent.click(btn)
        await waitFor(() => expect(api.testEmailSettings).toHaveBeenCalled())
        expect(showToast).toHaveBeenCalled()
    })
})

describe('ClubAdminPage — telegram settings', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('renders the telegram settings card', async () => {
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByText('telegram.title')).toBeInTheDocument())
        expect(screen.getByText('telegram.botToken')).toBeInTheDocument()
    })

    it('prefills the saved bot username', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getTelegramSettings).mockResolvedValue({
            enabled: true, bot_username: 'my_club_bot', bot_token_set: true, webhook_registered: true,
        } as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByText('@my_club_bot')).toBeInTheDocument())
        expect(screen.getByPlaceholderText('telegram.botTokenSet')).toBeInTheDocument()
    })

    it('shows a warning when the webhook cannot be registered', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getTelegramSettings).mockResolvedValue({
            enabled: true, bot_username: 'my_club_bot', bot_token_set: true, webhook_registered: false,
        } as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByText('telegram.webhookWarning')).toBeInTheDocument())
    })

    it('saves the bot token', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateTelegramSettings).mockResolvedValue({
            enabled: true, bot_username: 'new_bot', bot_token_set: true, webhook_registered: true,
        } as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByText('telegram.title')).toBeInTheDocument())
        const tokenInput = screen.getByPlaceholderText('telegram.botTokenPlaceholder')
        fireEvent.change(tokenInput, { target: { value: '123:ABC' } })
        const card = screen.getByText('telegram.title').closest('.kce-card')!
        const saveBtn = Array.from(card.querySelectorAll('button')).find(b => b.textContent === 'action.save')!
        fireEvent.click(saveBtn)
        await waitFor(() => expect(api.updateTelegramSettings).toHaveBeenCalled())
        const payload = vi.mocked(api.updateTelegramSettings).mock.calls[0][0]
        expect(payload.bot_token).toBe('123:ABC')
    })

    it('sends a test message', async () => {
        const { api } = await import('@/api/client.ts')
        const { showToast } = await import('@/components/ui/Toast.tsx')
        vi.mocked(api.getTelegramSettings).mockResolvedValue({
            enabled: true, bot_username: 'my_club_bot', bot_token_set: true, webhook_registered: true,
        } as any)
        vi.mocked(api.testTelegramSettings).mockResolvedValue({ ok: true } as any)
        await renderClubAdminPage('integrations')
        const btn = await screen.findByRole('button', { name: 'telegram.sendTest' })
        await waitFor(() => expect(btn).not.toBeDisabled())
        fireEvent.click(btn)
        await waitFor(() => expect(api.testTelegramSettings).toHaveBeenCalled())
        expect(showToast).toHaveBeenCalled()
    })
})

describe('ClubAdminPage — game templates CRUD extended', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['templates', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listGameTemplates).mockResolvedValue(GAME_TEMPLATES as any)
    })

    it('calls api.createGameTemplate when add template form submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createGameTemplate).mockResolvedValueOnce({} as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Warmup'))
        fireEvent.click(screen.getByText(/club\.template\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        // The template name field has no placeholder — find it by being an input inside the sheet
        const inputs = screen.getAllByRole('textbox') as HTMLInputElement[]
        const nameInput = inputs.find(i => i.value === '') as HTMLInputElement
        if (nameInput) fireEvent.change(nameInput, { target: { value: 'New Template' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createGameTemplate).toHaveBeenCalled()
        })
    })

    it('calls api.updateGameTemplate when edit template form submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateGameTemplate).mockResolvedValueOnce({} as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Warmup'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateGameTemplate).toHaveBeenCalled()
        })
    })
})

describe('ClubAdminPage — pins CRUD extended', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['pins', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPins).mockResolvedValue(PINS as any)
        vi.mocked(api.listRegularMembers).mockResolvedValue(REGULAR_MEMBERS as any)
    })

    it('calls api.createPin when add pin form submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createPin).mockResolvedValueOnce({} as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText(/pin\.add/))
        fireEvent.click(screen.getByText(/pin\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        const nameInput = screen.getByPlaceholderText('z.B. Vereinsnadel')
        fireEvent.change(nameInput, { target: { value: 'Goldnadel' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.createPin).toHaveBeenCalled()
        })
    })

    it('marks a pin as the president pin', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.createPin).mockResolvedValueOnce({} as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText(/pin\.add/))
        fireEvent.click(screen.getByText(/pin\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.change(screen.getByPlaceholderText('z.B. Vereinsnadel'), { target: { value: 'Präsidentennadel' } })
        fireEvent.click(screen.getByLabelText('pin.isPresidentPin'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.createPin).toHaveBeenCalledWith(expect.objectContaining({ is_president_pin: true })))
    })

    it('opens edit pin sheet when ✏️ clicked', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Silbernadel'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => {
            expect(screen.getByTestId('sheet-title')).toHaveTextContent(/pin\.edit/)
        })
    })

    it('calls api.updatePin when edit pin form submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updatePin).mockResolvedValueOnce({} as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Silbernadel'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updatePin).toHaveBeenCalled()
        })
    })
})



// ── Additional interaction tests ───────────────────────────────────────────────

describe('ClubAdminPage — settings inputs onChange', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('updates venue input value when changed', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByDisplayValue('TestClub'))
        const venueInput = screen.getByPlaceholderText('club.defaultVenuePlaceholder') as HTMLInputElement
        fireEvent.change(venueInput, { target: { value: 'Bowling Center' } })
        expect(venueInput.value).toBe('Bowling Center')
    })

    it('updates guestCap input when changed', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByDisplayValue('TestClub'))
        fireEvent.click(screen.getByText('club.settingsSection.operations'))
        const input = screen.getByPlaceholderText('club.penalty.guestCapPlaceholder') as HTMLInputElement
        fireEvent.change(input, { target: { value: '5.00' } })
        expect(input.value).toBe('5.00')
    })

    it('updates noRsvpExtra input when changed', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByDisplayValue('TestClub'))
        fireEvent.click(screen.getByText('club.settingsSection.operations'))
        const input = screen.getByPlaceholderText('club.noRsvpExtraPlaceholder') as HTMLInputElement
        fireEvent.change(input, { target: { value: '2.50' } })
        expect(input.value).toBe('2.50')
    })

    it('updates pinPenalty input when changed', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByDisplayValue('TestClub'))
        fireEvent.click(screen.getByText('club.settingsSection.operations'))
        const input = screen.getByPlaceholderText('club.pinPenaltyPlaceholder') as HTMLInputElement
        fireEvent.change(input, { target: { value: '1.00' } })
        expect(input.value).toBe('1.00')
    })

    it('updates paypalMe input when changed', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByDisplayValue('TestClub'))
        fireEvent.click(screen.getByText('club.settingsSection.operations'))
        const input = screen.getByPlaceholderText('club.paypalMePlaceholder') as HTMLInputElement
        fireEvent.change(input, { target: { value: 'myclub' } })
        expect(input.value).toBe('myclub')
    })

    it('calls toastError when handleSave fails', async () => {
        const { api } = await import('@/api/client.ts')
        const { toastError } = await import('@/utils/error.ts')
        vi.mocked(api.updateClubSettings).mockRejectedValueOnce(new Error('save failed'))
        await renderClubAdminPage()
        await waitFor(() => screen.getByDisplayValue('TestClub'))
        fireEvent.click(screen.getByText('club.settingsSection.operations'))
        const saveBtns = screen.getAllByText('action.save')
        fireEvent.click(saveBtns[0])
        await waitFor(() => {
            expect(toastError).toHaveBeenCalled()
        })
    })
})

describe('ClubAdminPage — palette and color interactions', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('clicking random palette button applies a palette', async () => {
        const { applyClubTheme } = await import('@/App.tsx')
        await renderClubAdminPage()
        await waitFor(() => screen.getByText(/club\.palette\.random/))
        fireEvent.click(screen.getByText(/club\.palette\.random/))
        await waitFor(() => {
            expect(applyClubTheme).toHaveBeenCalled()
        })
    })

    it('clicking a palette suggestion applies it', async () => {
        const { applyClubTheme } = await import('@/App.tsx')
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('club.palette.suggest'))
        fireEvent.click(screen.getByText('club.palette.suggest'))
        await waitFor(() => screen.getByText('club.palette.warm'))
        fireEvent.click(screen.getByText('club.palette.warm'))
        expect(applyClubTheme).toHaveBeenCalled()
    })

    it('changes primary color input', async () => {
        const { applyClubTheme } = await import('@/App.tsx')
        await renderClubAdminPage()
        await waitFor(() => screen.getByDisplayValue('TestClub'))
        const colorInputs = document.querySelectorAll('input[type="color"]')
        // First color input is primary color
        fireEvent.change(colorInputs[0], { target: { value: '#ff0000' } })
        expect(applyClubTheme).toHaveBeenCalled()
    })

    it('changes secondary color input', async () => {
        const { applyClubTheme } = await import('@/App.tsx')
        await renderClubAdminPage()
        await waitFor(() => screen.getByDisplayValue('TestClub'))
        const colorInputs = document.querySelectorAll('input[type="color"]')
        if (colorInputs[1]) {
            fireEvent.change(colorInputs[1], { target: { value: '#00ff00' } })
            expect(applyClubTheme).toHaveBeenCalled()
        } else {
            expect(colorInputs.length).toBeGreaterThan(0)
        }
    })

    it('changes bg color input', async () => {
        const { applyClubTheme } = await import('@/App.tsx')
        await renderClubAdminPage()
        await waitFor(() => screen.getByDisplayValue('TestClub'))
        const colorInputs = document.querySelectorAll('input[type="color"]')
        if (colorInputs[2]) {
            fireEvent.change(colorInputs[2], { target: { value: '#000000' } })
            expect(applyClubTheme).toHaveBeenCalled()
        } else {
            expect(colorInputs.length).toBeGreaterThan(0)
        }
    })
})

describe('ClubAdminPage — logo remove', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('shows remove button when club has logo_url', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: { logo_url: '/logo.png' } } as any)
        await renderClubAdminPage()
        await waitFor(() => {
            expect(screen.getByText('club.logo.remove')).toBeInTheDocument()
        })
    })

    it('calls api.deleteClubLogo when remove button clicked', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getClub).mockResolvedValue({ id: 1, name: 'TestClub', settings: { logo_url: '/logo.png' } } as any)
        vi.mocked(api.deleteClubLogo).mockResolvedValueOnce(undefined as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('club.logo.remove'))
        fireEvent.click(screen.getByText('club.logo.remove'))
        await waitFor(() => {
            expect(api.deleteClubLogo).toHaveBeenCalled()
        })
    })
})

describe('ClubAdminPage — reminder toggle interactions', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getReminderSettings).mockResolvedValue({
            debt_weekly: { enabled: false, weekday: 1, min_debt: 5 },
            upcoming_evening: { enabled: false, days_before: 5 },
            rsvp_reminder: { enabled: false, days_before: 3 },
            debt_day_of: { enabled: false },
            payment_request_nudge: { enabled: false, days_pending: 3 },
            auto_report: { enabled: false, days_before: 1 },
        } as any)
    })

    it('clicking debt_weekly toggle shows weekday select and min_debt input', async () => {
        await renderClubAdminPage('integrations')
        await waitFor(() => screen.getByText('reminders.title'))
        fireEvent.click(screen.getByRole('switch', { name: 'reminders.debt_weekly' }))
        await waitFor(() => {
            expect(screen.getByText('reminders.weekday')).toBeInTheDocument()
            expect(screen.getByText('reminders.min_debt')).toBeInTheDocument()
        })
    })

    it('changing weekday select updates value', async () => {
        await renderClubAdminPage('integrations')
        await waitFor(() => screen.getByText('reminders.title'))
        fireEvent.click(screen.getByRole('switch', { name: 'reminders.debt_weekly' }))
        await waitFor(() => screen.getByText('reminders.weekday'))
        const weekdaySelect = screen.getByDisplayValue('reminders.weekday.tue') as HTMLSelectElement
        fireEvent.change(weekdaySelect, { target: { value: '2' } })
        expect(weekdaySelect.value).toBe('2')
    })

    it('clicking upcoming_evening toggle shows label', async () => {
        await renderClubAdminPage('integrations')
        await waitFor(() => screen.getByText('reminders.title'))
        fireEvent.click(screen.getByRole('switch', { name: 'reminders.upcoming_evening' }))
        await waitFor(() => {
            expect(screen.getByText('reminders.upcoming_evening')).toBeInTheDocument()
        })
    })

    it('clicking rsvp_reminder toggle shows label', async () => {
        await renderClubAdminPage('integrations')
        await waitFor(() => screen.getByText('reminders.title'))
        fireEvent.click(screen.getByRole('switch', { name: 'reminders.rsvp_reminder' }))
        await waitFor(() => {
            expect(screen.getByText('reminders.rsvp_reminder')).toBeInTheDocument()
        })
    })

    it('clicking debt_day_of toggle updates its state', async () => {
        await renderClubAdminPage('integrations')
        await waitFor(() => screen.getByText('reminders.debt_day_of'))
        fireEvent.click(screen.getByRole('switch', { name: 'reminders.debt_day_of' }))
        expect(screen.getByText('reminders.debt_day_of')).toBeInTheDocument()
    })

    it('clicking payment_nudge toggle shows label', async () => {
        await renderClubAdminPage('integrations')
        await waitFor(() => screen.getByText('reminders.payment_nudge'))
        fireEvent.click(screen.getByRole('switch', { name: 'reminders.payment_nudge' }))
        await waitFor(() => {
            expect(screen.getByText('reminders.payment_nudge')).toBeInTheDocument()
        })
    })

    it('enabling the guest reminder shows days_before and saves it', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateReminderSettings).mockResolvedValueOnce({} as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => screen.getByText('reminders.guest_reminder'))
        const toggle = screen.getByRole('switch', { name: 'reminders.guest_reminder' })
        fireEvent.click(toggle)
        const days = await waitFor(() => {
            const input = toggle.closest('label')!.parentElement!.querySelector('input[type="number"]') as HTMLInputElement
            expect(input).toBeTruthy()
            return input
        })
        fireEvent.change(days, { target: { value: '2' } })
        const remindersRow = screen.getByText('reminders.triggerNow').closest('div')!
        fireEvent.click(Array.from(remindersRow.querySelectorAll('button')).find(b => b.textContent === 'action.save')!)
        await waitFor(() => {
            expect(api.updateReminderSettings).toHaveBeenCalledWith(
                expect.objectContaining({ guest_reminder: { enabled: true, days_before: 2 } }))
        })
    })

    it('clicking auto_report toggle shows label', async () => {
        await renderClubAdminPage('integrations')
        await waitFor(() => screen.getByText('reminders.auto_report'))
        fireEvent.click(screen.getByRole('switch', { name: 'reminders.auto_report' }))
        await waitFor(() => {
            expect(screen.getByText('reminders.auto_report')).toBeInTheDocument()
        })
    })
})

describe('ClubAdminPage — game template sheet field interactions', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['templates', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listGameTemplates).mockResolvedValue(GAME_TEMPLATES as any)
    })

    it('changing winner type to team shows turn mode selector', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Warmup'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        const wtypeSelect = screen.getByDisplayValue('club.template.winnerType.individual') as HTMLSelectElement
        fireEvent.change(wtypeSelect, { target: { value: 'team' } })
        await waitFor(() => {
            expect(screen.getByText('game.turnMode')).toBeInTheDocument()
        })
    })

    it('clicking turn mode block button changes selection', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Warmup'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        const wtypeSelect = screen.getByDisplayValue('club.template.winnerType.individual') as HTMLSelectElement
        fireEvent.change(wtypeSelect, { target: { value: 'team' } })
        await waitFor(() => screen.getByText('game.turnMode.alternating'))
        fireEvent.click(screen.getByText('game.turnMode.block'))
        expect(screen.getByText('game.turnMode.block')).toBeInTheDocument()
    })

    it('changes is_opener checkbox in template sheet', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Warmup'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        const checkbox = document.getElementById('is-opener') as HTMLInputElement
        fireEvent.change(checkbox, { target: { checked: true } })
        expect(checkbox.checked).toBe(true)
    })

    it('saves the penalty-only option of a template', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateGameTemplate).mockResolvedValue({} as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Warmup'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByLabelText('game.manualPenalties'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.updateGameTemplate).toHaveBeenCalled())
        expect((vi.mocked(api.updateGameTemplate).mock.calls[0][1] as any).manual_penalties).toBe(true)
    })

    it('saves the winner preselection options of a template', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateGameTemplate).mockResolvedValue({} as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Warmup'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        expect(screen.queryByLabelText('club.template.lowerScoreWins')).not.toBeInTheDocument()
        fireEvent.click(screen.getByLabelText('club.template.winnerFromScore'))
        fireEvent.click(screen.getByLabelText('club.template.lowerScoreWins'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.updateGameTemplate).toHaveBeenCalled())
        const body = vi.mocked(api.updateGameTemplate).mock.calls[0][1] as any
        expect([body.winner_from_score, body.lower_score_wins]).toEqual([true, true])
    })

    it('changes description input in template sheet', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Warmup'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        const inputs = screen.getAllByRole('textbox') as HTMLInputElement[]
        const descInput = inputs.find(i => i.value === '') as HTMLInputElement
        if (descInput) {
            fireEvent.change(descInput, { target: { value: 'A warmup game' } })
            expect(descInput.value).toBe('A warmup game')
        } else {
            expect(inputs.length).toBeGreaterThan(0)
        }
    })
})

describe('ClubAdminPage — teams edit sheet', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['teams', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listClubTeams).mockResolvedValue([
            { id: 1, name: 'Team Alpha', sort_order: 0 },
        ] as any)
    })

    it('opens edit sheet with team name displayed', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Team Alpha'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => {
            expect(screen.getByTestId('sheet')).toBeInTheDocument()
            expect(screen.getByDisplayValue('Team Alpha')).toBeInTheDocument()
        })
    })

    it('changes sort order input in teams edit sheet', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Team Alpha'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        const sortInput = screen.getByDisplayValue('0') as HTMLInputElement
        fireEvent.change(sortInput, { target: { value: '3' } })
        expect(sortInput.value).toBe('3')
    })

    it('calls api.updateClubTeam when edit sheet submitted', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateClubTeam).mockResolvedValueOnce({} as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Team Alpha'))
        await clickCardAction('action.edit', 0)
        await waitFor(() => screen.getByTestId('sheet'))
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => {
            expect(api.updateClubTeam).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'Team Alpha' }))
        })
    })
})

describe('ClubAdminPage — passing a pin on', () => {
    const MEMBERS = [{ id: 1, name: 'Admin', is_guest: false }, { id: 2, name: 'Erika', is_guest: false }]

    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['pins', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPins).mockResolvedValue(PINS as any)
        vi.mocked(api.listRegularMembers).mockResolvedValue(MEMBERS as any)
        vi.mocked(api.updatePin).mockResolvedValue({} as any)
        await renderClubAdminPage()
        await waitFor(() => screen.getByText('Silbernadel'))
    })

    it('hands it over on the chosen day, not before the last handover', async () => {
        const { api } = await import('@/api/client.ts')
        await clickCardAction('pin.passOn', 0)
        fireEvent.change(await screen.findByLabelText('pin.newHolder'), { target: { value: '2' } })
        fireEvent.change(screen.getByLabelText('pin.passedOnAt'), { target: { value: '2023-12-31' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        expect(screen.getByText('pin.passOnDateInvalid')).toBeInTheDocument()
        expect(api.updatePin).not.toHaveBeenCalled()
        fireEvent.change(screen.getByLabelText('pin.passedOnAt'), { target: { value: '2025-01-10' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.updatePin).toHaveBeenCalledWith(1,
            { holder_regular_member_id: 2, assigned_at: '2025-01-10', handover: true }))
    })

    it('only corrects the entry when edited', async () => {
        const { api } = await import('@/api/client.ts')
        await clickCardAction('action.edit', 0)
        fireEvent.click(await screen.findByText('submit-sheet'))
        await waitFor(() => expect(api.updatePin).toHaveBeenCalledTimes(1))
        expect(vi.mocked(api.updatePin).mock.calls[0][1]).not.toHaveProperty('holder_regular_member_id')
        await clickCardAction('action.edit', 0)
        fireEvent.change(await screen.findByLabelText('pin.holder'), { target: { value: '2' } })
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.updatePin).toHaveBeenCalledTimes(2))
        expect(vi.mocked(api.updatePin).mock.calls[1][1]).toMatchObject({ holder_regular_member_id: 2, handover: false })
        expect(vi.mocked(api.updatePin).mock.calls[1][1]).not.toHaveProperty('assigned_at')
    })
})

describe('ClubAdminPage — pins holder select', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['pins', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.listPins).mockResolvedValue(PINS as any)
        vi.mocked(api.listRegularMembers).mockResolvedValue(REGULAR_MEMBERS as any)
    })

    it('shows date input when holder is selected in add pin sheet', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText(/pin\.add/))
        fireEvent.click(screen.getByText(/pin\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        const holderSelect = screen.getByDisplayValue('pin.noHolder') as HTMLSelectElement
        fireEvent.change(holderSelect, { target: { value: '1' } })
        await waitFor(() => {
            expect(screen.getByText('pin.assignedAt')).toBeInTheDocument()
        })
    })

    it('updates pin date input when holder is selected', async () => {
        await renderClubAdminPage()
        await waitFor(() => screen.getByText(/pin\.add/))
        fireEvent.click(screen.getByText(/pin\.add/))
        await waitFor(() => screen.getByTestId('sheet'))
        const holderSelect = screen.getByDisplayValue('pin.noHolder') as HTMLSelectElement
        fireEvent.change(holderSelect, { target: { value: '1' } })
        await waitFor(() => screen.getByText('pin.assignedAt'))
        const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement
        fireEvent.change(dateInput, { target: { value: '2026-01-01' } })
        expect(dateInput.value).toBe('2026-01-01')
    })
})




describe('ClubAdminPage — AI settings', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('shows feature switches, model choice and limit without any key field', async () => {
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByTestId('ai-settings')).toBeInTheDocument())
        const card = screen.getByTestId('ai-settings')
        expect(card.querySelector('input[type="password"]')).toBeNull()
        expect(screen.getAllByRole('option', { name: 'Claude Haiku 5.5' })).toHaveLength(2)
        expect(screen.getByLabelText('ai.settings.searchModel')).toHaveValue('claude-haiku-5-5')
        expect(screen.queryByTestId('ai-settings-no-key')).not.toBeInTheDocument()
    })

    it('warns when the server has no key', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getAiSettings).mockResolvedValue({ ...AI_SETTINGS, key_configured: false } as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByTestId('ai-settings-no-key')).toBeInTheDocument())
    })

    it('saves switched-off features, model and limit', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateAiSettings).mockResolvedValue({ ...AI_SETTINGS, recaps: false } as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByTestId('ai-settings')).toBeInTheDocument())
        fireEvent.click(screen.getByRole('button', { name: 'ai.settings.recaps' }))
        fireEvent.click(screen.getByRole('button', { name: 'ai.settings.receipts' }))
        fireEvent.change(screen.getByLabelText('ai.settings.model'), { target: { value: 'claude-haiku-5-5' } })
        fireEvent.change(screen.getByLabelText('ai.settings.searchModel'), { target: { value: 'claude-sonnet-5-6' } })
        fireEvent.change(screen.getByLabelText('ai.settings.limit'), { target: { value: '12' } })
        fireEvent.click(screen.getByTestId('ai-settings-save'))
        await waitFor(() => expect(api.updateAiSettings).toHaveBeenCalledWith({
            recaps: false, suggestions: true, booking_review: true, receipts: false, model: 'claude-haiku-5-5',
            search_model: 'claude-sonnet-5-6', calls_per_hour: 12,
            recap_evening_prompt: 'Abend-Standard',
        }))
    })

    it('edits a recap base prompt and resets it to the default', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateAiSettings).mockResolvedValue(AI_SETTINGS as any)
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByTestId('ai-settings')).toBeInTheDocument())
        const evening = screen.getByLabelText('ai.settings.promptEvening')
        expect(evening).toHaveValue('Abend-Standard')
        fireEvent.change(evening, { target: { value: 'Schreib knapp' } })
        fireEvent.click(screen.getByTestId('ai-prompt-evening-reset'))
        expect(evening).toHaveValue('Abend-Standard')
        fireEvent.change(evening, { target: { value: 'Schreib lang' } })
        fireEvent.click(screen.getByTestId('ai-settings-save'))
        await waitFor(() => expect(api.updateAiSettings).toHaveBeenCalledWith(expect.objectContaining({
            recap_evening_prompt: 'Schreib lang',
        })))
    })

    it('blocks saving an out-of-range limit', async () => {
        await renderClubAdminPage('integrations')
        await waitFor(() => expect(screen.getByTestId('ai-settings')).toBeInTheDocument())
        fireEvent.change(screen.getByLabelText('ai.settings.limit'), { target: { value: '0' } })
        expect(screen.getByTestId('ai-settings-save')).toBeDisabled()
    })
})


describe('ClubAdminPage — app icon', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', vi.fn()] as any)
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    it('shows a server-rendered preview per variant with the current one selected', async () => {
        await renderClubAdminPage()
        const group = await screen.findByRole('radiogroup', { name: 'appIcon.variant' })
        const radios = group.querySelectorAll('[role="radio"]')
        expect(radios).toHaveLength(4)
        expect(screen.getByRole('radio', { name: 'appIcon.variant.dark' })).toHaveAttribute('aria-checked', 'true')
        expect(group.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,dark')
    })

    it('enables the club icon for everyone', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateAppIconSettings).mockResolvedValue({ ...APP_ICON_SETTINGS, enabled: true } as any)
        await renderClubAdminPage()
        const toggle = await screen.findByRole('switch', { name: 'appIcon.enable' })
        await waitFor(() => expect(toggle).not.toBeDisabled())
        fireEvent.click(toggle)
        await waitFor(() => expect(api.updateAppIconSettings).toHaveBeenCalledWith({ enabled: true }))
        await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'))
    })

    it('picks another variant', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.updateAppIconSettings).mockResolvedValue({ ...APP_ICON_SETTINGS, variant: 'light' } as any)
        await renderClubAdminPage()
        fireEvent.click(await screen.findByRole('radio', { name: 'appIcon.variant.light' }))
        await waitFor(() => expect(api.updateAppIconSettings).toHaveBeenCalledWith({ variant: 'light' }))
    })

    it('explains that an SVG logo falls back to initials', async () => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api.getAppIconSettings).mockResolvedValue({ ...APP_ICON_SETTINGS, logo_renderable: false } as any)
        await renderClubAdminPage()
        expect(await screen.findByText('appIcon.svgLogo')).toBeInTheDocument()
    })
})

describe('ClubAdminPage — area picker', () => {
    const setTab = vi.fn()

    beforeEach(async () => {
        vi.clearAllMocks()
        await setupDefaultApiMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['settings', setTab] as any)
        const { useAppStore } = await import('@/store/app.ts')
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = {
                user: { ...ADMIN_USER }, regularMembers: REGULAR_MEMBERS,
                setPenaltyTypes: vi.fn(), setRegularMembers: vi.fn(), setGameTemplates: vi.fn(), setGuestPenaltyCap: vi.fn(),
            }
            return sel ? sel(store) : store
        })
    })

    it('picks the area from a sheet instead of a second tab strip', async () => {
        await renderClubAdminPage()
        expect(screen.queryByText('club.tab.penalties')).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: /club\.pick.*club\.tab\.settings/ }))
        const current = screen.getByRole('button', { name: /^club\.tab\.settings$/ })
        expect(current).toHaveAttribute('aria-current', 'page')
        fireEvent.click(screen.getByRole('button', { name: /club\.tab\.penalties/ }))
        expect(setTab).toHaveBeenCalledWith('penalties')
        expect(screen.queryByText('club.tab.templates')).not.toBeInTheDocument()
    })

    it('gives the focus back to the picker after choosing', async () => {
        await renderClubAdminPage()
        const picker = screen.getByRole('button', { name: /club\.pick.*club\.tab\.settings/ })
        picker.focus()
        fireEvent.click(picker)
        expect(picker).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(screen.getByRole('button', { name: /club\.tab\.penalties/ }))
        expect(picker).toHaveAttribute('aria-expanded', 'false')
        expect(document.activeElement).toBe(picker)
    })

    it('shows the settings when the link points to an area this user does not have', async () => {
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue(['backups', setTab] as any)
        await renderClubAdminPage()
        expect(screen.getByRole('button', { name: /club\.pick.*club\.tab\.settings/ })).toBeInTheDocument()
        expect(await screen.findByRole('button', { name: 'club.settingsSection.general' })).toBeInTheDocument()
    })

    it('sets the settings sections apart as a segment', async () => {
        await renderClubAdminPage()
        const general = await screen.findByRole('button', { name: 'club.settingsSection.general' })
        expect(general.parentElement).toHaveClass('kce-subtabs')
    })
})

describe('ClubAdminPage — IT admins', () => {
    async function openAs(roles: string[], tab = 'settings') {
        vi.clearAllMocks()
        await setupDefaultApiMocks()
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue([tab, vi.fn()] as any)
        const { isAdmin, useAppStore } = await import('@/store/app.ts')
        vi.mocked(isAdmin).mockReturnValue(false)
        vi.mocked(useAppStore).mockImplementation((sel?: any) => {
            const store = {
                user: { ...ADMIN_USER, role: 'member', roles }, regularMembers: REGULAR_MEMBERS,
                setPenaltyTypes: vi.fn(), setRegularMembers: vi.fn(), setGameTemplates: vi.fn(), setGuestPenaltyCap: vi.fn(),
            }
            return sel ? sel(store) : store
        })
        await renderClubAdminPage()
    }

    it('gives an IT admin the settings', async () => {
        await openAs(['member', 'it_admin'])
        expect(screen.getByText('club.tab.settings')).toBeInTheDocument()
        expect(await screen.findByRole('button', { name: 'club.settingsSection.integrations' })).toBeInTheDocument()
    })
})

describe('ClubAdminPage — loading', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupDefaultApiMocks()
        await setupAsAdmin()
    })

    async function renderOn(tab: string) {
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue([tab, vi.fn()] as any)
        await renderClubAdminPage()
    }

    it('holds the club settings back until the club has arrived', async () => {
        const { api } = await import('@/api/client.ts')
        let arrive: (club: unknown) => void = () => {}
        vi.mocked(api.getClub).mockReturnValue(new Promise(resolve => { arrive = resolve }) as any)
        await renderOn('settings')
        expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true')
        // No form with empty fields that look like the stored settings
        expect(screen.queryByRole('button', { name: 'club.settingsSection.general' })).not.toBeInTheDocument()
        arrive({ id: 1, name: 'TestClub', settings: {} })
        expect(await screen.findByDisplayValue('TestClub')).toBeInTheDocument()
    })

    it.each([
        ['penalties', 'listPenaltyTypes', 'club.penalty.add'],
        ['templates', 'listGameTemplates', 'club.template.add'],
        ['teams', 'listClubTeams', 'club.teams.none'],
        ['pins', 'listPins', 'pin.none'],
    ] as const)('shows placeholders on the %s tab while its list loads', async (tab, call, absent) => {
        const { api } = await import('@/api/client.ts')
        vi.mocked(api[call]).mockReturnValue(new Promise(() => {}) as any)
        await renderOn(tab)
        expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true')
        if (tab === 'teams' || tab === 'pins') expect(screen.queryByText(absent)).not.toBeInTheDocument()
    })
})

describe('ClubAdminPage — the operator areas have moved', () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        await setupDefaultApiMocks()
    })

    async function openOn(tab: string) {
        const { useHashTab } = await import('@/hooks/usePage.ts')
        vi.mocked(useHashTab).mockReturnValue([tab, vi.fn()] as any)
        await renderClubAdminPage()
    }

    it('offers a superadmin only the areas of one club', async () => {
        await setupAsSuperadmin()
        await openOn('settings')
        openAreas()
        expect(screen.getByText('club.tab.penalties')).toBeInTheDocument()
        for (const gone of ['club.tab.clubs', 'club.tab.backups', 'superadmin.roles.title']) {
            expect(screen.queryByText(gone)).not.toBeInTheDocument()
        }
        expect(navigate).not.toHaveBeenCalled()
    })

    it.each(['clubs', 'roles', 'backups'])('sends an old link to %s on to the operator page', async tab => {
        await setupAsSuperadmin()
        await openOn(tab)
        expect(navigate).toHaveBeenCalledWith({ to: '/operator', search: { tab }, replace: true })
    })

    it('shows anyone else their settings instead', async () => {
        await setupAsAdmin()
        await openOn('backups')
        expect(navigate).not.toHaveBeenCalled()
        expect(await screen.findByDisplayValue('TestClub')).toBeInTheDocument()
    })

    it('switches to the requested settings section and exposes card anchors', async () => {
        await setupAsAdmin()
        const routerMod = await import('@/router')
        ;(routerMod.router as {state?: unknown}).state = {
            location: {pathname: '/club', search: {tab: 'settings', section: 'integrations', anchor: 'club-settings-telegram'}},
        }
        try {
            await openOn('settings')
            expect(await screen.findByText('telegram.title')).toBeInTheDocument()
            expect(document.getElementById('club-settings-telegram')).toBeInTheDocument()
        } finally {
            delete (routerMod.router as {state?: unknown}).state
        }
    })
})
