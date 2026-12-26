import type {SeriesRepeat} from '@/lib/series.ts'

// ── Domain types — mirrors backend models ──

export interface NotificationItem {
    id: string
    title: string
    body: string
    url: string
    receivedAt: string  // ISO timestamp
    read: boolean
    serverLogId?: number  // set when loaded from the server notification log (for deduplication)
    category?: string | null
    tag?: string
}


export type UserRole =
    | 'superadmin'
    | 'it_admin'
    | 'admin'
    | 'treasurer'
    | 'auditor'
    | 'committee'
    | 'zeugwart'
    | 'member'

/** Which look a member has chosen for themselves. */

export interface User {
    id: number
    email: string | null
    username: string | null
    name: string
    role: UserRole
    roles?: UserRole[]
    club_id: number | null
    preferred_locale: string
    avatar: string | null
    regular_member_id: number | null
    birth_date?: string | null
    birthday_opt_out?: boolean
    /** When the account was created. */
    created_at?: string | null
}

export type MapStyle =
    | 'voyager'
    | 'light_all'
    | 'dark_all'
    | 'club_dark'
    | 'club_light'
    | 'voyager_nolabels'
    | 'light_nolabels'
    | 'dark_nolabels'

export interface ClubSettings {
    home_venue: string | null
    logo_url: string | null
    primary_color: string
    secondary_color: string
    bg_color: string | null
    map_style?: MapStyle
    guest_penalty_cap: number | null
    paypal_me: string | null
    // Club bank account for GiroCode transfers; the server only stores both or neither.
    bank_iban?: string | null
    bank_account_holder?: string | null
    no_cancel_fee: number | null
    pin_penalty: number | null
    default_evening_time: string | null
    ical_token: string | null
    // Public read-only TV/beamer scoreboard link (#74) — same secret-token pattern as the iCal feed.
    scoreboard_token: string | null
    // Camera-based pin/throw tracking (#33). Defaults to true when the club predates the setting.
    throw_tracking_enabled?: boolean
    // Audio call-outs (0-pin buzzer + per-PenaltyType sounds). Defaults to true when the club
    // predates the setting — plays on the logging device, so this is a club-level master switch.
    audio_callouts_enabled?: boolean
    // Seconds a selected person stays active in quick capture before releasing (2–15 s).
    capture_hold_seconds?: number
    // Unauthenticated read-only schedule at /api/v1/public/clubs/<slug>/schedule (e.g. for the
    // club's website). Opt-in — defaults to false.
    public_schedule_enabled?: boolean
    // Day of the year (MM-DD) from which the news offer the members their year review.
    // Club-branded PWA icon (#102). URLs are null unless an admin switched it on.
    app_icon?: AppIconLinks
}

export type AppIconVariant = 'dark' | 'light' | 'primary' | 'secondary'

/** What every member's app needs to swap the install icon to the club's (#102). */
export interface AppIconLinks {
    enabled: boolean
    variant: AppIconVariant
    manifest_url: string | null
    apple_touch_icon_url: string | null
    icon_url: string | null
}

/** Admin view of the app-icon setting, with a rendered preview per palette variant. */
export interface AppIconSettings {
    enabled: boolean
    variant: AppIconVariant
    has_logo: boolean
    // false for an SVG/unreadable logo — the icon then shows the club's initials instead
    logo_renderable: boolean
    variants: {variant: AppIconVariant; background: string; preview: string}[]
}

export type RsvpStatus = 'attending' | 'absent'

export interface ScheduledEveningGuest {
    id: number
    name: string
    regular_member_id: number | null
}

export interface KingPredictionSummary {
    predicted_member_id: number
    predicted_name: string
    is_correct: boolean | null
}

export interface KingPredictionEntry {
    id: number
    predictor_member_id: number
    predictor_name: string
    predicted_member_id: number
    predicted_name: string
    is_correct: boolean | null
}

export interface KingPredictionContext {
    evening_id: number | null
    scheduled_evening_id: number | null
    locked: boolean
    points_per_hit: number
    total_tips: number
    my_prediction: KingPredictionSummary | null
    actual_king_member_id: number | null
    actual_king_name: string | null
    predictions: KingPredictionEntry[]
}

export interface KingPredictionLeaderboardEntry {
    regular_member_id: number
    name: string
    tips: number
    hits: number
    points: number
    longest_streak: number
}

export interface KingPredictionLeaderboardResponse {
    year: number
    points_per_hit: number
    leaderboard: KingPredictionLeaderboardEntry[]
}

export type CelebrationKind = 'birthday' | 'anniversary'

export interface CelebrationItem {
    kind: CelebrationKind
    member_id: number
    member_name: string
    date: string  // YYYY-MM-DD
    month: number
    day: number
    is_today: boolean
    years: number | null  // only populated for club anniversaries
    is_milestone: boolean
}

export interface ClubCelebrations {
    today: CelebrationItem[]
    upcoming: CelebrationItem[]
}

/** The running series an evening belongs to. */
export interface EveningSeriesInfo {
    id: number
    repeat: SeriesRepeat
    start_date: string  // YYYY-MM-DD, defines the weekday (position) of the rule
    until: string | null
    time: string  // HH:MM
    venue: string | null
    note: string | null
    guest_requests_enabled: boolean
}

/** An upcoming single evening that could join a series. */
export interface AdoptableEvening {
    id: number
    scheduled_at: string  // YYYY-MM-DDTHH:MM
    on_rule: boolean  // follows the rhythm of the series
}

