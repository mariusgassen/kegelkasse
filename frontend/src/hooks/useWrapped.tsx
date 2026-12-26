import {type ReactNode, useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {ClubWrappedDeck, WrappedDeck} from '@/components/WrappedDeck.tsx'
import {useEveningList} from '@/hooks/useEvening.ts'
import {wrappedNewsYear, wrappedRelease} from '@/lib/wrapped.ts'
import {toastError} from '@/utils/error.ts'
import type {ClubWrappedStats, WrappedStats} from '@/types.ts'

const STALE = 1000 * 60 * 5

/** The latest review that is out; none is while the evenings are still loading. */
function useWrappedRelease() {
    const {data: evenings = []} = useEveningList()
    return wrappedRelease(evenings)
}

/** Whether a year's review is out yet. */
export function useWrappedReleased(): (year: number) => boolean {
    const release = useWrappedRelease()
    return year => !!release && year <= release.year
}

/** Years of which the signed-in member's review is out, newest first. `linked`: the account belongs to a member. */
export function useWrappedYears(linked: boolean): number[] {
    const released = useWrappedReleased()
    const {data = []} = useQuery({
        queryKey: ['my-wrapped-years'],
        queryFn: api.getMyWrappedYears,
        enabled: linked,
        staleTime: STALE,
    })
    return data.filter(released)
}

/** The year whose review the news show today, or null. */
export function useWrappedNewsYear(linked: boolean): number | null {
    const release = useWrappedRelease()
    return wrappedNewsYear(useWrappedYears(linked), release)
}

type Loaded = {kind: 'member'; stats: WrappedStats} | {kind: 'club'; stats: ClubWrappedStats}

/** Loads and shows a year's review, the member's own or the club's. Render `deck` anywhere; it covers the whole screen. */
export function useWrappedDeck(kind: Loaded['kind'] = 'member'): {open: (year: number) => Promise<void>; loading: boolean; deck: ReactNode} {
    const qc = useQueryClient()
    const [loading, setLoading] = useState(false)
    const [loaded, setLoaded] = useState<Loaded | null>(null)

    async function open(year: number) {
        setLoading(true)
        try {
            setLoaded(kind === 'club'
                ? {kind, stats: await qc.fetchQuery({
                    queryKey: ['club-wrapped', year], queryFn: () => api.getClubWrapped(year), staleTime: STALE,
                })}
                : {kind, stats: await qc.fetchQuery({
                    queryKey: ['my-wrapped', year], queryFn: () => api.getMyWrapped(year), staleTime: STALE,
                })})
        } catch (e) {
            toastError(e)
        } finally {
            setLoading(false)
        }
    }

    const close = () => setLoaded(null)
    const deck = loaded && (loaded.kind === 'club'
        ? <ClubWrappedDeck open onClose={close} stats={loaded.stats}/>
        : <WrappedDeck open onClose={close} stats={loaded.stats}/>)
    return {open, loading, deck}
}
