/**
 * Geocoding for the sticker form. Reverse: turns a map position into "City, Country" so the place
 * name can be pre-filled from a photo's GPS. Forward: finds the position for a typed place. Uses the
 * public OpenStreetMap Nominatim service (the same provider as the map tiles); its usage policy
 * forbids search-as-you-type, so places are only searched on an explicit tap
 * (suggestions while typing come from `api.suggestPlaces`).
 * Never throws — offline or a failed lookup just means the member fills in the place themselves.
 */
import type {PlaceHit} from '@/types.ts'

interface NominatimAddress {
    city?: string; town?: string; village?: string; municipality?: string; hamlet?: string
    suburb?: string; county?: string; state?: string; country?: string
}

/** First available settlement name, smallest unit first. */
export function placeLabel(a: NominatimAddress | undefined): string | null {
    if (!a) return null
    const locality = a.city ?? a.town ?? a.village ?? a.municipality ?? a.hamlet ?? a.suburb ?? a.county ?? a.state
    const label = [locality, a.country].filter(Boolean).join(', ')
    return label || null
}

const cache = new Map<string, string>()
let queue: Promise<unknown> = Promise.resolve()

export function clearGeocodeCache(): void {
    cache.clear()
}

export async function reverseGeocode(
    latitude: number, longitude: number, locale: string, signal?: AbortSignal,
): Promise<string | null> {
    const lang = locale === 'en' ? 'en' : 'de'
    const key = `${latitude.toFixed(3)},${longitude.toFixed(3)}:${lang}`
    const hit = cache.get(key)
    if (hit) return hit

    const job = queue.then(async () => {
        const cached = cache.get(key)
        if (cached) return cached
        try {
            const qs = new URLSearchParams({
                format: 'jsonv2', zoom: '10', addressdetails: '1',
                lat: latitude.toFixed(5), lon: longitude.toFixed(5),
                'accept-language': lang,
            })
            const timeout = AbortSignal.timeout(6000)
            const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${qs}`, {
                signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
            })
            if (!res.ok) return null
            const data = await res.json() as { address?: NominatimAddress }
            const label = placeLabel(data.address)
            if (label) cache.set(key, label)
            return label
        } catch {
            return null
        }
    })
    queue = job.then(() => undefined, () => undefined)
    return job
}

interface NominatimResult {
    lat: string; lon: string; name?: string; display_name: string; address?: NominatimAddress
}

/** Places matching a typed text, best first; `[]` when nothing matches, `null` when the lookup failed. */
export async function searchPlaces(query: string, locale: string): Promise<PlaceHit[] | null> {
    const job = queue.then(async () => {
        try {
            const qs = new URLSearchParams({
                format: 'jsonv2', addressdetails: '1', limit: '5', q: query.trim(),
                'accept-language': locale === 'en' ? 'en' : 'de',
            })
            const res = await fetch(`https://nominatim.openstreetmap.org/search?${qs}`, {
                signal: AbortSignal.timeout(6000),
            })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const seen = new Set<string>()
            return (await res.json() as NominatimResult[]).flatMap(r => {
                if (seen.has(r.display_name)) return []
                seen.add(r.display_name)
                let label = placeLabel(r.address) ?? r.name ?? r.display_name
                // Some places (e.g. islands) carry no settlement: keep their own name before the country.
                if (r.name && label === r.address?.country && r.name !== label) label = `${r.name}, ${label}`
                return [{label, detail: r.display_name, latitude: Number(r.lat), longitude: Number(r.lon)}]
            })
        } catch (e) {
            // Captured by the error telemetry; without the typed text, which stays private.
            console.warn('Nominatim place search failed:', e instanceof Error ? `${e.name} ${e.message}` : 'unknown')
            return null
        }
    })
    queue = job.then(() => undefined, () => undefined)
    return job
}
