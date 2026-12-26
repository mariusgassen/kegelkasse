import type {SeriesRepeat} from '@/lib/series.ts'
import {t as tl} from '@/i18n'
import {offlineQueue, isQueuableMutation, type EnqueueMeta, type QueuedRequest} from '@/offlineQueue'
import {pendingStore} from '@/pendingStore'
import {persistTokenForSW} from '@/lib/tokenStore'
import {syncAppBadge} from '@/lib/appBadge'
import {currentPushSubscription} from '@/lib/pushDevice'
import {useAppStore} from '@/store/app'
import type {ScoreboardData} from '@/lib/scoreboard'
import {todayDateInput} from '@/lib/datetime.ts'
import {QUEUE_WAIT_MS, QueueBusyError, withQueueLock} from '@/lib/queueLock.ts'
import {deliverFile} from '@/lib/deliverFile'
import {
    ActiveSession,
    AuditLogFilters,
    AuditLogListResponse,
    ReportData,
    UserPasskey,
    AppIconSettings,
    AppIconVariant,
    Club,
    ClubCelebrations,
    ClubAnnouncement,
    ClubDocument,
    ClubDocumentList,
    ClubDocumentResponse,
    ClubDocumentMetadata,
    ClubDocumentSuggestion,
    ClubDocumentUpload,
    DocumentReviewRequest,
    DocumentReviewRequestCreate,
    ClubSettings,
    ClubTeam,
    ClubPin,
    PresidentHistoryEntry,
    ClubTrip,
    Sticker,
    StickerInput,
    PlaceHit,
    TripExpenses,
    ExpenseCategory,
    ExpenseReceipt,
    ExpenseReceiptVersion,
    ReceiptSuggestion,
    AiFeature,
    DrinkRound,
    Evening,
    EveningHighlight,
    EveningListItem,
    EveningPlayer,
    GameTemplate,
    PenaltyLogEntry,
    PenaltyType,
    PushPreferences,
    EmailSettings,
    TelegramSettings,
    RegularMember,
    ReminderSettings,
    RsvpEntry,
    RsvpStatus,
    ScheduledEvening,
    ScheduledEveningGuest,
    Team,
    User,
    UserRole,
    Comment,
    ItemReaction,
    PaymentRequest,
    PgBackrestStanza,
    ClubPoll,
    AdoptableEvening,
    EveningSeries,
    SeasonSnapshot,
    BowlingLeaderboardEntry,
    BowlingSubmitResult,
    ClubConfigBundle,
    GuestRequest,
    GuestRequestDecision,
    TreasuryAudit,
    TreasuryAuditList,
    InventoryItem,
    InventoryList,
    InventoryMovement,
    TreasuryAuditSnapshot,
    AiRecap,
    AiPenaltySuggestion,
    AiNicknameSuggestion,
    BookingReview,
    AiStatus,
    AiSettings,
    AiAnswer,
    RoadmapItem,
    RoadmapItemCreate,
    RoadmapItemUpdate,
    RoadmapSort,
    RoadmapVoteResponse,
} from '@/types';

const API_BASE = '/api/v1'
const TOKEN_KEY = 'kegelkasse_token'
const REFRESH_KEY = 'kegelkasse_refresh_token'
let _token: string | null = localStorage.getItem(TOKEN_KEY)
let _refreshToken: string | null = localStorage.getItem(REFRESH_KEY)

/** What login and registration hand back: both halves of a session, plus the user. */
export interface Session {
    access_token: string
    refresh_token: string
    user: User
}

/** Client-generated key so retried/double-tapped money mutations aren't booked twice. */
function newIdempotencyKey(): string {
    return crypto.randomUUID()
}

export class UnauthorizedError extends Error {
    constructor() {
        super(tl('error.session'))
        this.name = 'UnauthorizedError'
    }
}

export class NetworkError extends Error {
    constructor() {
        super(tl('error.network'))
        this.name = 'NetworkError'
    }
}

/** The server answered with an error. */
export class HttpError extends Error {
    status: number

    constructor(message: string, status: number) {
        super(message)
        this.name = 'HttpError'
        this.status = status
    }
}

/** Answers that say "not now", e.g. while the server restarts: the request has not been applied. */
const TRY_LATER = [408, 429, 503]
/** A proxy answering for the server: the request may have been applied all the same. */
const MAYBE_APPLIED = [502, 504]

export class OfflineQueuedError extends Error {
    constructor() {
        super(tl('sync.queued'))
        this.name = 'OfflineQueuedError'
    }
}

interface RequestOptions {
    /** A queued request being sent now: it must not be queued again when it fails. */
    replay?: boolean
    signal?: AbortSignal
    /** Skip offline queuing even if `isQueuableMutation` matches (e.g. right before a page reload). */
    noQueue?: boolean
    headers?: Record<string, string>
}

type UnauthorizedCallback = () => void
let _unauthorizedCallbacks: UnauthorizedCallback[] = []

export const authState = {
    /** Replace the access token only — e.g. the superadmin's club switch. */
    setToken(t: string | null) {
        _token = t
        if (t) localStorage.setItem(TOKEN_KEY, t)
        else localStorage.removeItem(TOKEN_KEY)
        persistTokenForSW(t)
    },
    /** Store both halves of a session (login, registration, refresh). */
    setSession(access: string, refresh: string | null) {
        authState.setToken(access)
        _refreshToken = refresh
        if (refresh) localStorage.setItem(REFRESH_KEY, refresh)
        else localStorage.removeItem(REFRESH_KEY)
    },
    clearSession() {
        authState.setToken(null)
        _refreshToken = null
        localStorage.removeItem(REFRESH_KEY)
        // Not only once the UI has signed out: logout() first waits for the server.
        void syncAppBadge(0)
    },
    getToken: () => _token,
    getRefreshToken: () => _refreshToken,
    // A stale access token still counts as logged in: the first request refreshes
    // it. Only losing both halves ends the session.
    isLoggedIn: () => !!_token || !!_refreshToken,
    onUnauthorized(cb: UnauthorizedCallback): () => void {
        _unauthorizedCallbacks.push(cb)
        return () => { _unauthorizedCallbacks = _unauthorizedCallbacks.filter(f => f !== cb) }
    },
    _fireUnauthorized() {
        _unauthorizedCallbacks.forEach(cb => cb())
    },
}

/**
 * In-flight refresh, shared by every caller that hits a 401 at the same time.
 *
 * This is not just an optimisation. Refresh tokens rotate, so two parallel
 * refreshes would present the same token twice — which the server is right to
 * read as a replay. One request per expiry keeps the honest client from looking
 * like a thief.
 */
let _refreshInFlight: Promise<boolean> | null = null

/**
 * Trade the refresh token for a new access token.
 *
 * Returns false when the session is genuinely over (revoked, expired, reused).
 * Throws NetworkError when the server could not be reached — a blip must not
 * cost the member their session.
 */
async function tryRefresh(): Promise<boolean> {
    if (!_refreshToken) return false
    if (!_refreshInFlight) {
        const pending = (async () => {
            let res: Response
            try {
                res = await fetch(`${API_BASE}/auth/refresh`, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({refresh_token: _refreshToken}),
                })
            } catch {
                throw new NetworkError()
            }
            if (!res.ok) return false
            const data = await res.json() as { access_token: string; refresh_token: string }
            authState.setSession(data.access_token, data.refresh_token)
            return true
        })()
        _refreshInFlight = pending.finally(() => { _refreshInFlight = null })
    }
    return _refreshInFlight
}

/**
 * fetch() with the access token attached, retried once through a refresh.
 *
 * Every authenticated call in this module goes through here, so token renewal
 * lives in exactly one place instead of at each of the five 401 checks.
 */
async function authedFetch(url: string, init: RequestInit = {}, isRetry = false): Promise<Response> {
    const headers: Record<string, string> = {...(init.headers as Record<string, string> | undefined)}
    if (_token) headers['Authorization'] = `Bearer ${_token}`
    const res = await fetch(url, {...init, headers})
    if (res.status !== 401 || isRetry) return res
    if (!await tryRefresh()) return res
    return authedFetch(url, init, true)
}

/**
 * End the session. Clears locally first, then tells the server to revoke the
 * refresh token and stop pushing to this device — a logout the network can't refuse.
 * Also clears queued offline work so the next account on a shared device never sends it.
 */
export async function logout(): Promise<void> {
    const refresh = _refreshToken
    authState.clearSession()
    await Promise.allSettled([
        Promise.resolve().then(() => offlineQueue.clear?.()),
        Promise.resolve().then(() => pendingStore.clear?.()),
    ])
    try { localStorage.removeItem(TEMP_IDS_KEY) } catch { /* ignore */ }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('kegelkasse:queue-changed'))
    }
    if (!refresh) return
    const push = await currentPushSubscription()
    try {
        await fetch(`${API_BASE}/auth/logout`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({refresh_token: refresh, push_endpoint: push?.endpoint}),
        })
    } catch {
        // Best effort: the token stays valid server-side until it expires or is
        // rotated out, but this device no longer holds it.
    }
}

interface QueueOwner {
    userId?: number
    clubId?: number | null
}

function currentQueueOwner(): QueueOwner {
    const user = useAppStore.getState().user
    return user ? {userId: user.id, clubId: user.club_id} : {}
}

async function persistQueueEntry(
    method: string,
    path: string,
    body: unknown,
    tempId: number | undefined,
    meta: EnqueueMeta | undefined,
): Promise<void> {
    if (meta) await offlineQueue.enqueue(method, path, body, tempId, meta)
    else if (tempId !== undefined) await offlineQueue.enqueue(method, path, body, tempId)
    else await offlineQueue.enqueue(method, path, body)
}

