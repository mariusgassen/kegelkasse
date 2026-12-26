/** Uploaded photos are served by the app at /uploads/media/…; `?w=N` asks for a smaller copy
 *  (240/480/960/1600 px, built once on the server and cached) so lists, maps and previews do not
 *  download the full upload. Any other URL (external, data:, blob:) is returned unchanged. */
export function isMediaUrl(url: string): boolean {
    return url.startsWith('/uploads/media/')
}

export function thumbUrl(url: string, width: number): string {
    return isMediaUrl(url) ? `${url}?w=${width}` : url
}

const preloaded = new Map<string, Promise<void>>()

/** Warm the browser cache with a photo the user is likely to open next (e.g. the neighbours of the
 *  photo shown in the fullscreen viewer). Each URL is requested at most once, unless it failed; non-uploads are skipped.
 *  Resolves when the photo is there or has failed. */
export function preloadImage(url: string | undefined, width: number): Promise<void> {
    if (!url || !isMediaUrl(url) || typeof Image === 'undefined') return Promise.resolve()
    const href = thumbUrl(url, width)
    const known = preloaded.get(href)
    if (known) return known
    const loading = new Promise<void>(resolve => {
        const img = new Image()
        img.onload = () => resolve()
        img.onerror = () => {
            preloaded.delete(href)
            resolve()
        }
        img.src = href
    })
    preloaded.set(href, loading)
    return loading
}
