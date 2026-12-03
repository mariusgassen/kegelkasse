import type {ReactNode} from 'react'
import {Bell, Mail, Send, type LucideIcon} from 'lucide-react'
import {useT} from '@/i18n'
import {isAdmin, useAppStore} from '@/store/app'
import {usePwaInstall} from '@/hooks/usePwaInstall'
import {useUiDesign} from '@/lib/design'
import {Button} from '@/components/ui/Button.tsx'
import {Caption} from '@/components/ui/Caption.tsx'
import {LedgerHeading} from '@/components/ui/LedgerRow.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton.tsx'
import {Switch} from '@/components/ui/Switch.tsx'
import type {NotificationSettingsState} from '@/components/profile/useNotificationSettings.ts'
import {SettingRow} from '@/components/profile/SettingRow.tsx'
import type {ChannelPref, DigestFrequency, NotificationChannel, PushPreferences} from '@/types'
import {Deco} from '@/components/ui/Deco.tsx'

const EVENT_KEYS: (keyof PushPreferences)[] = ['penalties', 'evenings', 'schedule', 'payments', 'games', 'members',
    'comments', 'guest_requests', 'documents', 'stickers', 'roadmap', 'app_updates']

/**
 * Independent per-channel toggles: push, email and/or Telegram can each be on at once.
 * An empty selection means the category is off. The email toggle is only offered
 * when the club has configured an SMTP server; the Telegram toggle only when the
 * club has a bot configured *and* this user has linked their own chat (a toggle is
 * meaningless before that).
 */
function ChannelToggles({label, value, onChange, emailEnabled, telegramEnabled, disabled}: {
    /** What the channels are for; the group's accessible name. */
    label: string
    value: ChannelPref
    onChange: (v: ChannelPref) => void
    emailEnabled?: boolean
    telegramEnabled?: boolean
    disabled?: boolean
}) {
    const t = useT()
    const isNew = useUiDesign() === 'new'
    const options: { c: NotificationChannel; emoji: string; Icon: LucideIcon; label: string }[] = [
        {c: 'push', emoji: '🔔', Icon: Bell, label: t('push.channel.push')},
    ]
    if (emailEnabled) options.push({c: 'email', emoji: '✉️', Icon: Mail, label: t('push.channel.email')})
    if (telegramEnabled) options.push({c: 'telegram', emoji: '📨', Icon: Send, label: t('push.channel.telegram')})
    // Coerce defensively: a missing/legacy value should render as "nothing selected"
    // rather than crash on .includes (arrays only).
    const selected: NotificationChannel[] = Array.isArray(value) ? value : []
    function toggle(c: NotificationChannel) {
        onChange(selected.includes(c) ? selected.filter(x => x !== c) : [...selected, c])
    }
    return (
        <div className={['kce-segment flex items-center gap-0.5 bg-surface-2 rounded-lg p-0.5 flex-shrink-0', isNew ? 'kce-segment-raised kce-channels' : '', disabled ? 'opacity-40' : ''].join(' ')}
             role="group" aria-label={label}>
            {options.map(({c, emoji, Icon, label}) => {
                const on = selected.includes(c)
                return (
                    <button
                        key={c}
                        type="button"
                        onClick={disabled ? undefined : () => toggle(c)}
                        disabled={disabled}
                        aria-pressed={on}
                        aria-label={label}
                        className={['text-xs font-bold px-2 py-1 rounded-md transition-colors leading-none',
                            on ? 'bg-accent text-on-accent' : 'text-muted',
                            isNew ? 'grid place-items-center' : '',
                            disabled ? 'cursor-not-allowed' : ''].join(' ')}
                    >
                        {isNew
                            ? <Icon size={18} strokeWidth={on ? 2.5 : 2} aria-hidden="true"/>
                            : <span aria-hidden>{emoji}</span>}
                    </button>
                )
            })}
        </div>
    )
}

/** Title of a block of settings: a caption inside the classic card, a list heading in the new look. */
function BlockTitle({children, className}: { children: ReactNode; className: string }) {
    return useUiDesign() === 'new'
        ? <LedgerHeading title={children}/>
        : <Caption className={className}>{children}</Caption>
}

