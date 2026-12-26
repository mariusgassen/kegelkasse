import type {QueryClient} from '@tanstack/react-query'

/** Everything that shows answers to a trip: the lists carry the counts, the third the names. */
export function invalidateTripRsvps(qc: QueryClient) {
    for (const key of ['committee-trips', 'trips', 'trip-rsvps']) qc.invalidateQueries({queryKey: [key]})
}