/** A running series in the overview. */
export interface EveningSeries extends EveningSeriesInfo {
    adoptable: AdoptableEvening[]
}

export interface ScheduledEvening {
    id: number
    scheduled_at: string  // YYYY-MM-DDTHH:MM (UTC)
    venue: string | null
    note: string | null
    created_at: string | null
    attending_count: number
    absent_count: number
    my_rsvp: RsvpStatus | null
    guests: ScheduledEveningGuest[]
    evening_id: number | null  // linked Evening id if already started
    // Public "Gastkegeln anfragen" link on the club website for this evening
    guest_requests_enabled: boolean
    series?: EveningSeriesInfo | null
    king_tip_count?: number
    my_king_prediction?: KingPredictionSummary | null
    king_prediction_locked?: boolean
    celebrations?: CelebrationItem[]
}

export type GuestRequestStatus = 'pending' | 'approved' | 'rejected'

// Request from a non-member (via the club website) to join an evening as a guest
export interface GuestRequest {
    id: number
    name: string
    email: string
    message: string | null
    status: GuestRequestStatus
    created_at: string | null
    decided_at: string | null
    scheduled_evening_id: number
    scheduled_at: string | null  // YYYY-MM-DDTHH:MM, club wall-clock time like ScheduledEvening
    venue: string | null
    evening_cancelled: boolean
}

// Decision response: guest_notified is false when the club has no mail server or sending failed
export type GuestRequestDecision = GuestRequest & { guest_notified: boolean }

// A concrete delivery channel. A category can enable several at once
// (e.g. both push and email); an empty list means the category is off.
export type NotificationChannel = 'push' | 'email' | 'telegram'
export type ChannelPref = NotificationChannel[]

export interface PushPreferences {
    penalties: ChannelPref
    evenings: ChannelPref
    schedule: ChannelPref
    payments: ChannelPref
    games: ChannelPref
    members: ChannelPref
    comments: ChannelPref
    reminder_debt: ChannelPref
    reminder_schedule: ChannelPref
    reminder_payments: ChannelPref
    guest_requests: ChannelPref
    documents: ChannelPref
    app_updates: ChannelPref
    stickers: ChannelPref
    roadmap: ChannelPref
    reminder_schedule_days?: number
    digest_frequency?: DigestFrequency
}

export type DigestFrequency = 'off' | 'daily' | 'weekly' | 'monthly'

export interface EmailSettings {
    enabled: boolean
    host: string
    port: number
    username: string
    from_address: string
    from_name: string
    use_tls: boolean
    use_ssl: boolean
    base_url: string
    landing_url: string
    password_set: boolean
}

export interface TelegramSettings {
    enabled: boolean
    bot_username: string
    bot_token_set: boolean
    webhook_registered: boolean
}

export interface ReminderTypeSettings {
    enabled: boolean
    weekday?: number      // debt_weekly: 0=Mon … 6=Sun
    min_debt?: number     // debt_weekly: minimum debt € to trigger
    days_before?: number  // upcoming_evening / rsvp_reminder / auto_report / guest_reminder
    days_pending?: number // payment_request_nudge
}

export interface ReminderSettings {
    debt_weekly: ReminderTypeSettings
    upcoming_evening: ReminderTypeSettings
    rsvp_reminder: ReminderTypeSettings
    debt_day_of: ReminderTypeSettings
    payment_request_nudge: ReminderTypeSettings
    auto_report: ReminderTypeSettings
    guest_reminder: ReminderTypeSettings
    birthday_reminder?: ReminderTypeSettings
}

export interface RsvpEntry {
    regular_member_id: number
    name: string
    nickname: string | null
    status: RsvpStatus | null  // null = no response
}

export type PaymentRequestStatus = 'pending' | 'confirmed' | 'rejected'

export interface PaymentRequest {
    id: number
    regular_member_id: number
    member_name: string
    amount: number
    note: string | null
    status: PaymentRequestStatus
    created_at: string | null
    resolved_at: string | null
}

export interface Club {
    id: number
    name: string
    slug: string
    settings: ClubSettings
}

/** One spell of membership in ISO days. `to` is the first day no longer a member. */
export interface Membership {
    /** Null: since before the club used the app. */
    from: string | null
    /** Null: still a member. */
    to: string | null
}

export interface RegularMember {
    id: number
    name: string
    nickname: string | null
    is_guest: boolean
    is_active: boolean
    is_committee: boolean
    is_auditor?: boolean
    is_zeugwart?: boolean
    is_treasurer?: boolean
    roles?: UserRole[]
    avatar: string | null
    deactivated_at: string | null
    joined_at?: string | null
    /** All spells in order; empty for whoever was only ever a guest. */
    memberships?: Membership[]
    birth_date?: string | null
    birthday_opt_out?: boolean
    evening_count?: number
    /** The person's one address — the login address when they have an account; club admins only */
    email?: string | null
}

export interface ClubAnnouncement {
    id: number
    title: string
    text: string | null
    media_url: string | null
    created_by_name: string | null
    created_at: string | null
    /** Last edit; null until changed. The news feed sorts by `updated_at ?? created_at`. */
    updated_at?: string | null
    /** Set while it waits to go out; until then only the author gets it. */
    publish_at?: string | null
    /** Author, committee member or admin. */
    can_edit?: boolean
    comment_count?: number
    reaction_count?: number
    last_activity_at?: string | null
}

