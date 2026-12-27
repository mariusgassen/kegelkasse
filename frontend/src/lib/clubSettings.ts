/**
 * Pure derivations over club settings.
 *
 * Kept free of React so it can be unit-tested and reused by both the `useThrowTracking` hook and
 * any non-hook call site.
 */
import type {ClubSettings} from '@/types'
import {HOLD_MS, MAX_HOLD_SECONDS, MIN_HOLD_SECONDS} from '@/lib/capture'

/**
 * Whether the club uses camera-based pin/throw tracking (feature #33).
 *
 * Opt-out per club: a club whose bowling machine can't feed throw data turns this off, which hides
 * all throw UI and throw stats. Defaults to `true` when the flag is missing (undefined/null) so
 * clubs that predate the setting keep their existing behaviour — only an explicit `false` disables.
 */
export function throwTrackingEnabled(settings?: Pick<ClubSettings, 'throw_tracking_enabled'> | null): boolean {
    return settings?.throw_tracking_enabled !== false
}

/**
 * Whether the club plays the Königs-Tippspiel (guess the king before the opening game).
 * Opt-in: only an explicit `true` shows it, so nothing appears while the club is still loading.
 */
export function kingTipsEnabled(settings?: Pick<ClubSettings, 'king_tips_enabled'> | null): boolean {
    return settings?.king_tips_enabled === true
}

/**
 * Whether audio call-outs (0-pin buzzer + per-PenaltyType sounds) are enabled for the current club.
 * Same default-on-unless-explicitly-false convention as `throwTrackingEnabled` — this is a club-level
 * master switch since call-outs play on a shared/kiosk device, not just one member's phone.
 */
export function audioCalloutsEnabled(settings?: Pick<ClubSettings, 'audio_callouts_enabled'> | null): boolean {
    return settings?.audio_callouts_enabled !== false
}

/**
 * How long (in ms) quick capture waits without a tap before releasing the selected person(s)
 * and summarising on the island. Defaults to `HOLD_MS` and clamps to `[MIN_HOLD_SECONDS, MAX_HOLD_SECONDS]`.
 */
export function captureHoldMs(settings?: Pick<ClubSettings, 'capture_hold_seconds'> | null): number {
    const raw = settings?.capture_hold_seconds
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return HOLD_MS
    return Math.min(MAX_HOLD_SECONDS, Math.max(MIN_HOLD_SECONDS, Math.round(raw))) * 1000
}