/** Where notifications arrive: this device, Telegram, what is sent on which channel, and the e-mail digest. */
export function NotificationSettings({state}: { state: NotificationSettingsState }) {
    const t = useT()
    const user = useAppStore().user
    const isNew = useUiDesign() === 'new'
    const {isIos, isStandalone} = usePwaInstall()
    const {
        pushSupported, pushConfigured, pushSubscribed, pushLoading, togglePush,
        emailConfigured, telegramConfigured, telegramLinked, statusLoaded, telegramConnecting, connectTelegram, disconnectTelegram,
        pushPrefs, prefsError, reloadPrefs, setPushChannels, setDigestFrequency, setReminderDays,
        pushTesting, testPush, digestTesting, sendDigest,
    } = state
    const channels = {emailEnabled: emailConfigured, telegramEnabled: telegramConfigured && telegramLinked}

    // With push as the only channel there is nothing to choose between: on or off (wait for status so hidden channels aren't misread)
    const pushOnly = isNew && statusLoaded && !channels.emailEnabled && !channels.telegramEnabled
    const row = (label: string, value: ChannelPref, onChange: (v: ChannelPref) => void, disabled?: boolean) => {
        const selected: NotificationChannel[] = Array.isArray(value) ? value : []
        return pushOnly ? (
            <div className="flex min-h-14 items-center border-b border-line/70">
                <Switch end label={label} disabled={disabled}
                        checked={selected.includes('push')}
                        onChange={on => onChange(on
                            ? (selected.includes('push') ? selected : [...selected, 'push'])
                            : selected.filter(c => c !== 'push'))}/>
            </div>
        ) : (
            <div className={isNew ? 'flex min-h-14 items-center justify-between gap-3 border-b border-line/70' : 'flex items-center justify-between py-0.5'}>
                <span className={isNew ? 'min-w-0 text-sm font-bold text-ink' : 'text-xs text-ink'}>{label}</span>
                <ChannelToggles label={label} value={value} onChange={onChange} disabled={disabled} {...channels}/>
            </div>
        )
    }
    const channelRow = (key: keyof PushPreferences) => (
        <div key={key}>
            {row(t(`push.pref.${key}` as Parameters<typeof t>[0]), pushPrefs![key] as ChannelPref,
                c => setPushChannels(key, c))}
        </div>
    )
    const telegramState = telegramLinked ? t('telegram.connected') : telegramConnecting ? t('telegram.linkHint') : null

    return (
        <>
            {/* Push notifications */}
            {pushConfigured && (pushSupported ? (
                isNew ? (
                    <div className="flex min-h-16 items-center border-b border-line/70">
                        <Switch end checked={pushSubscribed} disabled={pushLoading} onChange={togglePush}
                                label={t('push.thisDevice')}/>
                    </div>
                ) : (
                    <div className="kce-card p-4 flex items-center justify-between">
                        <div>
                            <Caption as="span">{t('push.label')}</Caption>
                            {pushSubscribed && <div className="text-xs text-positive-fg mt-0.5">{t('push.activeOnDevice')}</div>}
                        </div>
                        <div className="flex gap-2 items-center">
                            <button
                                onClick={togglePush}
                                disabled={pushLoading}
                                className={`text-xs font-extrabold px-2.5 py-1 rounded-lg transition ${pushSubscribed ? 'bg-surface-2 text-muted' : 'bg-accent text-on-accent'}`}>
                                {pushLoading ? '…' : pushSubscribed ? t('push.deactivate') : t('push.activate')}
                            </button>
                        </div>
                    </div>
                )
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
            {telegramConfigured && (isNew ? (
                <SettingRow label={t('telegram.title')} detail={telegramState}>
                    <Button type="button" variant={telegramLinked ? 'secondary' : 'primary'} size="sm"
                            disabled={telegramConnecting}
                            onClick={telegramLinked ? disconnectTelegram : connectTelegram}>
                        {telegramConnecting ? t('telegram.connecting') : telegramLinked ? t('telegram.disconnect') : t('telegram.connect')}
                    </Button>
                </SettingRow>
            ) : (
                <div className="kce-card p-4 flex items-center justify-between">
                    <div>
                        <Caption as="span"><Deco>📨</Deco> <span>{t('telegram.title')}</span></Caption>
                        {telegramLinked ? (
                            <div className="text-xs text-positive-fg mt-0.5"><span aria-hidden="true">✅</span> <span>{t('telegram.connected')}</span></div>
                        ) : telegramConnecting ? (
                            <div className="text-xs text-muted mt-0.5">{t('telegram.linkHint')}</div>
                        ) : null}
                    </div>
                    <button
                        onClick={telegramLinked ? disconnectTelegram : connectTelegram}
                        disabled={telegramConnecting}
                        className={`text-xs font-extrabold px-2.5 py-1 rounded-lg transition ${telegramLinked ? 'bg-surface-2 text-muted' : 'bg-accent text-on-accent'}`}>
                        {telegramConnecting ? t('telegram.connecting') : telegramLinked ? t('telegram.disconnect') : t('telegram.connect')}
                    </button>
                </div>
            ))}

            {isNew && !pushPrefs && (prefsError ? (
                <div className="flex min-h-14 items-center justify-between gap-3 py-2 border-b border-line/70">
                    <span className="text-sm text-danger-fg">{t('error.serverDown')}</span>
                    <Button type="button" variant="secondary" size="sm" onClick={reloadPrefs}>{t('error.retry')}</Button>
                </div>
            ) : <SkeletonRows rows={5}/>)}

            {/* Push notification preferences — shown whenever prefs loaded, not just when subscribed */}
            {pushPrefs && (
                <div className={isNew ? '' : 'kce-card p-4 space-y-2'}>
                    <BlockTitle className="mb-3">{t(isNew ? 'push.events' : 'push.preferences')}</BlockTitle>
                    {!isNew && <p className="text-sm text-muted mb-2 -mt-1">{t('push.channelHint')}</p>}
                    {/* Announcements are always on — not toggleable */}
                    {row(t('push.pref.committee'), ['push'], () => {}, true)}
                    {EVENT_KEYS.map(channelRow)}

                    <BlockTitle className="pt-3 pb-1">{t('push.reminders')}</BlockTitle>

                    {channelRow('reminder_debt')}

                    {/* reminder_schedule + per-user days_before */}
                    {channelRow('reminder_schedule')}
                    {Array.isArray(pushPrefs.reminder_schedule) && pushPrefs.reminder_schedule.some(c =>
                        c === 'push' || (c === 'email' && channels.emailEnabled) || (c === 'telegram' && channels.telegramEnabled)
                    ) && (
                        <div className="flex items-center justify-between py-0.5 pl-2">
                            <span className="text-xs text-muted">{t('push.reminder_schedule_days')}</span>
                            <input
                                type="number"
                                min={1} max={30}
                                aria-label={t('push.reminder_schedule_days')}
                                className="kce-input w-16 text-right text-xs"
                                value={pushPrefs.reminder_schedule_days ?? 5}
                                onChange={e => {
                                    const days = parseInt(e.target.value)
                                    if (isNaN(days) || days < 1) return
                                    void setReminderDays(days)
                                }}
                            />
                        </div>
                    )}

                    {/* reminder_payments — admins only */}
                    {isAdmin(user) && channelRow('reminder_payments')}

                    {/* Test button — works even without VAPID (logs to bell panel) */}
                    <div className={isNew ? 'flex min-h-14 items-center justify-between gap-3' : 'flex items-center justify-between pt-2 border-t border-white/10 mt-1'}>
                        <span className={isNew ? 'text-sm font-bold text-ink' : 'text-xs text-muted'}>{t('push.testLabel')}</span>
                        <button
                            type="button"
                            onClick={testPush}
                            disabled={pushTesting}
                            className={isNew ? 'btn-secondary btn-sm' : 'text-xs font-extrabold px-2.5 py-1 rounded-lg bg-surface-2 text-muted active:opacity-60'}>
                            {pushTesting ? '…' : 'Test'}
                        </button>
                    </div>
                </div>
            )}

            {/* Email digest — personalized periodic summary */}
            {pushPrefs && (
                <div className={isNew ? '' : 'kce-card p-4 space-y-2'} data-testid="digest-card">
                    <BlockTitle className="mb-1">{t('digest.title')}</BlockTitle>
                    {!isNew && <p className="text-sm text-muted mb-2">{t('digest.hint')}</p>}
                    <div className={isNew ? 'kce-segment kce-segment-raised flex' : 'flex flex-wrap gap-1'}
                         role="group" aria-label={t('digest.title')}>
                        {(['off', 'daily', 'weekly', 'monthly'] as DigestFrequency[]).map(freq => {
                            const active = (pushPrefs.digest_frequency ?? 'off') === freq
                            return (
                                <button
                                    key={freq}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => setDigestFrequency(freq)}
                                    className={`text-xs font-extrabold px-2.5 py-1 rounded-lg transition ${isNew ? 'flex-auto !px-1.5' : ''} ${
                                        active ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'
                                    }`}>
                                    {t(`digest.freq.${freq}` as Parameters<typeof t>[0])}
                                </button>
                            )
                        })}
                    </div>
                    {!emailConfigured && (
                        <p className="text-sm text-muted pt-1">{t('digest.noEmail')}</p>
                    )}
                    {emailConfigured && (pushPrefs.digest_frequency ?? 'off') !== 'off' && (
                        <div className={isNew ? 'flex min-h-14 items-center justify-between gap-3' : 'flex items-center justify-between pt-2 border-t border-white/10 mt-1'}>
                            <span className={isNew ? 'text-sm font-bold text-ink' : 'text-xs text-muted'}>{t('digest.sendNowLabel')}</span>
                            <button
                                type="button"
                                onClick={sendDigest}
                                disabled={digestTesting}
                                data-testid="digest-send-btn"
                                className={isNew ? 'btn-secondary btn-sm flex-shrink-0' : 'text-xs font-extrabold px-2.5 py-1 rounded-lg bg-accent text-on-accent active:opacity-60'}>
                                {digestTesting ? '…' : t('digest.sendNow')}
                            </button>
                        </div>
                    )}
                </div>
            )}
        </>
    )
}