// Vereinsdokumente — one row per uploaded version, grouped by group_id.
export type ClubDocumentType = 'satzung' | 'geschaeftsordnung' | 'protokoll' | 'sonstiges'
export type ClubDocumentResponse = 'acknowledged' | 'agreed'

export interface ClubDocumentAcknowledgement {
    id: number
    responder_name: string
    response: ClubDocumentResponse
    confirmed_at: string | null
    updated_at: string | null
    is_me: boolean
}

export interface ClubDocument {
    id: number
    group_id: string
    title: string
    document_type: ClubDocumentType
    version: string | null
    decision_date: string | null
    effective_date: string | null
    summary: string | null
    change_summary: string | null
    file_name: string
    file_size: number
    uploaded_by?: number | null
    uploaded_by_name: string
    uploaded_at: string | null
    is_current: boolean
    acknowledged_count: number
    my_response: ClubDocumentResponse | null
    my_confirmed_at: string | null
    can_edit?: boolean
    acknowledgements?: ClubDocumentAcknowledgement[]
}

export interface ClubDocumentList {
    documents: ClubDocument[]
    member_count: number
    can_upload: boolean
    can_upload_decisions?: boolean
}

export interface ClubDocumentUpload {
    file: File
    title: string
    document_type: ClubDocumentType
    version?: string
    decision_date?: string
    effective_date?: string
    group_id?: string
    summary?: string
    change_summary?: string
}

/** Editable metadata of one document version (the PDF itself only changes via a new version). */
export interface ClubDocumentMetadata {
    title?: string
    document_type?: ClubDocumentType
    version?: string | null
    decision_date?: string | null
    effective_date?: string | null
    summary?: string | null
    change_summary?: string | null
}

/** KI suggestion for the upload form; every field may be null when the PDF doesn't say. */
export interface ClubDocumentSuggestion {
    title: string | null
    document_type: ClubDocumentType | null
    version: string | null
    decision_date: string | null
    effective_date: string | null
    summary: string | null
    change_summary: string | null
}

// Review / Zustimmungsanfragen — an admin asks members to confirm one document version by a Frist.
export type DocumentReviewStatus = 'open' | 'closed' | 'cancelled'

export interface DocumentReviewRecipient {
    user_id: number | null
    responder_name: string
    response: ClubDocumentResponse | null
    confirmed_at: string | null
    notified_at: string | null
    reminded_at: string | null
    reminder_count: number
}

export interface DocumentReviewRequest {
    id: number
    document_id: number
    document_title: string | null
    document_version: string | null
    document_url: string
    title: string
    message: string | null
    deadline: string
    reminder_days_before: number
    auto_reminders: boolean
    status: DocumentReviewStatus
    created_at: string | null
    closed_at: string | null
    created_by_name: string
    recipient_count: number
    responded_count: number
    pending_count: number
    my_response: ClubDocumentResponse | null
    is_recipient: boolean
    recipients?: DocumentReviewRecipient[]
}

export interface DocumentReviewRequestCreate {
    document_id: number
    deadline: string
    title?: string
    message?: string
    reminder_days_before?: number
    auto_reminders?: boolean
    user_ids?: number[]
}

export interface Sticker {
    id: number
    media_url: string
    /** All photos of the post, the cover (`media_url`) first. */
    media_urls: string[]
    place_name: string
    latitude: number
    longitude: number
    caption: string | null
    stuck_on: string | null
    created_by_name: string | null
    created_at: string | null
    updated_at?: string | null
    can_edit: boolean
    comment_count?: number
    reaction_count?: number
    last_activity_at?: string | null
}

/** A place found by text search, for the sticker form. */
export interface PlaceHit {
    /** "City, Country", like the lookup from a photo's position. */
    label: string
    /** Full address, to tell places with the same name apart. */
    detail: string
    latitude: number
    longitude: number
}

export interface StickerInput {
    media_urls: string[]
    place_name: string
    latitude: number
    longitude: number
    caption?: string
    stuck_on?: string
}

export interface ClubTrip {
    id: number
    date: string  // YYYY-MM-DDTHH:MM (UTC)
    end_date: string | null  // last day of a multi-day trip, same format
    destination: string
    note: string | null
    created_by_name: string | null
    created_at: string | null
    updated_at?: string | null
    expense_count?: number  // club expenses booked against this trip
    expense_total?: number
    // Members who come along, declined, or have not answered — the last never count as coming
    attending_count?: number
    absent_count?: number
    open_count?: number
    my_rsvp?: RsvpStatus | null
    rsvp_open?: boolean  // false once the last day of the trip is over
    evening?: { id: number; is_closed: boolean } | null  // started for this trip
    comment_count?: number
    reaction_count?: number
    last_activity_at?: string | null
}

export interface TripExpenses {
    trip_id: number
    total: number
    /** What each person laid out of their own pocket; club-paid expenses have no payer and are only in `total`. */
    by_payer: { member_id: number; name: string; total: number }[]
    expenses: {
        id: number; description: string; amount: number; date: string | null
        paid_by_member_id: number | null; paid_by_name: string | null
        category?: ExpenseCategory | null; receipt?: ExpenseReceipt | null
    }[]
    /** Only in the answer to adding one: the id of the new expense. */
    created_id?: number
}

/** What a club expense was for. Income (negative expenses) has none. */
export type ExpenseCategory = 'lane' | 'trip' | 'catering' | 'material' | 'other'

/** The photo or PDF behind an expense. Everybody sees that there is one, only some may open it. */
export interface ExpenseReceipt {
    id: number
    content_type: string
    file_name: string | null
    uploaded_at: string | null
    uploaded_by_name: string | null
    can_view: boolean
}