async function enqueueOfflineMutation<T>(
    method: string,
    path: string,
    body: unknown,
    options: { unanswered?: boolean; owner?: QueueOwner } = {},
): Promise<T> {
    const {unanswered = false, owner = currentQueueOwner()} = options
    const metaObj: EnqueueMeta = {}
    if (unanswered) metaObj.unanswered = true
    if (owner.userId != null) metaObj.userId = owner.userId
    if (owner.clubId != null) metaObj.clubId = owner.clubId
    const meta = Object.keys(metaObj).length > 0 ? metaObj : undefined

    // Special case: creating an ad-hoc evening (POST /evening) works the same
    // as starting a scheduled one — negative temp ID, queued, pendingStore record.
    if (method === 'POST' && /^\/evening$/.test(path)) {
        const tempId = -Date.now()
        await persistQueueEntry(method, path, body, tempId, meta)
        const b = body as {date?: string; venue?: string; note?: string} ?? {}
        const date = b.date ?? todayDateInput()
        await pendingStore.save({tempId, date, venue: b.venue ?? null, memberIds: []})
        window.dispatchEvent(new CustomEvent('kegelkasse:queue-changed'))
        return {
            id: tempId, date, venue: b.venue ?? null, note: b.note ?? null,
            is_closed: false, players: [], teams: [], penalty_log: [],
            games: [], drink_rounds: [], highlights: [],
        } as T
    }

    // Special case: starting an evening from a schedule or a trip creates a new server
    // resource whose ID is needed immediately. We generate a negative temp
    // ID, queue the request, persist a minimal pending-evening record, and
    // return a fake Evening so the caller can navigate to the evening page.
    if (method === 'POST' && /^\/(schedule|committee\/trips)\/\d+\/start$/.test(path)) {
        const tempId = -Date.now()
        await persistQueueEntry(method, path, body, tempId, meta)
        const date = todayDateInput()
        await pendingStore.save({
            tempId,
            date,
            venue: null,
            memberIds: (body as {member_ids?: number[]})?.member_ids ?? [],
        })
        window.dispatchEvent(new CustomEvent('kegelkasse:queue-changed'))
        return {id: tempId, date, venue: null} as T
    }

    // Special case: creating a RegularMember (guest) is needed before addPlayer.
    // Return a fake member with a temp ID; the flush logic rewrites all
    // subsequent bodies that reference this temp ID.
    if (method === 'POST' && /^\/club\/regular-members$/.test(path)) {
        const tempId = -Date.now()
        await persistQueueEntry(method, path, body, tempId, meta)
        const name = (body as {name?: string})?.name ?? ''
        const isGuest = (body as {is_guest?: boolean})?.is_guest ?? false
        window.dispatchEvent(new CustomEvent('kegelkasse:queue-changed'))
        return {id: tempId, name, nickname: null, is_guest: isGuest, is_active: true} as T
    }

    // Special case: creating a game offline — assign a tempId so the pending game
    // appears in the UI immediately and its start/finish operations can be
    // rewritten to the real ID on flush.
    if (method === 'POST' && /^\/evening\/-?\d+\/games$/.test(path)) {
        const tempId = -Date.now()
        await persistQueueEntry(method, path, body, tempId, meta)
        window.dispatchEvent(new CustomEvent('kegelkasse:queue-changed'))
        return {id: tempId, name: (body as {name?: string})?.name ?? ''} as T
    }

    await persistQueueEntry(method, path, body, undefined, meta)
    window.dispatchEvent(new CustomEvent('kegelkasse:queue-changed'))
    return null as T
}

async function request<T>(method: string, path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
    const {replay = false, signal, noQueue = false, headers: extraHeaders} = options
    const headers: Record<string, string> = {'Content-Type': 'application/json', ...extraHeaders}

    // Fast-path: if the browser already knows we're offline, skip the fetch entirely
    // so the UI never hangs waiting for a connection that won't come.
    if (!navigator.onLine && !replay) {
        if (!noQueue && isQueuableMutation(method, path)) {
            return enqueueOfflineMutation<T>(method, path, body)
        }
        throw new NetworkError()
    }

    // If the path references a negative (pending/temp) game ID the game hasn't been
    // created on the server yet, so hitting the server would return 404. Queue the
    // operation directly — flush will rewrite the temp ID to the real one.
    if (!replay && /\/games\/-\d+/.test(path) && isQueuableMutation(method, path)) {
        return enqueueOfflineMutation<T>(method, path, body)
    }

    let res: Response
    try {
        res = await authedFetch(API_BASE + path, {
            method, headers, body: body ? JSON.stringify(body) : undefined, signal,
        })
    } catch (err) {
        if (!replay && !noQueue && isQueuableMutation(method, path)) {
            // `NetworkError` here comes from `tryRefresh()` after a 401 (never applied); any
            // other rejection means `fetch()` failed after possibly reaching the server.
            const unanswered = !(err instanceof NetworkError)
            const queued = await enqueueOfflineMutation<T>(method, path, body, {unanswered})
            if (navigator.onLine) scheduleRetry()
            return queued
        }
        throw new NetworkError()
    }
    if (res.status === 401) {
        const owner = currentQueueOwner()
        if (!replay && !noQueue && isQueuableMutation(method, path)) {
            await enqueueOfflineMutation(method, path, body, {owner})
        }
        authState._fireUnauthorized()
        throw new UnauthorizedError()
    }
    if (!replay && !noQueue && MAYBE_APPLIED.includes(res.status)
        && isQueuableMutation(method, path) && safeToResend(method, path)) {
        const queued = await enqueueOfflineMutation<T>(method, path, body, {unanswered: true})
        if (navigator.onLine) scheduleRetry()
        return queued
    }
    if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new HttpError((err as { detail?: string }).detail ?? `HTTP ${res.status}`, res.status)
    }
    return res.status === 204 ? (null as T) : res.json()
}

/** Whether changes of an evening still wait to be sent; waits for a running sync first. */
async function hasQueuedChanges(eveningId: number): Promise<boolean> {
    try {
        const items = await withQueueLock(() => offlineQueue.getAll(), QUEUE_WAIT_MS)
        return items.some(item => item.path.startsWith(`/evening/${eveningId}/`))
    } catch (e) {
        if (e instanceof QueueBusyError) throw e
        return false // IndexedDB unavailable: nothing can be waiting
    }
}

/**
 * The server takes no more bookings from members once the evening has ended, so ending it must not overtake
 * what this device still has to send. What cannot be sent now goes first later, with the end queued behind it.
 */
async function closeEvening(id: number, d: object): Promise<Evening> {
    const path = `/evening/${id}`
    if (navigator.onLine && await hasQueuedChanges(id)) {
        await flushOfflineQueue()
        if (await hasQueuedChanges(id)) {
            const queued = await enqueueOfflineMutation<Evening>('PATCH', path, d)
            scheduleRetry()
            return queued
        }
    }
    return request<Evening>('PATCH', path, d)
}

export const UPLOAD_STATUS_EVENT = 'kegelkasse:upload-status'

export interface UploadStatusDetail {
    active: number
    fileName: string
    status: 'uploading' | 'done' | 'error'
}

let _activeUploads = 0

export async function uploadMedia(file: File): Promise<string> {
    const fileName = file.name || 'Foto'
    _activeUploads++
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent<UploadStatusDetail>(UPLOAD_STATUS_EVENT, {
            detail: {active: _activeUploads, fileName, status: 'uploading'},
        }))
    }
    try {
        const form = new FormData()
        form.append('file', file)
        const res = await authedFetch(`${API_BASE}/uploads/media`, {method: 'POST', body: form})
        if (res.status === 401) { authState._fireUnauthorized(); throw new UnauthorizedError() }
        if (!res.ok) {
            const err = await res.json().catch(() => ({}))
            throw new Error((err as {detail?: string}).detail ?? `HTTP ${res.status}`)
        }
        const data = await res.json() as {url: string}
        _activeUploads = Math.max(0, _activeUploads - 1)
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent<UploadStatusDetail>(UPLOAD_STATUS_EVENT, {
                detail: {active: _activeUploads, fileName, status: _activeUploads > 0 ? 'uploading' : 'done'},
            }))
        }
        return data.url
    } catch (e) {
        _activeUploads = Math.max(0, _activeUploads - 1)
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent<UploadStatusDetail>(UPLOAD_STATUS_EVENT, {
                detail: {active: _activeUploads, fileName, status: _activeUploads > 0 ? 'uploading' : 'error'},
            }))
        }
        throw e
    }
}

function buildAuditLogParams(filters: AuditLogFilters, withPagination: boolean): string {
    const params = new URLSearchParams()
    if (filters.category) params.set('category', filters.category)
    if (filters.action) params.set('action', filters.action)
    if (filters.actor_user_id != null) params.set('actor_user_id', String(filters.actor_user_id))
    if (filters.search?.trim()) params.set('search', filters.search.trim())
    if (filters.date_from) params.set('date_from', filters.date_from)
    if (filters.date_to) params.set('date_to', filters.date_to)
    if (withPagination) {
        if (filters.limit != null) params.set('limit', String(filters.limit))
        if (filters.offset != null) params.set('offset', String(filters.offset))
    }
    return params.toString()
}

/** POST one file as multipart form data. */
async function uploadFile<T>(path: string, file: File): Promise<T> {
    const form = new FormData()
    form.append('file', file)
    let res: Response
    try {
        res = await authedFetch(API_BASE + path, {method: 'POST', body: form})
    } catch {
        throw new NetworkError()
    }
    if (res.status === 401) { authState._fireUnauthorized(); throw new UnauthorizedError() }
    if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new HttpError((err as {detail?: string}).detail ?? `HTTP ${res.status}`, res.status)
    }
    return res.json()
}

