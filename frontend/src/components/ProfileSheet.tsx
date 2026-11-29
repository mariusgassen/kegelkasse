declare const __APP_VERSION__: string

import {Caption} from '@/components/ui/Caption.tsx'
import {useEffect, useRef, useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {api} from '@/api/client'
import {useAppStore, isAdmin, isSuperadmin} from '@/store/app'
import {useThemeStore, type Theme} from '@/store/theme'
import {useEffectsStore} from '@/store/effects'
import {useIdleIslandStore} from '@/store/idleIsland'
import {useBowlingStore} from '@/store/bowling'
import {useI18n, useT} from '@/i18n'
import {showToast} from '@/components/ui/Toast'
import {toastError} from '@/utils/error'
import {PushPreferences, NotificationChannel, ChannelPref, DigestFrequency} from '@/types'
import {usePwaInstall} from '@/hooks/usePwaInstall'
import {currentExternalHref} from '@/lib/externalLink'
import {throwTrackingEnabled} from '@/lib/clubSettings'
import {WhatsNewSheet, ALL_RELEASES} from '@/components/WhatsNewSheet'
import {hasUnseen} from '@/lib/changelog'
import {useWhatsNewStore} from '@/store/whatsNew'
import {InstallHowToSheet} from '@/components/InstallPrompt'
import {subscribeThisDevice} from '@/lib/pushSubscribe'
import {AchievementShelf} from '@/components/AchievementShelf'
import {WrappedDeck} from '@/components/WrappedDeck'
import {Sheet} from '@/components/ui/Sheet'
import {MeBadge} from '@/components/ui/MemberBadges'
import {StatTile} from '@/components/ui/StatTile'
import {router} from '@/router'
import {Tabs} from '@/components/ui/Tabs'
import {useUiDesign} from '@/lib/design'
import type {UiDesign} from '@/types'

function fe(v: number) {
    return v.toLocaleString('de-DE', {style: 'currency', currency: 'EUR'})
}

/**
 * Independent per-channel toggles: push, email and/or Telegram can each be on at once.
 * An empty selection means the category is off. The email toggle is only offered
 * when the club has configured an SMTP server; the Telegram toggle only when the
 * club has a bot configured *and* this user has linked their own chat (a toggle is
 * meaningless before that).
 */
function ChannelToggles({value, onChange, emailEnabled, telegramEnabled, disabled}: {
    value: ChannelPref
    onChange: (v: ChannelPref) => void
    emailEnabled?: boolean
    telegramEnabled?: boolean
    disabled?: boolean
}) {
    const t = useT()
    const options: { c: NotificationChannel; icon: string; label: string }[] = [
        {c: 'push', icon: '🔔', label: t('push.channel.push')},
    ]
    if (emailEnabled) options.push({c: 'email', icon: '✉️', label: t('push.channel.email')})
    if (telegramEnabled) options.push({c: 'telegram', icon: '📨', label: t('push.channel.telegram')})
    // Coerce defensively: a missing/legacy value should render as "nothing selected"
    // rather than crash on .includes (arrays only).
    const selected: NotificationChannel[] = Array.isArray(value) ? value : []
    function toggle(c: NotificationChannel) {
        onChange(selected.includes(c) ? selected.filter(x => x !== c) : [...selected, c])
    }
    return (
        <div className={['kce-segment flex items-center gap-0.5 bg-surface-2 rounded-lg p-0.5 flex-shrink-0', disabled ? 'opacity-40' : ''].join(' ')} role="group">
            {options.map(o => {
                const on = selected.includes(o.c)
                return (
                    <button
                        key={o.c}
                        onClick={disabled ? undefined : () => toggle(o.c)}
                        disabled={disabled}
                        aria-pressed={on}
                        aria-label={o.label}
                        className={['text-xs font-bold px-2 py-1 rounded-md transition-colors leading-none',
                            on ? 'bg-accent text-on-accent' : 'text-muted',
                            disabled ? 'cursor-not-allowed' : ''].join(' ')}
                    >
                        <span aria-hidden>{o.icon}</span>
                    </button>
                )
            })}
        </div>
    )
}

function resizeToBase64(file: File, size = 256): Promise<string> {
    return new Promise(resolve => {
        const img = new Image()
        const url = URL.createObjectURL(file)
        img.onload = () => {
            const canvas = document.createElement('canvas')
            canvas.width = size;
            canvas.height = size
            const ctx = canvas.getContext('2d')!
            const min = Math.min(img.width, img.height)
            const x = (img.width - min) / 2
            const y = (img.height - min) / 2
            ctx.drawImage(img, x, y, min, min, 0, 0, size, size)
            URL.revokeObjectURL(url)
            resolve(canvas.toDataURL('image/jpeg', 0.85))
        }
        img.src = url
    })
}

import type {EveningThrowSummary} from '@/types'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'

function ThrowTrendMini({evenings}: { evenings: EveningThrowSummary[] }) {
    const avgs = evenings.map(e => e.avg_pins)
    const minV = Math.min(...avgs)
    const maxV = Math.max(...avgs)
    const range = Math.max(maxV - minV, 1)
    const W = 300, H = 40, PAD = 4
    const iw = W - PAD * 2
    const ih = H - PAD * 2
    const n = avgs.length
    const pts = avgs.map((v, i) => {
        const x = PAD + (n === 1 ? iw / 2 : (i / (n - 1)) * iw)
        const y = PAD + ih - ((v - minV) / range) * ih
        return `${x},${y}`
    })
    return (
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{display: 'block', overflow: 'visible'}}>
            <polyline points={pts.join(' ')} fill="none" stroke="var(--accent-fg)" strokeWidth="2"
                      strokeLinejoin="round" strokeLinecap="round"/>
            {avgs.map((v, i) => {
                const [x, y] = pts[i].split(',').map(Number)
                return <circle key={i} cx={x} cy={y} r="3" fill="var(--accent-fg)">
                    <title>{v}</title>
                </circle>
            })}
        </svg>
    )
}