export interface ExpenseReceiptVersion extends ExpenseReceipt {
    /** Set once the receipt was replaced or removed. */
    superseded_at: string | null
    superseded_by_name: string | null
}

/** What the AI read from a receipt; null where it was not sure. */
export interface ReceiptSuggestion {
    amount: number | null
    date: string | null
    description: string | null
    category: ExpenseCategory | null
}

export interface PollOption {
    id: number
    text: string
    sort_order: number
    vote_count: number
    voted_by_me: boolean
    /** Date polls: the proposed day (YYYY-MM-DD), `end_date` only for a multi-day proposal. */
    date?: string | null
    end_date?: string | null
    /** What this date was turned into, if that still exists. */
    scheduled_evening_id?: number | null
    trip_id?: number | null
}

export interface ClubPoll {
    id: number
    title: string
    text: string | null
    mode: 'single' | 'multi'
    is_closed: boolean
    created_by_name: string | null
    created_at: string | null
    updated_at?: string | null
    can_edit?: boolean
    is_date_poll?: boolean
    options: PollOption[]
}

export interface PenaltyType {
    id: number
    icon: string
    name: string
    default_amount: number
    // Optional preset audio call-out (see lib/soundboard.ts), played when this penalty is logged.
    sound_key: string | null
    /** Carries over or corrects a sum instead of standing for an offence. */
    is_correction?: boolean
}

export interface ClubTeam {
    id: number
    name: string
    sort_order: number
}

export type WinnerType = 'team' | 'individual'
export type TurnMode = 'alternating' | 'block'

export interface GameTemplate {
    id: number
    name: string
    description: string | null
    winner_type: WinnerType
    turn_mode: TurnMode | null
    is_opener: boolean
    default_loser_penalty: number
    per_point_penalty: number
    manual_penalties?: boolean
    winner_from_score?: boolean
    lower_score_wins?: boolean
    sort_order: number
}

export interface ClubPin {
    id: number
    name: string
    icon: string
    holder_regular_member_id: number | null
    holder_name: string | null
    assigned_at: string | null
    /** Goes to the winner of a president game automatically. */
    is_president_pin?: boolean
}

/** One finished president game: who won it and when (`GET /stats/presidents`). */
export interface PresidentHistoryEntry {
    evening_id: number
    game_id: number
    game_name: string
    date: string
    winner_name: string | null
    regular_member_id: number | null
}

// Portable club setup bundle (GET/POST /club/config/export|import) — branding, penalty types,
// game templates, teams and pins, deliberately without members/evenings/payments/logo/secrets.
export interface ClubConfigSettings {
    home_venue: string | null
    primary_color: string | null
    secondary_color: string | null
    bg_color: string | null
    guest_penalty_cap: number | null
    no_cancel_fee: number | null
    pin_penalty: number | null
    default_evening_time: string | null
    throw_tracking_enabled: boolean | null
    audio_callouts_enabled: boolean | null
    capture_hold_seconds?: number | null
}

export interface ClubConfigPenaltyType {
    icon: string
    name: string
    default_amount: number
    sound_key: string | null
    is_correction?: boolean
}

export interface ClubConfigGameTemplate {
    name: string
    description: string | null
    winner_type: WinnerType
    turn_mode: TurnMode | null
    is_opener: boolean
    is_president_game: boolean
    default_loser_penalty: number
    per_point_penalty: number
    manual_penalties?: boolean
    winner_from_score?: boolean
    lower_score_wins?: boolean
    sort_order: number
}

export interface ClubConfigTeam {
    name: string
    sort_order: number
}

export interface ClubConfigPin {
    name: string
    icon: string
}

export interface ClubConfigBundle {
    version: number
    club_name: string | null
    exported_at: string | null
    settings: ClubConfigSettings
    penalty_types: ClubConfigPenaltyType[]
    game_templates: ClubConfigGameTemplate[]
    teams: ClubConfigTeam[]
    pins: ClubConfigPin[]
}

export interface EveningPlayer {
    id: number
    name: string
    nickname: string | null
    regular_member_id: number | null
    team_id: number | null
    is_king: boolean
}

export interface Team {
    id: number
    name: string
}

export interface PenaltyLogEntry {
    id: number
    player_id: number | null
    team_id: number | null
    player_name: string
    penalty_type_name: string
    icon: string
    amount: number
    mode: 'euro' | 'count'
    unit_amount: number | null
    regular_member_id: number | null
    game_id: number | null
    client_timestamp: number
    /** A sum carried over or corrected by hand: counts in totals, sets no records. */
    is_correction?: boolean
    correction_kind?: CorrectionKind | null
}

/** Carried over from before the year (owed, but in no total), from an evening on paper, or evening things out. */
export type CorrectionKind = 'opening' | 'paper' | 'correction'

export type CorrectionSums = Record<CorrectionKind | 'unsorted', { count: number; amount: number }>

/** What the treasurer sorts sums booked by hand with; see backend api/v1/corrections.py. */
export interface CorrectionReview {
    year: number
    season_closed: boolean
    /** Month (YYYY-MM) the club began to use the app. */
    app_start: string | null
    incomplete_months: string[]
    sums: CorrectionSums
    entries: {
        id: number
        evening_id: number
        name: string
        type_name: string
        amount: number
        kind: CorrectionKind | null
        booked_at: string
        /** Evenings of the year the person was at. */
        evening_ids: number[]
    }[]
    evenings: { id: number; date: string; venue: string | null }[]
    /** Absence fees that would change, evening by evening. */
    fees: {
        evening_id: number
        date: string
        average_before: number
        average_after: number
        people: { name: string; before: number; after: number }[]
    }[]
    /** Income that may be money from before the app. */
    cash: { kind: 'payment' | 'expense'; date: string; label: string; note: string | null; amount: number }[]
}