export const api = {
    // Auth
    login: (email: string, pw: string) =>
        request<Session>('POST', '/auth/login', {email, password: pw}),
    logout,
    me: () => request<User>('GET', '/auth/me'),
    updateLocale: (locale: string) => request<void>('PATCH', '/auth/locale', {locale}),
    /** Resolves to null when the change was only queued (offline). */
    updateProfile: async (d: {
        name?: string;
        username?: string;
        email?: string;
        current_password?: string;
        new_password?: string;
        birth_date?: string;
        birthday_opt_out?: boolean;
    }) => {
        const res = await request<User & { access_token?: string; refresh_token?: string }>('PATCH', '/auth/profile', d)
        // Changing the password revokes every session, so the server hands this
        // device a replacement — adopt it or the next refresh logs us out.
        if (res?.refresh_token) authState.setSession(res.access_token ?? _token ?? '', res.refresh_token)
        return res
    },
    getActiveSessions: () => request<ActiveSession[]>('GET', '/auth/sessions'),
    revokeSession: (familyId: string) =>
        request<{ ok: boolean; revoked: number }>('DELETE', `/auth/sessions/${encodeURIComponent(familyId)}`),
    revokeOtherSessions: () =>
        request<{ ok: boolean; revoked: number }>('POST', '/auth/sessions/revoke-others',
            _refreshToken ? {refresh_token: _refreshToken} : undefined),
    listPasskeys: () => request<UserPasskey[]>('GET', '/auth/passkeys'),
    beginPasskeyRegistration: (currentPassword?: string) =>
        request<{ challenge_id: string; options: Record<string, unknown> }>(
            'POST',
            '/auth/passkeys/register/begin',
            currentPassword !== undefined ? {current_password: currentPassword} : undefined,
        ),
    finishPasskeyRegistration: (
        challengeId: string,
        credential: Record<string, unknown>,
        name?: string,
        currentPassword?: string,
    ) =>
        request<UserPasskey>('POST', '/auth/passkeys/register/finish', {
            challenge_id: challengeId,
            credential,
            ...(name ? {name} : {}),
            ...(currentPassword !== undefined ? {current_password: currentPassword} : {}),
        }),
    renamePasskey: (id: number, name: string, currentPassword?: string) =>
        request<UserPasskey>('PATCH', `/auth/passkeys/${id}`, {
            name,
            ...(currentPassword !== undefined ? {current_password: currentPassword} : {}),
        }),
    deletePasskey: (id: number, currentPassword?: string) =>
        request<{ ok: boolean }>(
            'DELETE',
            `/auth/passkeys/${id}`,
            undefined,
            currentPassword !== undefined ? {headers: {'X-Current-Password': currentPassword}} : undefined,
        ),
    beginPasskeyLogin: () =>
        request<{ challenge_id: string; options: Record<string, unknown> }>('POST', '/auth/passkeys/login/begin'),
    finishPasskeyLogin: (challengeId: string, credential: Record<string, unknown>) =>
        request<Session>('POST', '/auth/passkeys/login/finish', {
            challenge_id: challengeId,
            credential,
        }),
    updateAvatar: (avatar: string | null) => request<User>('PATCH', '/auth/avatar', {avatar}),
    deleteAccount: () => request<void>('DELETE', '/auth/me'),
    createInvite: () => request<{ token: string; expires_at: string; invite_url: string }>('POST', '/auth/invite'),
    createResetToken: (userId: number) =>
        request<{ token: string; reset_url: string; username: string | null }>('POST', '/auth/create-reset-token', {user_id: userId}),
    resetPassword: (token: string, newPassword: string) =>
        request<void>('POST', '/auth/reset-password', {token, new_password: newPassword}),
    requestPasswordReset: (email: string) =>
        request<{ ok: boolean }>('POST', '/auth/request-password-reset', {email}),
    getInviteInfo: (token: string) =>
        request<{ valid: boolean; member_name: string | null }>('GET', `/auth/invite-info?token=${token}`),
    register: (token: string, pw: string, username: string, name?: string) =>
        request<Session>('POST', '/auth/register', {
            token, password: pw, username, ...(name ? {name} : {})
        }),

    // Club
    getClub: () => request<Club>('GET', '/club/'),
    uploadClubLogo: async (file: File): Promise<{ logo_url: string }> => {
        const formData = new FormData()
        formData.append('file', file)
        const res = await authedFetch(`${API_BASE}/club/logo`, {method: 'POST', body: formData})
        if (res.status === 401) { authState._fireUnauthorized(); throw new UnauthorizedError() }
        if (!res.ok) {
            const err = await res.json().catch(() => ({}))
            throw new Error((err as { detail?: string }).detail ?? `HTTP ${res.status}`)
        }
        return res.json()
    },
    deleteClubLogo: () => request<void>('DELETE', '/club/logo'),

    // Club documents (Satzung, Geschäftsordnung, ...)
    listClubDocuments: () => request<ClubDocumentList>('GET', '/club/documents/'),
    getClubDocument: (id: number) => request<ClubDocument>('GET', `/club/documents/${id}`),
    uploadClubDocument: async (d: ClubDocumentUpload): Promise<ClubDocument> => {
        const form = new FormData()
        form.append('file', d.file)
        form.append('title', d.title)
        form.append('document_type', d.document_type)
        if (d.version) form.append('version', d.version)
        if (d.decision_date) form.append('decision_date', d.decision_date)
        if (d.effective_date) form.append('effective_date', d.effective_date)
        if (d.group_id) form.append('group_id', d.group_id)
        if (d.summary) form.append('summary', d.summary)
        if (d.change_summary) form.append('change_summary', d.change_summary)
        const res = await authedFetch(`${API_BASE}/club/documents/`, {method: 'POST', body: form})
        if (res.status === 401) { authState._fireUnauthorized(); throw new UnauthorizedError() }
        if (!res.ok) {
            const err = await res.json().catch(() => ({}))
            throw new Error((err as {detail?: string}).detail ?? `HTTP ${res.status}`)
        }
        return res.json()
    },
    analyzeClubDocument: async (file: File, groupId?: string, hint?: string): Promise<ClubDocumentSuggestion> => {
        const form = new FormData()
        form.append('file', file)
        if (groupId) form.append('group_id', groupId)
        if (hint) form.append('hint', hint)
        const res = await authedFetch(`${API_BASE}/club/documents/analyze`, {method: 'POST', body: form})
        if (res.status === 401) { authState._fireUnauthorized(); throw new UnauthorizedError() }
        if (!res.ok) {
            const err = await res.json().catch(() => ({}))
            throw new Error((err as {detail?: string}).detail ?? `HTTP ${res.status}`)
        }
        return res.json()
    },
    downloadClubDocument: async (id: number, fileName: string): Promise<void> => {
        const res = await authedFetch(`${API_BASE}/club/documents/${id}/download`, {headers: {}})
        if (res.status === 401) { authState._fireUnauthorized(); throw new UnauthorizedError() }
        if (!res.ok) {
            const err = await res.json().catch(() => ({}))
            throw new Error((err as {detail?: string}).detail ?? `HTTP ${res.status}`)
        }
        const blob = await res.blob()
        deliverFile(blob, fileName)
    },
    acknowledgeClubDocument: (id: number, response: ClubDocumentResponse) =>
        request<ClubDocument>('POST', `/club/documents/${id}/acknowledge`, {response}),
    withdrawClubDocumentAcknowledgement: (id: number) =>
        request<void>('DELETE', `/club/documents/${id}/acknowledge`),
    updateClubDocument: (id: number, d: ClubDocumentMetadata) =>
        request<ClubDocument>('PATCH', `/club/documents/${id}`, d),
    deleteClubDocument: (id: number) => request<void>('DELETE', `/club/documents/${id}`),

    // Club document review requests (Frist, reminders, progress)
    listDocumentReviewRequests: () =>
        request<{requests: DocumentReviewRequest[]}>('GET', '/club/documents/requests'),
    listMyDocumentReviewRequests: () =>
        request<{requests: DocumentReviewRequest[]}>('GET', '/club/documents/requests/mine'),
    createDocumentReviewRequest: (d: DocumentReviewRequestCreate) =>
        request<DocumentReviewRequest>('POST', '/club/documents/requests', d),
    getDocumentReviewRequest: (id: number) =>
        request<DocumentReviewRequest>('GET', `/club/documents/requests/${id}`),
    closeDocumentReviewRequest: (id: number) =>
        request<DocumentReviewRequest>('POST', `/club/documents/requests/${id}/close`),
    remindDocumentReviewRequest: (id: number) =>
        request<{sent: number}>('POST', `/club/documents/requests/${id}/remind`),
    cancelDocumentReviewRequest: (id: number) =>
        request<void>('DELETE', `/club/documents/requests/${id}`),

    getAppIconSettings: () => request<AppIconSettings>('GET', '/club/app-icon'),
    updateAppIconSettings: (d: {enabled?: boolean; variant?: AppIconVariant}) =>
        request<AppIconSettings>('PATCH', '/club/app-icon', d),
    updateClubSettings: (d: Partial<ClubSettings> & {
        name?: string;
        guest_penalty_cap?: number | null;
        paypal_me?: string | null;
        bank_iban?: string | null;
        bank_account_holder?: string | null;
        no_cancel_fee?: number | null;
        pin_penalty?: number | null;
        default_evening_time?: string | null;
    }) => request<void>('PATCH', '/club/settings', d),
    getMembers: (includeInactive = false) =>
        request<{
            id: number;
            name: string;
            role: UserRole;
            roles?: UserRole[];
            username: string | null;
            regular_member_id: number | null;
            is_active: boolean;
            avatar: string | null
        }[]>(
            'GET', `/club/members${includeInactive ? '?include_inactive=true' : ''}`),
    updateMemberRole: (id: number, role: string) => request<void>('PATCH', `/club/members/${id}/role?role=${role}`),
    updateMemberRoles: (id: number, roles: UserRole[]) =>
        request<{id: number; role: UserRole; roles: UserRole[]}>('PATCH', `/club/members/${id}/roles`, {roles}),
    deactivateMember: (id: number) => request<void>('DELETE', `/club/members/${id}`),
    reactivateMember: (id: number) => request<void>('PATCH', `/club/members/${id}/reactivate`),
    linkUserToRoster: (userId: number, regularMemberId: number | null) =>
        request<void>('PATCH', `/club/members/${userId}/link`, {regular_member_id: regularMemberId}),

    // Superadmin
    listAllClubs: () => request<{
        id: number;
        name: string;
        slug: string;
        member_count: number;
        is_active: boolean
    }[]>('GET', '/superadmin/clubs'),
    createClub: (name: string) => request<{
        id: number;
        name: string;
        slug: string;
        member_count: number;
        is_active: boolean
    }>('POST', '/superadmin/clubs', {name}),
    updateClub: (clubId: number, d: { name?: string; slug?: string }) => request<{
        id: number; name: string; slug: string; member_count: number; is_active: boolean
    }>('PATCH', `/superadmin/clubs/${clubId}`, d),
    deleteClub: (clubId: number) => request<void>('DELETE', `/superadmin/clubs/${clubId}`),
    switchClub: (clubId: number) => request<{
        access_token: string;
        user: User
    }>('POST', `/superadmin/switch-club/${clubId}`),
    superadminListUsers: () => request<{
        id: number;
        name: string;
        email: string | null;
        role: UserRole;
        roles?: UserRole[];
        club_id: number | null;
        club_name?: string | null;
        is_active: boolean;
    }[]>('GET', '/superadmin/users'),
    superadminListGuests: () => request<{
        id: number;
        name: string;
        nickname: string | null;
        email: string | null;
        club_id: number | null;
        club_name: string | null;
    }[]>('GET', '/superadmin/guests'),
    superadminSetUserRole: (userId: number, role: UserRole) => request<{
        id: number;
        name: string;
        email: string;
        role: UserRole;
        roles?: UserRole[];
    }>('PATCH', `/superadmin/users/${userId}/role`, {role}),
    superadminSetUserRoles: (userId: number, roles: UserRole[]) => request<{
        id: number;
        name: string;
        email: string;
        role: UserRole;
        roles: UserRole[];
    }>('PATCH', `/superadmin/users/${userId}/roles`, {roles}),

    // Regular members (Stammspieler)
    mergeRegularMembers: (discardId: number, keepId: number) =>
        request<void>('POST', `/club/regular-members/${discardId}/merge-into/${keepId}`),
    createMemberInvite: (mid: number) =>
        request<{
            token: string;
            invite_url: string;
            member_name: string
        }>('POST', `/club/regular-members/${mid}/invite`),
    listRegularMembers: (includeInactive = false) =>
        request<RegularMember[]>('GET', includeInactive ? '/club/regular-members?include_inactive=true' : '/club/regular-members'),
    createRegularMember: (d: { name: string; nickname?: string; is_guest?: boolean; email?: string; joined_at?: string; birth_date?: string; birthday_opt_out?: boolean }) =>
        request<RegularMember>('POST', '/club/regular-members', d),
    updateRegularMember: (id: number, d: { name: string; nickname?: string; is_guest?: boolean; email?: string; memberships?: import('../types').Membership[]; birth_date?: string; birthday_opt_out?: boolean }) =>
        request<RegularMember>('PUT', `/club/regular-members/${id}`, d),
    getCelebrations: () => request<ClubCelebrations>('GET', '/club/celebrations'),
    deleteRegularMember: (id: number, leftOn?: string) =>
        request<void>('DELETE', `/club/regular-members/${id}${leftOn ? `?left_on=${leftOn}` : ''}`),
    reactivateRegularMember: (id: number, joinedAt?: string | null) =>
        request<void>('PATCH', `/club/regular-members/${id}/reactivate`,
            joinedAt ? {joined_at: joinedAt} : undefined),
    deactivateRegularMember: (id: number, deactivatedAt?: string | null) =>
        request<RegularMember>('PATCH', `/club/regular-members/${id}/deactivate`,
            deactivatedAt ? {deactivated_at: deactivatedAt} : undefined),
    purgePenaltiesSinceDeactivation: (id: number) =>
        request<{ ok: boolean; removed: number }>('POST', `/club/regular-members/${id}/purge-penalties-since-deactivation`),

    // Penalty types
    listPenaltyTypes: () => request<PenaltyType[]>('GET', '/club/penalty-types'),
    createPenaltyType: (d: { icon: string; name: string; default_amount: number; sound_key?: string | null; is_correction?: boolean }) =>
        request<PenaltyType>('POST', '/club/penalty-types', d),
    updatePenaltyType: (id: number, d: { icon: string; name: string; default_amount: number; sound_key?: string | null; is_correction?: boolean }) =>
        request<PenaltyType>('PUT', `/club/penalty-types/${id}`, d),
    deletePenaltyType: (id: number) => request<void>('DELETE', `/club/penalty-types/${id}`),

    // Club teams
    listClubTeams: () => request<ClubTeam[]>('GET', '/club/teams'),
    createClubTeam: (d: { name: string; sort_order: number }) => request<ClubTeam>('POST', '/club/teams', d),
    updateClubTeam: (id: number, d: {
        name: string;
        sort_order: number
    }) => request<ClubTeam>('PUT', `/club/teams/${id}`, d),
    deleteClubTeam: (id: number) => request<void>('DELETE', `/club/teams/${id}`),
    applyClubTeamsToEvening: (eid: number, shuffle = false) =>
        request<Evening>('POST', `/evening/${eid}/teams/from-templates${shuffle ? '?shuffle=true' : ''}`),
    shuffleTeamPlayers: (eid: number) =>
        request<Evening>('POST', `/evening/${eid}/teams/shuffle-players`),

    // Game templates
    listGameTemplates: () => request<GameTemplate[]>('GET', '/club/game-templates'),
    createGameTemplate: (d: {
        name: string;
        description?: string;
        winner_type: string;
        is_opener: boolean;
        default_loser_penalty: number;
        per_point_penalty: number;
        manual_penalties?: boolean;
        winner_from_score?: boolean;
        lower_score_wins?: boolean;
        sort_order: number
    }) =>
        request<GameTemplate>('POST', '/club/game-templates', d),
    updateGameTemplate: (id: number, d: {
        name: string;
        description?: string;
        winner_type: string;
        is_opener: boolean;
        default_loser_penalty: number;
        per_point_penalty: number;
        manual_penalties?: boolean;
        winner_from_score?: boolean;
        lower_score_wins?: boolean;
        sort_order: number
    }) =>
        request<GameTemplate>('PUT', `/club/game-templates/${id}`, d),
    deleteGameTemplate: (id: number) => request<void>('DELETE', `/club/game-templates/${id}`),

    // Evenings
    listEvenings: () => request<EveningListItem[]>('GET', '/evening/'),
    createEvening: (d: { date: string; venue?: string; note?: string }) =>
        request<Evening>('POST', '/evening/', d),
    getEvening: (id: number) => request<Evening>('GET', `/evening/${id}`),
    updateEvening: (id: number, d: { date?: string; venue?: string; note?: string; is_closed?: boolean; ended_at?: string }) =>
        d.is_closed ? closeEvening(id, d) : request<Evening>('PATCH', `/evening/${id}`, d),
    deleteEvening: (id: number) => request<void>('DELETE', `/evening/${id}`),

    // Evening players
    addPlayer: (eid: number, d: { name: string; regular_member_id?: number; team_id?: number }) =>
        request<EveningPlayer>('POST', `/evening/${eid}/players`, d),
    updatePlayer: (eid: number, pid: number, d: { name?: string; team_id?: number | null }) =>
        request<void>('PATCH', `/evening/${eid}/players/${pid}`, d),
    removePlayer: (eid: number, pid: number) => request<void>('DELETE', `/evening/${eid}/players/${pid}`),

    // Teams
    createTeam: (eid: number, d: { name: string; player_ids: number[] }) =>
        request<Team>('POST', `/evening/${eid}/teams`, d),
    updateTeam: (eid: number, tid: number, d: { name?: string; player_ids?: number[] }) =>
        request<void>('PATCH', `/evening/${eid}/teams/${tid}`, d),
    deleteTeam: (eid: number, tid: number) => request<void>('DELETE', `/evening/${eid}/teams/${tid}`),

    // Penalties
    addPenalty: (eid: number, d: {
        player_ids?: number[];
        team_id?: number;
        penalty_type_name: string;
        icon: string;
        amount: number;
        mode: string;
        unit_amount?: number;
        client_timestamp: number
    }, options?: Pick<RequestOptions, 'noQueue'>) =>
        request<PenaltyLogEntry[]>('POST', `/evening/${eid}/penalties`, d, options),
    updatePenalty: (eid: number, lid: number, d: {
        player_id?: number;
        penalty_type_name?: string;
        icon?: string;
        amount?: number;
        mode?: string;
        unit_amount?: number;
        date?: string;
    }, options?: Pick<RequestOptions, 'noQueue'>) =>
        request<void>('PATCH', `/evening/${eid}/penalties/${lid}`, d, options),
    deletePenalty: (eid: number, lid: number, options?: Pick<RequestOptions, 'noQueue'>) =>
        request<void>('DELETE', `/evening/${eid}/penalties/${lid}`, undefined, options),
    calculateAbsencePenalties: (eid: number) =>
        request<{ avg: number; absent_count: number }>('POST', `/evening/${eid}/absence-penalties`),
    markCancelled: (eid: number, member_ids: number[]) =>
        request<{ ok: boolean; count: number }>('POST', `/evening/${eid}/mark-cancelled`, {member_ids}),

    // Games
    addGame: (eid: number, d: {
        name: string;
        template_id?: number;
        is_opener?: boolean;
        winner_type?: string;
        turn_mode?: string | null;
        loser_penalty?: number;
        per_point_penalty?: number;
        manual_penalties?: boolean;
        winner_from_score?: boolean;
        lower_score_wins?: boolean;
        is_president_game?: boolean;
        note?: string;
        sort_order?: number;
        client_timestamp: number
    }) =>
        request<{ id: number; name: string }>('POST', `/evening/${eid}/games`, d),
    /** `startedAt` (ms) backdates the start, e.g. to the penalty that showed the game was already on. */
    startGame: (eid: number, gid: number, startedAt?: number) =>
        request<void>('POST', `/evening/${eid}/games/${gid}/start`, {client_timestamp: startedAt ?? Date.now()}),
    finishGame: (eid: number, gid: number, d: {
        winner_ref?: string;
        winner_name?: string;
        scores?: Record<string, number>;
        loser_penalty?: number;
        player_penalties?: Record<string, number>;
    }) =>
        request<void>('POST', `/evening/${eid}/games/${gid}/finish`, {...d, client_timestamp: Date.now()}),
    updateGame: (eid: number, gid: number, d: Partial<{
        name: string;
        is_opener: boolean;
        is_president_game: boolean;
        winner_type: string;
        turn_mode: string | null;
        loser_penalty: number;
        per_point_penalty: number;
        note: string;
        started_at: string;
        finished_at: string;
    }>) =>
        request<void>('PATCH', `/evening/${eid}/games/${gid}`, d),
    deleteGame: (eid: number, gid: number) => request<void>('DELETE', `/evening/${eid}/games/${gid}`),
    addCameraThrow: (eid: number, gid: number, d: {
        throw_num: number;
        pins: number;
        cumulative?: number;
        pin_states: boolean[];
        player_id?: number | null
    }) => request<{ok: boolean}>('POST', `/evening/${eid}/games/${gid}/throws`, d),
    clearCameraThrows: (eid: number, gid: number) =>
        request<{ok: boolean}>('DELETE', `/evening/${eid}/games/${gid}/throws`),
    deleteCameraThrow: (eid: number, gid: number, tid: number) =>
        request<{ok: boolean}>('DELETE', `/evening/${eid}/games/${gid}/throws/${tid}`),
    updateCameraThrow: (eid: number, gid: number, tid: number, d: {pins: number; cumulative?: number | null; pin_states?: boolean[]}) =>
        request<{ok: boolean}>('PATCH', `/evening/${eid}/games/${gid}/throws/${tid}`, d),
    setActivePlayer: (eid: number, gid: number, playerId: number | null) =>
        request<{ok: boolean}>('PATCH', `/evening/${eid}/games/${gid}/active-player`, {player_id: playerId}),

    // Drinks
    addDrinkRound: (eid: number, d: {
        drink_type: string;
        variety?: string;
        participant_ids: number[];
        client_timestamp: number
    }) =>
        request<DrinkRound>('POST', `/evening/${eid}/drinks`, d),
    updateDrinkRound: (eid: number, rid: number, d: { variety?: string; participant_ids?: number[] }) =>
        request<void>('PATCH', `/evening/${eid}/drinks/${rid}`, d),
    deleteDrinkRound: (eid: number, rid: number) => request<void>('DELETE', `/evening/${eid}/drinks/${rid}`),

    // Member balances & payments
    getMemberBalances: () => request<{
        regular_member_id: number; name: string; nickname: string | null;
        penalty_total: number; payments_total: number; balance: number
    }[]>('GET', '/club/member-balances'),
    getGuestBalances: () => request<{
        regular_member_id: number; name: string; nickname: string | null;
        penalty_total: number; payments_total: number; balance: number
    }[]>('GET', '/club/guest-balances'),
    getMemberPayments: (mid: number) => request<{
        id: number; amount: number; note: string | null; created_at: string | null; updated_at: string | null; date: string | null
    }[]>('GET', `/club/member-payments/${mid}`),
    getMemberPenalties: (mid: number) => request<{
        id: number; amount: number; icon: string; penalty_type_name: string;
        evening_id: number; evening_date: string | null; is_absence: boolean;
        created_at: string | null
    }[]>('GET', `/club/member-penalties/${mid}`),
    getTreasuryDebtTimeline: () => request<{
        ts: string; total_debt: number; total_credit?: number; member_id?: number; member_name?: string
    }[]>('GET', '/club/treasury-debt-timeline'),
    getAllPayments: () => request<{
        id: number; regular_member_id: number; member_name: string;
        amount: number; note: string | null; created_at: string | null; updated_at: string | null; date: string | null;
        is_writeoff?: boolean
    }[]>('GET', '/club/member-payments'),
    createMemberPayment: (d: { regular_member_id: number; amount: number; note?: string; date?: string; as_club_expense?: boolean; trip_id?: number; category?: ExpenseCategory; is_writeoff?: boolean }) =>
        request<{
            id: number;
            amount: number;
            note: string | null;
            created_at: string | null;
            date: string | null;
            expense_id?: number | null
        }>('POST', '/club/member-payments', {...d, idempotency_key: newIdempotencyKey()}),
    updateMemberPayment: (pid: number, d: { amount?: number; note?: string; date?: string; as_club_expense?: boolean; trip_id?: number | null; category?: ExpenseCategory | null }) =>
        request<{
            id: number;
            amount: number;
            note: string | null;
            created_at: string | null;
            updated_at: string | null;
            date: string | null;
            expense_id?: number | null
        }>('PATCH', `/club/member-payments/${pid}`, d),
    deleteMemberPayment: (pid: number, reason?: string) =>
        request<void>('DELETE', `/club/member-payments/${pid}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`),
    transferGuestCosts: (d: { guest_id: number; target_member_id: number; amount: number; note?: string }) =>
        request<{ guest_payment_id: number; target_payment_id: number }>('POST', '/club/guest-cost-transfer', d),
    treasuryPayout: (d: { payouts: { regular_member_id: number; amount: number }[]; note?: string }) =>
        request<{ created: number }>('POST', '/club/treasury-payout', d),

    // Club expenses
    getExpenses: () => request<{
        id: number; amount: number; description: string; created_at: string | null; updated_at: string | null; date: string | null
        trip_id?: number | null; category?: ExpenseCategory | null; receipt?: ExpenseReceipt | null
    }[]>('GET', '/club/expenses'),
    createExpense: (d: { amount: number; description: string; date?: string; trip_id?: number; category?: ExpenseCategory }) =>
        request<{ id: number; amount: number; description: string; created_at: string | null; updated_at: string | null; date: string | null; trip_id?: number | null }>(
            'POST', '/club/expenses', {...d, idempotency_key: newIdempotencyKey()}),
    updateExpense: (eid: number, d: { amount?: number; description?: string; date?: string; trip_id?: number | null; category?: ExpenseCategory | null }) =>
        request<{ id: number; amount: number; description: string; created_at: string | null; updated_at: string | null; date: string | null; trip_id?: number | null }>(
            'PATCH', `/club/expenses/${eid}`, d),
    deleteExpense: (eid: number, reason?: string) =>
        request<void>('DELETE', `/club/expenses/${eid}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`),

    // Receipts: the photo or PDF behind an expense
    /** What the AI reads from a receipt. Stores nothing. */
    analyzeReceipt: (file: File) => uploadFile<ReceiptSuggestion>('/club/receipts/analyze', file),
    /** Attach a receipt, or replace the current one. */
    uploadReceipt: (eid: number, file: File) => uploadFile<ExpenseReceipt>(`/club/expenses/${eid}/receipt`, file),
    removeReceipt: (eid: number) => request<void>('DELETE', `/club/expenses/${eid}/receipt`, undefined, {noQueue: true}),
    listReceipts: (eid: number) => request<ExpenseReceiptVersion[]>('GET', `/club/expenses/${eid}/receipts`),
    getReceiptFile: async (rid: number): Promise<Blob> => {
        const res = await authedFetch(`${API_BASE}/club/receipts/${rid}/file`)
        if (res.status === 401) { authState._fireUnauthorized(); throw new UnauthorizedError() }
        if (!res.ok) {
            const err = await res.json().catch(() => ({}))
            throw new Error((err as {detail?: string}).detail ?? `HTTP ${res.status}`)
        }
        return res.blob()
    },

    // My balance
    getMyBalance: () => request<{
        regular_member_id: number | null;
        penalty_total: number | null;
        payments_total: number | null;
        balance: number | null
    }>('GET', '/club/my-balance'),

    // Payment requests
    getPaymentRequests: () => request<PaymentRequest[]>('GET', '/club/payment-requests'),
    getMyPaymentRequests: () => request<PaymentRequest[]>('GET', '/club/payment-requests/my'),
    createPaymentRequest: (d: { amount: number; note?: string }) =>
        request<PaymentRequest>('POST', '/club/payment-requests', d),
    confirmPaymentRequest: (rid: number) =>
        request<PaymentRequest>('PATCH', `/club/payment-requests/${rid}/confirm`),
    rejectPaymentRequest: (rid: number) =>
        request<PaymentRequest>('PATCH', `/club/payment-requests/${rid}/reject`),

    // Schedule (planned evenings & RSVP)
    listScheduledEvenings: () => request<ScheduledEvening[]>('GET', '/schedule/'),
    createScheduledEvening: (d: { date: string; venue?: string; note?: string; guest_requests_enabled?: boolean }) =>
        request<ScheduledEvening>('POST', '/schedule/', d),
    createEveningSeries: (d: { start: string; repeat: SeriesRepeat; until?: string; venue?: string; note?: string; guest_requests_enabled?: boolean }) =>
        request<{ id: number; created_count: number; adoptable: AdoptableEvening[] }>('POST', '/schedule/series', d),
    listEveningSeries: () => request<EveningSeries[]>('GET', '/schedule/series'),
    adoptIntoSeries: (seriesId: number, eveningIds: number[]) =>
        request<{ adopted_count: number }>('POST', `/schedule/series/${seriesId}/adopt`, {evening_ids: eveningIds}),
    updateEveningSeries: (seriesId: number, d: { time: string; until: string | null; venue: string | null; note: string | null; guest_requests_enabled: boolean }) =>
        request<{ created_count: number; cancelled_count: number }>('PUT', `/schedule/series/${seriesId}`, d),
    endEveningSeries: (seriesId: number) => request<{ cancelled_count: number }>('DELETE', `/schedule/series/${seriesId}`),
    updateScheduledEvening: (sid: number, d: { date?: string; venue?: string; note?: string; guest_requests_enabled?: boolean }) =>
        request<ScheduledEvening>('PATCH', `/schedule/${sid}`, d),
    deleteScheduledEvening: (sid: number) => request<void>('DELETE', `/schedule/${sid}`),
    setRsvp: (sid: number, status: RsvpStatus) =>
        request<{ status: RsvpStatus }>('POST', `/schedule/${sid}/rsvp`, {status}),
    setRsvpForMember: (sid: number, mid: number, status: RsvpStatus) =>
        request<{ status: RsvpStatus }>('POST', `/schedule/${sid}/rsvp/member/${mid}`, {status}),
    removeRsvp: (sid: number) => request<void>('DELETE', `/schedule/${sid}/rsvp`),
    listRsvps: (sid: number) => request<RsvpEntry[]>('GET', `/schedule/${sid}/rsvps`),
    sendReminder: (sid: number) => request<{ reminded_count: number }>('POST', `/schedule/${sid}/remind`),
    addScheduledGuest: (sid: number, d: { name: string; regular_member_id?: number | null }) =>
        request<ScheduledEveningGuest>('POST', `/schedule/${sid}/guests`, d),
    removeScheduledGuest: (sid: number, gid: number) =>
        request<void>('DELETE', `/schedule/${sid}/guests/${gid}`),

    // Guest requests (from the club website) — any member decides
    listGuestRequests: () => request<GuestRequest[]>('GET', '/guest-requests/'),
    approveGuestRequest: (rid: number) =>
        request<GuestRequestDecision>('POST', `/guest-requests/${rid}/approve`),
    rejectGuestRequest: (rid: number) =>
        request<GuestRequestDecision>('POST', `/guest-requests/${rid}/reject`),
    startEveningFromSchedule: (sid: number, d: { member_ids: number[] }) =>
        request<{ id: number; date: string; venue: string | null }>('POST', `/schedule/${sid}/start`, d),

    // Königs-Tippspiel (king predictions)
    getEveningKingPrediction: (eid: number) =>
        request<import('../types').KingPredictionContext>('GET', `/evening/${eid}/king-prediction`),
    setEveningKingPrediction: (eid: number, predictedMemberId: number) =>
        request<import('../types').KingPredictionContext>('PUT', `/evening/${eid}/king-prediction`, {
            predicted_member_id: predictedMemberId,
        }),
    deleteEveningKingPrediction: (eid: number) =>
        request<import('../types').KingPredictionContext>('DELETE', `/evening/${eid}/king-prediction`),
    getScheduleKingPrediction: (sid: number) =>
        request<import('../types').KingPredictionContext>('GET', `/schedule/${sid}/king-prediction`),
    setScheduleKingPrediction: (sid: number, predictedMemberId: number) =>
        request<import('../types').KingPredictionContext>('PUT', `/schedule/${sid}/king-prediction`, {
            predicted_member_id: predictedMemberId,
        }),
    deleteScheduleKingPrediction: (sid: number) =>
        request<import('../types').KingPredictionContext>('DELETE', `/schedule/${sid}/king-prediction`),

    // Pins
    listPins: () => request<ClubPin[]>('GET', '/club/pins'),
    createPin: (d: { name: string; icon?: string; is_president_pin?: boolean }) =>
        request<ClubPin>('POST', '/club/pins', d),
    updatePin: (id: number, d: {
        name?: string;
        icon?: string;
        holder_regular_member_id?: number | null;
        assigned_at?: string | null;
        is_president_pin?: boolean
    }) =>
        request<ClubPin>('PUT', `/club/pins/${id}`, d),
    getPresidentHistory: () => request<PresidentHistoryEntry[]>('GET', '/stats/presidents'),
    deletePin: (id: number) => request<void>('DELETE', `/club/pins/${id}`),

    // Highlights
    addHighlight: (eid: number, d: { text?: string; media_url?: string }) =>
        request<EveningHighlight>('POST', `/evening/${eid}/highlights`, d),
    deleteHighlight: (eid: number, hid: number) =>
        request<void>('DELETE', `/evening/${eid}/highlights/${hid}`),

    // Comments
    listComments: (parentType: 'highlight' | 'announcement' | 'trip' | 'sticker' | 'roadmap', parentId: number) =>
        request<Comment[]>('GET', `/comments/${parentType}/${parentId}`),
    addComment: (parentType: 'highlight' | 'announcement' | 'trip' | 'sticker' | 'roadmap', parentId: number, text: string, mediaUrl?: string, parentCommentId?: number) =>
        request<Comment>('POST', `/comments/${parentType}/${parentId}`, {text: text || null, media_url: mediaUrl || null, parent_comment_id: parentCommentId ?? null}),
    editComment: (commentId: number, text: string | null, mediaUrl?: string | null) =>
        request<Comment>('PATCH', `/comments/${commentId}`, {text: text || null, media_url: mediaUrl || null}),
    deleteComment: (commentId: number) =>
        request<void>('DELETE', `/comments/${commentId}`),
    toggleReaction: (commentId: number, emoji: string) =>
        request<{action: 'added' | 'removed'}>('POST', `/comments/${commentId}/reactions`, {emoji}),
    toggleItemReaction: (parentType: 'highlight' | 'announcement' | 'trip' | 'sticker' | 'roadmap', parentId: number, emoji: string) =>
        request<{action: 'added' | 'removed'; reactions: ItemReaction[]}>('POST', `/comments/item-reaction/${parentType}/${parentId}`, {emoji}),
    getItemReactions: (parentType: 'highlight' | 'announcement' | 'trip' | 'sticker' | 'roadmap', parentId: number) =>
        request<ItemReaction[]>('GET', `/comments/item-reactions/${parentType}/${parentId}`),

    // Stats
    getYearStats: (year: number) => request<{
        year: number;
        evening_count: number;
        evenings: { id: number; date: string; venue: string | null; penalty_total: number }[];
        total_penalties: number;
        total_beers: number;
        total_shots: number;
        players: {
            name: string; nickname: string | null; regular_member_id: number | null;
            evenings: number; penalty_total: number; penalty_count: number;
            game_wins: number; beer_rounds: number; shot_rounds: number;
            total_pins: number; throw_count: number; avg_pins: number | null
        }[]
    }>('GET', `/stats/year/${year}`),
    getMyStats: (year: number) => request<{
        year: number; regular_member_id: number | null;
        penalty_total: number; evenings_attended: number;
        total_evenings: number; game_wins: number; beer_rounds: number;
        total_pins: number; throw_count: number; avg_pins: number | null
    }>('GET', `/stats/me/${year}`),
    getMyThrowStats: (year?: number) => request<import('../types').ThrowStats>('GET', `/stats/me/throws${year ? `?year=${year}` : ''}`),
    getMemberThrowStats: (memberId: number, year?: number) => request<import('../types').ThrowStats>('GET', `/stats/members/${memberId}/throws${year ? `?year=${year}` : ''}`),
    getClubRecords: () =>
        request<import('../types').ClubRecordsResponse>('GET', '/stats/records'),
    getCorrelationStats: (year: number) =>
        request<import('../types').CorrelationStats>('GET', `/stats/correlation/${year}`),
    getEveningCorrelation: (eveningId: number, binMinutes: number = 15) =>
        request<import('../types').EveningCorrelation>('GET', `/stats/correlation/evening/${eveningId}?bin_minutes=${binMinutes}`),
    getMyAchievements: () => request<import('../types').AchievementsResponse>('GET', '/stats/me/achievements'),
    getMemberAchievements: (memberId: number) =>
        request<import('../types').AchievementsResponse>('GET', `/stats/members/${memberId}/achievements`),
    /** Years the member has a review for, newest first. */
    getMyWrappedYears: () => request<number[]>('GET', '/stats/me/wrapped'),
    getMyWrapped: (year: number) => request<import('../types').WrappedStats>('GET', `/stats/me/wrapped/${year}`),
    getClubWrapped: (year: number) => request<import('../types').ClubWrappedStats>('GET', `/stats/club/wrapped/${year}`),
    getCorrections: (year: number) => request<import('../types').CorrectionReview>('GET', `/corrections/${year}`),
    sortCorrection: (id: number, d: { kind: import('../types').CorrectionKind | null; evening_id?: number }) =>
        request<{ ok: boolean }>('PATCH', `/corrections/entries/${id}`, d),
    applyAbsenceFees: (eveningId: number) => request<{ ok: boolean }>('POST', `/corrections/fees/${eveningId}`),
    setAppStart: (month: string) => request<{ app_start: string }>('PUT', '/corrections/app-start', {month}),
    getWrappedPrep: (year: number) => request<import('../types').WrappedPrep>('GET', `/wrapped-prep/${year}`),
    createWrappedDraft: (year: number, d: { title: string; text?: string; slides?: import('../types').WrappedSlide[] }) =>
        request<import('../types').WrappedDraft>('POST', `/wrapped-prep/${year}/drafts`, d),
    updateWrappedDraft: (id: number, d: { title?: string; text?: string; taken?: { text: string; taken: boolean }; slides?: import('../types').WrappedSlide[] }) =>
        request<import('../types').WrappedDraft>('PATCH', `/wrapped-prep/drafts/${id}`, d),
    deleteWrappedDraft: (id: number) => request<void>('DELETE', `/wrapped-prep/drafts/${id}`),
    askWrappedDraft: (id: number, message: string) =>
        request<{ messages: import('../types').WrappedMessage[] }>('POST', `/wrapped-prep/drafts/${id}/ask`, {message}),
    mergeIntoWrappedDraft: (id: number, text: string) =>
        request<{ text: string }>('POST', `/wrapped-prep/drafts/${id}/merge`, {text}),
    postWrappedDraft: (id: number, d: { title: string; publish_at?: string }) =>
        request<import('../types').WrappedDraft>('PUT', `/wrapped-prep/drafts/${id}/post`, d),
    withdrawWrappedPost: (id: number) =>
        request<import('../types').WrappedDraft>('DELETE', `/wrapped-prep/drafts/${id}/post`),
    suggestWrappedSlides: (id: number, sections: { heading: string; position: number }[]) =>
        request<{ slides: import('../types').WrappedSlide[] }>('POST', `/wrapped-prep/drafts/${id}/slides/suggest`, {sections}),
    showOnTv: (id: number, view: import('../types').TvView) => request<void>('PUT', `/wrapped-prep/drafts/${id}/tv`, view),
    leaveTv: (id: number) => request<void>('DELETE', `/wrapped-prep/drafts/${id}/tv`),
    suggestForWrappedDraft: (id: number, shown: string[]) =>
        request<{ suggestions: string[] }>('POST', `/wrapped-prep/drafts/${id}/suggestions`, {shown}),
    getMemberWrapped: (memberId: number, year: number) =>
        request<import('../types').WrappedStats>('GET', `/stats/members/${memberId}/wrapped/${year}`),
    getKingPredictionLeaderboard: (year: number) =>
        request<import('../types').KingPredictionLeaderboardResponse>('GET', `/stats/king-predictions/${year}`),

    // Sync
    sync: (payload: { client_id: string; last_sync?: number; changes: any[] }) =>
        request<{ applied: number; errors: any[]; server_timestamp: number }>('POST', '/sync/', payload),

    // Browser error logging (Grafana Faro) — public, tells the app whether to load the SDK
    getTelemetryConfig: () => request<{ enabled: boolean }>('GET', '/telemetry/config'),

    // Push notifications
    getVapidPublicKey: () => request<{ public_key: string }>('GET', '/push/vapid-key'),
    getPushStatus: () => request<{ subscribed: boolean; configured: boolean; email_configured: boolean; telegram_configured: boolean; telegram_linked: boolean }>('GET', '/push/status'),
    subscribeToPush: (d: { endpoint: string; p256dh: string; auth: string }) =>
        request<{ ok: boolean }>('POST', '/push/subscribe', d),
    unsubscribeFromPush: (endpoint?: string) =>
        request<void>('DELETE', `/push/unsubscribe${endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ''}`),
    testPush: () => request<{ sent: number }>('POST', '/push/test'),
    sendDigestNow: () => request<{ ok: boolean }>('POST', '/push/digest/send'),
    getPushPreferences: () => request<PushPreferences>('GET', '/push/preferences'),
    updatePushPreferences: (d: Partial<PushPreferences>) =>
        request<PushPreferences>('PATCH', '/push/preferences', d),
    getRecentNotifications: () =>
        request<{id: number; title: string; body: string; url: string; category?: string | null; created_at: string}[]>('GET', '/push/recent'),
    markNotificationsRead: (arg?: number[] | {ids?: number[]; category?: string}, options?: {noQueue?: boolean}) => {
        const body = Array.isArray(arg) ? {ids: arg} : (arg ?? {})
        return request<void>('POST', '/push/notifications/read', body, options)
    },
    remindDebtors: () => request<{ reminded_count: number }>('POST', '/club/remind-debtors'),
    getIcalToken: () => request<{ ical_token: string }>('GET', '/schedule/ical-token'),
    regenerateMyIcalToken: () => request<{ ical_token: string }>('POST', '/schedule/ical-token/regenerate'),
    regenerateIcalToken: () => request<{ ical_token: string }>('POST', '/club/settings/regenerate-ical-token'),
    regenerateScoreboardToken: () =>
        request<{ scoreboard_token: string }>('POST', '/club/settings/regenerate-scoreboard-token'),
    exportClubConfig: () => request<ClubConfigBundle>('GET', '/club/config/export'),
    importClubConfig: (bundle: ClubConfigBundle) =>
        request<{ ok: boolean; penalty_types: number; game_templates: number; teams: number; pins: number }>(
            'POST', '/club/config/import', bundle),
    getReminderSettings: () => request<ReminderSettings>('GET', '/club/reminder-settings'),
    updateReminderSettings: (d: Partial<ReminderSettings>) => request<{ ok: boolean }>('PATCH', '/club/reminder-settings', d),
    getEmailSettings: () => request<EmailSettings>('GET', '/club/email-settings'),
    updateEmailSettings: (d: Partial<EmailSettings> & { password?: string }) => request<EmailSettings>('PATCH', '/club/email-settings', d),
    testEmailSettings: (to?: string) => request<{ ok: boolean; sent_to: string }>('POST', '/club/email-settings/test', to ? { to } : {}),
    getTelegramSettings: () => request<TelegramSettings>('GET', '/club/telegram-settings'),
    updateTelegramSettings: (d: Partial<TelegramSettings> & { bot_token?: string }) => request<TelegramSettings>('PATCH', '/club/telegram-settings', d),
    testTelegramSettings: () => request<{ ok: boolean }>('POST', '/club/telegram-settings/test', {}),
    startTelegramLink: () => request<{ deep_link: string; expires_in: number }>('POST', '/push/telegram/link-start', {}),
    unlinkTelegram: () => request<void>('DELETE', '/push/telegram/link'),
    broadcastPush: (d: { title: string; body: string; url?: string }) => request<{ ok: boolean }>('POST', '/club/broadcast-push', d),
    triggerReminders: () => request<{ ok: boolean }>('POST', '/push/trigger-reminders'),

    // Sticker wall
    listStickers: () => request<Sticker[]>('GET', '/stickers/'),
    suggestPlaces: (q: string, lang: string) =>
        request<PlaceHit[]>('GET', `/stickers/places?${new URLSearchParams({q, lang: lang === 'en' ? 'en' : 'de'})}`),
    createSticker: (d: StickerInput) => request<Sticker>('POST', '/stickers/', d),
    updateSticker: (id: number, d: Partial<StickerInput>) => request<Sticker>('PATCH', `/stickers/${id}`, d),
    deleteSticker: (id: number) => request<void>('DELETE', `/stickers/${id}`),

    // Committee (Vergnügungsausschuss)
    listAnnouncements: () => request<ClubAnnouncement[]>('GET', '/committee/announcements'),
    createAnnouncement: (d: { title: string; text?: string; media_url?: string; publish_at?: string }) => request<ClubAnnouncement>('POST', '/committee/announcements', d),
    listScheduledAnnouncements: () => request<ClubAnnouncement[]>('GET', '/committee/announcements/scheduled'),
    /** Only while it waits. `publish_at` null publishes it now. */
    updateScheduledAnnouncement: (id: number, d: { title?: string; text?: string; media_url?: string | null; publish_at?: string | null }) =>
        request<ClubAnnouncement>('PATCH', `/committee/announcements/${id}`, d),
    deleteAnnouncement: (id: number) => request<void>('DELETE', `/committee/announcements/${id}`),
    // Optional Claude-powered features (hidden when the server has no ANTHROPIC_API_KEY)
    getAiStatus: () => request<AiStatus>('GET', '/ai/status'),
    getAiSettings: () => request<AiSettings>('GET', '/ai/settings'),
    updateAiSettings: (d: Partial<Pick<AiSettings, AiFeature | 'model' | 'search_model' | 'calls_per_hour' | 'recap_evening_prompt'>>) =>
        request<AiSettings>('PATCH', '/ai/settings', d),
    aiRecapEvening: (eveningId: number, hint?: string) => request<AiRecap>('POST', `/ai/recap/evening/${eveningId}`, hint ? {hint} : undefined),
    aiSuggestPenaltyTypes: () => request<{ suggestions: AiPenaltySuggestion[] }>('POST', '/ai/suggest/penalty-types'),
    aiSuggestNickname: (memberId: number, hint?: string) => request<{ suggestions: AiNicknameSuggestion[] }>('POST', `/ai/suggest/nickname/${memberId}`, hint ? {hint} : undefined),
    aiAsk: (question: string) => request<AiAnswer>('POST', '/ai/ask', {question}),
    aiBookingReview: (d: { start?: string; end?: string; explain?: boolean }) => request<BookingReview>('POST', '/ai/booking-review', d),
    listTrips: () => request<ClubTrip[]>('GET', '/committee/trips'),
    getTripExpenses: (tid: number) => request<TripExpenses>('GET', `/committee/trips/${tid}/expenses`),
    addTripExpense: (tid: number, d: { paid_by_member_id: number; amount: number; description: string; date?: string; category?: ExpenseCategory }) =>
        request<TripExpenses>('POST', `/committee/trips/${tid}/expenses`, d),
    updateTripExpense: (tid: number, eid: number, d: { paid_by_member_id?: number; amount?: number; description?: string; date?: string; category?: ExpenseCategory | null }) =>
        request<TripExpenses>('PATCH', `/committee/trips/${tid}/expenses/${eid}`, d),
    deleteTripExpense: (tid: number, eid: number) =>
        request<TripExpenses>('DELETE', `/committee/trips/${tid}/expenses/${eid}`),
    createTrip: (d: { date: string; end_date?: string; destination: string; note?: string }) => request<ClubTrip>('POST', '/committee/trips', d),
    updateTrip: (id: number, d: { date?: string; end_date?: string; destination?: string; note?: string }) => request<ClubTrip>('PATCH', `/committee/trips/${id}`, d),
    deleteTrip: (id: number) => request<void>('DELETE', `/committee/trips/${id}`),
    startTripEvening: (tid: number, d: { member_ids: number[] }) =>
        request<{ id: number; date: string; venue: string | null }>('POST', `/committee/trips/${tid}/start`, d),
    /** Attach an existing evening to the trip; null takes the link away. */
    linkTripEvening: (tid: number, eveningId: number | null) =>
        request<{ evening_id: number | null; absence_penalties_removed: number }>(
            'PUT', `/committee/trips/${tid}/evening`, {evening_id: eveningId}),
    listTripRsvps: (tid: number) => request<RsvpEntry[]>('GET', `/committee/trips/${tid}/rsvps`),
    /** Both resolve to null when the answer was only queued (offline). */
    setTripRsvp: (tid: number, status: RsvpStatus) =>
        request<{ status: RsvpStatus } | null>('POST', `/committee/trips/${tid}/rsvp`, {status}),
    setTripRsvpForMember: (tid: number, mid: number, status: RsvpStatus) =>
        request<{ status: RsvpStatus } | null>('POST', `/committee/trips/${tid}/rsvp/member/${mid}`, {status}),
    setCommitteeMember: (memberId: number, isCommittee: boolean) =>
        request<{ id: number; is_committee: boolean }>('PATCH', `/club/members/${memberId}/committee`, {is_committee: isCommittee}),
    listPolls: () => request<ClubPoll[]>('GET', '/committee/polls'),
    createPoll: (d: { title: string; text?: string; mode: 'single' | 'multi'; options?: string[]; date_options?: { date: string; end_date?: string }[] }) => request<ClubPoll>('POST', '/committee/polls', d),
    closePoll: (id: number, is_closed: boolean) => request<ClubPoll>('PATCH', `/committee/polls/${id}`, { is_closed }),
    adoptPollOption: (pollId: number, optionId: number, d: { target: 'evening' | 'trip'; time?: string; venue?: string; destination?: string }) =>
        request<ClubPoll>('POST', `/committee/polls/${pollId}/options/${optionId}/adopt`, d),
    deletePoll: (id: number) => request<void>('DELETE', `/committee/polls/${id}`),
    castVote: (pollId: number, optionIds: number[]) => request<void>('POST', `/committee/polls/${pollId}/vote`, { option_ids: optionIds }),
    retractVote: (pollId: number) => request<void>('DELETE', `/committee/polls/${pollId}/vote`),

    // Admin Audit Log (R6)
    listAuditLog: (filters: AuditLogFilters = {}) => {
        const qs = buildAuditLogParams(filters, true)
        return request<AuditLogListResponse>('GET', `/audit-log${qs ? `?${qs}` : ''}`)
    },
    exportAuditLog: async (filters: AuditLogFilters = {}): Promise<void> => {
        const qs = buildAuditLogParams(filters, false)
        const res = await authedFetch(`${API_BASE}/audit-log/export${qs ? `?${qs}` : ''}`, {headers: {}})
        if (res.status === 401) { authState._fireUnauthorized(); throw new UnauthorizedError() }
        if (!res.ok) {
            const err = await res.json().catch(() => ({}))
            throw new Error((err as {detail?: string}).detail ?? `HTTP ${res.status}`)
        }
        const blob = await res.blob()
        deliverFile(blob, 'audit-log.csv')
    },

    // Kassenprüfung (treasury audit)
    listTreasuryAudits: () => request<TreasuryAuditList>('GET', '/treasury-audits/'),
    previewTreasuryAudit: (periodStart: string, periodEnd: string) =>
        request<TreasuryAuditSnapshot>('GET', `/treasury-audits/preview?period_start=${periodStart}&period_end=${periodEnd}`),
    getTreasuryAudit: (id: number) => request<TreasuryAudit>('GET', `/treasury-audits/${id}`),
    createTreasuryAudit: (d: { period_start: string; period_end: string; title?: string }) =>
        request<TreasuryAudit>('POST', '/treasury-audits/', d),
    signTreasuryAudit: (id: number, d: { approved: boolean; note?: string }) =>
        request<TreasuryAudit>('POST', `/treasury-audits/${id}/sign`, d),
    withdrawTreasuryAuditSignature: (id: number) => request<void>('DELETE', `/treasury-audits/${id}/sign`),
    deleteTreasuryAudit: (id: number) => request<void>('DELETE', `/treasury-audits/${id}`),
    listAuditors: () => request<{ id: number; name: string; nickname: string | null }[]>('GET', '/treasury-audits/auditors'),
    setAuditor: (memberId: number, isAuditor: boolean) =>
        request<{ id: number; is_auditor: boolean }>('PATCH', `/treasury-audits/auditors/${memberId}`, {is_auditor: isAuditor}),

    // Zeugwart inventory
    listInventory: () => request<InventoryList>('GET', '/inventory/'),
    createInventoryItem: (d: { name: string; icon?: string; stock?: number; target?: number; note?: string }) =>
        request<InventoryItem>('POST', '/inventory/', d),
    updateInventoryItem: (id: number, d: { name?: string; icon?: string | null; target?: number; note?: string | null }) =>
        request<InventoryItem>('PATCH', `/inventory/${id}`, d),
    deleteInventoryItem: (id: number) => request<void>('DELETE', `/inventory/${id}`),
    addInventoryMovement: (id: number, d: { delta?: number; count?: number; note?: string }) =>
        request<InventoryItem>('POST', `/inventory/${id}/movements`, d),
    listInventoryMovements: (id: number) => request<InventoryMovement[]>('GET', `/inventory/${id}/movements`),
    listZeugwarte: () => request<{ id: number; name: string; nickname: string | null }[]>('GET', '/inventory/keepers'),
    setZeugwart: (memberId: number, isZeugwart: boolean) =>
        request<{ id: number; is_zeugwart: boolean }>('PATCH', `/inventory/keepers/${memberId}`, {is_zeugwart: isZeugwart}),

    // Season closing workflow (admin only)
    listSeasonAvailableYears: () => request<number[]>('GET', '/season/available-years'),
    listSeasonSnapshots: () => request<SeasonSnapshot[]>('GET', '/season/snapshots'),
    getSeasonSnapshot: (year: number) => request<SeasonSnapshot>('GET', `/season/snapshots/${year}`),
    getSeasonBalancePreview: (year: number) => request<{
        regular_member_id: number; name: string; nickname: string | null;
        penalty_total: number; payments_total: number; balance: number
    }[]>('GET', `/season/balance-preview/${year}`),
    closeSeason: (year: number, notes?: string, settle_member_ids?: number[]) =>
        request<SeasonSnapshot>('POST', '/season/close', {year, notes, settle_member_ids}),
    deleteSeasonSnapshot: (year: number) => request<void>('DELETE', `/season/snapshots/${year}`),

    // Bowling mini-game (Easter egg) — club-wide leaderboard
    getBowlingLeaderboard: () => request<BowlingLeaderboardEntry[]>('GET', '/bowling/leaderboard'),
    submitBowlingScore: (score: number) =>
        request<BowlingSubmitResult>('POST', '/bowling/scores', {score}),

    /**
     * Public TV scoreboard (#74) — the one endpoint that is deliberately *not* authenticated.
     *
     * It uses a bare fetch rather than `request`: the TV has no session, so the 401-refresh path
     * would be meaningless, and a 404 (rotated or mistyped token) must surface as an error the
     * scoreboard can explain rather than as a logout.
     */
    getScoreboard: async (token: string): Promise<ScoreboardData> => {
        let res: Response
        try {
            res = await fetch(`${API_BASE}/scoreboard/${encodeURIComponent(token)}`)
        } catch {
            throw new NetworkError()
        }
        if (res.status === 404) throw new Error('invalid-token')
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<ScoreboardData>
    },

    // Reports — Excel (server-built) and PDF (built here from /reports/data with pdfcn), admin only
    getReportData: (year?: number) =>
        request<ReportData>('GET', `/reports/data${year ? `?year=${year}` : ''}`),
    downloadReport: async (year?: number, format: 'xlsx' | 'pdf' = 'xlsx'): Promise<void> => {
        let blob: Blob
        if (format === 'pdf') {
            const data = await api.getReportData(year)
            // Imported on demand: the Forme WASM engine must not weigh on the main bundle.
            const [{renderReportPdf}, {loadReportBranding}] = await Promise.all([
                import('@/lib/reportPdf'), import('@/lib/reportBranding'),
            ])
            const branding = await loadReportBranding(await api.getClub().catch(() => undefined))
            const bytes = await renderReportPdf(data, branding)
            blob = new Blob([bytes as BlobPart], {type: 'application/pdf'})
        } else {
            const params = new URLSearchParams()
            if (year) params.set('year', String(year))
            const qs = params.toString() ? `?${params}` : ''
            const res = await authedFetch(`${API_BASE}/reports/export${qs}`, {headers: {}})
            if (res.status === 401) { authState._fireUnauthorized(); throw new UnauthorizedError() }
            if (!res.ok) {
                const err = await res.json().catch(() => ({}))
                throw new Error((err as { detail?: string }).detail ?? `HTTP ${res.status}`)
            }
            blob = await res.blob()
        }
        deliverFile(blob, `kegelkasse_report${year ? `_${year}` : ''}.${format}`)
    },

    // Club settings PDF — built here from the config-export bundle with the same PDF stack as
    // the report; the JSON download above stays the portable backup/import format.
    downloadClubConfigPdf: async (): Promise<void> => {
        const bundle = await api.exportClubConfig()
        // Imported on demand: the Forme WASM engine must not weigh on the main bundle.
        const [{renderClubConfigPdf}, {loadReportBranding}] = await Promise.all([
            import('@/lib/clubConfigPdf'), import('@/lib/reportBranding'),
        ])
        const branding = await loadReportBranding(await api.getClub().catch(() => undefined))
        const bytes = await renderClubConfigPdf(bundle, branding)
        const blob = new Blob([bytes as BlobPart], {type: 'application/pdf'})
        const slug = (bundle.club_name ?? 'club').toLowerCase()
            .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'club'
        deliverFile(blob, `kegelkasse_einstellungen_${slug}.pdf`)
    },

    // Backups — pgbackrest (superadmin only)
    listBackups: () => request<{
        info: PgBackrestStanza[];
        config: {
            schedule: string; retain_full: number; retain_days: number; mgmt_url: string;
            repo_type?: string; s3_bucket?: string; s3_region?: string; s3_endpoint?: string;
        };
    }>('GET', '/backups'),
    createBackup: () => request<{ ok: boolean; info: PgBackrestStanza[] }>('POST', '/backups'),
    deleteBackup: (label: string) => request<{ ok: boolean }>('DELETE', `/backups/${encodeURIComponent(label)}`),
    downloadDatabase: async (): Promise<void> => {
        const headers: Record<string, string> = {}
        const res = await authedFetch(`${API_BASE}/backups/dump`, {headers})
        if (res.status === 401) { authState._fireUnauthorized(); throw new UnauthorizedError() }
        if (!res.ok) {
            const err = await res.json().catch(() => ({}))
            throw new Error((err as { detail?: string }).detail ?? `HTTP ${res.status}`)
        }
        const blob = await res.blob()
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `kegelkasse-${new Date().toISOString().slice(0, 10)}.dump`
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        URL.revokeObjectURL(url)
    },

    // Roadmap (Community-driven roadmap & voting)
    listRoadmap: (params?: { status?: string; category?: string; tag?: string; number?: number; sort?: RoadmapSort } | string) => {
        if (typeof params === 'string') {
            return request<RoadmapItem[]>('GET', `/roadmap?status=${encodeURIComponent(params)}`)
        }
        const query = new URLSearchParams()
        if (params?.status) query.set('status', params.status)
        if (params?.category) query.set('category', params.category)
        if (params?.tag) query.set('tag', params.tag)
        if (params?.number !== undefined) query.set('number', String(params.number))
        if (params?.sort) query.set('sort', params.sort)
        const qs = query.toString()
        return request<RoadmapItem[]>('GET', qs ? `/roadmap?${qs}` : '/roadmap')
    },
    createRoadmapItem: (data: RoadmapItemCreate) =>
        request<RoadmapItem>('POST', '/roadmap/items', data),
    toggleRoadmapVote: (itemId: number) =>
        request<RoadmapVoteResponse>('POST', `/roadmap/items/${itemId}/vote`),
    updateRoadmapItem: (itemId: number, data: RoadmapItemUpdate) =>
        request<RoadmapItem>('PATCH', `/roadmap/items/${itemId}`, data),
    deleteRoadmapItem: (itemId: number) =>
        request<{ ok: boolean; id: number }>('DELETE', `/roadmap/items/${itemId}`),
}

