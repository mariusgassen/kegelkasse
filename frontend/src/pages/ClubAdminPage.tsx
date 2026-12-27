/**
 * Club admin page — settings, penalty types, game templates, invites.
 * Write operations guarded by AdminGuard (admin/superadmin only).
 */
import {Caption} from '@/components/ui/Caption.tsx'
import {PenaltySuggestions} from '@/components/ai/AiSuggestions.tsx'
import {useEffect, useRef, useState} from 'react'
import type {ChangeEvent} from 'react'
import {useHashTab} from '@/hooks/usePage.ts'
import {useDeepLinkVersion, flashDeepLinkTarget} from '@/hooks/useDeepLink.ts'
import {getHashParams, clearHashParams} from '@/utils/hashParams.ts'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {router} from '@/router'
import type {AiFeature, AiSettings, AppIconVariant, MapStyle, ReminderSettings, ReminderTypeSettings, EmailSettings, TelegramSettings} from '@/types.ts'
import {shareOrCopy} from '@/utils/share.ts'
import {parseAmount} from '@/utils/parse.ts'
import {applyClubTheme, hexToHsl, hslToHex} from '@/App.tsx'
import {DEFAULT_DARK_BG, DEFAULT_PRIMARY, DEFAULT_SECONDARY} from '@/lib/tokens'
import {isAdmin, isItAdmin, isSuperadmin, useAppStore} from '@/store/app.ts'
import {useT} from '@/i18n'
import {AdminGuard} from '@/components/ui/AdminGuard.tsx'
import {OfflineNotice} from '@/components/ui/OfflineNotice.tsx'
import {useOnline} from '@/hooks/useOnline.ts'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {Empty} from '@/components/ui/Empty.tsx'
import {EmojiPickerButton} from '@/components/ui/EmojiPickerButton.tsx'
import {SoundPickerButton} from '@/components/ui/SoundPickerButton'
import {CardActionMenu} from '@/components/ui/ActionSheet.tsx'
import {showToast} from '@/components/ui/Toast.tsx'
import {toastError} from '@/utils/error.ts'
import {todayDateInput, toDateInput} from '@/lib/datetime.ts'
import {pastHoldersValid} from '@/lib/pins.ts'
import {PastHolderFields} from '@/components/PastHolderFields.tsx'
import type {ClubPin, ClubConfigBundle, GameTemplate, PastPinHolder, PenaltyType, RegularMember as RegularMemberType} from '@/types.ts'
import {AuditLogTab} from '@/components/club/AuditLogTab'
import {Switch} from '@/components/ui/Switch'
import {MAX_HOLD_SECONDS, MIN_HOLD_SECONDS} from '@/lib/capture'
import {captureHoldMs} from '@/lib/clubSettings'
import {formatIban, isValidIban, MAX_ACCOUNT_HOLDER, normalizeIban} from '@/lib/girocode'
import {Tabs} from '@/components/ui/Tabs'
import {AreaPicker} from '@/components/ui/AreaPicker.tsx'
import {SkeletonCard, SkeletonRows} from '@/components/ui/Skeleton'
import {Button} from '@/components/ui/Button.tsx'
import {ScoreboardLink} from '@/components/club/ScoreboardLink.tsx'
import {AddButton} from '@/components/ui/AddButton.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {Markdown} from '@/components/ui/Markdown.tsx'
import {MarkdownField} from '@/components/ui/MarkdownField.tsx'
import {euro as fe} from '@/lib/format.ts'

/** Areas that moved to the operator's page. */
const OPERATOR_TABS: string[] = ['clubs', 'roles', 'backups']

