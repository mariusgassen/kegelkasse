import type {QueryClient} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {sortPenaltyTypes} from '@/lib/penaltyTypes.ts'
import {useAppStore} from '@/store/app.ts'
import {toastError} from '@/utils/error.ts'
import type {PenaltyMode} from '@/types.ts'

export interface CustomPenaltyPayload {
    playerIds: number[]
    name: string
    icon: string
    mode: PenaltyMode
    amount: number
    unitAmount?: number
    saveAsTemplate: boolean
}

/** Format title, receipt badge, and per-person flash label for a custom penalty booking. */
export function formatCustomPenaltyReceipt(
    payload: CustomPenaltyPayload,
    money: (amount: number) => string,
): { title: string; badge: string; perPersonLabel: string } {
    if (payload.mode === 'count') {
        const totalPieces = payload.amount * payload.playerIds.length
        const title = totalPieces > 1 ? `${payload.name} ×${totalPieces}` : payload.name
        const hasUnit = payload.unitAmount != null && payload.unitAmount > 0
        const badge = hasUnit ? `+${money(payload.unitAmount! * totalPieces)}` : `${totalPieces}×`
        const perPersonLabel = hasUnit
            ? `+${money(payload.unitAmount! * payload.amount)}`
            : `${payload.amount}×`
        return {title, badge, perPersonLabel}
    }
    const total = payload.amount * payload.playerIds.length
    return {
        title: payload.name,
        badge: `+${money(total)}`,
        perPersonLabel: `+${money(payload.amount)}`,
    }
}

/**
 * Persist a custom penalty as a club template without failing the already-booked penalty.
 * Never throws: template creation is not offline-queued, so failures toast cleanly.
 */
export async function saveCustomPenaltyTemplate(
    payload: Pick<CustomPenaltyPayload, 'icon' | 'name' | 'mode' | 'amount' | 'unitAmount'>,
    qc: QueryClient,
): Promise<void> {
    try {
        const newPt = await api.createPenaltyType({
            icon: payload.icon,
            name: payload.name,
            default_amount: payload.mode === 'count' ? (payload.unitAmount ?? 0) : payload.amount,
        })
        const store = useAppStore.getState()
        store.setPenaltyTypes(sortPenaltyTypes([...store.penaltyTypes, newPt]))
        await qc.invalidateQueries({queryKey: ['penalty-types']})
    } catch (e: unknown) {
        toastError(e)
    }
}