/** True while a flush is in progress — prevents concurrent duplicate flushes. */
let _flushInProgress = false

/**
 * Flush all queued offline mutations in timestamp order.
 *
 * Temp-ID remapping: when an offline-queued request carries a `tempId` (a
 * negative placeholder generated while offline), the server response contains
 * the real ID.  All subsequent queued items whose path or JSON body contain
 * the temp ID string are rewritten with the real ID before being sent.
 *
 * Returns the number of successfully applied changes and any errors.
 * If another flush is already in progress, returns immediately with zeros.
 */
export const SYNC_STARTED_EVENT = 'kegelkasse:sync-started'

export async function flushOfflineQueue(): Promise<{ applied: number; errors: number }> {
    if (_flushInProgress) return {applied: 0, errors: 0}
    _flushInProgress = true
    clearTimeout(_retryTimer)
    try {
        return await withQueueLock(replayQueue)
    } finally {
        _flushInProgress = false
        // Also after a run that applied nothing: whoever shows "syncing" has to stop
        window.dispatchEvent(new CustomEvent(SYNC_FINISHED_EVENT))
    }
}

export const SYNC_FINISHED_EVENT = 'kegelkasse:sync-finished'

/**
 * A sync that had to stop tries again by itself: the browser stays "online" through a server restart or
 * a weak signal, so nothing else would start one, and a queued change would wait until it is stale.
 */
