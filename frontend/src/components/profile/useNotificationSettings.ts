import {useCallback, useEffect, useRef, useState} from 'react'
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
    const [statusLoaded, setStatusLoaded] = useState(false)
    const statusLoadedRef = useRef(false)
    statusLoadedRef.current = statusLoaded
    const [telegramConnecting, setTelegramConnecting] = useState(false)
    const telegramPollRef = useRef<number | null>(null)
    const telegramGenRef = useRef(0)
    const activeRef = useRef(active)
    activeRef.current = active
    const mountedRef = useRef(true)
    const pushSupported = typeof window !== 'undefined' && 'PushManager' in window && 'serviceWorker' in navigator
    const [pushPrefs, setPushPrefs] = useState<PushPreferences | null>(null)
    const prefsRef = useRef<PushPreferences | null>(null)
    prefsRef.current = pushPrefs
    const confirmedPrefsRef = useRef<PushPreferences | null>(null)
    const prefSeqRef = useRef<Partial<Record<keyof PushPreferences, number>>>({})
    const [prefsError, setPrefsError] = useState(false)

    const loadStatus = useCallback(() => {
        return api.getPushStatus().then(s => {
            if (!mountedRef.current) return null
            setPushConfigured(s.configured)
            setEmailConfigured(s.email_configured)
            setTelegramConfigured(s.telegram_configured)
            setTelegramLinked(s.telegram_linked)
            setStatusLoaded(true)
            return s
        }).catch(() => null)
    }, [])

    // Check push status when the settings show (subscription state needs push support; config/email/telegram don't)
    useEffect(() => {
        if (!active) return
        if (pushSupported) {
            navigator.serviceWorker.ready.then(reg =>
                reg.pushManager.getSubscription()
            ).then(sub => { if (mountedRef.current) setPushSubscribed(!!sub) }).catch(() => {})
        }
        loadStatus()
    }, [active, pushSupported, loadStatus])

    // Stop polling for a completed Telegram link when the settings close or unmount
    useEffect(() => {
        if (active) return
        telegramGenRef.current += 1
        if (telegramPollRef.current) {
            clearTimeout(telegramPollRef.current)
            telegramPollRef.current = null
        }
        setTelegramConnecting(false)
    }, [active])
    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
            telegramGenRef.current += 1
            if (telegramPollRef.current) clearTimeout(telegramPollRef.current)
        }
    }, [])

    async function connectTelegram() {
        const gen = ++telegramGenRef.current
        if (telegramPollRef.current) {
            clearTimeout(telegramPollRef.current)
            telegramPollRef.current = null
        }
        setTelegramConnecting(true)
        try {
            const {deep_link} = await api.startTelegramLink()
            if (!mountedRef.current || !activeRef.current || telegramGenRef.current !== gen) return
            window.open(deep_link, '_blank')
            let tries = 0
            const MAX_TRIES = 40 // ~2 minutes at 3s polling
            const poll = async () => {
                if (!mountedRef.current || !activeRef.current || telegramGenRef.current !== gen) return
                tries++
                const s = await loadStatus()
                if (!mountedRef.current || !activeRef.current || telegramGenRef.current !== gen) return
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
            if (mountedRef.current && telegramGenRef.current === gen) {
                setTelegramConnecting(false)
                toastError(e)
            }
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

    const fetchPrefs = useCallback(() => {
        setPrefsError(false)
        api.getPushPreferences().then(p => {
            if (!mountedRef.current) return
            confirmedPrefsRef.current = p
            prefsRef.current = p
            for (const key of Object.keys(p) as (keyof PushPreferences)[]) {
                prefSeqRef.current[key] = (prefSeqRef.current[key] ?? 0) + 1
            }
            setPushPrefs(p)
            setPrefsError(false)
        }).catch(() => {
            if (mountedRef.current) setPrefsError(true)
        })
    }, [])

    const reloadPrefs = useCallback(() => {
        if (!statusLoadedRef.current) void loadStatus()
        fetchPrefs()
    }, [fetchPrefs, loadStatus])

    // Load push preferences whenever the settings show (independent of subscription status)
    useEffect(() => {
        if (!active) return
        fetchPrefs()
    }, [active, fetchPrefs])

    /** Shows the change at once and takes it back to the last server-confirmed value when refused (unless superseded). */
    async function updatePrefs(patch: Partial<PushPreferences>) {
        const prev = prefsRef.current
        if (!prev) return
        const rollback: Partial<PushPreferences> = {}
        const sentSeq: Partial<Record<keyof PushPreferences, number>> = {}
        for (const key of Object.keys(patch) as (keyof PushPreferences)[]) {
            (rollback as Record<string, unknown>)[key] = confirmedPrefsRef.current ? confirmedPrefsRef.current[key] : prev[key]
            const nextSeq = (prefSeqRef.current[key] ?? 0) + 1
            prefSeqRef.current[key] = nextSeq
            sentSeq[key] = nextSeq
        }
        prefsRef.current = {...prev, ...patch}
        setPushPrefs(cur => cur ? {...cur, ...patch} : cur)
        try {
            await api.updatePushPreferences(patch)
            if (confirmedPrefsRef.current) {
                confirmedPrefsRef.current = {...confirmedPrefsRef.current, ...patch}
            }
        } catch (e) {
            const activeRollback: Partial<PushPreferences> = {}
            for (const key of Object.keys(rollback) as (keyof PushPreferences)[]) {
                if (prefSeqRef.current[key] === sentSeq[key]) {
                    (activeRollback as Record<string, unknown>)[key] = rollback[key]
                }
            }
            if (Object.keys(activeRollback).length > 0) {
                prefsRef.current = prefsRef.current ? {...prefsRef.current, ...activeRollback} : prefsRef.current
                setPushPrefs(cur => cur ? {...cur, ...activeRollback} : cur)
                toastError(e)
            }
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
        emailConfigured, telegramConfigured, telegramLinked, statusLoaded, telegramConnecting, connectTelegram, disconnectTelegram,
        pushPrefs, prefsError, reloadPrefs, setPushChannels, setDigestFrequency, setReminderDays,
        pushTesting, testPush, digestTesting, sendDigest,
    }
}

export type NotificationSettingsState = ReturnType<typeof useNotificationSettings>