export type GameStatus = 'open' | 'running' | 'finished'

export interface GameThrowLog {
    id: number
    throw_num: number
    pins: number
    cumulative: number | null
    pin_states: boolean[]
    player_id: number | null
    /** Server-side capture time (ISO). Lets the live ticker place a throw chronologically (#65). */
    created_at?: string | null
}

export interface EveningThrowSummary {
    evening_id: number
    date: string
    location: string | null
    total_pins: number
    throw_count: number
    avg_pins: number
}

export interface ThrowStats {
    regular_member_id: number | null
    year: number | null
    total_pins: number
    throw_count: number
    avg_pins: number | null
    best_avg: number | null
    worst_avg: number | null
    evenings: EveningThrowSummary[]
}

export interface CorrelationEveningPoint {
    evening_id: number
    date: string
    penalty_euro: number
    drink_count: number
}

export interface CorrelationMemberPoint {
    regular_member_id: number
    name: string
    nickname: string | null
    evenings_count: number
    total_penalty_euro: number
    total_drink_count: number
    personal_pearson_r: number | null
    evening_points: CorrelationEveningPoint[]
}

export interface CorrelationStats {
    year: number
    overall_pearson_r: number | null
    evenings: CorrelationEveningPoint[]
    members: CorrelationMemberPoint[]
}

export interface EveningCorrelationBin {
    t: string
    delta_penalty: number
    delta_drinks: number
    cum_penalty: number
    cum_drinks: number
}

export interface EveningCorrelationMember {
    regular_member_id: number | null
    evening_player_id: number
    name: string
    nickname: string | null
    bins: EveningCorrelationBin[]
    derivative_pearson_r: number | null
}

export interface EveningCorrelation {
    evening_id: number
    date: string
    bin_minutes: number
    members: EveningCorrelationMember[]
}

export type AchievementTier = 'bronze' | 'silver' | 'gold'

export interface Achievement {
    key: string
    icon: string
    earned: boolean
    tier: AchievementTier | null
    progress: number
    target: number | null
}

export interface AchievementsResponse {
    regular_member_id: number | null
    achievements: Achievement[]
}

export interface WrappedStats {
    year: number
    regular_member_id: number | null
    has_data: boolean
    evenings_attended: number
    total_evenings: number
    attendance_pct: number
    penalty_total: number
    penalty_count: number
    biggest_penalty: { amount: number; name: string; icon: string; date: string } | null
    top_penalty_type: { name: string; icon: string; count: number } | null
    king_count: number
    prediction_tips?: number
    prediction_hits?: number
    prediction_points?: number
    /** Stickers put up; absent in answers cached before this existed. */
    sticker_count?: number
    sticker_places?: string[]
    /** The year's Kegelfahrt, if the member came along and expenses were booked on it. */
    trip?: { destination: string; cost_per_head: number } | null
    game_wins: number
    total_beers: number
    total_shots: number
    avg_pins: number | null
    best_avg_pins: number | null
    penalty_rank: number | null
    ranked_members: number
    title_key: string
    title_icon: string
}

/** The whole club's year review; it names nobody, because it is made for posting in public. */
export interface ClubWrappedStats {
    year: number
    evening_count: number
    avg_players: number
    guest_count: number
    penalty_total: number
    penalty_count: number
    top_penalty_type: { name: string; icon: string; count: number } | null
    game_count: number
    king_count: number
    total_beers: number
    total_shots: number
    total_pins: number
    throw_count: number
    sticker_count: number
    sticker_places: string[]
    trip_destination: string | null
}

/** What the presenter of a year review works from; see backend api/v1/wrapped_prep.py. */
export interface WrappedPenaltyType {
    name: string
    kind?: CorrectionKind
    count: number
    amount: number
}

export interface WrappedPrepMember extends Omit<WrappedStats,
    'year' | 'regular_member_id' | 'has_data' | 'total_evenings' | 'ranked_members' | 'trip'> {
    id: number
    name: string
    status: 'member' | 'former'
    memberships: Membership[]
    /** Part of `penalty_total`: what staying away cost. */
    absence_total: number
    absence_count: number
    penalties_by_type: WrappedPenaltyType[]
}

export interface WrappedPrepEvening {
    date: string
    venue: string | null
    trip: string | null
    player_count: number
    king: string | null
    /** Without the absences and `correction_total`. */
    penalty_total: number
    absence_total: number
    /** From before the club used the app, so there may be more to it. */
    before_app: boolean
    /** Sums from paper or corrected that were only entered on this evening; without what was carried over. */
    correction_total: number
    corrections: CorrectionSums
    /** What the absent paid more together because guests' fines count in full towards the average. */
    absence_extra: number
    /** `pays`: what a guest has to pay of the `penalties`. */
    players: { name: string; guest: boolean; penalties: number; pays?: number; beers: number; shots: number; wins: number }[]
    absences: { name: string; amount: number; cancelled: boolean }[]
    games: { name: string; winners: string[]; team: string | null; scores: Record<string, number>; minutes: number | null }[]
    tips: { name: string; tip: string; hit: boolean }[]
    highlights: string[]
}