export const SYNC_RETRY_MS = 30_000
let _retryTimer: ReturnType<typeof setTimeout> | undefined

function scheduleRetry() {
    clearTimeout(_retryTimer)
    _retryTimer = setTimeout(() => {
        if (navigator.onLine) flushOfflineQueue().catch(() => {})
    }, SYNC_RETRY_MS)
}

/**
 * How long a resent request may take before the sync gives up on it. Only requests the server
 * recognises when they arrive a second time get a limit: cutting off any other could apply it twice.
 */
export const REPLAY_TIMEOUT_MS = 30_000

function safeToResend(method: string, path: string): boolean {
    return method !== 'POST' || /^\/evening\/\d+\/(penalties|drinks|games(\/\d+\/(start|finish))?)$/.test(path)
}

/**
 * Real ids of the temporary ones the sync has resolved. Kept beyond one run: a sync that breaks off,
 * or a booking queued while one runs, may still refer to a temporary id afterwards.
 */
const TEMP_IDS_KEY = 'kegelkasse_temp_ids'

function loadTempIds(): Record<string, string> {
    try {
        return JSON.parse(localStorage.getItem(TEMP_IDS_KEY) ?? '{}') as Record<string, string>
    } catch {
        return {}
    }
}

function isForeignQueueItem(item: QueuedRequest, userId: number, clubId?: number | null): boolean {
    if (item.userId == null) return false
    if (item.userId !== userId) return true
    return clubId != null && item.clubId != null && item.clubId !== clubId
}

