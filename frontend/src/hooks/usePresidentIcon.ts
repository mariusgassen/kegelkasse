import {useQuery} from '@tanstack/react-query'
import {api} from '@/api/client'
import type {ClubPin} from '@/types'

/** Shown for president games and the president history when the club has no president pin. */
export const DEFAULT_PRESIDENT_ICON = '🎯'

/** The president is marked with the icon of the club's president pin. */
export function presidentIcon(pins: ClubPin[]): string {
    return pins.find(p => p.is_president_pin)?.icon || DEFAULT_PRESIDENT_ICON
}

export function usePresidentIcon(): string {
    const {data: pins = []} = useQuery({queryKey: ['pins'], queryFn: api.listPins, staleTime: 60000})
    return presidentIcon(pins)
}