export interface WrappedPrep {
    facts: {
        year: number
        app_start: string | null
        incomplete_months: string[]
        /** The same penalties added up in four ways: they have to agree. */
        sums: Record<'club' | 'members_and_guests' | 'evenings' | 'types', number>
        club: ClubWrappedStats & {
            /** `penalty_total` after the guest cap. */
            pays_total: number
            corrections: CorrectionSums
            president: string | null
            absence_total: number
            absence_count: number
            penalties_by_type: WrappedPenaltyType[]
            drink_varieties: Record<string, number>
            prediction_tips: number
            /** What a guest pays per evening at most; null without a cap. */
            guest_cap: number | null
            /** What was booked for guests beyond the cap. */
            guests_waived: number
            absence_extra: number
        }
        previous_year: ClubWrappedStats | null
        members: WrappedPrepMember[]
        guests: { name: string; evenings: string[]; penalty_total: number; pays_total: number }[]
        evenings: WrappedPrepEvening[]
        treasury: {
            opening_cash: number
            deposits: number
            payouts: number
            other_income: number
            expenses: number
            closing_cash: number
            expenses_by_category: { category: string; amount: number }[]
            biggest_expenses: { date: string; description: string; amount: number }[]
            open_now: number
        }
        trips: { destination: string; from: string; to: string; participants: string[] }[]
        polls: { question: string; closed: boolean; results: Record<string, number> }[]
    }
    drafts: WrappedDraft[]
    photos: WrappedPhoto[]
}

/** A photo of the year that can go on a slide. */
export interface WrappedPhoto {
    url: string
    caption: string
    date: string
}

export interface WrappedSlide {
    /** Heading of the section it goes with; empty for the text before the first one. */
    heading: string
    /** Place of that section, finds it again after the heading was reworded. */
    position: number
    kind: 'number' | 'ranking' | 'question' | 'photo'
    title: string
    /** The figure, or the answer to the question. */
    value: string
    caption: string
    /** Best first. Of a question: further ones with their answers. */
    rows: { name: string; value: string }[]
    media_url: string | null
    /** Fingerprint of the section's text it was made for; empty if unknown. */
    basis: string
    /** By Claude and not accepted yet: it is not presented. */
    suggested: boolean
    /** The slide a suggestion would take the place of. */
    replaces: WrappedSlide | null
}

/** What everybody may see of a slide at this moment. */
export interface TvView {
    slide: number
    kind: WrappedSlide['kind'] | 'title'
    title: string
    value: string | null
    caption: string | null
    /** Null: still covered. */
    rows: { name: string | null; value: string | null }[]
    media_url: string | null
    /** Photos still to come, for the TV board to load ahead. */
    preload?: string[]
    celebrate: boolean
}

export interface WrappedDraft {
    id: number
    title: string
    text: string
    messages: WrappedMessage[]
    slides: WrappedSlide[]
    /** User ID; null for drafts from before authors were recorded. */
    created_by: number | null
    created_by_name: string | null
    /** The news post it goes (`published` false) or went out as at the time `at`. */
    post: { id: number; title: string; published: boolean; at: string } | null
    updated_at: string | null
}

export interface WrappedMessage {
    role: 'user' | 'assistant'
    text: string
    /** Text for the manuscript, to be worked in or, with `replaces`, to take its place. */
    passage?: string | null
    replaces?: boolean
    /** Went into the manuscript, where it may read differently. */
    taken?: boolean
    suggestions?: string[]
}

export interface Game {
    id: number
    name: string
    template_id: number | null
    is_opener: boolean
    /** Its winner becomes president and takes over the president pin. */
    is_president_game?: boolean
    winner_type: WinnerType
    turn_mode: TurnMode | null
    winner_ref: string | null
    winner_name: string | null
    scores: Record<string, number>
    loser_penalty: number
    per_point_penalty: number
    manual_penalties?: boolean
    winner_from_score?: boolean
    lower_score_wins?: boolean
    note: string | null
    sort_order: number
    status: GameStatus
    started_at: string | null
    finished_at: string | null
    client_timestamp: number
    active_player_id: number | null
    throws: GameThrowLog[]
    is_deleted?: boolean
    _pendingStart?: boolean
    _pendingFinish?: boolean
}

export interface DrinkRound {
    id: number
    drink_type: 'beer' | 'shots'
    variety: string | null
    participant_ids: number[]
    client_timestamp: number
}

export interface EveningHighlight {
    id: number
    text: string | null
    media_url: string | null
    created_at: string | null
}

export interface CommentReaction {
    emoji: string
    count: number
    reacted_by_me: boolean
    users: string[]
}

export interface Comment {
    id: number
    text: string | null
    media_url: string | null
    parent_comment_id: number | null
    created_by_id: number | null
    created_by_name: string | null
    created_by_avatar: string | null
    created_at: string | null
    edited_at: string | null
    reactions: CommentReaction[]
    replies: Comment[]
}

export interface ItemReaction {
    emoji: string
    count: number
    reacted_by_me: boolean
    users: string[]
}

export interface Evening {
    id: number
    date: string
    venue: string | null
    note: string | null
    is_closed: boolean
    ended_at: string | null
    trip_id?: number | null  // started for a Kegelfahrt: no absence penalties
    season_closed: boolean
    players: EveningPlayer[]
    teams: Team[]
    penalty_log: PenaltyLogEntry[]
    games: Game[]
    drink_rounds: DrinkRound[]
    highlights: EveningHighlight[]
    celebrations?: CelebrationItem[]
}

// ── Helper types ──