/** Discards queued entries belonging to another account/club (e.g. after a user switch on a shared tablet). */
export async function pruneForeignQueueItems(userId: number, clubId?: number | null): Promise<void> {
    let removedAny = false
    await withQueueLock(async () => {
        const items = await offlineQueue.getAll()
        for (const item of items) {
            if (!isForeignQueueItem(item, userId, clubId)) continue
            if (item.id !== undefined) {
                await offlineQueue.remove(item.id)
                removedAny = true
            }
            if (item.tempId !== undefined && item.tempId < 0) {
                pendingStore.remove(item.tempId).catch(() => {})
            }
        }
        if ((await offlineQueue.getAll()).length === 0) {
            try { localStorage.removeItem(TEMP_IDS_KEY) } catch { /* ignore */ }
        }
    })
    if (removedAny && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('kegelkasse:queue-changed'))
    }
}

async function replayQueue(): Promise<{ applied: number; errors: number }> {
    let queued = await offlineQueue.getAll()
    if (queued.length === 0) return {applied: 0, errors: 0}
    if (!authState.isLoggedIn()) return {applied: 0, errors: 0}

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(SYNC_STARTED_EVENT, {detail: {total: queued.length}}))
    }

    let applied = 0
    let errors = 0
    /** Set when the rest has to wait for a later sync. */
    let postponed = false
    let retryLater = false
    const handled = new Set<number | undefined>()

    // tempId (string) → realId (string) mapping built up as items are processed
    const tempIdMap = loadTempIds()

    function rewrite(value: string): string {
        let result = value
        for (const [tempId, realId] of Object.entries(tempIdMap)) {
            result = result.split(tempId).join(realId)
        }
        return result
    }

    // A further round for what was queued while the previous one ran
    while (queued.length && !postponed) {
        for (const item of [...queued].sort((a, b) => a.timestamp - b.timestamp)) {
            if (!authState.isLoggedIn()) {
                postponed = true
                retryLater = false
                break
            }
            if (item.userId != null) {
                const currentUser = useAppStore.getState().user
                if (!currentUser) {
                    postponed = true
                    retryLater = false
                    break
                }
                if (isForeignQueueItem(item, currentUser.id, currentUser.club_id)) {
                    if (item.id !== undefined) await offlineQueue.remove(item.id)
                    if (item.tempId !== undefined && item.tempId < 0) {
                        pendingStore.remove(item.tempId).catch(() => {})
                    }
                    continue
                }
            }
            const limit = new AbortController()
            let timer: ReturnType<typeof setTimeout> | undefined
            let resolvedPath = item.path
            try {
                resolvedPath = rewrite(item.path)
                const resolvedBody = item.body != null
                    ? JSON.parse(rewrite(JSON.stringify(item.body)))
                    : item.body

                if (safeToResend(item.method, resolvedPath)) {
                    timer = setTimeout(() => limit.abort(), REPLAY_TIMEOUT_MS)
                }
                const result = await request<unknown>(item.method, resolvedPath, resolvedBody,
                    {replay: true, signal: limit.signal})

                // If this item created a resource with a temp ID, record the mapping
                // and notify the rest of the app so the UI can update live.
                if (
                    item.tempId !== undefined &&
                    result != null &&
                    typeof result === 'object' &&
                    'id' in (result as object)
                ) {
                    const realId = (result as {id: number}).id
                    tempIdMap[String(item.tempId)] = String(realId)
                    try {
                        localStorage.setItem(TEMP_IDS_KEY, JSON.stringify(tempIdMap))
                    } catch { /* storage full or blocked: the id still serves this run */ }
                    window.dispatchEvent(new CustomEvent('kegelkasse:temp-id-resolved', {
                        detail: {tempId: item.tempId, realId},
                    }))
                    // Clean up the pending evening record if applicable
                    if (item.tempId < 0) {
                        pendingStore.remove(item.tempId).catch(() => {})
                    }
                }

                if (item.id !== undefined) await offlineQueue.remove(item.id)
                applied++
            } catch (e) {
                const busy = e instanceof HttpError && (TRY_LATER.includes(e.status)
                    || (MAYBE_APPLIED.includes(e.status) && safeToResend(item.method, resolvedPath)))
                if (e instanceof NetworkError || e instanceof UnauthorizedError || limit.signal.aborted || busy) {
                    // Offline, no answer in time, signed out or the server is busy: keep the rest
                    postponed = true
                    // Signing in again comes first; everything else is worth another try soon
                    retryLater = !(e instanceof UnauthorizedError)
                    // The server may have it: it must not look cancellable as long as nobody knows
                    if (limit.signal.aborted && item.id !== undefined) await offlineQueue.markUnanswered(item.id)
                    break
                }
                // Server rejected (404, conflict, etc.) — discard and continue
                if (item.id !== undefined) await offlineQueue.remove(item.id)
                errors++
            } finally {
                clearTimeout(timer)
            }
        }
        if (!postponed) {
            queued.forEach(item => handled.add(item.id))
            queued = (await offlineQueue.getAll()).filter(item => !handled.has(item.id))
        }
    }

    if (retryLater) scheduleRetry()

    // Nothing left that could refer to a temporary id
    if ((await offlineQueue.getAll()).length === 0) localStorage.removeItem(TEMP_IDS_KEY)

    window.dispatchEvent(new CustomEvent('kegelkasse:queue-changed'))
    if (applied > 0) {
        window.dispatchEvent(new CustomEvent('kegelkasse:sync-flushed', {detail: {applied}}))
    }
    return {applied, errors}
}
