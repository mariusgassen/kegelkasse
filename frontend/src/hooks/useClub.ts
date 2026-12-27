/**
 * Shared club-settings hooks.
 *
 * The `['club']` query is fetched all over the app with the same options; these hooks centralise it
 * and expose the derived flags the UI actually gates on.
 */
import {useQuery} from '@tanstack/react-query'
import {api} from '@/api/client'
import {throwTrackingEnabled, kingTipsEnabled, audioCalloutsEnabled, captureHoldMs} from '@/lib/clubSettings'
import type {Club} from '@/types'

export function useClub() {
    return useQuery<Club>({queryKey: ['club'], queryFn: api.getClub, staleTime: 60000})
}

/**
 * Whether camera-based pin/throw tracking is enabled for the current club (#33). Defaults to `true`
 * while the club is still loading and for clubs that predate the setting.
 */
export function useThrowTracking(): boolean {
    const {data: club} = useClub()
    return throwTrackingEnabled(club?.settings)
}

/** Whether the club plays the Königs-Tippspiel. `false` while the club is still loading. */
export function useKingTips(): boolean {
    const {data: club} = useClub()
    return kingTipsEnabled(club?.settings)
}

/**
 * Whether audio call-outs are enabled for the current club (0-pin buzzer + per-PenaltyType sounds).
 * Defaults to `true` while the club is still loading and for clubs that predate the setting.
 */
export function useAudioCallouts(): boolean {
    const {data: club} = useClub()
    return audioCalloutsEnabled(club?.settings)
}

/**
 * Club-configured quick-capture selection hold duration in milliseconds.
 * Defaults to `HOLD_MS` while loading or when not set.
 */
export function useCaptureHoldMs(): number {
    const {data: club} = useClub()
    return captureHoldMs(club?.settings)
}