export type PenaltyMode = 'euro' | 'count'

export interface EveningListItem {
    id: number
    date: string
    venue: string | null
    is_closed: boolean
    season_closed: boolean
    trip_id?: number | null
    player_count: number
}

// ── Statistik-Labor (#68) ──

export interface ClubRecord {
    key: string
    icon: string
    unit: 'eur' | 'count' | 'pins'
    value: number
    holder_name: string | null
    holder_member_id: number | null
    date: string | null
    evening_id: number | null
}

export interface SeasonRow {
    year: number
    evening_count: number
    penalty_total: number
    drink_count: number
    player_count: number
    season_closed: boolean
}

export interface ClubRecordsResponse {
    records: ClubRecord[]
    seasons: SeasonRow[]
}

// pgbackrest info output types
export interface PgBackrestBackup {
    label: string           // e.g. "20260321-020000F"
    type: 'full' | 'diff' | 'incr'
    timestamp: { start: number; stop: number }
    info: { size: number; delta: number; repository: { size: number; delta: number } }
    archive: { start: string; stop: string }
    error: boolean
}

export interface PgBackrestArchive {
    id: string
    /** null until the first WAL segment reached the repository (e.g. a new S3 repo). */
    min: string | null
    max: string | null
}

export interface PgBackrestStanza {
    name: string
    status: { code: number; message: string }
    backup: PgBackrestBackup[]
    archive: PgBackrestArchive[]
}


export interface SeasonSnapshot {
    id: number
    year: number
    closed_at: string
    closed_by_name: string | null
    member_count: number
    evening_count: number
    carry_over_count: number
    total_penalties: number
    total_payments: number
    ranking_data: Record<string, unknown>[] | null
    notes: string | null
}

export interface BowlingLeaderboardEntry {
    rank: number
    player_name: string
    score: number
    date: string | null
    is_me: boolean
}

export interface BowlingSubmitResult {
    leaderboard: BowlingLeaderboardEntry[]
    rank: number | null
    is_record: boolean
}

// ── Admin Audit Log (R6) ──
export type AuditLogCategory = 'treasury' | 'penalty' | 'settings' | 'member'

export interface AuditLogEntry {
    id: number
    club_id: number
    actor_user_id: number | null
    actor_name: string
    category: AuditLogCategory
    action: string
    entity_type: string
    entity_id: number | null
    summary: string
    before_data: Record<string, unknown> | null
    after_data: Record<string, unknown> | null
    created_at: string | null
}

export interface AuditLogActor {
    id: number
    name: string
}

export interface AuditLogFilters {
    category?: AuditLogCategory | ''
    action?: string
    actor_user_id?: number | null
    search?: string
    date_from?: string
    date_to?: string
    limit?: number
    offset?: number
}

export interface AuditLogListResponse {
    total: number
    limit: number
    offset: number
    items: AuditLogEntry[]
    actors: AuditLogActor[]
}

// ── Kassenprüfung (treasury audit) ──
export type TreasuryAuditStatus = 'open' | 'approved' | 'objection'

export interface TreasuryAuditBooking {
    kind: 'payment' | 'expense'
    id: number
    date: string | null
    /** Cash effect: positive = money in, negative = money out. */
    amount: number
    label: string | null
    note: string | null
    created_by: string | null
    updated_at?: string
    updated_by?: string | null
    cancelled?: boolean
    deleted_at?: string
    deleted_by?: string | null
    reason?: string | null
    /** Expenses only; missing in audits from before receipts existed. */
    category?: ExpenseCategory | null
    receipt?: { id: number; sha256: string; content_type: string } | null
}

/** A receipt that is no longer the one the audit froze. */
export interface TreasuryAuditReceiptChange {
    expense_id: number
    label: string | null
    kind: 'added' | 'replaced' | 'removed'
    at: string
    by: string | null
    after_signature: boolean
}

export interface TreasuryAuditBalance {
    regular_member_id: number | null
    name: string
    nickname: string | null
    penalty_total: number
    payments_total: number
    balance: number
    is_guest: boolean
}

export interface TreasuryAuditSummary {
    opening_cash: number
    deposits: number
    payouts: number
    expenses: number
    other_income: number
    closing_cash: number
    booking_count: number
    outstanding_total: number
    credit_total: number
}

export interface TreasuryAuditSnapshot extends TreasuryAuditSummary {
    bookings: TreasuryAuditBooking[]
    edited: TreasuryAuditBooking[]
    cancelled: TreasuryAuditBooking[]
    balances: TreasuryAuditBalance[]
}

export interface TreasuryAuditSignature {
    id: number
    signer_name: string
    approved: boolean
    note: string | null
    signed_at: string | null
    is_me: boolean
}

export interface TreasuryAudit {
    id: number
    title: string | null
    period_start: string
    period_end: string
    created_at: string | null
    created_by_name: string | null
    status: TreasuryAuditStatus
    signed_by_me: boolean
    signatures: TreasuryAuditSignature[]
    summary: TreasuryAuditSummary & { edited_count: number; cancelled_count: number; receipts_changed_after_signature?: number }
    snapshot?: TreasuryAuditSnapshot
    receipt_changes?: TreasuryAuditReceiptChange[]
}

export interface TreasuryAuditList {
    can_create: boolean
    can_sign: boolean
    audits: TreasuryAudit[]
}

// ── Optional Claude-powered features ──────────────────────────────────────────
export interface AiRecap {
    title: string
    text: string
}

export interface AiPenaltySuggestion {
    icon: string
    name: string
    amount: number
    reason: string
}

