import {describe, it, expect} from 'vitest'
import {throwTrackingEnabled, kingTipsEnabled, audioCalloutsEnabled, captureHoldMs} from '../clubSettings'
import {HOLD_MS} from '@/lib/capture'
import type {ClubSettings} from '@/types'

const settings = (over: Partial<ClubSettings> = {}): ClubSettings => ({
    home_venue: null, logo_url: null, primary_color: '#e8a020', secondary_color: '#6b7c5a',
    bg_color: null, guest_penalty_cap: null, paypal_me: null, no_cancel_fee: null,
    pin_penalty: null, default_evening_time: null, ical_token: null, scoreboard_token: null, ...over,
})

describe('throwTrackingEnabled', () => {
    it('defaults to enabled when the flag is missing (club predates the setting)', () => {
        expect(throwTrackingEnabled(settings())).toBe(true)
    })

    it('defaults to enabled for null/undefined settings', () => {
        expect(throwTrackingEnabled(null)).toBe(true)
        expect(throwTrackingEnabled(undefined)).toBe(true)
    })

    it('is enabled when explicitly true', () => {
        expect(throwTrackingEnabled(settings({throw_tracking_enabled: true}))).toBe(true)
    })

    it('is disabled only when explicitly false', () => {
        expect(throwTrackingEnabled(settings({throw_tracking_enabled: false}))).toBe(false)
    })
})

describe('audioCalloutsEnabled', () => {
    it('defaults to enabled when the flag is missing (club predates the setting)', () => {
        expect(audioCalloutsEnabled(settings())).toBe(true)
    })

    it('defaults to enabled for null/undefined settings', () => {
        expect(audioCalloutsEnabled(null)).toBe(true)
        expect(audioCalloutsEnabled(undefined)).toBe(true)
    })

    it('is enabled when explicitly true', () => {
        expect(audioCalloutsEnabled(settings({audio_callouts_enabled: true}))).toBe(true)
    })

    it('is disabled only when explicitly false', () => {
        expect(audioCalloutsEnabled(settings({audio_callouts_enabled: false}))).toBe(false)
    })
})

describe('captureHoldMs', () => {
    it('defaults to HOLD_MS when missing or null', () => {
        expect(captureHoldMs(settings())).toBe(HOLD_MS)
        expect(captureHoldMs(null)).toBe(HOLD_MS)
        expect(captureHoldMs(undefined)).toBe(HOLD_MS)
    })

    it('converts configured seconds to ms and clamps to 2..15 s', () => {
        expect(captureHoldMs(settings({capture_hold_seconds: 3}))).toBe(3000)
        expect(captureHoldMs(settings({capture_hold_seconds: 0}))).toBe(2000)
        expect(captureHoldMs(settings({capture_hold_seconds: 99}))).toBe(15000)
    })
})

describe('kingTipsEnabled', () => {
    it('is off unless the club switched it on', () => {
        expect(kingTipsEnabled(undefined)).toBe(false)
        expect(kingTipsEnabled(settings())).toBe(false)
        expect(kingTipsEnabled(settings({king_tips_enabled: false}))).toBe(false)
        expect(kingTipsEnabled(settings({king_tips_enabled: true}))).toBe(true)
    })
})
