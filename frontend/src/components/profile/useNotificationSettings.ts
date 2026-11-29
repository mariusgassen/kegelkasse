import {useEffect, useRef, useState} from 'react'
import {api} from '@/api/client'
import {useT} from '@/i18n'
import {showToast} from '@/components/ui/Toast'
import {toastError} from '@/utils/error'
import {subscribeThisDevice} from '@/lib/pushSubscribe'
import type {ChannelPref, DigestFrequency, PushPreferences} from '@/types'

/** Push, e-mail and Telegram: what is set up, what this member gets, and the actions on it. */
export function useNotificationSettings(active: boolean) {
    const t = useT()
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

    // Check push status when the settings show (subscription state needs push support; config/email/telegram don't)
    useEffect(() => {
        if (!active) return
        if (pushSupported) {
            navigator.serviceWorker.ready.then(reg =>
                reg.pushManager.getSubscription()
            ).then(sub => setPushSubscribed(!!sub)).catch(() => {})
        }
        loadStatus()
    }, [active, pushSupported])

    // Stop polling for a completed Telegram link when the settings close or unmount
    useEffect(() => {
        if (active) return
        if (telegramPollRef.current) {
            clearTimeout(telegramPollRef.current)
            telegramPollRef.current = null
        }
        setTelegramConnecting(false)
    }, [active])
    useEffect(() => () => {
        if (telegramPollRef.current) clearTimeout(telegramPollRef.current)
    }, [])

    async function connectTelegram() {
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

    async function disconnectTelegram() {
        try {
            await api.unlinkTelegram()
            setTelegramLinked(false)
        } catch (e) {
            toastError(e)
        }
    }

    // Load push preferences whenever the settings show (independent of subscription status)
    useEffect(() => {
        if (!active) return
        api.getPushPreferences().then(setPushPrefs).catch(() => {})
    }, [active])

    /** Shows the change at once and takes it back when the server refuses it. */
    async function updatePrefs(patch: Partial<PushPreferences>) {
        if (!pushPrefs) return
        setPushPrefs({...pushPrefs, ...patch})
        try {
            await api.updatePushPreferences(patch)
        } catch (e) {
            setPushPrefs(pushPrefs) // revert
            toastError(e)
        }
    }

    const setPushChannels = (key: keyof PushPreferences, channels: ChannelPref) => updatePrefs({[key]: channels})
    const setDigestFrequency = (freq: DigestFrequency) => updatePrefs({digest_frequency: freq})
    const setReminderDays = (days: number) => updatePrefs({reminder_schedule_days: days})

    async function togglePush() {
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
                showToast(t('push.deactivated'))
            } else {
                if (await subscribeThisDevice() !== 'granted') {
                    showToast(t('push.notAllowed'))
                    return
                }
                setPushSubscribed(true)
                showToast(t('push.activated'))
            }
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setPushLoading(false)
        }
    }

    async function testPush() {
        setPushTesting(true)
        try {
            await api.testPush()
            showToast(t('push.testSent'))
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setPushTesting(false)
        }
    }

    async function sendDigest() {
        setDigestTesting(true)
        try {
            await api.sendDigestNow()
            showToast(t('digest.sent'))
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setDigestTesting(false)
        }
    }

    return {
        pushSupported, pushConfigured, pushSubscribed, pushLoading, togglePush,
        emailConfigured, telegramConfigured, telegramLinked, telegramConnecting, connectTelegram, disconnectTelegram,
        pushPrefs, setPushChannels, setDigestFrequency, setReminderDays,
        pushTesting, testPush, digestTesting, sendDigest,
    }
}

export type NotificationSettingsState = ReturnType<typeof useNotificationSettings>