export interface AiNicknameSuggestion {
    nickname: string
    reason: string
}

export type BookingFlagKind = 'duplicate' | 'unusual_amount' | 'payout_without_note' | 'future_date' | 'edited'
export type BookingFlagSeverity = 'high' | 'medium' | 'low'

export interface BookingFlagRef {
    kind: 'payment' | 'expense'
    id: number
    date: string
    amount: number
    label: string | null
    note: string | null
}

export interface BookingFlag {
    id: number
    kind: BookingFlagKind
    severity: BookingFlagSeverity
    bookings: BookingFlagRef[]
    detail: { days_apart?: number; median?: number; factor?: number }
    ai_note: string | null
}

export type AiFeature = 'recaps' | 'suggestions' | 'booking_review' | 'search' | 'receipts'

/** A link the AI search put in its answer, already validated by the server. */
export type AiLink =
    | { href: string; label: string; kind: 'app'; to: string; search: Record<string, string | number> }
    | { href: string; label: string; kind: 'docs'; url: string }
    | { href: string; label: string; kind: 'profile'; tab?: 'season' | 'settings' | 'notifications' }

export interface AiAnswer {
    answer: string
    links: AiLink[]
    sources: { title: string; url: string }[]
}

export type AiStatus = { enabled: boolean } & Partial<Record<AiFeature, boolean>>

export interface AiSettings extends Record<AiFeature, boolean> {
    model: string
    search_model: string
    calls_per_hour: number
    recap_evening_prompt: string
    default_prompts: { recap_evening_prompt: string }
    key_configured: boolean
    models: string[]
    max_calls_per_hour: number
}

export interface BookingReview {
    start: string
    end: string
    booking_count: number
    flags: BookingFlag[]
    summary: string | null
    ai: boolean
}

export interface InventoryItem {
    id: number
    name: string
    icon: string | null
    stock: number
    target: number
    /** How many are still missing to reach the target (0 when stocked up). */
    missing: number
    note: string | null
    updated_at: string | null
}

export interface InventoryList {
    can_edit: boolean
    items: InventoryItem[]
}

export interface InventoryMovement {
    id: number
    delta: number
    stock_after: number
    note: string | null
    actor_name: string
    created_at: string | null
}

export type RoadmapStatus = 'idea' | 'planned' | 'in_progress' | 'completed' | 'rejected' | 'duplicate'
export type RoadmapSort = 'default' | 'votes' | 'newest' | 'completed_at'
export type RoadmapCategory = 'feature' | 'improvement' | 'design' | 'evening' | 'kasse' | 'admin' | string

export interface RoadmapItem {
    id: number
    number: number
    club_id: number | null
    created_by_user_id: number | null
    author_name: string
    title: string
    description: string | null
    status: RoadmapStatus
    category: string | null
    tags: string[]
    tags_raw?: string
    is_pinned: boolean
    duplicate_of_id: number | null
    duplicate_of_number?: number | null
    duplicate_of_title: string | null
    admin_notes: string | null
    target_version: string | null
    is_official: boolean
    vote_count: number
    has_voted: boolean
    comment_count?: number
    completed_at?: string | null
    created_at: string | null
    updated_at: string | null
}

export interface RoadmapItemCreate {
    title: string
    description?: string | null
    category?: string | null
    tags?: string | null
}

export interface RoadmapItemUpdate {
    title?: string | null
    description?: string | null
    status?: RoadmapStatus | null
    category?: string | null
    tags?: string | null
    is_pinned?: boolean | null
    duplicate_of_id?: number | null
    admin_notes?: string | null
    target_version?: string | null
}

export interface RoadmapVoteResponse {
    item_id: number
    has_voted: boolean
    vote_count: number
}

export interface ActiveSession {
    id: string
    user_agent: string | null
    browser: string
    os: string
    device_type: 'mobile' | 'tablet' | 'desktop' | 'unknown'
    created_at: string
    last_active_at: string
    expires_at: string
    is_current: boolean
}

export interface UserPasskey {
    id: number
    name: string
    transports: string[]
    backup_eligible: boolean
    backup_state: boolean
    created_at: string | null
    last_used_at: string | null
}

// ── PDF report data (GET /reports/data) ───────────────────────────────────────

export interface ReportMonthlyRow {
    name: string
    months: number[]
    penalties: number
    payments: number
    balance: number
}

export interface ReportData {
    club_name: string
    period_label: string
    generated_at: string
    summary: {
        total_penalties: number
        /** Owed from before the period: in the balances, not in `total_penalties`. */
        carried_over?: number
        corrections?: CorrectionSums
        total_payments: number
        total_credit?: number
        total_outstanding?: number
        total_expenses: number
        kassenstand: number
        evenings: number
        members: number
    }
    accounts: { nickname: string; name: string; penalties: number; payments: number; carried_over?: number; balance: number; deactivated?: boolean; months?: { month: string; payments: number; penalties: number; balance: number }[] }[]
    bookings: { date: string; type: string; description: string; amount: number; note: string; category?: string }[]
    expenses_by_category?: { key: string | null; label: string; count: number; total: number }[]
    other_income?: number
    penalties_by_person: { nickname: string; type: string; count: number; total: number }[]
    evenings: { date: string; venue: string; closed: boolean; players: number; games: number; penalties: number; king: string }[]
    monthly: { months: string[]; guest_penalty_cap?: number | null; regular: ReportMonthlyRow[]; guests: ReportMonthlyRow[] }
}