interface Props {
    open: boolean
    onClose: () => void
    /** Tab to show when opened from a link (AI search); otherwise the last tab stays. */
    initialTab?: 'season' | 'settings'
}

export function ProfileSheet({open, onClose, initialTab}: Props) {
    const t = useT()
    const {locale, setLocale} = useI18n()
    const [whatsNewOpen, setWhatsNewOpen] = useState(false)
    const lastSeenVersion = useWhatsNewStore(s => s.lastSeen)
    const {theme, setTheme} = useThemeStore()
    const design = useUiDesign()
    const {effectsEnabled, setEffectsEnabled} = useEffectsStore()
    const idleDismissed = useIdleIslandStore(s => s.dismissed)
    const dismissIdle = useIdleIslandStore(s => s.dismiss)
    const awakenIdle = useIdleIslandStore(s => s.awaken)
    const bowlingDiscovered = useBowlingStore(s => s.discovered)
    const {user, setUser, regularMembers} = useAppStore()
    const fileRef = useRef<HTMLInputElement>(null)

    const [tab, setTab] = useState<'season' | 'settings'>(initialTab ?? 'season')
    useEffect(() => {
        if (open && initialTab) setTab(initialTab)
    }, [open, initialTab])
    const [name, setName] = useState(user?.name || '')
    const [username, setUsername] = useState(user?.username || '')
    const [email, setEmail] = useState(() => {
        const e = user?.email || ''
        return e.endsWith('@kegelkasse.internal') ? '' : e
    })
    const [currentPw, setCurrentPw] = useState('')
    const [newPw, setNewPw] = useState('')
    const [saving, setSaving] = useState(false)
    const [avatarLoading, setAvatarLoading] = useState(false)
    const [confirmDelete, setConfirmDelete] = useState(false)
    const [pushLoading, setPushLoading] = useState(false)
    const [pushTesting, setPushTesting] = useState(false)
    const [digestTesting, setDigestTesting] = useState(false)
    const [pushSubscribed, setPushSubscribed] = useState(false)
    const [pushConfigured, setPushConfigured] = useState(false)
    const [emailConfigured, setEmailConfigured] = useState(false)
    const [telegramConfigured, setTelegramConfigured] = useState(false)
    const [telegramLinked, setTelegramLinked] = useState(false)
    const [telegramConnecting, setTelegramConnecting] = useState(false)
    const telegramPollRef = useRef<number | null>(null)
    const pushSupported = typeof window !== 'undefined' && 'PushManager' in window && 'serviceWorker' in navigator
    const {canInstall, isIos, isStandalone, promptInstall} = usePwaInstall()
    const [installHowToOpen, setInstallHowToOpen] = useState(false)
    const [pushPrefs, setPushPrefs] = useState<PushPreferences | null>(null)

    function loadStatus() {
        return api.getPushStatus().then(s => {
            setPushConfigured(s.configured)
            setEmailConfigured(s.email_configured)
            setTelegramConfigured(s.telegram_configured)
            setTelegramLinked(s.telegram_linked)
            return s
        }).catch(() => null)
    }

    // Check push status when sheet opens (subscription state needs push support; config/email/telegram don't)
    useEffect(() => {
        if (!open) return
        if (pushSupported) {
            navigator.serviceWorker.ready.then(reg =>
                reg.pushManager.getSubscription()
            ).then(sub => setPushSubscribed(!!sub)).catch(() => {})
        }
        loadStatus()
    }, [open, pushSupported])

    // Stop polling for a completed Telegram link when the sheet closes or unmounts.
    useEffect(() => {
        if (open) return
        if (telegramPollRef.current) {
            clearTimeout(telegramPollRef.current)
            telegramPollRef.current = null
        }
        setTelegramConnecting(false)
    }, [open])
    useEffect(() => () => {
        if (telegramPollRef.current) clearTimeout(telegramPollRef.current)
    }, [])

    async function handleTelegramConnect() {
        setTelegramConnecting(true)
        try {
            const {deep_link} = await api.startTelegramLink()
            window.open(deep_link, '_blank')
            let tries = 0
            const MAX_TRIES = 40 // ~2 minutes at 3s polling
            const poll = async () => {
                tries++
                const s = await loadStatus()
                if (s?.telegram_linked) {
                    setTelegramConnecting(false)
                    showToast(t('telegram.linked'))
                    return
                }
                if (tries >= MAX_TRIES) {
                    setTelegramConnecting(false)
                    return
                }
                telegramPollRef.current = window.setTimeout(poll, 3000)
            }
            telegramPollRef.current = window.setTimeout(poll, 3000)
        } catch (e) {
            setTelegramConnecting(false)
            toastError(e)
        }
    }

    async function handleTelegramDisconnect() {
        try {
            await api.unlinkTelegram()
            setTelegramLinked(false)
        } catch (e) {
            toastError(e)
        }
    }

    // Load push preferences whenever the sheet opens (independent of subscription status)
    useEffect(() => {
        if (!open) return
        api.getPushPreferences().then(setPushPrefs).catch(() => {})
    }, [open])

    async function setPushChannels(key: keyof PushPreferences, channels: ChannelPref) {
        if (!pushPrefs) return
        const updated = {...pushPrefs, [key]: channels}
        setPushPrefs(updated)
        try {
            await api.updatePushPreferences({[key]: channels})
        } catch (e) {
            setPushPrefs(pushPrefs) // revert
            toastError(e)
        }
    }

    async function setDigestFrequency(freq: DigestFrequency) {
        if (!pushPrefs) return
        const updated = {...pushPrefs, digest_frequency: freq}
        setPushPrefs(updated)
        try {
            await api.updatePushPreferences({digest_frequency: freq})
        } catch (e) {
            setPushPrefs(pushPrefs) // revert
            toastError(e)
        }
    }

    const qc = useQueryClient()
    const year = new Date().getFullYear()
    const {data: myStats} = useQuery({
        queryKey: ['my-stats', year],
        queryFn: () => api.getMyStats(year),
        enabled: open && !!user?.regular_member_id,
        staleTime: 1000 * 60 * 5,
    })
    const {data: myThrowStats} = useQuery({
        queryKey: ['my-throw-stats', year],
        queryFn: () => api.getMyThrowStats(year),
        enabled: open && !!user?.regular_member_id,
        staleTime: 1000 * 60 * 5,
    })
    const {data: myAchievements} = useQuery({
        queryKey: ['my-achievements'],
        queryFn: () => api.getMyAchievements(),
        enabled: open && !!user?.regular_member_id,
        staleTime: 1000 * 60 * 5,
    })
    const {data: myWrapped} = useQuery({
        queryKey: ['my-wrapped', year],
        queryFn: () => api.getMyWrapped(year),
        enabled: open && !!user?.regular_member_id,
        staleTime: 1000 * 60 * 5,
    })
    const [wrappedOpen, setWrappedOpen] = useState(false)

    const {data: myBalance} = useQuery({
        queryKey: ['my-balance'],
        queryFn: api.getMyBalance,
        enabled: open && !!user?.regular_member_id,
        staleTime: 1000 * 30,
    })

    // Club-wide bowling leaderboard — only shown once the player has found the Easter egg.
    const {data: bowlingBoard = []} = useQuery({
        queryKey: ['bowling-leaderboard'],
        queryFn: api.getBowlingLeaderboard,
        enabled: open && bowlingDiscovered,
        staleTime: 1000 * 30,
    })

    const {data: myRequests = [], refetch: refetchRequests} = useQuery({
        queryKey: ['my-payment-requests'],
        queryFn: api.getMyPaymentRequests,
        enabled: open && !!user?.regular_member_id,
        staleTime: 1000 * 30,
    })

    const {data: club} = useQuery({
        queryKey: ['club'],
        queryFn: api.getClub,
        enabled: open,
        staleTime: 1000 * 60,
    })

    const [reportingPayment, setReportingPayment] = useState(false)
    const [paymentAmount, setPaymentAmount] = useState('')

    const paypalHandle = club?.settings?.paypal_me
    const debtAmount = myBalance?.balance != null && myBalance.balance < 0 ? Math.abs(myBalance.balance) : 0
    const hasDebt = debtAmount > 0
    const hasPendingRequest = myRequests.some(r => r.status === 'pending')

    const isFakeEmail = user?.email?.endsWith('@kegelkasse.internal') ?? false

    if (!open) return null

    async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (!file) return
        setAvatarLoading(true)
        try {
            const base64 = await resizeToBase64(file)
            const updated = await api.updateAvatar(base64)
            setUser(updated)
        } catch {
            showToast(t('profile.uploadError'))
        } finally {
            setAvatarLoading(false)
            e.target.value = ''
        }
    }

    async function handleRemoveAvatar() {
        const updated = await api.updateAvatar(null)
        setUser(updated)
    }

    async function save() {
        setSaving(true)
        try {
            const payload: Record<string, string> = {}
            if (name.trim() !== user?.name) payload.name = name.trim()
            if (username.trim() !== (user?.username ?? '')) payload.username = username.trim()
            if (email.trim()) payload.email = email.trim()
            if (newPw) {
                payload.new_password = newPw
                if (currentPw) payload.current_password = currentPw
            }
            if (Object.keys(payload).length) {
                const updated = await api.updateProfile(payload)
                setUser(updated)
            }
            setCurrentPw('');
            setNewPw('')
            showToast(t('club.savedOk'))
            onClose()
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function chooseDesign(next: UiDesign) {
        const before = user
        if (!before || next === design) return
        setUser({...before, ui_design: next}) // switches at once
        try {
            // null: offline, the choice is queued and sent later
            if (await api.updateDesign(next)) setUser(await api.me())
        } catch (e: unknown) {
            setUser(before)
            toastError(e)
        }
    }

    async function handlePushToggle() {
        if (!pushSupported) return
        setPushLoading(true)
        try {
            const reg = await navigator.serviceWorker.ready
            if (pushSubscribed) {
                const sub = await reg.pushManager.getSubscription()
                if (sub) {
                    await api.unsubscribeFromPush(sub.endpoint)
                    await sub.unsubscribe()
                }
                setPushSubscribed(false)
                showToast('Benachrichtigungen deaktiviert')
            } else {
                if (await subscribeThisDevice() !== 'granted') {
                    showToast('Benachrichtigungen wurden nicht erlaubt')
                    return
                }
                setPushSubscribed(true)
                showToast('Benachrichtigungen aktiviert')
            }
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setPushLoading(false)
        }
    }

    const linkedMember = regularMembers.find(m => m.id === user?.regular_member_id)
    const displayName = linkedMember?.nickname || user?.name || '?'
    const initials = displayName[0].toUpperCase()

    return (
        <Sheet open={open} onClose={onClose} title={t('profile.title')}
               header={
                   <Tabs value={tab} onChange={setTab} className="" items={[
                       {id: 'season', label: t('profile.tab.season'), icon: '🎳'},
                       {id: 'settings', label: t('profile.tab.settings'), icon: '⚙️'},
                   ]}/>
               }
               overlays={<>
                   <WhatsNewSheet open={whatsNewOpen} onClose={() => setWhatsNewOpen(false)}/>
                   <InstallHowToSheet open={installHowToOpen} onClose={() => setInstallHowToOpen(false)}/>
                   {myWrapped && (
                       <WrappedDeck open={wrappedOpen} onClose={() => setWrappedOpen(false)} stats={myWrapped}/>
                   )}
               </>}>
                {tab === 'season' && (
                <div className="flex flex-col gap-3">
                    {/* Balance & payment link */}
                    {myBalance?.balance != null && (
                        <div className="kce-card p-4">
                            <Caption className="mb-3">
                                <span aria-hidden="true">💳</span> <span>{t('profile.myBalance')}</span>
                            </Caption>
                            <div className="flex items-center justify-between mb-3">
                                <span className="text-xs text-muted">{t('profile.balance')}</span>
                                <span className={`font-display font-bold text-xl ${myBalance.balance < -0.01 ? 'text-danger-fg' : myBalance.balance > 0.01 ? 'text-positive-fg' : 'text-muted'}`}>
                                    {myBalance.balance.toLocaleString('de-DE', {style: 'currency', currency: 'EUR'})}
                                </span>
                            </div>
                            {hasDebt && paypalHandle && !hasPendingRequest && (
                                <div className="flex flex-col gap-2">
                                    {!reportingPayment ? (
                                        <div className="flex gap-2">
                                            <a
                                                href={`https://paypal.me/${paypalHandle}/${debtAmount.toFixed(2)}EUR`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="btn-primary flex-1 text-center text-sm py-2"
                                            >
                                                {t('profile.payNow')}
                                            </a>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col gap-2">
                                            <div className="flex items-center gap-2">
                                                <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">€</span>
                                                <input
                                                    className="kce-input flex-1"
                                                    type="text" inputMode="decimal"
                                                    value={paymentAmount}
                                                    placeholder={debtAmount.toFixed(2)}
                                                    onChange={e => setPaymentAmount(e.target.value)}
                                                />
                                            </div>
                                            <div className="flex gap-2">
                                                <Button variant="secondary" size="sm" className="flex-1"
                                                        onClick={() => { setReportingPayment(false); setPaymentAmount('') }}>
                                                    {t('action.cancel')}
                                                </Button>
                                                <Button variant="primary" size="sm" className="flex-1" onClick={async () => {
                                                    const amt = paymentAmount.trim()
                                                        ? parseFloat(paymentAmount.replace(',', '.'))
                                                        : debtAmount
                                                    if (!amt || amt <= 0) return
                                                    try {
                                                        await api.createPaymentRequest({amount: amt})
                                                        await refetchRequests()
                                                        qc.invalidateQueries({queryKey: ['payment-requests']})
                                                        qc.invalidateQueries({queryKey: ['my-balance']})
                                                        setReportingPayment(false)
                                                        setPaymentAmount('')
                                                        showToast(`${t('profile.reportPayment')} ✓`)
                                                    } catch (e) { toastError(e) }
                                                }}>
                                                    <span>{t('profile.reportPayment')}</span> <span aria-hidden="true">✓</span>
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                    {!reportingPayment && (
                                        <Button variant="secondary" block className="text-sm" onClick={() => setReportingPayment(true)}>
                                            <span>{t('profile.reportPayment')}</span> <span aria-hidden="true">✓</span>
                                        </Button>
                                    )}
                                </div>
                            )}
                            {hasPendingRequest && (
                                <div className="text-xs text-accent-fg text-center py-1">
                                    ⏳ {t('paymentRequest.pending')}
                                </div>
                            )}
                            {myRequests.length > 0 && (
                                <div className="mt-3 pt-3 border-t border-surface-2">
                                    <Caption className="mb-2">
                                        {t('profile.paymentRequests')}
                                    </Caption>
                                    {myRequests.map(r => (
                                        <div key={r.id} className="flex items-center justify-between py-1 text-xs">
                                            <span className="text-muted">
                                                {r.created_at ? new Date(r.created_at).toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit'}) : ''}
                                            </span>
                                            <span className="font-bold">{r.amount.toLocaleString('de-DE', {style: 'currency', currency: 'EUR'})}</span>
                                            <span className={`font-bold ${r.status === 'confirmed' ? 'text-positive-fg' : r.status === 'rejected' ? 'text-danger-fg' : 'text-accent-fg'}`}>
                                                {t(`paymentRequest.${r.status}` as any)}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Personal year stats */}
                    {myStats && (
                        <div className="kce-card p-4">
                            <Caption className="mb-3">
                                📊 {t('profile.myStats')} {year}
                            </Caption>
                            <div className="grid grid-cols-2 gap-2">
                                <StatTile bare tone="negative" value={fe(myStats.penalty_total)} label={t('profile.penalties')}/>
                                <StatTile bare tone="default" label={t('profile.evenings')}
                                          value={`${myStats.evenings_attended}/${myStats.total_evenings}`}/>
                                <StatTile bare value={myStats.game_wins} label={t('profile.wins')}/>
                                <StatTile bare tone="default" value={`🍺 ${myStats.beer_rounds}`} label={t('profile.beerRounds')}/>
                            </div>
                        </div>
                    )}

                    {/* Throw performance card */}
                    {throwTrackingEnabled(club?.settings) && myThrowStats && myThrowStats.throw_count > 0 && (
                        <div className="kce-card p-4">
                            <Caption className="mb-3">
                                🎳 {t('profile.throwStats')} {year}
                            </Caption>
                            <div className="grid grid-cols-3 gap-2 mb-3">
                                <StatTile bare tone="default" value={myThrowStats.avg_pins ?? '—'} label={t('stats.avgPins')}/>
                                <StatTile bare tone="positive" value={myThrowStats.best_avg ?? '—'} label={t('profile.bestAvg')}/>
                                <StatTile bare tone="negative" value={myThrowStats.worst_avg ?? '—'} label={t('profile.worstAvg')}/>
                            </div>
                            {myThrowStats.evenings.length > 1 && (
                                <ThrowTrendMini evenings={myThrowStats.evenings}/>
                            )}
                            <div className="text-xs text-muted text-center mt-1">
                                {myThrowStats.throw_count} {t('stats.throwCount')} · {myThrowStats.total_pins} {t('stats.totalPins')}
                            </div>
                        </div>
                    )}

                    {/* Kegel-Wrapped launcher */}
                    {myWrapped && myWrapped.has_data && (
                        <button
                            onClick={() => setWrappedOpen(true)}
                            className="kce-card p-4 w-full flex items-center gap-3 text-left active:opacity-70 transition-opacity"
                            style={{background: 'linear-gradient(135deg, var(--surface-2), var(--surface))'}}
                        >
                            <span className="text-3xl">🎁</span>
                            <span className="flex-1">
                                <span className="block text-sm font-bold text-ink">{t('wrapped.title')} {year}</span>
                                <span className="block text-sm text-muted">{t('wrapped.launchHint')}</span>
                            </span>
                            <span className="text-accent-fg text-lg">›</span>
                        </button>
                    )}

                    {/* Achievements shelf */}
                    {myAchievements && myAchievements.achievements.length > 0 && (
                        <AchievementShelf achievements={myAchievements.achievements}/>
                    )}

                    {/* Hidden bowling game leaderboard — revealed only after the Easter egg is found */}
                    {bowlingDiscovered && (
                        <div className="kce-card p-4" data-testid="bowling-leaderboard">
                            <div className="text-sm font-bold text-ink flex items-center gap-2">
                                🎳 {t('bowling.leaderboard')}
                            </div>
                            {bowlingBoard.length === 0 ? (
                                <div className="text-sm text-muted">{t('bowling.leaderboard.empty')}</div>
                            ) : (
                                <div className="flex flex-col gap-1 mt-2">
                                    {bowlingBoard.map(e => (
                                        <div key={`${e.rank}-${e.player_name}`}
                                             className="flex items-center gap-2 text-xs">
                                            <span className="w-5 text-right font-bold text-muted">{e.rank}.</span>
                                            <span className={`flex-1 min-w-0 flex items-center gap-1.5 ${e.is_me ? 'text-accent-fg font-bold' : 'text-ink'}`}>
                                                <span className="truncate">{e.player_name}</span>
                                                {e.is_me && <MeBadge/>}
                                            </span>
                                            <span className="font-bold tabular-nums text-ink">{e.score}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>
                )}

                {tab === 'settings' && (
                <div className="flex flex-col gap-3">
                    {/* Avatar */}
                    <div className="flex flex-col items-center gap-2 mb-2">
                        <div className="relative">
                            <button
                                className="w-20 h-20 rounded-full overflow-hidden flex items-center justify-center font-display font-bold text-2xl text-on-accent flex-shrink-0 active:opacity-80 transition-opacity"
                                style={{background: user?.avatar ? 'transparent' : 'linear-gradient(135deg,var(--accent-shade),var(--accent))'}}
                                onClick={() => fileRef.current?.click()}
                                disabled={avatarLoading}>
                                {user?.avatar
                                    ? <img src={user.avatar} alt="" className="w-full h-full object-cover"/>
                                    : avatarLoading ? <span className="text-base animate-spin">⟳</span> : initials
                                }
                            </button>
                            <button
                                aria-label={t('profile.avatarChange')}
                                className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full flex items-center justify-center text-xs"
                                style={{background: 'var(--accent)', color: 'var(--on-accent)'}}
                                onClick={() => fileRef.current?.click()}>
                                ✏️
                            </button>
                        </div>
                        <div className="text-center">
                            <div className="font-display font-bold text-ink">{displayName}</div>
                            {linkedMember?.nickname && <div className="text-xs text-muted">{user?.name}</div>}
                            {user?.username && <div className="text-xs text-muted">@{user.username}</div>}
                        </div>
                        {user?.avatar && (
                            <button className="text-xs text-muted" onClick={handleRemoveAvatar}>
                                {t('profile.removeAvatar')}
                            </button>
                        )}
                        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarChange}/>
                    </div>

                    <div className="kce-card p-4 flex flex-col gap-3">
                        <Field label={t('profile.displayName')}>
                            <input className="kce-input" value={name} onChange={e => setName(e.target.value)}
                                   placeholder={t('profile.displayNamePlaceholder')}/>
                        </Field>
                        <Field label={t('auth.username')}>
                            <div className="relative">
                                <span
                                    className="absolute left-3 top-1/2 -translate-y-1/2 text-muted text-sm">@</span>
                                <input className="kce-input pl-6" value={username}
                                       onChange={e => setUsername(e.target.value.replace(/[^a-z0-9_]/gi, '').toLowerCase())}
                                       placeholder={t('auth.usernamePlaceholder')}/>
                            </div>
                        </Field>
                        <Field label={t('profile.loginEmail')}>
                            {isFakeEmail && !email && (
                                <p className="text-xs text-muted mb-1">{t('profile.noEmail')}</p>
                            )}
                            <input className="kce-input" type="email" value={email}
                                   onChange={e => setEmail(e.target.value)} placeholder={t('profile.emailPlaceholder')}/>
                        </Field>
                    </div>

                    <div className="kce-card p-4 flex flex-col gap-3">
                        <Caption>{t('profile.changePassword')}</Caption>
                        <Field label={t('profile.currentPassword')}>
                            <input className="kce-input" type="password" value={currentPw}
                                   onChange={e => setCurrentPw(e.target.value)} placeholder="••••••••"/>
                        </Field>
                        <Field label={t('profile.newPassword')}>
                            <input className="kce-input" type="password" value={newPw}
                                   onChange={e => setNewPw(e.target.value)} placeholder="••••••••"/>
                        </Field>
                    </div>

                    {/* Language */}
                    <div className="kce-card p-4 flex items-center justify-between">
                        <Caption as="span">{t('settings.language')}</Caption>
                        <div className="kce-segment flex gap-1">
                            {(['de', 'en'] as const).map(l => (
                                <button key={l} aria-pressed={locale === l} onClick={() => {
                                    setLocale(l);
                                    api.updateLocale(l).catch(() => {
                                    })
                                }}
                                        className={`text-xs font-extrabold px-2.5 py-1 rounded-lg transition-all ${locale === l ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'}`}>
                                    {l.toUpperCase()}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Theme */}
                    <div className="kce-card p-4 flex items-center justify-between">
                        <Caption as="span">{t('settings.theme.title')}</Caption>
                        <div className="kce-segment flex gap-1">
                            {(['dark', 'light', 'system'] as Theme[]).map(th => (
                                <button key={th} aria-pressed={theme === th} onClick={() => setTheme(th)}
                                        className={`text-xs font-extrabold px-2.5 py-1 rounded-lg transition-all ${theme === th ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'}`}>
                                    {t(`settings.theme.${th}` as any)}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Classic or new look — a personal choice that follows the member */}
                    <div className="kce-card p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                            <Caption><span aria-hidden="true">🎨</span> <span>{t('settings.design.title')}</span></Caption>
                            <div className="text-xs text-muted mt-0.5">{t('settings.design.hint')}</div>
                        </div>
                        <div className="flex gap-1 flex-shrink-0 kce-segment" role="group" aria-label={t('settings.design.title')}>
                            {(['classic', 'new'] as const).map(d => (
                                <button key={d} type="button" aria-pressed={design === d} onClick={() => chooseDesign(d)}
                                        className={`text-xs font-extrabold px-2.5 py-1 rounded-lg transition-all ${design === d ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'}`}>
                                    {t(`settings.design.${d}`)}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Celebration effects */}
                    <div className="kce-card p-4 flex items-center justify-between">
                        <div>
                            <Caption><span aria-hidden="true">🎉</span> <span>{t('settings.effects.title')}</span></Caption>
                            <div className="text-xs text-muted mt-0.5">{t('settings.effects.hint')}</div>
                        </div>
                        <div className="kce-segment flex gap-1">
                            {([true, false] as const).map(v => (
                                <button key={String(v)} aria-pressed={effectsEnabled === v} onClick={() => setEffectsEnabled(v)}
                                        className={`text-xs font-extrabold px-2.5 py-1 rounded-lg transition-all ${effectsEnabled === v ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'}`}>
                                    {t(v ? 'settings.effects.on' : 'settings.effects.off')}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Idle Live Island */}
                    <div className="kce-card p-4 flex items-center justify-between">
                        <div>
                            <Caption><span aria-hidden="true">🏝️</span> <span>{t('settings.idleIsland.title')}</span></Caption>
                            <div className="text-xs text-muted mt-0.5">{t('settings.idleIsland.hint')}</div>
                        </div>
                        <div className="kce-segment flex gap-1">
                            {([true, false] as const).map(v => (
                                <button key={String(v)} aria-pressed={(!idleDismissed) === v} onClick={() => v ? awakenIdle() : dismissIdle(null)}
                                        className={`text-xs font-extrabold px-2.5 py-1 rounded-lg transition-all ${(!idleDismissed) === v ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'}`}>
                                    {t(v ? 'settings.idleIsland.on' : 'settings.idleIsland.off')}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Install app (PWA) */}
                    {!isStandalone && (canInstall || isIos) && (
                        <div className="kce-card p-4 flex items-center justify-between">
                            <Caption as="span">{t('install.profile.button')}</Caption>
                            <button
                                onClick={async () => {
                                    if (isIos && !canInstall) {
                                        setInstallHowToOpen(true)
                                        return
                                    }
                                    const outcome = await promptInstall()
                                    if (outcome === 'accepted') showToast(t('install.done'))
                                }}
                                className="text-xs font-extrabold px-2.5 py-1 rounded-lg bg-accent text-on-accent">
                                📲 {t('install.banner.button')}
                            </button>
                        </div>
                    )}
                    {isStandalone && (
                        <div className="kce-card p-4 flex items-center justify-between">
                            <Caption as="span">{t('install.profile.button')}</Caption>
                            <span className="text-xs text-positive-fg font-bold">✓ {t('install.profile.installed')}</span>
                        </div>
                    )}

                    {/* Push notifications */}
                    {pushConfigured && (pushSupported ? (
                        <div className="kce-card p-4 flex items-center justify-between">
                            <div>
                                <Caption as="span">{t('push.label')}</Caption>
                                {pushSubscribed && <div className="text-xs text-positive-fg mt-0.5">{t('push.activeOnDevice')}</div>}
                            </div>
                            <div className="flex gap-2 items-center">
                                <button
                                    onClick={handlePushToggle}
                                    disabled={pushLoading}
                                    className={`text-xs font-extrabold px-2.5 py-1 rounded-lg transition-all ${pushSubscribed ? 'bg-surface-2 text-muted' : 'bg-accent text-on-accent'}`}>
                                    {pushLoading ? '…' : pushSubscribed ? t('push.deactivate') : t('push.activate')}
                                </button>
                            </div>
                        </div>
                    ) : isIos && !isStandalone ? (
                        <div className="kce-card p-4">
                            <Caption as="span">{t('push.iosInstallTitle')}</Caption>
                            <p className="text-xs text-muted mt-1.5 mb-2">{t('push.iosInstallHint')}</p>
                            <div className="flex gap-3 text-xs text-muted">
                                <span>{t('push.iosInstallStep1')}</span>
                                <span className="text-muted opacity-40">→</span>
                                <span>{t('push.iosInstallStep2')}</span>
                            </div>
                        </div>
                    ) : null)}

                    {/* Telegram — only shown once the club has a bot configured */}
                    {telegramConfigured && (
                        <div className="kce-card p-4 flex items-center justify-between">
                            <div>
                                <Caption as="span"><span aria-hidden="true">📨</span> <span>{t('telegram.title')}</span></Caption>
                                {telegramLinked ? (
                                    <div className="text-xs text-positive-fg mt-0.5"><span aria-hidden="true">✅</span> <span>{t('telegram.connected')}</span></div>
                                ) : telegramConnecting ? (
                                    <div className="text-xs text-muted mt-0.5">{t('telegram.linkHint')}</div>
                                ) : null}
                            </div>
                            <button
                                onClick={telegramLinked ? handleTelegramDisconnect : handleTelegramConnect}
                                disabled={telegramConnecting}
                                className={`text-xs font-extrabold px-2.5 py-1 rounded-lg transition-all ${telegramLinked ? 'bg-surface-2 text-muted' : 'bg-accent text-on-accent'}`}>
                                {telegramConnecting ? t('telegram.connecting') : telegramLinked ? t('telegram.disconnect') : t('telegram.connect')}
                            </button>
                        </div>
                    )}

                    {/* Push notification preferences — shown whenever prefs loaded, not just when subscribed */}
                    {pushPrefs && (
                        <div className="kce-card p-4 space-y-2">
                            <Caption className="mb-3">
                                {t('push.preferences')}
                            </Caption>
                            <p className="text-sm text-muted mb-2 -mt-1">{t('push.channelHint')}</p>
                            {/* Announcements are always on — not toggleable */}
                            <div className="flex items-center justify-between py-0.5">
                                <span className="text-xs text-ink">{t('push.pref.committee')}</span>
                                <ChannelToggles value={['push']} onChange={() => {}} emailEnabled={emailConfigured} telegramEnabled={telegramConfigured && telegramLinked} disabled />
                            </div>
                            {(['penalties', 'evenings', 'schedule', 'payments', 'games', 'members', 'comments', 'guest_requests', 'documents', 'stickers', 'roadmap', 'app_updates'] as (keyof PushPreferences)[]).map(key => (
                                <div key={key} className="flex items-center justify-between py-0.5">
                                    <span className="text-xs text-ink">{t(`push.pref.${key}` as any)}</span>
                                    <ChannelToggles value={pushPrefs[key] as ChannelPref} onChange={c => setPushChannels(key, c)} emailEnabled={emailConfigured} telegramEnabled={telegramConfigured && telegramLinked} />
                                </div>
                            ))}

                            <Caption className="pt-3 pb-1">
                                {t('push.reminders')}
                            </Caption>

                            {/* reminder_debt */}
                            <div className="flex items-center justify-between py-0.5">
                                <span className="text-xs text-ink">{t('push.pref.reminder_debt')}</span>
                                <ChannelToggles value={pushPrefs.reminder_debt as ChannelPref} onChange={c => setPushChannels('reminder_debt', c)} emailEnabled={emailConfigured} telegramEnabled={telegramConfigured && telegramLinked} />
                            </div>

                            {/* reminder_schedule + per-user days_before */}
                            <div className="flex items-center justify-between py-0.5">
                                <span className="text-xs text-ink">{t('push.pref.reminder_schedule')}</span>
                                <ChannelToggles value={pushPrefs.reminder_schedule as ChannelPref} onChange={c => setPushChannels('reminder_schedule', c)} emailEnabled={emailConfigured} telegramEnabled={telegramConfigured && telegramLinked} />
                            </div>
                            {(pushPrefs.reminder_schedule?.length ?? 0) > 0 && (
                                <div className="flex items-center justify-between py-0.5 pl-2">
                                    <span className="text-xs text-muted">{t('push.reminder_schedule_days')}</span>
                                    <input
                                        type="number"
                                        min={1} max={30}
                                        className="kce-input w-16 text-right text-xs"
                                        value={pushPrefs.reminder_schedule_days ?? 5}
                                        onChange={async e => {
                                            const days = parseInt(e.target.value)
                                            if (isNaN(days) || days < 1) return
                                            const updated = {...pushPrefs, reminder_schedule_days: days}
                                            setPushPrefs(updated)
                                            try {
                                                await api.updatePushPreferences({reminder_schedule_days: days})
                                            } catch (err) {
                                                setPushPrefs(pushPrefs)
                                                toastError(err)
                                            }
                                        }}
                                    />
                                </div>
                            )}

                            {/* reminder_payments — admins only */}
                            {isAdmin(user) && (
                                <div className="flex items-center justify-between py-0.5">
                                    <span className="text-xs text-ink">{t('push.pref.reminder_payments')}</span>
                                    <ChannelToggles value={pushPrefs.reminder_payments as ChannelPref} onChange={c => setPushChannels('reminder_payments', c)} emailEnabled={emailConfigured} telegramEnabled={telegramConfigured && telegramLinked} />
                                </div>
                            )}

                            {/* Test button — works even without VAPID (logs to bell panel) */}
                            <div className="flex items-center justify-between pt-2 border-t border-white/10 mt-1">
                                <span className="text-xs text-muted">{t('push.testLabel')}</span>
                                <button
                                    onClick={async () => {
                                        setPushTesting(true)
                                        try {
                                            await api.testPush()
                                            showToast(t('push.testSent'))
                                        } catch (e: unknown) {
                                            toastError(e)
                                        } finally {
                                            setPushTesting(false)
                                        }
                                    }}
                                    disabled={pushTesting}
                                    className="text-xs font-extrabold px-2.5 py-1 rounded-lg bg-surface-2 text-muted active:opacity-60">
                                    {pushTesting ? '…' : 'Test'}
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Email digest — personalized periodic summary */}
                    {pushPrefs && (
                        <div className="kce-card p-4 space-y-2" data-testid="digest-card">
                            <Caption className="mb-1">
                                {t('digest.title')}
                            </Caption>
                            <p className="text-sm text-muted mb-2">{t('digest.hint')}</p>
                            <div className="flex flex-wrap gap-1">
                                {(['off', 'daily', 'weekly', 'monthly'] as DigestFrequency[]).map(freq => {
                                    const active = (pushPrefs.digest_frequency ?? 'off') === freq
                                    return (
                                        <button
                                            key={freq}
                                            onClick={() => setDigestFrequency(freq)}
                                            className={`text-xs font-extrabold px-2.5 py-1 rounded-lg transition-all ${
                                                active ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'
                                            }`}>
                                            {t(`digest.freq.${freq}` as any)}
                                        </button>
                                    )
                                })}
                            </div>
                            {!emailConfigured && (
                                <p className="text-sm text-muted pt-1">{t('digest.noEmail')}</p>
                            )}
                            {emailConfigured && (pushPrefs.digest_frequency ?? 'off') !== 'off' && (
                                <div className="flex items-center justify-between pt-2 border-t border-white/10 mt-1">
                                    <span className="text-xs text-muted">{t('digest.sendNowLabel')}</span>
                                    <button
                                        onClick={async () => {
                                            setDigestTesting(true)
                                            try {
                                                await api.sendDigestNow()
                                                showToast(t('digest.sent'))
                                            } catch (e: unknown) {
                                                toastError(e)
                                            } finally {
                                                setDigestTesting(false)
                                            }
                                        }}
                                        disabled={digestTesting}
                                        data-testid="digest-send-btn"
                                        className="text-xs font-extrabold px-2.5 py-1 rounded-lg bg-accent text-on-accent active:opacity-60">
                                        {digestTesting ? '…' : t('digest.sendNow')}
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    <Button variant="primary" block disabled={saving} onClick={save}>
                        {saving ? t('action.saving') : t('action.save')}
                    </Button>
                    <button
                        type="button"
                        onClick={() => setWhatsNewOpen(true)}
                        className="kce-card p-3 flex items-center justify-between text-sm text-ink active:opacity-70 transition-opacity w-full text-left"
                    >
                        <span>🆕 {t('profile.whatsNew')}</span>
                        {hasUnseen(ALL_RELEASES, lastSeenVersion) && (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-accent-tint text-accent-tint-fg"
                                  data-testid="whats-new-badge">{t('whatsNew.new')}</span>
                        )}
                    </button>
                    {isSuperadmin(user) && (
                        <button
                            type="button"
                            onClick={() => {
                                onClose()
                                void router.navigate({to: '/operator'})
                            }}
                            className="kce-card p-3 flex items-center justify-between text-sm text-ink active:opacity-70 transition-opacity w-full text-left"
                        >
                            <span><span aria-hidden="true">🛠️</span> <span>{t('operator.title')}</span></span>
                            <span className="text-muted text-xs">›</span>
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => {
                            onClose()
                            void router.navigate({to: '/roadmap'})
                        }}
                        className="kce-card p-3 flex items-center justify-between text-sm text-ink active:opacity-70 transition-opacity w-full text-left"
                    >
                        <span><span aria-hidden="true">🗺️</span> <span>{t('profile.roadmap')}</span></span>
                        <span className="text-muted text-xs">›</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            onClose()
                            void router.navigate({to: '/book'})
                        }}
                        className="kce-card p-3 flex items-center justify-between text-sm text-ink active:opacity-70 transition-opacity w-full text-left"
                    >
                        <span><span aria-hidden="true">📘</span> <span>{t('profile.book')}</span></span>
                        <span className="text-muted text-xs">›</span>
                    </button>
                    <a
                        href={currentExternalHref('/docs/index.html', isStandalone)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="kce-card p-3 flex items-center justify-between text-sm text-ink no-underline active:opacity-70 transition-opacity"
                    >
                        <span>📖 {t('profile.docs')}</span>
                        <span className="text-muted text-xs">↗</span>
                    </a>
                    <a
                        href={currentExternalHref('/api/docs', isStandalone)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="kce-card p-3 flex items-center justify-between text-sm text-ink no-underline active:opacity-70 transition-opacity"
                    >
                        <span>⚙️ {t('profile.apiDocs')}</span>
                        <span className="text-muted text-xs">↗</span>
                    </a>
                    <button
                        className="w-full py-2.5 text-sm font-bold text-muted bg-surface-2 border border-line rounded-lg transition-all active:scale-95"
                        onClick={async () => {
                            await api.logout()
                            setUser(null)
                        }}>
                        {t('auth.logout')}
                    </button>

                    {/* Account delete */}
                    {!confirmDelete ? (
                        <button className="text-sm text-muted/50 text-center py-1 w-full"
                                onClick={() => setConfirmDelete(true)}>
                            {t('profile.deleteAccount')}
                        </button>
                    ) : (
                        <div className="kce-card p-3 flex flex-col gap-2">
                            <p className="text-xs text-center text-muted">{t('profile.deleteConfirm')}</p>
                            <div className="flex gap-2">
                                <Button variant="secondary" size="sm" className="flex-1"
                                        onClick={() => setConfirmDelete(false)}>{t('action.cancel')}
                                </Button>
                                <Button variant="secondary" size="sm" className="flex-1 text-danger-fg/70" onClick={async () => {
                                    await api.deleteAccount()
                                    await api.logout()
                                    setUser(null)
                                }}>{t('action.confirmDelete')}
                                </Button>
                            </div>
                        </div>
                    )}

                    <p className="text-xs text-muted/40 text-center py-2">
                        v{__APP_VERSION__} · © 2026 Marius Gassen
                    </p>
                </div>
                )}
        </Sheet>
    )
}