export function ClubAdminPage() {
    const t = useT()
    const user = useAppStore(s => s.user)
    const {setPenaltyTypes, setRegularMembers, setGameTemplates} = useAppStore()
    const [tab, setTab] = useHashTab<'settings' | 'penalties' | 'templates' | 'teams' | 'clubs' | 'roles' | 'members' | 'pins' | 'season' | 'audit' | 'backups'>('settings', ['settings', 'penalties', 'templates', 'teams', 'clubs', 'roles', 'members', 'pins', 'season', 'audit', 'backups'])

    const qc = useQueryClient()
    const {data: club, isLoading: clubLoading} = useQuery({queryKey: ['club'], queryFn: api.getClub, staleTime: 60000})
    const {data: penaltyTypes = [], refetch: refetchPT, isLoading: penaltyTypesLoading} = useQuery({
        queryKey: ['penalty-types'], queryFn: async () => {
            const d = await api.listPenaltyTypes();
            setPenaltyTypes(d);
            return d
        }
    })
    const {data: gameTemplates = [], refetch: refetchGT, isLoading: templatesLoading} = useQuery({
        queryKey: ['game-templates'], queryFn: async () => {
            const d = await api.listGameTemplates();
            setGameTemplates(d);
            return d
        }
    })
    const {data: regularMembers = []} = useQuery({
        queryKey: ['regular-members'], queryFn: async () => {
            const d = await api.listRegularMembers();
            setRegularMembers(d);
            return d
        }
    })

    const ALL_TABS = [
        {id: 'settings', label: t('club.tab.settings'), icon: '⚙️'},
        {id: 'penalties', label: t('club.tab.penalties'), icon: '⚠️'},
        {id: 'templates', label: t('club.tab.templates'), icon: '🏆'},
        {id: 'teams', label: t('club.tab.teams'), icon: '🤝'},
        {id: 'pins', label: t('club.tab.pins'), icon: '📌'},
        {id: 'audit', label: t('club.tab.audit'), icon: '📜'},
    ]

    // IT admins see the area they can use, not a row of locked ones
    const limited = !isAdmin(user) && isItAdmin(user)
    const TABS = limited
        ? ALL_TABS.filter(tb => tb.id === 'settings')
        : ALL_TABS
    // A link to an area this user does not have (the default one included) leads to their own
    const movedToOperator = OPERATOR_TABS.includes(tab)
    const shownTab = !TABS.some(tb => tb.id === tab) ? TABS[0].id : tab
    // Old links and bookmarks to the operator's areas lead to their own page now
    const toOperator = movedToOperator && isSuperadmin(user)
    useEffect(() => {
        if (toOperator) router.navigate({to: '/operator', search: {tab}, replace: true}).catch(() => {})
    }, [toOperator, tab])
    // The members have their own page beside the administration, old links lead there
    useEffect(() => {
        if (tab === 'members') router.navigate({to: '/members', replace: true}).catch(() => {})
    }, [tab])
    // A year is closed by the audit in the treasury
    useEffect(() => {
        if (tab === 'season') router.navigate({to: '/treasury', search: {tab: 'audit'}, replace: true}).catch(() => {})
    }, [tab])

    return (
        <div style={{position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column'}}>
            {/* One line instead of a tab strip; the page's name is in the navigation above or beside it */}
            <div className="flex-shrink-0 px-3 pt-3 pb-0">
                <div className="mb-2 border-b border-line/70 pb-1">
                    <AreaPicker label={t('club.pick')} items={TABS} value={shownTab} onChange={setTab as (id: string) => void}/>
                </div>
            </div>

            <div className="page-scroll px-3 pb-24">
                <OfflineNotice message={t('offline.noticeAdmin')}/>
                {shownTab === 'settings' && (
                    <AdminGuard roles={['admin', 'it_admin']}>
                        {clubLoading ? <SkeletonCard lines={5}/> : (
                            <ClubSettingsTab club={club} onSaved={async () => {
                                await qc.invalidateQueries({queryKey: ['club']})
                                showToast(t('club.savedOk'))
                            }}/>
                        )}
                    </AdminGuard>
                )}
                {shownTab === 'penalties' && (
                    <AdminGuard>
                        {penaltyTypesLoading ? <SkeletonRows rows={5}/>
                            : <PenaltyTypesTab penaltyTypes={penaltyTypes} onChanged={refetchPT}/>}
                    </AdminGuard>
                )}
                {shownTab === 'templates' && (
                    <AdminGuard>
                        {templatesLoading ? <SkeletonRows rows={5}/>
                            : <GameTemplatesTab templates={gameTemplates} onChanged={refetchGT}/>}
                    </AdminGuard>
                )}
                {shownTab === 'teams' && (
                    <AdminGuard>
                        <ClubTeamsTab/>
                    </AdminGuard>
                )}
                {shownTab === 'pins' && (
                    <AdminGuard>
                        <PinsTab regularMembers={regularMembers}/>
                    </AdminGuard>
                )}
                {shownTab === 'audit' && (
                    <AdminGuard>
                        <AuditLogTab/>
                    </AdminGuard>
                )}
            </div>
        </div>
    )
}

// ── Club Settings ──
type Palette = { label: string; primary: string; secondary: string; bg: string }

function buildPalettes(h: number, t: ReturnType<typeof useT>): Palette[] {
    return [
        {label: t('club.palette.warm'), primary: hslToHex(h, 78, 56), secondary: hslToHex((h + 25) % 360, 45, 42), bg: hslToHex(h, 22, 9)},
        {label: t('club.palette.contrast'), primary: hslToHex(h, 75, 58), secondary: hslToHex((h + 180) % 360, 38, 42), bg: hslToHex(h, 18, 8)},
        {label: t('club.palette.triadic'), primary: hslToHex(h, 70, 58), secondary: hslToHex((h + 120) % 360, 42, 42), bg: hslToHex(h, 25, 9)},
        {label: t('club.palette.soft'), primary: hslToHex(h, 58, 60), secondary: hslToHex((h + 40) % 360, 32, 40), bg: hslToHex(h, 15, 11)},
    ]
}

const MAP_STYLE_OPTIONS = [
    {key: 'voyager' as const, labelKey: 'club.mapStyle.voyager' as const, icon: '🎨'},
    {key: 'club_dark' as const, labelKey: 'club.mapStyle.club_dark' as const, icon: '🎳'},
    {key: 'club_light' as const, labelKey: 'club.mapStyle.club_light' as const, icon: '🎳'},
    {key: 'dark_all' as const, labelKey: 'club.mapStyle.dark_all' as const, icon: '⚫'},
    {key: 'light_all' as const, labelKey: 'club.mapStyle.light_all' as const, icon: '⚪'},
] as const

function ClubSettingsTab({club, onSaved}: { club: any; onSaved: () => void }) {
    const t = useT()
    const qc = useQueryClient()
    const isOnline = useOnline()
    const user = useAppStore(s => s.user)
    const canAdmin = isAdmin(user)
    const canItAdmin = isItAdmin(user)
    const setGuestPenaltyCap = useAppStore(s => s.setGuestPenaltyCap)
    const [clubName, setClubName] = useState(club?.name || '')
    const [venue, setVenue] = useState(club?.settings?.home_venue || '')
    const [logoUploading, setLogoUploading] = useState(false)
    const [color1, setColor1] = useState(club?.settings?.primary_color || DEFAULT_PRIMARY)
    const [color2, setColor2] = useState(club?.settings?.secondary_color || DEFAULT_SECONDARY)
    const [bgColor, setBgColor] = useState(club?.settings?.bg_color || DEFAULT_DARK_BG)
    const [paletteBase, setPaletteBase] = useState(DEFAULT_PRIMARY)
    const [suggestions, setSuggestions] = useState<Palette[]>([])
    const [guestCap, setGuestCap] = useState(club?.settings?.guest_penalty_cap != null ? String(club.settings.guest_penalty_cap) : '')
    const [paypalMe, setPaypalMe] = useState(club?.settings?.paypal_me || '')
    const [bankHolder, setBankHolder] = useState(club?.settings?.bank_account_holder || '')
    const [bankIban, setBankIban] = useState(formatIban(club?.settings?.bank_iban || ''))
    const [ibanTouched, setIbanTouched] = useState(false)
    const [noRsvpExtra, setNoRsvpExtra] = useState(club?.settings?.no_cancel_fee != null ? String(club.settings.no_cancel_fee) : '')
    const [pinPenalty, setPinPenalty] = useState(club?.settings?.pin_penalty != null ? String(club.settings.pin_penalty) : '')
    const [defaultEveningTime, setDefaultEveningTime] = useState(club?.settings?.default_evening_time || '20:00')
    const [throwTracking, setThrowTracking] = useState(club?.settings?.throw_tracking_enabled !== false)
    const [audioCallouts, setAudioCallouts] = useState(club?.settings?.audio_callouts_enabled !== false)
    const [captureHoldSeconds, setCaptureHoldSeconds] = useState(
        String(Math.round(captureHoldMs(club?.settings) / 1000)),
    )
    const [publicSchedule, setPublicSchedule] = useState(club?.settings?.public_schedule_enabled === true)
    const [mapStyle, setMapStyle] = useState<MapStyle>(club?.settings?.map_style || 'voyager')
    const [section, setSection] = useState<'general' | 'operations' | 'integrations'>(canAdmin ? 'general' : 'integrations')
    const hashVersion = useDeepLinkVersion()
    const stopFlash = useRef<(() => void) | null>(null)
    useEffect(() => () => stopFlash.current?.(), [])

    useEffect(() => {
        const params = getHashParams()
        const sec = params.get('section')
        const anchor = params.get('anchor')
        if (!sec && !anchor) return
        if (sec === 'integrations' || (canAdmin && (sec === 'general' || sec === 'operations'))) {
            setSection(sec)
        }
        clearHashParams()
        if (anchor) {
            stopFlash.current?.()
            stopFlash.current = flashDeepLinkTarget(anchor)
        }
    }, [hashVersion, canAdmin])

    useEffect(() => {
        if (!club) return
        setClubName(club.name || '')
        setVenue(club.settings?.home_venue || '')
        setColor1(club.settings?.primary_color || DEFAULT_PRIMARY)
        setColor2(club.settings?.secondary_color || DEFAULT_SECONDARY)
        setBgColor(club.settings?.bg_color || DEFAULT_DARK_BG)
        setMapStyle(club.settings?.map_style || 'voyager')
        setGuestCap(club.settings?.guest_penalty_cap != null ? String(club.settings.guest_penalty_cap) : '')
        setPaypalMe(club.settings?.paypal_me || '')
        setBankHolder(club.settings?.bank_account_holder || '')
        setBankIban(formatIban(club.settings?.bank_iban || ''))
        setNoRsvpExtra(club.settings?.no_cancel_fee != null ? String(club.settings.no_cancel_fee) : '')
        setPinPenalty(club.settings?.pin_penalty != null ? String(club.settings.pin_penalty) : '')
        setDefaultEveningTime(club.settings?.default_evening_time || '20:00')
        setThrowTracking(club.settings?.throw_tracking_enabled !== false)
        setAudioCallouts(club.settings?.audio_callouts_enabled !== false)
        setCaptureHoldSeconds(String(Math.round(captureHoldMs(club.settings) / 1000)))
        setPublicSchedule(club.settings?.public_schedule_enabled === true)
    }, [club])

    function applyPalette(p: Palette) {
        setColor1(p.primary)
        setColor2(p.secondary)
        setBgColor(p.bg)
        applyClubTheme({settings: {primary_color: p.primary, secondary_color: p.secondary, bg_color: p.bg}})
    }

    function handleSuggest(hex: string) {
        const [h] = hexToHsl(hex)
        setSuggestions(buildPalettes(h, t))
    }

    function handleRandomPalette() {
        const h = Math.random() * 360
        const palettes = buildPalettes(h, t)
        applyPalette(palettes[Math.floor(Math.random() * palettes.length)])
        setSuggestions(palettes)
    }

    async function handleMapStyleChange(next: MapStyle) {
        setMapStyle(next)
        try {
            await api.updateClubSettings({map_style: next})
            await qc.invalidateQueries({queryKey: ['club']})
            showToast(t('club.savedOk'))
        } catch (e) {
            toastError(e)
        }
    }

    async function handleLogoUpload(file: File) {
        setLogoUploading(true)
        try {
            await api.uploadClubLogo(file)
            await qc.invalidateQueries({queryKey: ['club']})
            qc.invalidateQueries({queryKey: ['app-icon-settings']})
            showToast(t('club.savedOk'))
        } catch (e) {
            toastError(e)
        } finally {
            setLogoUploading(false)
        }
    }

    async function handleLogoRemove() {
        try {
            await api.deleteClubLogo()
            await qc.invalidateQueries({queryKey: ['club']})
            qc.invalidateQueries({queryKey: ['app-icon-settings']})
            showToast(t('club.savedOk'))
        } catch (e) {
            toastError(e)
        }
    }

    const ibanInvalid = !!bankIban.trim() && !isValidIban(bankIban)

    async function handleSave() {
        const cap = guestCap.trim() ? parseAmount(guestCap) : null
        const noRsvp = noRsvpExtra.trim() ? parseAmount(noRsvpExtra) : null
        const pinP = pinPenalty.trim() ? parseAmount(pinPenalty) : null
        const trimmedHold = captureHoldSeconds.trim()
        const holdSec = Number(trimmedHold)
        if (!trimmedHold || !Number.isInteger(holdSec) || holdSec < MIN_HOLD_SECONDS || holdSec > MAX_HOLD_SECONDS) {
            showToast(t('club.captureHold.invalid'), 'error')
            return
        }
        if (ibanInvalid || !bankIban.trim() !== !bankHolder.trim()) {
            showToast(t(ibanInvalid ? 'club.bank.invalidIban' : 'club.bank.incomplete'), 'error')
            return
        }
        try {
            await api.updateClubSettings({
                name: clubName || undefined,
                home_venue: venue,
                primary_color: color1,
                secondary_color: color2,
                bg_color: bgColor,
                map_style: mapStyle,
                guest_penalty_cap: cap,
                paypal_me: paypalMe.trim() || null,
                bank_iban: normalizeIban(bankIban) || null,
                bank_account_holder: bankHolder.trim() || null,
                no_cancel_fee: noRsvp,
                pin_penalty: pinP,
                default_evening_time: defaultEveningTime || undefined,
                throw_tracking_enabled: throwTracking,
                audio_callouts_enabled: audioCallouts,
                capture_hold_seconds: holdSec,
                public_schedule_enabled: publicSchedule,
            })
            applyClubTheme({settings: {primary_color: color1, secondary_color: color2, bg_color: bgColor}})
            // the icon variants are derived from the palette (#102)
            qc.invalidateQueries({queryKey: ['app-icon-settings']})
            setGuestPenaltyCap(cap)
            onSaved()
        } catch (e) {
            toastError(e)
        }
    }

    return (
        <div className="flex flex-col gap-4">
            <Tabs value={section} onChange={setSection} className="-mb-1" nested items={[
                ...(canAdmin ? [
                    {id: 'general' as const, label: t('club.settingsSection.general')},
                    {id: 'operations' as const, label: t('club.settingsSection.operations')},
                ] : []),
                {id: 'integrations' as const, label: t('club.settingsSection.integrations')},
            ]}/>

            {canAdmin && section === 'general' && <>
            {/* ── Allgemein ── */}
            <div id="club-settings-general" className="kce-card p-4">
                <div className="sec-heading kce-tab-title mb-3">{t('club.settings.general')}</div>
                <Field label={t('club.name.label')} className="mb-3">
                    <input className="kce-input" value={clubName} onChange={e => setClubName(e.target.value)}
                           placeholder="Vereinsname"/>
                </Field>
                <Field label={t('club.defaultVenue')} className="mt-3">
                    <input className="kce-input" value={venue} onChange={e => setVenue(e.target.value)}
                           placeholder={t('club.defaultVenuePlaceholder')}/>
                </Field>
                <Field label={t('schedule.defaultTime')} className="mt-3">
                    <input type="time" className="kce-input" style={{width: 'auto'}} value={defaultEveningTime}
                           onChange={e => setDefaultEveningTime(e.target.value)}/>
                    <p className="text-xs text-muted mt-1">{t('schedule.defaultTimeHint')}</p>
                </Field>
            </div>

            {/* ── Erscheinungsbild ── */}
            <div id="club-settings-appearance" className="kce-card p-4">
                <div className="sec-heading mb-3">{t('club.settings.appearance')}</div>

                {/* Logo */}
                <div className="mb-4 pb-4 border-b border-line">
                    <label className="field-label mb-2">{t('club.logo')}</label>
                    <div className="flex items-center gap-3">
                        {club?.settings?.logo_url ? (
                            <img src={club.settings.logo_url} alt="Logo"
                                 className="h-12 w-12 rounded-lg object-contain bg-surface flex-shrink-0"
                                 style={{border: '1px solid var(--line)'}}/>
                        ) : (
                            <div className="h-12 w-12 rounded-lg flex items-center justify-center flex-shrink-0 text-muted text-xl"
                                 style={{background: 'var(--surface)', border: '1px solid var(--line)'}}>🎳</div>
                        )}
                        <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                            <label className={`btn-secondary text-xs px-3 py-1.5 cursor-pointer inline-flex items-center gap-1.5 ${logoUploading ? 'opacity-50 pointer-events-none' : ''}`}>
                                {logoUploading ? t('club.logo.uploading') : t('club.logo.upload')}
                                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/svg+xml"
                                       className="sr-only"
                                       disabled={logoUploading}
                                       onChange={e => { const f = e.target.files?.[0]; if (f) handleLogoUpload(f); e.target.value = '' }}/>
                            </label>
                            {club?.settings?.logo_url && (
                                <button type="button" className="text-xs text-muted hover:text-danger-fg text-left"
                                        onClick={handleLogoRemove}>
                                    {t('club.logo.remove')}
                                </button>
                            )}
                            <p className="text-xs text-muted">{t('club.logo.hint')}</p>
                        </div>
                    </div>
                </div>

                <div className="flex gap-3">
                    <Field label={t('club.color.primary')} className="flex-1">
                        <div className="flex gap-2 items-center">
                            <input type="color" value={color1} onChange={e => {
                                setColor1(e.target.value)
                                applyClubTheme({settings: {primary_color: e.target.value, secondary_color: color2, bg_color: bgColor}})
                            }} className="w-10 h-9 rounded cursor-pointer border-0 bg-transparent"/>
                            <span className="text-muted text-xs font-mono">{color1}</span>
                        </div>
                    </Field>
                    <Field label={t('club.color.secondary')} className="flex-1">
                        <div className="flex gap-2 items-center">
                            <input type="color" value={color2} onChange={e => {
                                setColor2(e.target.value)
                                applyClubTheme({settings: {primary_color: color1, secondary_color: e.target.value, bg_color: bgColor}})
                            }} className="w-10 h-9 rounded cursor-pointer border-0 bg-transparent"/>
                            <span className="text-muted text-xs font-mono">{color2}</span>
                        </div>
                    </Field>
                    <Field label={t('club.color.bg')} className="flex-1">
                        <div className="flex gap-2 items-center">
                            <input type="color" value={bgColor} onChange={e => {
                                setBgColor(e.target.value)
                                applyClubTheme({settings: {primary_color: color1, secondary_color: color2, bg_color: e.target.value}})
                            }} className="w-10 h-9 rounded cursor-pointer border-0 bg-transparent"/>
                            <span className="text-muted text-xs font-mono">{bgColor}</span>
                        </div>
                    </Field>
                </div>

                {/* ── Palette generator ── */}
                <div className="mt-4 pt-4 border-t border-line">
                    <Caption className="mb-3">
                        {t('club.palette.title')}
                    </Caption>
                    <div className="flex gap-2 items-end">
                        <Field label={t('club.palette.baseColor')}>
                            <input type="color" value={paletteBase}
                                   onChange={e => setPaletteBase(e.target.value)}
                                   className="w-10 h-9 rounded cursor-pointer border-0 bg-transparent"/>
                        </Field>
                        <Button variant="secondary" className="text-xs px-3 py-2"
                                onClick={() => handleSuggest(paletteBase)}>
                            {t('club.palette.suggest')}
                        </Button>
                        <Button variant="secondary" className="text-xs px-3 py-2"
                                onClick={handleRandomPalette}>
                            {t('club.palette.random')}
                        </Button>
                    </div>
                    {suggestions.length > 0 && (
                        <div className="grid grid-cols-2 gap-2 mt-3">
                            {suggestions.map((p, i) => (
                                <button key={i} onClick={() => applyPalette(p)}
                                        className="flex items-center gap-2 p-2.5 rounded-lg border border-line hover:border-accent active:scale-95 transition text-left">
                                    <div className="flex gap-0.5 flex-shrink-0">
                                        <div className="w-5 h-5 rounded-full border border-white/10"
                                             style={{background: p.bg}}/>
                                        <div className="w-5 h-5 rounded-full border border-white/10"
                                             style={{background: p.primary}}/>
                                        <div className="w-5 h-5 rounded-full border border-white/10"
                                             style={{background: p.secondary}}/>
                                    </div>
                                    <span className="text-xs text-muted">{p.label}</span>
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {/* ── Sticker-Karte Stil ── */}
                <div className="mt-4 pt-4 border-t border-line">
                    <Caption className="mb-1">
                        {t('club.mapStyle.title')}
                    </Caption>
                    <p className="text-xs text-muted mb-3">{t('club.mapStyle.hint')}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {MAP_STYLE_OPTIONS.map(ms => {
                            const active = mapStyle === ms.key
                            return (
                                <button
                                    key={ms.key}
                                    type="button"
                                    onClick={() => handleMapStyleChange(ms.key)}
                                    disabled={!isOnline}
                                    className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-left transition ${
                                        active
                                            ? 'border-accent bg-accent/10 shadow-sm font-semibold'
                                            : 'border-line hover:border-line-strong'
                                    }`}
                                >
                                    <span className="text-base flex-shrink-0">{ms.icon}</span>
                                    <span className="text-xs flex-1 min-w-0 truncate">{t(ms.labelKey)}</span>
                                    {active && <span className="text-accent text-xs font-bold">✓</span>}
                                </button>
                            )
                        })}
                    </div>
                </div>
            </div>

            {/* ── App-Icon ── */}
            <AppIconCard/>
            </>}

            {canAdmin && section === 'operations' && <>
            {/* ── Sonderstrafen ── */}
            <div id="club-settings-penalties" className="kce-card p-4">
                <div className="sec-heading mb-3">{t('club.settings.specialPenalties')}</div>
                <Field label={t('club.penalty.guestCap')} className="mb-3">
                    <div className="flex items-center gap-2">
                        <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">€</span>
                        <input className="kce-input flex-1" type="text" inputMode="decimal"
                               value={guestCap} placeholder={t('club.penalty.guestCapPlaceholder')}
                               onChange={e => setGuestCap(e.target.value)}/>
                    </div>
                    <p className="text-xs text-muted mt-1">{t('club.penalty.guestCapHint')}</p>
                </Field>
                <Field label={t('club.noRsvpExtra')} className="mb-3">
                    <div className="flex items-center gap-2">
                        <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">€</span>
                        <input className="kce-input flex-1" type="text" inputMode="decimal"
                               value={noRsvpExtra} placeholder={t('club.noRsvpExtraPlaceholder')}
                               onChange={e => setNoRsvpExtra(e.target.value)}/>
                    </div>
                    <p className="text-xs text-muted mt-1">{t('club.noRsvpExtraHint')}</p>
                </Field>
                <Field label={t('club.pinPenalty')}>
                    <div className="flex items-center gap-2">
                        <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">€</span>
                        <input className="kce-input flex-1" type="text" inputMode="decimal"
                               value={pinPenalty} placeholder={t('club.pinPenaltyPlaceholder')}
                               onChange={e => setPinPenalty(e.target.value)}/>
                    </div>
                    <p className="text-xs text-muted mt-1">{t('club.pinPenaltyHint')}</p>
                </Field>
            </div>

            {/* ── Wurf-Erfassung ── */}
            <div className="kce-card p-4">
                <div className="sec-heading mb-3">{t('club.settings.throwTracking')}</div>
                <Switch checked={throwTracking} onChange={setThrowTracking} label={t('club.throwTracking.label')} hint={t('club.throwTracking.hint')}/>
            </div>

            {/* ── Audio-Ansagen ── */}
            <div className="kce-card p-4">
                <div className="sec-heading mb-3">{t('club.settings.audioCallouts')}</div>
                <Switch checked={audioCallouts} onChange={setAudioCallouts} label={t('club.audioCallouts.label')} hint={t('club.audioCallouts.hint')}/>
            </div>

            {/* ── Schnellerfassung-Timer ── */}
            <div className="kce-card p-4">
                <div className="sec-heading mb-3">{t('club.settings.captureHold')}</div>
                <Field label={t('club.captureHold.label')} htmlFor="club-capture-hold-seconds">
                    <div className="flex items-center gap-2">
                        <input id="club-capture-hold-seconds" className="kce-input flex-1" type="number" inputMode="numeric"
                               min={MIN_HOLD_SECONDS} max={MAX_HOLD_SECONDS} step={1}
                               value={captureHoldSeconds}
                               onChange={e => setCaptureHoldSeconds(e.target.value)}/>
                        <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">s</span>
                    </div>
                    <p className="text-xs text-muted mt-1">{t('club.captureHold.hint')}</p>
                </Field>
            </div>

            {/* ── Öffentliche Termine ── */}
            <div className="kce-card p-4">
                <div className="sec-heading mb-3">{t('club.settings.publicSchedule')}</div>
                <Switch checked={publicSchedule} onChange={setPublicSchedule} label={t('club.publicSchedule.label')} hint={t('club.publicSchedule.hint')}/>
                {publicSchedule && club?.slug && (
                    <div className="bg-surface-2 rounded-lg p-2.5 mt-3 text-sm font-mono text-ink break-all select-all">
                        {`${window.location.origin}/api/v1/public/clubs/${club.slug}/schedule`}
                    </div>
                )}
            </div>

            {/* ── TV-Scoreboard ── */}
            <ScoreboardLinkCard token={club?.settings?.scoreboard_token ?? null} canRegenerate={canItAdmin}/>

            {/* ── Zahlungen ── */}
            <div id="club-settings-payments" className="kce-card p-4">
                <div className="sec-heading mb-3">{t('club.settings.payments')}</div>
                <Field label={t('club.paypalMe')}>
                    <div className="flex items-center gap-2">
                        <span className="text-muted text-xs flex-shrink-0">paypal.me/</span>
                        <input className="kce-input flex-1" type="text"
                               value={paypalMe} placeholder={t('club.paypalMePlaceholder')}
                               onChange={e => setPaypalMe(e.target.value.replace(/^https?:\/\/paypal\.me\//i, '').trim())}/>
                    </div>
                    <p className="text-xs text-muted mt-1">{t('club.paypalMeHint')}</p>
                </Field>
                <div className="mt-4 pt-3 border-t border-line flex flex-col gap-3">
                    <div className="text-sm font-bold text-ink">{t('club.bank.title')}</div>
                    <Field label={t('club.bank.holder')} htmlFor="club-bank-holder" hint={t('club.bank.holderHint')}>
                        <input id="club-bank-holder" className="kce-input" type="text" maxLength={MAX_ACCOUNT_HOLDER}
                               value={bankHolder} placeholder={t('club.bank.holderPlaceholder')}
                               onChange={e => setBankHolder(e.target.value)}/>
                    </Field>
                    <Field label={t('club.bank.iban')} htmlFor="club-bank-iban" hint={t('club.bank.hint')}
                           error={ibanTouched && ibanInvalid && t('club.bank.invalidIban')}>
                        <input id="club-bank-iban" className="kce-input" type="text" autoCapitalize="characters"
                               autoComplete="off" spellCheck={false}
                               value={bankIban} placeholder="DE00 0000 0000 0000 0000 00"
                               onChange={e => setBankIban(e.target.value)}
                               onBlur={() => { setIbanTouched(true); setBankIban(formatIban(bankIban)) }}/>
                    </Field>
                </div>
            </div>
            </>}

            {canAdmin && section !== 'integrations' && (
                <Button variant="primary" block onClick={handleSave} disabled={!isOnline}>
                    {isOnline ? t('action.save') : t('offline.btnLabel')}
                </Button>
            )}

            {section === 'integrations' && <>
            {canAdmin && <ReminderSettingsCard />}
            {canItAdmin && <EmailSettingsCard />}
            {canItAdmin && <TelegramSettingsCard />}
            {canItAdmin && <AiSettingsCard />}
            {canAdmin && <BroadcastPushCard />}
            {canItAdmin && !canAdmin && (
                <ScoreboardLinkCard token={club?.settings?.scoreboard_token ?? null} canRegenerate={canItAdmin}/>
            )}
            {canItAdmin && <ClubConfigCard />}
            </>}
        </div>
    )
}


/**
 * Club-branded install icon (#102). The previews are rendered by the server — the same PNGs the
 * members' devices get — so what the admin picks is exactly what lands on the home screen.
 * Changes save immediately: there is nothing else on the card to batch them with.
 */
function AppIconCard() {
    const t = useT()
    const isOnline = useOnline()
    const qc = useQueryClient()
    const {data} = useQuery({queryKey: ['app-icon-settings'], queryFn: api.getAppIconSettings, staleTime: 60000})
    const mutation = useMutation({
        mutationFn: (d: {enabled?: boolean; variant?: AppIconVariant}) => api.updateAppIconSettings(d),
        onSuccess: (res) => {
            qc.setQueryData(['app-icon-settings'], res)
            qc.invalidateQueries({queryKey: ['club']})
            showToast(t('club.savedOk'))
        },
        onError: (e) => toastError(e),
    })
    const busy = !isOnline || mutation.isPending || !data
    const enabled = data?.enabled ?? false

    return (
        <div id="club-settings-app-icon" className="kce-card p-4">
            <div className="sec-heading mb-3">{t('appIcon.title')}</div>
            <Switch checked={enabled} onChange={next => mutation.mutate({enabled: next})} label={t('appIcon.enable')} hint={t('appIcon.hint')} disabled={busy}/>

            {data && (
                <>
                    <label className="field-label mt-4 mb-2">{t('appIcon.variant')}</label>
                    <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label={t('appIcon.variant')}>
                        {data.variants.map(v => {
                            const active = v.variant === data.variant
                            return (
                                <button key={v.variant} type="button" role="radio" aria-checked={active}
                                        disabled={busy}
                                        onClick={() => !active && mutation.mutate({variant: v.variant})}
                                        className={`flex flex-col items-center gap-1.5 p-2 rounded-xl border transition ${active ? 'border-accent bg-accent-tint' : 'border-line'}`}>
                                    <img src={v.preview} alt="" width={56} height={56}
                                         className="w-14 h-14 rounded-[22%] shadow"/>
                                    <span className={`text-xs ${active ? 'font-bold text-ink' : 'text-muted'}`}>
                                        {t(`appIcon.variant.${v.variant}`)}
                                    </span>
                                </button>
                            )
                        })}
                    </div>
                    {!data.has_logo && <p className="text-xs text-muted mt-2">{t('appIcon.noLogo')}</p>}
                    {data.has_logo && !data.logo_renderable && (
                        <p className="text-xs text-danger-fg mt-2">{t('appIcon.svgLogo')}</p>
                    )}
                    <p className="text-xs text-muted mt-3">{t('appIcon.platforms')}</p>
                </>
            )}
        </div>
    )
}


/**
 * The public TV/beamer scoreboard link (#74).
 *
 * Same shape as the iCal subscribe sheet: show the URL, make it copyable, and let an admin rotate
 * it. Rotating is behind a confirmation because it silently blanks whatever screen is currently
 * showing the old link.
 */
function ScoreboardLinkCard({token, canRegenerate = false}: {token: string | null; canRegenerate?: boolean}) {
    const t = useT()
    const isOnline = useOnline()
    const qc = useQueryClient()
    const [confirmRegen, setConfirmRegen] = useState(false)

    async function regenerate() {
        try {
            await api.regenerateScoreboardToken()
            await qc.invalidateQueries({queryKey: ['club']})
            setConfirmRegen(false)
            showToast(t('club.savedOk'))
        } catch (e) {
            toastError(e)
        }
    }

    return (
        <div id="club-settings-scoreboard" className="kce-card p-4">
            <div className="sec-heading mb-3">{t('scoreboard.title')}</div>
            <p className="text-xs text-muted mb-3">{t('scoreboard.hint')}</p>
            {token ? (
                <>
                    <ScoreboardLink token={token}/>
                    {canRegenerate && (
                        <>
                            <Button variant="secondary" size="sm" block className="mt-2" disabled={!isOnline}
                                    onClick={() => setConfirmRegen(true)}>
                                {t('scoreboard.regenerate')}
                            </Button>
                            <p className="text-xs text-muted mt-1">{t('scoreboard.regenerateHint')}</p>
                        </>
                    )}
                </>
            ) : (
                <SkeletonCard lines={2}/>
            )}

            {confirmRegen && (
                <ConfirmSheet open onClose={() => setConfirmRegen(false)} title={t('scoreboard.regenerate')}
                              message={t('scoreboard.regenerateConfirm')} confirmLabel={t('scoreboard.regenerate')}
                              withCancel onConfirm={regenerate}/>
            )}
        </div>
    )
}


/**
 * Portable club setup export/import — for seeding a second (e.g. test/staging) club with the
 * same penalty types, game templates, teams, pins and base settings. Export is a plain JSON
 * download; import is destructive (replaces the target club's setup) so it goes through a
 * confirmation sheet before the request fires.
 */
function ClubConfigCard() {
    const t = useT()
    const isOnline = useOnline()
    const qc = useQueryClient()
    const fileInputRef = useRef<HTMLInputElement>(null)
    const [pendingBundle, setPendingBundle] = useState<ClubConfigBundle | null>(null)
    const [importing, setImporting] = useState(false)
    const [exportingPdf, setExportingPdf] = useState(false)

    async function exportConfig() {
        try {
            const bundle = await api.exportClubConfig()
            const blob = new Blob([JSON.stringify(bundle, null, 2)], {type: 'application/json'})
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            const slug = (bundle.club_name ?? 'club').toLowerCase()
                .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'club'
            a.download = `kegelkasse_config_${slug}.json`
            document.body.appendChild(a)
            a.click()
            document.body.removeChild(a)
            URL.revokeObjectURL(url)
        } catch (e) {
            toastError(e)
        }
    }

    async function exportPdf() {
        setExportingPdf(true)
        try {
            await api.downloadClubConfigPdf()
        } catch (e) {
            toastError(e)
        } finally {
            setExportingPdf(false)
        }
    }

    function onFileSelected(e: ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        const reader = new FileReader()
        reader.onload = () => {
            try {
                const parsed = JSON.parse(String(reader.result)) as ClubConfigBundle
                if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.penalty_types)) {
                    throw new Error('invalid')
                }
                setPendingBundle(parsed)
            } catch {
                showToast(t('club.config.importInvalid'))
            }
        }
        reader.readAsText(file)
    }

    async function confirmImport() {
        if (!pendingBundle) return
        setImporting(true)
        try {
            await api.importClubConfig(pendingBundle)
            await Promise.all([
                qc.invalidateQueries({queryKey: ['club']}),
                qc.invalidateQueries({queryKey: ['penalty-types']}),
                qc.invalidateQueries({queryKey: ['game-templates']}),
                qc.invalidateQueries({queryKey: ['club-teams']}),
                qc.invalidateQueries({queryKey: ['pins']}),
            ])
            setPendingBundle(null)
            showToast(t('club.config.importOk'))
        } catch (e) {
            toastError(e)
        } finally {
            setImporting(false)
        }
    }

    return (
        <div id="club-settings-config" className="kce-card p-4">
            <div className="sec-heading mb-3"><span>{t('club.config.title')}</span></div>
            <p className="text-xs text-muted mb-3">{t('club.config.hint')}</p>
            <div className="flex gap-2">
                <Button variant="secondary" className="flex-1" onClick={exportConfig} disabled={!isOnline}>
                    {t('club.config.export')}
                </Button>
                <Button variant="secondary" className="flex-1" disabled={!isOnline}
                        onClick={() => fileInputRef.current?.click()}>
                    {t('club.config.import')}
                </Button>
                <input ref={fileInputRef} type="file" accept="application/json" className="hidden"
                       onChange={onFileSelected}/>
            </div>
            <Button variant="secondary" block className="mt-2" onClick={exportPdf}
                    disabled={!isOnline || exportingPdf}>
                {exportingPdf ? t('action.loading') : t('club.config.exportPdf')}
            </Button>

            {pendingBundle && (
                <ConfirmSheet open onClose={() => setPendingBundle(null)} title={t('club.config.import')}
                              message={t('club.config.importConfirm')}
                              confirmLabel={importing ? t('action.loading') : t('club.config.import')}
                              withCancel busy={importing} onConfirm={confirmImport}>
                    {pendingBundle.club_name && (
                        <p className="text-xs text-muted">
                            {t('club.config.importSource').replace('{name}', pendingBundle.club_name)}
                        </p>
                    )}
                    <ul className="text-sm text-ink space-y-1">
                        <li><span aria-hidden="true">⚠️</span> <span>{t('club.tab.penalties')}: {pendingBundle.penalty_types.length}</span></li>
                        <li><span aria-hidden="true">🏆</span> <span>{t('club.tab.templates')}: {pendingBundle.game_templates.length}</span></li>
                        <li><span aria-hidden="true">🤝</span> <span>{t('club.tab.teams')}: {pendingBundle.teams.length}</span></li>
                        <li><span aria-hidden="true">📌</span> <span>{t('club.tab.pins')}: {pendingBundle.pins.length}</span></li>
                    </ul>
                </ConfirmSheet>
            )}
        </div>
    )
}


function EmailSettingsCard() {
    const t = useT()
    const isOnline = useOnline()
    const qc = useQueryClient()
    const {data: saved, isLoading} = useQuery<EmailSettings>({
        queryKey: ['email-settings'],
        queryFn: api.getEmailSettings,
        staleTime: 60000,
    })

    const [enabled, setEnabled] = useState(false)
    const [host, setHost] = useState('')
    const [port, setPort] = useState(587)
    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [fromAddress, setFromAddress] = useState('')
    const [fromName, setFromName] = useState('')
    const [useTls, setUseTls] = useState(true)
    const [useSsl, setUseSsl] = useState(false)
    const [baseUrl, setBaseUrl] = useState('')
    const [landingUrl, setLandingUrl] = useState('')
    const [passwordSet, setPasswordSet] = useState(false)
    const [saving, setSaving] = useState(false)
    const [testing, setTesting] = useState(false)

    useEffect(() => {
        if (!saved) return
        setEnabled(saved.enabled)
        setHost(saved.host || '')
        setPort(saved.port || 587)
        setUsername(saved.username || '')
        setFromAddress(saved.from_address || '')
        setFromName(saved.from_name || '')
        setUseTls(saved.use_tls)
        setUseSsl(saved.use_ssl)
        setBaseUrl(saved.base_url || '')
        setLandingUrl(saved.landing_url || '')
        setPasswordSet(saved.password_set)
    }, [saved])

    async function handleSave() {
        setSaving(true)
        try {
            const payload: Partial<EmailSettings> & { password?: string } = {
                enabled, host: host.trim(), port, username: username.trim(),
                from_address: fromAddress.trim(), from_name: fromName.trim(),
                use_tls: useTls, use_ssl: useSsl, base_url: baseUrl.trim(), landing_url: landingUrl.trim(),
            }
            if (password) payload.password = password
            const res = await api.updateEmailSettings(payload)
            setPassword('')
            setPasswordSet(res.password_set)
            qc.invalidateQueries({queryKey: ['email-settings']})
            showToast(t('email.saved'))
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function handleTest() {
        setTesting(true)
        try {
            const res = await api.testEmailSettings()
            showToast(t('email.testSent').replace('{email}', res.sent_to))
        } catch (e) {
            toastError(e)
        } finally {
            setTesting(false)
        }
    }

    if (isLoading) return <SkeletonCard lines={3}/>

    return (
        <div id="club-settings-email" className="kce-card p-4">
            <div className="sec-heading mb-2">{t('email.title')}</div>
            <p className="text-xs text-muted mb-3">{t('email.hint')}</p>

            <div className="flex items-center justify-between py-1 mb-2">
                <span className="text-sm font-bold text-ink">{t('email.enabled')}</span>
                <ReminderToggle value={enabled} onChange={setEnabled}/>
            </div>

            <div className="space-y-3">
                <Field label={t('email.host')}>
                    <input className="kce-input" value={host} onChange={e => setHost(e.target.value)}
                           placeholder="smtp.example.com" autoCapitalize="none" autoCorrect="off"/>
                </Field>
                <div className="flex gap-3">
                    <Field label={t('email.port')} className="flex-1">
                        <input className="kce-input" type="number" value={port}
                               onChange={e => setPort(parseInt(e.target.value) || 587)}/>
                    </Field>
                    <Field label={t('email.fromName')} className="flex-[2]">
                        <input className="kce-input" value={fromName} onChange={e => setFromName(e.target.value)}
                               placeholder={t('email.fromNamePlaceholder')}/>
                    </Field>
                </div>
                <Field label={t('email.fromAddress')}>
                    <input className="kce-input" value={fromAddress} onChange={e => setFromAddress(e.target.value)}
                           placeholder="noreply@example.com" autoCapitalize="none" autoCorrect="off"/>
                </Field>
                <Field label={t('email.username')}>
                    <input className="kce-input" value={username} onChange={e => setUsername(e.target.value)}
                           placeholder={t('email.usernamePlaceholder')} autoCapitalize="none" autoCorrect="off"/>
                </Field>
                <Field label={t('email.password')}>
                    <input className="kce-input" type="password" value={password} onChange={e => setPassword(e.target.value)}
                           placeholder={passwordSet ? t('email.passwordSet') : t('email.passwordPlaceholder')} autoComplete="new-password"/>
                </Field>
                <div className="flex items-center justify-between py-0.5">
                    <span className="text-xs text-ink">{t('email.useTls')}</span>
                    <ReminderToggle value={useTls} onChange={v => { setUseTls(v); if (v) setUseSsl(false) }}/>
                </div>
                <div className="flex items-center justify-between py-0.5">
                    <span className="text-xs text-ink">{t('email.useSsl')}</span>
                    <ReminderToggle value={useSsl} onChange={v => { setUseSsl(v); if (v) setUseTls(false) }}/>
                </div>
                <Field label={t('email.baseUrl')}>
                    <input className="kce-input" value={baseUrl} onChange={e => setBaseUrl(e.target.value)}
                           placeholder="https://kegeln.meinverein.de" autoCapitalize="none" autoCorrect="off"/>
                    <p className="text-sm text-muted mt-1">{t('email.baseUrlHint')}</p>
                </Field>
                <Field label={t('email.landingUrl')}>
                    <input className="kce-input" value={landingUrl} onChange={e => setLandingUrl(e.target.value)}
                           placeholder="https://www.meinverein.de" autoCapitalize="none" autoCorrect="off"/>
                    <p className="text-sm text-muted mt-1">{t('email.landingUrlHint')}</p>
                </Field>
            </div>

            <div className="flex gap-2 mt-4">
                <Button variant="primary" className="flex-1" onClick={handleSave} disabled={!isOnline || saving}>
                    {saving ? '…' : (isOnline ? t('action.save') : t('offline.btnLabel'))}
                </Button>
                <Button variant="secondary" className="flex-shrink-0" onClick={handleTest}
                        disabled={!isOnline || testing || !enabled}>
                    {testing ? '…' : t('email.sendTest')}
                </Button>
            </div>
        </div>
    )
}


function TelegramSettingsCard() {
    const t = useT()
    const isOnline = useOnline()
    const qc = useQueryClient()
    const {data: saved, isLoading} = useQuery<TelegramSettings>({
        queryKey: ['telegram-settings'],
        queryFn: api.getTelegramSettings,
        staleTime: 60000,
    })

    const [enabled, setEnabled] = useState(false)
    const [botToken, setBotToken] = useState('')
    const [botUsername, setBotUsername] = useState('')
    const [tokenSet, setTokenSet] = useState(false)
    const [webhookRegistered, setWebhookRegistered] = useState(true)
    const [saving, setSaving] = useState(false)
    const [testing, setTesting] = useState(false)

    useEffect(() => {
        if (!saved) return
        setEnabled(saved.enabled)
        setBotUsername(saved.bot_username || '')
        setTokenSet(saved.bot_token_set)
        setWebhookRegistered(saved.webhook_registered)
    }, [saved])

    async function handleSave() {
        setSaving(true)
        try {
            const payload: Partial<TelegramSettings> & { bot_token?: string } = {enabled}
            if (botToken) payload.bot_token = botToken
            const res = await api.updateTelegramSettings(payload)
            setBotToken('')
            setBotUsername(res.bot_username)
            setTokenSet(res.bot_token_set)
            setWebhookRegistered(res.webhook_registered)
            qc.invalidateQueries({queryKey: ['telegram-settings']})
            showToast(t('telegram.saved'))
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function handleTest() {
        setTesting(true)
        try {
            await api.testTelegramSettings()
            showToast(t('telegram.testSent'))
        } catch (e) {
            toastError(e)
        } finally {
            setTesting(false)
        }
    }

    if (isLoading) return <SkeletonCard lines={3}/>

    return (
        <div id="club-settings-telegram" className="kce-card p-4">
            <div className="sec-heading mb-2"><span>{t('telegram.title')}</span></div>
            <p className="text-xs text-muted mb-3">{t('telegram.hint')}</p>

            <div className="flex items-center justify-between py-1 mb-2">
                <span className="text-sm font-bold text-ink">{t('telegram.enabled')}</span>
                <ReminderToggle value={enabled} onChange={setEnabled}/>
            </div>

            <div className="space-y-3">
                <Field label={t('telegram.botToken')}>
                    <input className="kce-input" type="password" value={botToken} onChange={e => setBotToken(e.target.value)}
                           placeholder={tokenSet ? t('telegram.botTokenSet') : t('telegram.botTokenPlaceholder')}
                           autoComplete="off" autoCapitalize="none" autoCorrect="off"/>
                </Field>
                {botUsername && (
                    <Field label={t('telegram.botUsername')}>
                        <p className="text-sm text-ink">@{botUsername}</p>
                    </Field>
                )}
                {enabled && tokenSet && !webhookRegistered && (
                    <p className="text-sm text-danger-fg">{t('telegram.webhookWarning')}</p>
                )}
            </div>

            <div className="flex gap-2 mt-4">
                <Button variant="primary" className="flex-1" onClick={handleSave} disabled={!isOnline || saving}>
                    {saving ? '…' : (isOnline ? t('action.save') : t('offline.btnLabel'))}
                </Button>
                <Button variant="secondary" className="flex-shrink-0" onClick={handleTest}
                        disabled={!isOnline || testing || !enabled || !tokenSet}>
                    {testing ? '…' : t('telegram.sendTest')}
                </Button>
            </div>
        </div>
    )
}


/** "claude-opus-5-6" → "Claude Opus 5.6"; unknown ids are shown as they are. */
function modelLabel(id: string): string {
    const m = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?$/.exec(id)
    if (!m) return id
    return `Claude ${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}`
}

/**
 * Per-club AI settings (#99): which features show, the model and an hourly cap. The API key is
 * server-only (ANTHROPIC_API_KEY); this card only says whether it is set.
 */
function AiSettingsCard() {
    const t = useT()
    const isOnline = useOnline()
    const qc = useQueryClient()
    const {data: saved, isLoading} = useQuery<AiSettings>({
        queryKey: ['ai-settings'],
        queryFn: api.getAiSettings,
        staleTime: 60000,
    })
    const [form, setForm] = useState<AiSettings | null>(null)
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        if (saved) setForm(saved)
    }, [saved])

    if (isLoading) return <SkeletonCard lines={3}/>
    if (!form) return null
    const set = (patch: Partial<AiSettings>) => setForm(f => f ? {...f, ...patch} : f)
    const limitOk = Number.isInteger(form.calls_per_hour) && form.calls_per_hour >= 1
        && form.calls_per_hour <= form.max_calls_per_hour

    async function handleSave() {
        if (!form) return
        setSaving(true)
        try {
            const res = await api.updateAiSettings({
                recaps: form.recaps, suggestions: form.suggestions, booking_review: form.booking_review, search: form.search,
                receipts: form.receipts,
                model: form.model, search_model: form.search_model, calls_per_hour: form.calls_per_hour,
                recap_evening_prompt: form.recap_evening_prompt,
            })
            setForm(res)
            qc.setQueryData(['ai-settings'], res)
            await qc.invalidateQueries({queryKey: ['ai-status']})
            showToast(t('ai.settings.saved'))
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    const toggles: { key: AiFeature; label: string; hint?: string }[] = [
        {key: 'search', label: t('ai.settings.search'), hint: t('ai.settings.searchHint')},
        {key: 'recaps', label: t('ai.settings.recaps')},
        {key: 'suggestions', label: t('ai.settings.suggestions')},
        {key: 'booking_review', label: t('ai.settings.bookingReview'), hint: t('ai.settings.bookingReviewHint')},
        {key: 'receipts', label: t('ai.settings.receipts'), hint: t('ai.settings.receiptsHint')},
    ]

    return (
        <div id="club-settings-ai" className="kce-card p-4" data-testid="ai-settings">
            <div className="sec-heading mb-2">{t('ai.settings.title')}</div>
            <p className="text-xs text-muted mb-3">{t('ai.settings.hint')}</p>
            {!form.key_configured && (
                <p className="text-sm text-danger-fg mb-3" data-testid="ai-settings-no-key">{t('ai.settings.noKey')}</p>
            )}

            <div className="space-y-2">
                {toggles.map(({key, label, hint}) => (
                    <div key={key} className="flex items-start justify-between gap-3 py-1">
                        <div>
                            <span className="text-sm font-bold text-ink">{label}</span>
                            {hint && <p className="text-xs text-muted">{hint}</p>}
                        </div>
                        <ReminderToggle value={form[key]} onChange={v => set({[key]: v})} label={label}/>
                    </div>
                ))}
            </div>

            <div className="space-y-3 mt-3">
                <Field label={t('ai.settings.model')} htmlFor="ai-model">
                    <select id="ai-model" className="kce-input" value={form.model}
                            onChange={e => set({model: e.target.value})}>
                        {form.models.map(m => <option key={m} value={m}>{modelLabel(m)}</option>)}
                    </select>
                    <p className="text-xs text-muted mt-1">{t('ai.settings.modelHint')}</p>
                </Field>
                <Field label={t('ai.settings.searchModel')} htmlFor="ai-search-model">
                    <select id="ai-search-model" className="kce-input" value={form.search_model}
                            onChange={e => set({search_model: e.target.value})}>
                        {form.models.map(m => <option key={m} value={m}>{modelLabel(m)}</option>)}
                    </select>
                    <p className="text-xs text-muted mt-1">{t('ai.settings.searchModelHint')}</p>
                </Field>
                <Field label={t('ai.settings.limit')} htmlFor="ai-limit">
                    <input id="ai-limit" className="kce-input" type="number" inputMode="numeric" min={1}
                           max={form.max_calls_per_hour} value={Number.isNaN(form.calls_per_hour) ? '' : form.calls_per_hour}
                           onChange={e => set({calls_per_hour: parseInt(e.target.value, 10)})}/>
                    <p className="text-xs text-muted mt-1">
                        {t('ai.settings.limitHint').replace('{max}', String(form.max_calls_per_hour))}
                    </p>
                </Field>
                <Field label={t('ai.settings.promptEvening')} htmlFor="ai-prompt-evening">
                    <textarea id="ai-prompt-evening" className="kce-input" rows={6} maxLength={3000}
                              value={form.recap_evening_prompt}
                              onChange={e => set({recap_evening_prompt: e.target.value})}/>
                    <div className="flex items-start justify-between gap-3 mt-1">
                        <p className="text-xs text-muted">{t('ai.settings.promptHint')}</p>
                        <button type="button" className="text-xs text-accent-fg font-semibold shrink-0"
                                disabled={form.recap_evening_prompt === form.default_prompts.recap_evening_prompt}
                                onClick={() => set({recap_evening_prompt: form.default_prompts.recap_evening_prompt})}
                                data-testid="ai-prompt-evening-reset">
                            {t('ai.settings.promptReset')}
                        </button>
                    </div>
                </Field>
            </div>

            <Button variant="primary" block className="mt-4" onClick={handleSave}
                    disabled={!isOnline || saving || !limitOk || !form.recap_evening_prompt.trim()}
                    data-testid="ai-settings-save">
                {saving ? '…' : (isOnline ? t('action.save') : t('offline.btnLabel'))}
            </Button>
        </div>
    )
}


function ReminderToggle({value, onChange, label}: { value: boolean; onChange: (v: boolean) => void; label?: string }) {
    return (
        <button
            type="button"
            aria-label={label}
            onClick={() => onChange(!value)}
            className={['relative w-9 h-5 rounded-full transition-colors flex-shrink-0', value ? 'bg-accent' : 'bg-surface-2'].join(' ')}
            aria-pressed={value}
        >
            <span className={['absolute top-0.5 left-0 w-4 h-4 rounded-full shadow transition-transform', value ? 'bg-on-accent translate-x-4' : 'bg-muted translate-x-0.5'].join(' ')} />
        </button>
    )
}

function ReminderSettingsCard() {
    const t = useT()
    const isOnline = useOnline()
    const {data: saved, isLoading} = useQuery<ReminderSettings>({
        queryKey: ['reminder-settings'],
        queryFn: api.getReminderSettings,
        staleTime: 60000,
    })

    const [debtWeekly, setDebtWeekly] = useState<ReminderTypeSettings>({enabled: false, weekday: 1, min_debt: 5})
    const [upcoming, setUpcoming] = useState<ReminderTypeSettings>({enabled: false, days_before: 5})
    const [rsvp, setRsvp] = useState<ReminderTypeSettings>({enabled: false, days_before: 3})
    const [dayOf, setDayOf] = useState<ReminderTypeSettings>({enabled: false})
    const [payNudge, setPayNudge] = useState<ReminderTypeSettings>({enabled: false, days_pending: 3})
    const [autoReport, setAutoReport] = useState<ReminderTypeSettings>({enabled: false, days_before: 1})
    const [guestReminder, setGuestReminder] = useState<ReminderTypeSettings>({enabled: false, days_before: 1})
    const [birthdayReminder, setBirthdayReminder] = useState<ReminderTypeSettings>({enabled: false, days_before: 1})

    useEffect(() => {
        if (!saved) return
        setDebtWeekly(s => ({...s, ...saved.debt_weekly}))
        setUpcoming(s => ({...s, ...saved.upcoming_evening}))
        setRsvp(s => ({...s, ...saved.rsvp_reminder}))
        setDayOf(s => ({...s, ...saved.debt_day_of}))
        setPayNudge(s => ({...s, ...saved.payment_request_nudge}))
        setAutoReport(s => ({...s, ...saved.auto_report}))
        setGuestReminder(s => ({...s, ...saved.guest_reminder}))
        if (saved.birthday_reminder) setBirthdayReminder(s => ({...s, ...saved.birthday_reminder}))
    }, [saved])

    async function handleSave() {
        try {
            await api.updateReminderSettings({
                debt_weekly: debtWeekly,
                upcoming_evening: upcoming,
                rsvp_reminder: rsvp,
                debt_day_of: dayOf,
                payment_request_nudge: payNudge,
                auto_report: autoReport,
                guest_reminder: guestReminder,
                birthday_reminder: birthdayReminder,
            })
            showToast(t('reminders.saved'))
        } catch (e) {
            toastError(e)
        }
    }

    if (isLoading) return <SkeletonCard lines={3}/>

    const WEEKDAYS = [
        {v: 0, label: t('reminders.weekday.mon')},
        {v: 1, label: t('reminders.weekday.tue')},
        {v: 2, label: t('reminders.weekday.wed')},
        {v: 3, label: t('reminders.weekday.thu')},
        {v: 4, label: t('reminders.weekday.fri')},
        {v: 5, label: t('reminders.weekday.sat')},
        {v: 6, label: t('reminders.weekday.sun')},
    ]

    return (
        <div id="club-settings-reminders" className="kce-card p-4">
            <div className="sec-heading mb-4">{t('reminders.title')}</div>

            {/* debt_weekly */}
            <div className="mb-4">
                <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-bold text-ink">{t('reminders.debt_weekly')}</span>
                    <ReminderToggle value={!!debtWeekly.enabled} onChange={v => setDebtWeekly(s => ({...s, enabled: v}))} />
                </div>
                <p className="text-xs text-muted mb-2">{t('reminders.debt_weekly.hint')}</p>
                {debtWeekly.enabled && (
                    <div className="flex gap-3 mt-2">
                        <Field label={t('reminders.weekday')} className="flex-1">
                            <select className="kce-input" value={debtWeekly.weekday ?? 1}
                                    onChange={e => setDebtWeekly(s => ({...s, weekday: Number(e.target.value)}))}>
                                {WEEKDAYS.map(d => <option key={d.v} value={d.v}>{d.label}</option>)}
                            </select>
                        </Field>
                        <Field label={t('reminders.min_debt')} className="w-28">
                            <input type="number" min={0} step={0.5} className="kce-input"
                                   value={debtWeekly.min_debt ?? 5}
                                   onChange={e => setDebtWeekly(s => ({...s, min_debt: Number(e.target.value)}))} />
                        </Field>
                    </div>
                )}
            </div>

            {/* upcoming_evening */}
            <div className="mb-4 border-t border-surface-2 pt-4">
                <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-bold text-ink">{t('reminders.upcoming_evening')}</span>
                    <ReminderToggle value={!!upcoming.enabled} onChange={v => setUpcoming(s => ({...s, enabled: v}))} />
                </div>
                <p className="text-xs text-muted mb-2">{t('reminders.upcoming_evening.hint')}</p>
                {upcoming.enabled && (
                    <Field label={t('reminders.days_before')} className="mt-2 w-28">
                        <input type="number" min={1} max={30} className="kce-input"
                               value={upcoming.days_before ?? 5}
                               onChange={e => setUpcoming(s => ({...s, days_before: Number(e.target.value)}))} />
                    </Field>
                )}
            </div>

            {/* rsvp_reminder */}
            <div className="mb-4 border-t border-surface-2 pt-4">
                <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-bold text-ink">{t('reminders.rsvp_reminder')}</span>
                    <ReminderToggle value={!!rsvp.enabled} onChange={v => setRsvp(s => ({...s, enabled: v}))} />
                </div>
                <p className="text-xs text-muted mb-2">{t('reminders.rsvp_reminder.hint')}</p>
                {rsvp.enabled && (
                    <Field label={t('reminders.days_before')} className="mt-2 w-28">
                        <input type="number" min={1} max={14} className="kce-input"
                               value={rsvp.days_before ?? 3}
                               onChange={e => setRsvp(s => ({...s, days_before: Number(e.target.value)}))} />
                    </Field>
                )}
            </div>

            {/* debt_day_of */}
            <div className="mb-4 border-t border-surface-2 pt-4">
                <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-bold text-ink">{t('reminders.debt_day_of')}</span>
                    <ReminderToggle value={!!dayOf.enabled} onChange={v => setDayOf(s => ({...s, enabled: v}))} />
                </div>
                <p className="text-xs text-muted">{t('reminders.debt_day_of.hint')}</p>
            </div>

            {/* payment_request_nudge */}
            <div className="mb-4 border-t border-surface-2 pt-4">
                <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-bold text-ink">{t('reminders.payment_nudge')}</span>
                    <ReminderToggle value={!!payNudge.enabled} onChange={v => setPayNudge(s => ({...s, enabled: v}))} />
                </div>
                <p className="text-xs text-muted mb-2">{t('reminders.payment_nudge.hint')}</p>
                {payNudge.enabled && (
                    <Field label={t('reminders.days_pending')} className="mt-2 w-28">
                        <input type="number" min={1} max={30} className="kce-input"
                               value={payNudge.days_pending ?? 3}
                               onChange={e => setPayNudge(s => ({...s, days_pending: Number(e.target.value)}))} />
                    </Field>
                )}
            </div>

            {/* auto_report */}
            <div className="mb-4 border-t border-surface-2 pt-4">
                <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-bold text-ink"><span>{t('reminders.auto_report')}</span></span>
                    <ReminderToggle value={!!autoReport.enabled} onChange={v => setAutoReport(s => ({...s, enabled: v}))} />
                </div>
                <p className="text-xs text-muted mb-2">{t('reminders.auto_report.hint')}</p>
                {autoReport.enabled && (
                    <Field label={t('reminders.days_before')} className="mt-2 w-28">
                        <input type="number" min={0} max={7} className="kce-input"
                               value={autoReport.days_before ?? 1}
                               onChange={e => setAutoReport(s => ({...s, days_before: Number(e.target.value)}))} />
                    </Field>
                )}
            </div>

            {/* guest_reminder */}
            <div className="mb-4 border-t border-surface-2 pt-4">
                <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-bold text-ink">{t('reminders.guest_reminder')}</span>
                    <ReminderToggle value={!!guestReminder.enabled} onChange={v => setGuestReminder(s => ({...s, enabled: v}))} />
                </div>
                <p className="text-xs text-muted mb-2">{t('reminders.guest_reminder.hint')}</p>
                {guestReminder.enabled && (
                    <Field label={t('reminders.days_before')} className="mt-2 w-28">
                        <input type="number" min={0} max={7} className="kce-input"
                               value={guestReminder.days_before ?? 1}
                               onChange={e => setGuestReminder(s => ({...s, days_before: Number(e.target.value)}))} />
                    </Field>
                )}
            </div>

            {/* birthday_reminder */}
            <div className="mb-4 border-t border-surface-2 pt-4">
                <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-bold text-ink">{t('reminders.birthday_reminder')}</span>
                    <ReminderToggle value={!!birthdayReminder.enabled} onChange={v => setBirthdayReminder(s => ({...s, enabled: v}))} />
                </div>
                <p className="text-xs text-muted mb-2">{t('reminders.birthday_reminder.hint')}</p>
                {birthdayReminder.enabled && (
                    <Field label={t('reminders.days_before')} className="mt-2 w-28">
                        <input type="number" min={0} max={14} className="kce-input"
                               value={birthdayReminder.days_before ?? 1}
                               onChange={e => setBirthdayReminder(s => ({...s, days_before: Number(e.target.value)}))} />
                    </Field>
                )}
            </div>

            <div className="flex gap-2 mt-0">
                <Button variant="primary" className="flex-1" onClick={handleSave} disabled={!isOnline}>
                    {isOnline ? t('action.save') : t('offline.btnLabel')}
                </Button>
                <Button variant="secondary" className="flex-shrink-0" disabled={!isOnline} onClick={async () => {
                    try {
                        await api.triggerReminders()
                        showToast(t('reminders.triggered'))
                    } catch (e) { toastError(e) }
                }}>{t('reminders.triggerNow')}</Button>
            </div>
        </div>
    )
}


function BroadcastPushCard() {
    const t = useT()
    const [bTitle, setBTitle] = useState('')
    const [bBody, setBBody] = useState('')
    const [bUrl, setBUrl] = useState('/')
    const [sending, setSending] = useState(false)

    async function handleBroadcast() {
        if (!bTitle.trim() || !bBody.trim()) return
        setSending(true)
        try {
            await api.broadcastPush({title: bTitle.trim(), body: bBody.trim(), url: bUrl.trim() || '/'})
            showToast(t('broadcast.sent'))
            setBTitle('')
            setBBody('')
            setBUrl('/')
        } catch {
            showToast(t('broadcast.error'))
        } finally {
            setSending(false)
        }
    }

    return (
        <div id="club-settings-broadcast" className="kce-card p-4">
            <div className="sec-heading mb-3">{t('broadcast.title')}</div>
            <Field label={t('broadcast.label')} className="mb-3">
                <input className="kce-input" value={bTitle} onChange={e => setBTitle(e.target.value)} placeholder={t('broadcast.label')}/>
            </Field>
            <Field label={t('broadcast.body')} className="mb-3">
                <textarea className="kce-input" rows={2} value={bBody} onChange={e => setBBody(e.target.value)} placeholder={t('broadcast.body')}/>
            </Field>
            <Field label={t('broadcast.url')} className="mb-3">
                <input className="kce-input" value={bUrl} onChange={e => setBUrl(e.target.value)} placeholder="/"/>
            </Field>
            <Button variant="primary" block onClick={handleBroadcast} disabled={sending || !bTitle.trim() || !bBody.trim()}>
                {sending ? '…' : t('broadcast.send')}
            </Button>
        </div>
    )
}


// ── Penalty Types ──
function PenaltyTypesTab({penaltyTypes, onChanged}: { penaltyTypes: PenaltyType[]; onChanged: () => void }) {
    const t = useT()
    const isOnline = useOnline()
    const [icon, setIcon] = useState('⚠️')
    const [name, setName] = useState('')
    const [amount, setAmount] = useState('0.50')
    const [soundKey, setSoundKey] = useState<string | null>(null)
    const [adding, setAdding] = useState(false)

    function openNew() {
        setIcon('⚠️')
        setName('')
        setAmount('0.50')
        setSoundKey(null)
        setCorrection(false)
        setAdding(true)
    }

    const [correction, setCorrection] = useState(false)

    // edit sheet
    const [editPt, setEditPt] = useState<PenaltyType | null>(null)
    const [editIcon, setEditIcon] = useState('')
    const [editName, setEditName] = useState('')
    const [editAmount, setEditAmount] = useState('')
    const [editSoundKey, setEditSoundKey] = useState<string | null>(null)
    const [editCorrection, setEditCorrection] = useState(false)

    function openEdit(pt: PenaltyType) {
        setEditPt(pt)
        setEditIcon(pt.icon)
        setEditName(pt.name)
        setEditAmount(String(pt.default_amount))
        setEditSoundKey(pt.sound_key)
        setEditCorrection(!!pt.is_correction)
    }

    return (
        <div>
            <AddButton label={t('club.penalty.newLabel')} className="mb-3" disabled={!isOnline} onClick={openNew}/>
            {penaltyTypes.map(pt => (
                <div key={pt.id} className="kce-card p-3 mb-2 flex items-center gap-3">
                    <span className="text-xl">{pt.icon}</span>
                    <div className="flex-1">
                        <div className="text-sm font-bold">{pt.name}</div>
                        <div className="text-xs text-muted">{fe(pt.default_amount)}</div>
                    </div>
                    <CardActionMenu
                        title={pt.name}
                        actions={[
                            {icon: '✏️', label: t('action.edit'), onClick: () => openEdit(pt), disabled: !isOnline},
                            {
                                icon: '🗑️', label: t('action.delete'), danger: true, disabled: !isOnline,
                                onClick: () => api.deletePenaltyType(pt.id).then(onChanged).catch(toastError),
                            },
                        ]}/>
                </div>
            ))}
            <Sheet open={adding} onClose={() => setAdding(false)} title={t('club.penalty.newLabel')}
                   onSubmit={async () => {
                       if (!name.trim()) return
                       try {
                           await api.createPenaltyType({icon, name, default_amount: parseAmount(amount), sound_key: soundKey, is_correction: correction})
                           setAdding(false)
                           onChanged()
                       } catch (err) { toastError(err) }
                   }}>
                <div className="flex flex-col gap-3">
                    <div className="flex gap-2">
                        <Field label={t('club.penalty.icon')}>
                            <EmojiPickerButton value={icon} onChange={setIcon}/>
                        </Field>
                        <Field label={t('club.penalty.name')} className="flex-1">
                            <input className="kce-input" value={name} onChange={e => setName(e.target.value)}
                                   placeholder={t('club.penalty.name')}/>
                        </Field>
                        <Field label={t('sound.pick')}>
                            <SoundPickerButton value={soundKey} onChange={setSoundKey}/>
                        </Field>
                    </div>
                    <Field label={t('club.penalty.defaultAmount')}>
                        <div className="flex items-center gap-2">
                            <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">€</span>
                            <input className="kce-input flex-1" type="text" inputMode="decimal" value={amount}
                                   onChange={e => setAmount(e.target.value)}/>
                        </div>
                    </Field>
                    <Switch checked={correction} onChange={setCorrection} label={t('club.penalty.correction')} hint={t('club.penalty.correctionHint')}/>
                    <Button type="submit" variant="primary" block disabled={!isOnline || !name.trim()}>
                        {isOnline ? t('action.add') : t('offline.btnLabel')}
                    </Button>
                    <PenaltySuggestions onPick={sg => {
                        setIcon(sg.icon)
                        setName(sg.name)
                        setAmount(sg.amount.toFixed(2))
                    }}/>
                </div>
            </Sheet>

            <Sheet open={!!editPt} onClose={() => setEditPt(null)} title={t('club.penalty.editLabel')}
                   onSubmit={async () => {
                       if (!editPt || !editName.trim()) return
                       try {
                           await api.updatePenaltyType(editPt.id, {
                               icon: editIcon,
                               name: editName,
                               default_amount: parseAmount(editAmount),
                               sound_key: editSoundKey,
                               is_correction: editCorrection,
                           })
                           setEditPt(null)
                           onChanged()
                       } catch (e) { toastError(e) }
                   }}>
                <div className="flex flex-col gap-3">
                    <p className="text-xs text-muted">{t('club.penalty.editHint')}</p>
                    <div className="flex gap-2">
                        <Field label={t('club.penalty.icon')}>
                            <EmojiPickerButton value={editIcon} onChange={setEditIcon}/>
                        </Field>
                        <Field label={t('club.penalty.name')} className="flex-1">
                            <input className="kce-input" value={editName}
                                   onChange={e => setEditName(e.target.value)}/>
                        </Field>
                        <Field label={t('sound.pick')}>
                            <SoundPickerButton value={editSoundKey} onChange={setEditSoundKey}/>
                        </Field>
                    </div>
                    <Field label={t('club.penalty.defaultAmount')}>
                        <div className="flex items-center gap-2">
                            <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">€</span>
                            <input className="kce-input flex-1" type="text" inputMode="decimal"
                                   value={editAmount} onChange={e => setEditAmount(e.target.value)}/>
                        </div>
                    </Field>
                    <Switch checked={editCorrection} onChange={setEditCorrection} label={t('club.penalty.correction')} hint={t('club.penalty.correctionHint')}/>
                    <Button type="submit" variant="primary" block className="mt-1"
                            disabled={!editName.trim()}>{t('action.save')}</Button>
                </div>
            </Sheet>
        </div>
    )
}

// ── Game Templates ──
function GameTemplatesTab({templates, onChanged}: { templates: GameTemplate[]; onChanged: () => void }) {
    const t = useT()
    const isOnline = useOnline()
    const [sheet, setSheet] = useState(false)
    const [editing, setEditing] = useState<GameTemplate | null>(null)
    const [name, setName] = useState('')
    const [desc, setDesc] = useState('')
    const [wtype, setWtype] = useState('individual')
    const [tmMode, setTmMode] = useState('alternating')
    const [isOpener, setIsOpener] = useState(false)
    const [penalty, setPenalty] = useState('0')
    const [perPoint, setPerPoint] = useState('0')
    const [manualPenalties, setManualPenalties] = useState(false)
    const [winnerFromScore, setWinnerFromScore] = useState(false)
    const [lowerScoreWins, setLowerScoreWins] = useState(false)

    const openNew = () => {
        setEditing(null);
        setName('');
        setDesc('');
        setWtype('individual');
        setTmMode('alternating');
        setIsOpener(false);
        setPenalty('0');
        setPerPoint('0');
        setManualPenalties(false);
        setWinnerFromScore(false);
        setLowerScoreWins(false);
        setSheet(true)
    }
    const openEdit = (gt: GameTemplate) => {
        setEditing(gt);
        setName(gt.name);
        setDesc(gt.description || '');
        setWtype(gt.winner_type);
        setTmMode(gt.turn_mode ?? 'alternating');
        setIsOpener(gt.is_opener);
        setPenalty(String(gt.default_loser_penalty));
        setPerPoint(String(gt.per_point_penalty ?? 0));
        setManualPenalties(!!gt.manual_penalties);
        setWinnerFromScore(!!gt.winner_from_score);
        setLowerScoreWins(!!gt.lower_score_wins);
        setSheet(true)
    }

    async function saveTemplate() {
        if (!name.trim()) return
        const d = {
            name, description: desc || undefined, winner_type: wtype,
            turn_mode: wtype === 'team' ? tmMode : null,
            is_opener: isOpener,
            default_loser_penalty: parseAmount(penalty),
            per_point_penalty: parseAmount(perPoint), manual_penalties: manualPenalties,
            winner_from_score: winnerFromScore, lower_score_wins: winnerFromScore && lowerScoreWins,
            sort_order: editing?.sort_order ?? 0
        }
        try {
            if (editing) await api.updateGameTemplate(editing.id, d)
            else await api.createGameTemplate(d)
            onChanged();
            setSheet(false)
        } catch (e) { toastError(e) }
    }

    return (
        <div>
            <AddButton label={t('club.template.add')} className="mb-3" onClick={openNew} disabled={!isOnline}/>
            {!templates.length && <Empty text={t('club.template.none')}/>}
            {templates.map((gt, i) => (
                <div key={gt.id} className="kce-card p-3 mb-2 flex items-start gap-3">
                    <div className="flex-1">
                        <div className="flex items-center gap-1.5">
                            {gt.is_opener && <span className="text-base">👑</span>}
                            <span className="text-sm font-bold">{gt.name}</span>
                        </div>
                        {gt.description && <Markdown text={gt.description} className="text-xs text-muted mt-0.5"/>}
                        <div className="flex gap-2 mt-1">
                            <span className="text-xs text-muted">{gt.winner_type}{gt.turn_mode ? ` · ${gt.turn_mode}` : ''}</span>
                            {gt.manual_penalties && <span className="text-xs text-muted">· {t('game.manualPenaltiesShort')}</span>}
                            {gt.default_loser_penalty > 0 &&
                                <span className="text-xs text-danger-fg">{fe(gt.default_loser_penalty)}</span>}
                            {(gt.per_point_penalty ?? 0) > 0 &&
                                <span className="text-xs text-danger-fg">+{fe(gt.per_point_penalty)}/P</span>}
                        </div>
                    </div>
                    <CardActionMenu
                        title={gt.name}
                        actions={[
                            {icon: '✏️', label: t('action.edit'), onClick: () => openEdit(gt), disabled: !isOnline},
                            {
                                icon: '🗑️', label: t('action.delete'), danger: true, disabled: !isOnline,
                                onClick: () => api.deleteGameTemplate(gt.id).then(onChanged).catch(toastError),
                            },
                        ]}/>
                </div>
            ))}

            <Sheet open={sheet} onClose={() => setSheet(false)}
                   title={editing ? `✏️ ${t('club.template.edit')}` : `🏆 ${t('club.template.new')}`} onSubmit={saveTemplate}>
                <div className="flex flex-col gap-3">
                    <Field label={t('game.name')}>
                        <div className="flex gap-2">
                            <input className="kce-input flex-1" value={name} onChange={e => setName(e.target.value)}/>
                            <EmojiPickerButton mode="insert" value={name} onChange={setName}/>
                        </div>
                    </Field>
                    <MarkdownField id="template-description" label={t('club.template.description')}
                                   value={desc} onChange={setDesc} rows={3}/>
                    <Field label={t('club.template.winnerType')}>
                        <select className="kce-input" value={wtype}
                                onChange={e => {
                                    setWtype(e.target.value)
                                    // The king needs a single winner: team games are no opening games
                                    if (e.target.value === 'team') setIsOpener(false)
                                }}>
                            <option value="individual">{t('club.template.winnerType.individual')}</option>
                            <option value="team">{t('club.template.winnerType.team')}</option>
                        </select></Field>
                    {wtype === 'team' && (
                        <div>
                            <div className="field-label">{t('game.turnMode')}</div>
                            <div className="flex gap-1.5">
                                {(['alternating', 'block'] as const).map(tm => (
                                    <button key={tm} type="button"
                                            className={`chip flex-1 text-center ${tmMode === tm ? 'active' : ''}`}
                                            onClick={() => setTmMode(tm)}>
                                        {t(`game.turnMode.${tm}` as any)}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                    {wtype === 'individual' && (
                        <div className="flex items-center gap-3">
                            <input type="checkbox" id="is-opener" checked={isOpener}
                                   onChange={e => setIsOpener(e.target.checked)}/>
                            <label htmlFor="is-opener" className="text-sm font-bold cursor-pointer">
                                👑 {t('club.template.isOpener')}
                            </label>
                        </div>
                    )}
                    <div className="flex items-center gap-3">
                        <input type="checkbox" id="tmpl-manual-penalties" checked={manualPenalties}
                               onChange={e => setManualPenalties(e.target.checked)}/>
                        <label htmlFor="tmpl-manual-penalties" className="text-sm font-bold cursor-pointer">
                            {t('game.manualPenalties')}
                        </label>
                    </div>
                    <div className="flex items-center gap-3">
                        <input type="checkbox" id="tmpl-winner-from-score" checked={winnerFromScore}
                               onChange={e => setWinnerFromScore(e.target.checked)}/>
                        <label htmlFor="tmpl-winner-from-score" className="text-sm font-bold cursor-pointer">
                            {t('club.template.winnerFromScore')}
                        </label>
                    </div>
                    {winnerFromScore && (
                        <div className="flex items-center gap-3 pl-7">
                            <input type="checkbox" id="tmpl-lower-score-wins" checked={lowerScoreWins}
                                   onChange={e => setLowerScoreWins(e.target.checked)}/>
                            <label htmlFor="tmpl-lower-score-wins" className="text-sm font-bold cursor-pointer">
                                {t('club.template.lowerScoreWins')}
                            </label>
                        </div>
                    )}
                    {!manualPenalties && <>
                    <Field label={t('club.template.loserPenalty')}>
                        <input className="kce-input" type="text" inputMode="decimal" value={penalty}
                               onChange={e => setPenalty(e.target.value)}/></Field>
                    <Field label={t('game.perPointPenalty')}>
                        <input className="kce-input" type="text" inputMode="decimal" value={perPoint}
                               onChange={e => setPerPoint(e.target.value)}/>
                        <p className="text-xs text-muted mt-1">{t('game.perPointNote')}</p>
                    </Field>
                    </>}
                    <Button type="submit" variant="primary" block className="mt-1">{t('action.save')}</Button>
                </div>
            </Sheet>
        </div>
    )
}

// ── Club Teams ──
function ClubTeamsTab() {
    const t = useT()
    const isOnline = useOnline()
    const {data: teams = [], refetch, isLoading} = useQuery({
        queryKey: ['club-teams'],
        queryFn: api.listClubTeams,
    })
    const [sheet, setSheet] = useState(false)
    const [editing, setEditing] = useState<{ id: number; name: string; sort_order: number } | null>(null)
    const [name, setName] = useState('')
    const [sortOrder, setSortOrder] = useState('0')

    function openNew() {
        setEditing(null);
        setName('');
        setSortOrder(String(teams.length));
        setSheet(true)
    }

    function openEdit(t: { id: number; name: string; sort_order: number }) {
        setEditing(t);
        setName(t.name);
        setSortOrder(String(t.sort_order));
        setSheet(true)
    }

    async function save() {
        if (!name.trim()) return
        const d = {name: name.trim(), sort_order: parseInt(sortOrder) || 0}
        try {
            if (editing) await api.updateClubTeam(editing.id, d)
            else await api.createClubTeam(d)
            refetch()
            setSheet(false)
        } catch (e) { toastError(e) }
    }

    return (
        <div>
            <p className="text-xs text-muted mb-3">{t('club.teams.description')}</p>
            <AddButton label={t('club.teams.add')} className="mb-3" disabled={!isOnline} onClick={openNew}/>
            {isLoading ? <SkeletonRows rows={3}/>
                : teams.length === 0 && <Empty text={t('club.teams.none')}/>}
            {teams.map(team => (
                <div key={team.id} className="kce-card p-3 mb-2 flex items-center gap-3">
                    <div
                        className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-on-accent text-sm flex-shrink-0"
                        style={{background: 'linear-gradient(135deg,var(--accent-2),var(--accent))'}}>
                        {team.name[0].toUpperCase()}
                    </div>
                    <div className="flex-1 font-bold text-sm">{team.name}</div>
                    <CardActionMenu
                        title={team.name}
                        actions={[
                            {icon: '✏️', label: t('action.edit'), onClick: () => openEdit(team), disabled: !isOnline},
                            {
                                icon: '🗑️', label: t('action.delete'), danger: true, disabled: !isOnline,
                                onClick: () => api.deleteClubTeam(team.id).then(() => refetch()).catch(toastError),
                            },
                        ]}/>
                </div>
            ))}

            <Sheet open={sheet} onClose={() => setSheet(false)}
                   title={editing ? `✏️ ${t('club.teams.edit')}` : `🤝 ${t('club.teams.new')}`} onSubmit={save}>
                <div className="flex flex-col gap-3">
                    <Field label={t('club.teams.name')}>
                        <div className="flex gap-2">
                            <input className="kce-input flex-1" value={name} onChange={e => setName(e.target.value)}
                                   placeholder="z.B. Team A, Die Adler…"/>
                            <EmojiPickerButton mode="insert" value={name} onChange={setName}/>
                        </div>
                    </Field>
                    <Field label={t('club.teams.sortOrder')}>
                        <input className="kce-input w-20" type="number" value={sortOrder}
                               onChange={e => setSortOrder(e.target.value)} min="0"/>
                    </Field>
                    <Button type="submit" variant="primary" block
                            disabled={!name.trim()}>{t('action.save')}</Button>
                </div>
            </Sheet>
        </div>
    )
}

// ── Pins ──
function PinsTab({regularMembers}: { regularMembers: RegularMemberType[] }) {
    const t = useT()
    const {data: pins = [], refetch, isLoading} = useQuery({queryKey: ['pins'], queryFn: api.listPins})
    const [sheet, setSheet] = useState(false)
    const [editing, setEditing] = useState<ClubPin | null>(null)
    const [pinName, setPinName] = useState('')
    const [pinIcon, setPinIcon] = useState('📌')
    const [holderId, setHolderId] = useState<number | null>(null)
    const [pinDate, setPinDate] = useState('')
    const [isPresidentPin, setIsPresidentPin] = useState(false)
    const [description, setDescription] = useState('')
    const [pastHolders, setPastHolders] = useState<PastPinHolder[]>([])
    const [historyOf, setHistoryOf] = useState<ClubPin | null>(null)
    const [passing, setPassing] = useState<ClubPin | null>(null)

    function openHistory(p: ClubPin) {
        setHistoryOf(p); setPastHolders(p.past_holders ?? [])
    }

    async function saveHistory() {
        if (!historyOf || !pastHoldersValid(pastHolders, todayDateInput())) return
        try {
            // Only when changed: what another device added in the meantime stays
            if (JSON.stringify(pastHolders) !== JSON.stringify(historyOf.past_holders ?? [])) {
                await api.updatePin(historyOf.id, {past_holders: pastHolders})
                await refetch()
            }
            setHistoryOf(null)
        } catch (e) {
            toastError(e)
        }
    }

    function openPassOn(p: ClubPin) {
        setPassing(p); setHolderId(null); setPinDate(todayDateInput())
    }

    const passingSince = passing?.assigned_at ? toDateInput(passing.assigned_at) : ''
    const passDateValid = !!pinDate && pinDate <= todayDateInput() && pinDate >= passingSince
    // Without a holder there is nobody to take the pin from
    const canPassOn = passDateValid && (holderId !== null || !!passing?.holder_name)

    async function passOn() {
        if (!passing || !canPassOn) return
        try {
            await api.updatePin(passing.id, {holder_regular_member_id: holderId, assigned_at: pinDate, handover: true})
            await refetch()
            setPassing(null)
        } catch (e) {
            toastError(e)
        }
    }

    function openNew() {
        setEditing(null); setPinName(''); setPinIcon('📌'); setHolderId(null); setIsPresidentPin(false);
        setDescription('');
        setPinDate(todayDateInput()); setSheet(true)
    }

    function openEdit(p: ClubPin) {
        setEditing(p);
        setPinName(p.name);
        setPinIcon(p.icon);
        setHolderId(p.holder_regular_member_id);
        setIsPresidentPin(!!p.is_president_pin);
        setDescription(p.description ?? '');
        setPinDate(p.assigned_at ? toDateInput(p.assigned_at) : todayDateInput());
        setSheet(true)
    }

    async function save() {
        if (!pinName.trim()) return
        const d = {name: pinName.trim(), icon: pinIcon, is_president_pin: isPresidentPin, description: description.trim()}
        if (editing) {
            // Only corrects the entry, and only when changed: a president game may have moved the pin meanwhile
            const holderChanged = holderId !== editing.holder_regular_member_id
            const dateChanged = pinDate !== (editing.assigned_at ? toDateInput(editing.assigned_at) : '')
            await api.updatePin(editing.id, {
                ...d,
                ...(holderChanged && {holder_regular_member_id: holderId, handover: false}),
                ...(holderId !== null && pinDate && dateChanged && {assigned_at: pinDate}),
            })
        } else {
            const created = await api.createPin(d)
            if (holderId !== null) await api.updatePin(created.id, {holder_regular_member_id: holderId, assigned_at: pinDate || null})
        }
        await refetch()
        setSheet(false)
    }

    return (
        <div>
            <AddButton label={t('pin.add')} className="mb-3" onClick={openNew}/>
            {isLoading ? <SkeletonRows rows={3}/> : pins.length === 0 && <Empty text={t('pin.none')}/>}
            {pins.map(p => {
                const holderMember = p.holder_regular_member_id
                    ? regularMembers.find(m => m.id === p.holder_regular_member_id)
                    : null
                const holderDisplayName = holderMember
                    ? (holderMember.nickname || holderMember.name)
                    : p.holder_name
                return (
                <div key={p.id} className="kce-card p-3 mb-2 flex items-start gap-3">
                    <div className="text-2xl flex-shrink-0">{p.icon}</div>
                    <div className="flex-1 min-w-0">
                        <div className="font-bold text-sm">{p.name}</div>
                        {p.is_president_pin && <div className="text-xs text-muted">{t('pin.presidentPin')}</div>}
                        {p.description && <div className="text-sm text-muted">{p.description}</div>}
                        <div className="text-xs mt-0.5">
                            {holderDisplayName
                                ? <span className="text-accent-fg font-bold">📌 {holderDisplayName}</span>
                                : <span className="text-muted">{t('pin.noHolder')}</span>
                            }
                            {p.assigned_at && (
                                <span className="text-xs text-muted ml-1">
                                    {t('pin.holderSince')} {new Date(p.assigned_at).toLocaleDateString('de-DE')}
                                </span>
                            )}
                        </div>
                    </div>
                    <CardActionMenu
                        title={p.name}
                        actions={[
                            {
                                icon: '↪️', label: t(p.holder_name ? 'pin.passOn' : 'pin.assignHolder'),
                                onClick: () => openPassOn(p),
                            },
                            {icon: '🕐', label: t('pin.pastHolders'), onClick: () => openHistory(p)},
                            {icon: '✏️', label: t('action.edit'), onClick: () => openEdit(p)},
                            {
                                icon: '🗑️', label: t('action.delete'), danger: true,
                                onClick: () => api.deletePin(p.id).then(() => refetch()),
                            },
                        ]}/>
                </div>
                )
            })}

            <Sheet open={sheet} onClose={() => setSheet(false)}
                   title={editing ? `📌 ${t('pin.edit')}` : `📌 ${t('pin.new')}`} onSubmit={save}>
                <div className="flex flex-col gap-3">
                    <div className="flex gap-2">
                        <Field label={t('pin.icon')}>
                            <EmojiPickerButton value={pinIcon} onChange={setPinIcon}/>
                        </Field>
                        <Field label={t('pin.name')} className="flex-1">
                            <input className="kce-input" value={pinName} onChange={e => setPinName(e.target.value)}
                                   placeholder="z.B. Vereinsnadel"/>
                        </Field>
                    </div>
                    <Field label={t('pin.description')} htmlFor="pin-description">
                        <textarea id="pin-description" className="kce-input" rows={3} maxLength={500} value={description}
                                  placeholder={t('pin.descriptionHint')} onChange={e => setDescription(e.target.value)}/>
                    </Field>
                    <Field label={t(editing ? 'pin.holder' : 'pin.assignHolder')} htmlFor="pin-holder"
                           hint={editing?.holder_name ? t('pin.correctHint') : undefined}>
                        <select id="pin-holder" className="kce-input" value={holderId ?? ''} onChange={e => setHolderId(e.target.value ? Number(e.target.value) : null)}>
                            <option value="">{t('pin.noHolder')}</option>
                            {regularMembers.filter(m => !m.is_guest).map(m => (
                                <option key={m.id} value={m.id}>{m.nickname || m.name}</option>
                            ))}
                        </select>
                    </Field>
                    <label className="flex items-center gap-3 text-sm font-bold">
                        <input type="checkbox" checked={isPresidentPin} onChange={e => setIsPresidentPin(e.target.checked)}/>
                        {t('pin.isPresidentPin')}
                    </label>
                    {holderId && (
                        <Field label={t('pin.assignedAt')}>
                            <input type="date" className="kce-input" value={pinDate}
                                   onChange={e => setPinDate(e.target.value)} style={{width: 'auto'}}/>
                        </Field>
                    )}
                    <Button type="submit" variant="primary" block>{t('action.save')}</Button>
                </div>
            </Sheet>

            <Sheet open={historyOf !== null} onClose={() => setHistoryOf(null)} onSubmit={saveHistory}
                   title={historyOf ? `${historyOf.icon} ${historyOf.name}` : ''}>
                <div className="flex flex-col gap-3">
                    <PastHolderFields value={pastHolders} members={regularMembers} onChange={setPastHolders}/>
                    <Button type="submit" variant="primary" block>{t('action.save')}</Button>
                </div>
            </Sheet>

            <Sheet open={passing !== null} onClose={() => setPassing(null)} onSubmit={passOn}
                   title={passing ? `${passing.icon} ${passing.name}: ${t(passing.holder_name ? 'pin.passOn' : 'pin.assignHolder')}` : ''}>
                <div className="flex flex-col gap-3">
                    <Field label={t('pin.newHolder')} htmlFor="pin-new-holder">
                        <select id="pin-new-holder" className="kce-input" value={holderId ?? ''}
                                onChange={e => setHolderId(e.target.value ? Number(e.target.value) : null)}>
                            <option value="">{t('pin.noHolder')}</option>
                            {regularMembers.filter(m => !m.is_guest && m.id !== passing?.holder_regular_member_id).map(m => (
                                <option key={m.id} value={m.id}>{m.nickname || m.name}</option>
                            ))}
                        </select>
                    </Field>
                    <Field label={t('pin.passedOnAt')} htmlFor="pin-passed-on-at"
                           hint={passing?.holder_name
                               ? t('pin.passOnHint').replace('{name}', passing.holder_nickname || passing.holder_name) : undefined}
                           error={passDateValid ? undefined : t('pin.passOnDateInvalid')}>
                        <input id="pin-passed-on-at" type="date" className="kce-input" value={pinDate} min={passingSince || undefined}
                               max={todayDateInput()} onChange={e => setPinDate(e.target.value)} style={{width: 'auto'}}/>
                    </Field>
                    <Button type="submit" variant="primary" block disabled={!canPassOn}>{t('action.save')}</Button>
                </div>
            </Sheet>
        </div>
    )
}
