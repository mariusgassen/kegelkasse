/**
 * CommitteePage — Neuigkeiten: one feed of announcements, polls and Kegelfahrten.
 * Every member can post announcements/polls (and manage their own); only committee members
 * (is_committee) and admins can create/edit/delete Kegelfahrten.
 */
import {useEffect, useMemo, useRef, useState} from 'react'
import {CalendarCheck, ChevronRight, Plus} from 'lucide-react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {useHashTab} from '@/hooks/usePage.ts'
import {useDeepLinkVersion, flashDeepLinkTarget} from '@/hooks/useDeepLink.ts'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {isAdmin, useAppStore} from '@/store/app.ts'
import {Markdown, InlineMarkdown} from '@/components/ui/Markdown.tsx'
import {MarkdownField} from '@/components/ui/MarkdownField.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {CardActionMenu} from '@/components/ui/ActionSheet.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {showToast} from '@/components/ui/Toast.tsx'
import {toastError} from '@/utils/error.ts'
import {getHashParams, clearHashParams} from '@/utils/hashParams.ts'
import {CommentThread} from '@/components/ui/CommentThread.tsx'
import {ItemReactionBar} from '@/components/ui/ItemReactionBar.tsx'
import {MediaUploadButton} from '@/components/ui/MediaUploadButton.tsx'
import {ZoomableImage} from '@/components/ui/ZoomableImage.tsx'
import {AdoptDateSheet, adoptableOptions} from '@/components/committee/AdoptDateSheet.tsx'
import {DatePollFields, EMPTY_DATE_ROW, dateRowsValid, toDateOptions} from '@/components/committee/DatePollFields.tsx'
import {LinkEveningSheet, TripEvening} from '@/components/committee/TripEvening.tsx'
import {TripExpenses} from '@/components/committee/TripExpenses.tsx'
import {TripRsvps} from '@/components/committee/TripRsvps.tsx'
import {router} from '@/router'
import type {ClubAnnouncement, ClubDocument, ClubPoll, ClubTrip} from '@/types.ts'
import {todayDateInput, toDateTimeInput} from '@/lib/datetime.ts'
import {formatTripRange, isTripPast} from '@/lib/tripDates.ts'
import {Button} from '@/components/ui/Button.tsx'
import {ModeToggle} from '@/components/ui/ModeToggle.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {PUBLISH_NOW, PublishTime, publishTimeIso, publishTimeValid} from '@/components/ui/PublishTime.tsx'
import {AddButton} from '@/components/ui/AddButton.tsx'
import {WrappedLauncher} from '@/components/WrappedLauncher.tsx'
import {useWrappedNewsYear} from '@/hooks/useWrapped.tsx'
import {AreaPicker} from '@/components/ui/AreaPicker.tsx'

function fDateTime(isoStr: string) {
    return new Date(isoStr).toLocaleString('de-DE', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
    })
}

function todayStr() {
    return todayDateInput()
}

type FeedKind = 'announcement' | 'trip' | 'poll'

interface FeedProps {
    canWrite: boolean
    /** Shared search text from the feed header. */
    search: string
    setSearch: (v: string) => void
    /** CSS `order` per item key (`<kind>-<id>`): interleaves the three lists chronologically. */
    order: Record<string, number>
    addOpen: boolean
    setAddOpen: (v: boolean) => void
    /** Whether this type is shown under the current filter. */
    visible: boolean
}

interface DeepLink {
    kind: FeedKind
    itemId: number
    commentId: number | null
}

function useDeepLinkScroll<T extends { id: number }>(
    items: T[],
    deepLink: DeepLink | null,
    onHandled: () => void,
    setOpenCommentId: (id: number | null) => void,
    setHighlightCommentId: (id: number | null) => void,
    setSearch: (v: string) => void,
    getSearchText: (item: T) => string,
) {
    useEffect(() => {
        if (!deepLink || items.length === 0) return
        const target = items.find(it => it.id === deepLink.itemId)
        if (!target) return

        // Fill the search field with the matched item — same convention as the Buchungen
        // `?q=` deep link, and guarantees the target isn't hidden by a stale leftover filter.
        setSearch(getSearchText(target))
        // Always open the comment thread for the target item
        setOpenCommentId(target.id)
        // Pass comment ID to highlight inside the thread (null if none)
        setHighlightCommentId(deepLink.commentId)
        onHandled()

        return flashDeepLinkTarget(`item-${deepLink.kind}-${target.id}`)
    }, [deepLink, items.length]) // eslint-disable-line react-hooks/exhaustive-deps
}

// ── Announcements Tab ─────────────────────────────────────────────────────────

function AnnouncementsTab({canWrite, search, setSearch, order, addOpen, setAddOpen, visible, deepLink, onDeepLinkHandled}: FeedProps & {
    deepLink: DeepLink | null
    onDeepLinkHandled: () => void
}) {
    const t = useT()
    const qc = useQueryClient()
    const [delId, setDelId] = useState<number | null>(null)
    const [title, setTitle] = useState('')
    const [text, setText] = useState('')
    const [mediaUrl, setMediaUrl] = useState<string | null>(null)
    const [time, setTime] = useState(PUBLISH_NOW)
    // A post that still waits to go out
    const [editing, setEditing] = useState<ClubAnnouncement | null>(null)
    const [saving, setSaving] = useState(false)
    const [openCommentId, setOpenCommentId] = useState<number | null>(null)
    const [highlightCommentId, setHighlightCommentId] = useState<number | null>(null)

    const {data: announcements = []} = useQuery({
        queryKey: ['committee-announcements'],
        queryFn: api.listAnnouncements,
    })

    const {data: scheduled = []} = useQuery({
        queryKey: ['scheduled-announcements'],
        queryFn: api.listScheduledAnnouncements,
    })

    const sq = search.trim().toLowerCase()
    const matches = (a: ClubAnnouncement) =>
        !sq || a.title.toLowerCase().includes(sq) || (a.text ?? '').toLowerCase().includes(sq)
    const filteredAnnouncements = (announcements as ClubAnnouncement[]).filter(matches)

    useDeepLinkScroll(
        announcements as ClubAnnouncement[], deepLink, onDeepLinkHandled, setOpenCommentId, setHighlightCommentId,
        setSearch, (a: ClubAnnouncement) => a.title,
    )

    async function refresh() {
        qc.invalidateQueries({queryKey: ['announcements']})
        await Promise.all([
            qc.invalidateQueries({queryKey: ['committee-announcements']}),
            qc.invalidateQueries({queryKey: ['scheduled-announcements']}),
        ])
    }

    function openEdit(a: ClubAnnouncement) {
        setTitle(a.title)
        setText(a.text ?? '')
        setMediaUrl(a.media_url)
        setTime({later: true, at: toDateTimeInput(a.publish_at)})
        setEditing(a)
    }

    function closeSheet() {
        setAddOpen(false)
        if (editing) {
            setEditing(null)
            resetForm()
        }
    }

    function resetForm() {
        setTitle('')
        setText('')
        setMediaUrl(null)
        setTime(PUBLISH_NOW)
    }

    async function handleSave() {
        if (!title.trim() || !publishTimeValid(time)) return
        setSaving(true)
        const publishAt = publishTimeIso(time)
        try {
            if (editing) {
                await api.updateScheduledAnnouncement(editing.id, {
                    title: title.trim(), text: text.trim(), media_url: mediaUrl, publish_at: publishAt ?? null})
            } else {
                await api.createAnnouncement({
                    title: title.trim(), text: text.trim() || undefined, media_url: mediaUrl || undefined, publish_at: publishAt})
            }
            await refresh()
            closeSheet()
            resetForm()
            showToast(`✓ ${t(publishAt ? 'committee.announcement.scheduledToast' : 'committee.announcement.publishedToast')}`)
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function handleDelete(id: number) {
        try {
            await api.deleteAnnouncement(id)
            await refresh()
            setDelId(null)
        } catch (e) {
            toastError(e)
        }
    }

    return (
        <div style={{display: 'contents'}}>
            <div style={{display: 'contents'}}>
                {visible && (scheduled as ClubAnnouncement[]).filter(matches).map(a => (
                    <div key={a.id} style={{order: -1}} className="kce-card flex items-start justify-between gap-2 p-4">
                        <div className="min-w-0 flex-1">
                            <p className="kce-feed-title font-bold text-ink text-sm leading-snug">{a.title}</p>
                            <p className="mt-1 text-sm text-muted">
                                {t('committee.announcement.scheduled').replace('{at}', fDateTime(a.publish_at!))}
                            </p>
                        </div>
                        <CardActionMenu
                            title={a.title}
                            actions={[
                                {icon: '✏️', label: t('action.edit'), onClick: () => openEdit(a)},
                                {icon: '🗑️', label: t('action.delete'), danger: true, onClick: () => setDelId(a.id)},
                            ]}
                        />
                    </div>
                ))}
                {visible && filteredAnnouncements.map((a: ClubAnnouncement) => (
                    <div key={a.id} id={`item-announcement-${a.id}`} style={{order: order[`announcement-${a.id}`]}}
                         className="kce-card p-4">
                        <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0">
                                <p className="kce-feed-title font-bold text-ink text-sm leading-snug">{a.title}</p>
                                {a.media_url && (
                                    <ZoomableImage
                                        src={a.media_url}
                                        className="mt-2 rounded max-h-64 max-w-full object-contain border border-line/40"
                                    />
                                )}
                                {a.text && (
                                    <Markdown text={a.text} className="kce-feed-text text-muted text-xs mt-1"/>
                                )}
                                <p className="text-xs text-muted mt-2">
                                    {a.created_by_name && (
                                        <span>{t('committee.announcement.by')} {a.created_by_name} · </span>
                                    )}
                                    {a.created_at && fDateTime(a.created_at)}
                                </p>
                            </div>
                            {a.can_edit && (
                                <CardActionMenu
                                    title={a.title}
                                    actions={[
                                        {icon: '🗑️', label: t('action.delete'), danger: true,
                                            onClick: () => setDelId(a.id)},
                                    ]}
                                />
                            )}
                        </div>
                        <ItemReactionBar
                            parentType="announcement" parentId={a.id}
                            commentOpen={openCommentId === a.id}
                            onCommentToggle={() => setOpenCommentId(openCommentId === a.id ? null : a.id)}
                        />
                        <CommentThread
                            parentType="announcement" parentId={a.id}
                            open={openCommentId === a.id}
                            onOpenChange={v => setOpenCommentId(v ? a.id : null)}
                            highlightCommentId={openCommentId === a.id ? (highlightCommentId ?? undefined) : undefined}
                            onHighlightHandled={() => setHighlightCommentId(null)}
                        />
                    </div>
                ))}
            </div>

            {/* Add sheet */}
            {(addOpen || editing) && (
                <Sheet open onClose={closeSheet} title={t(editing ? 'committee.announcement.edit' : 'committee.announcement.new')}
                       onSubmit={handleSave}>
                    <div className="flex flex-col gap-3">
                        <Field label={t('committee.announcement.title')}>
                            <input
                                className="kce-input"
                                value={title}
                                onChange={e => setTitle(e.target.value)}
                                placeholder={t('committee.announcement.title')}
                                autoFocus
                            />
                        </Field>
                        <MarkdownField
                            id="announcement-text"
                            label={t('committee.announcement.text')}
                            value={text}
                            onChange={setText}
                            rows={4}
                            placeholder={t('committee.announcement.text')}
                        />
                        <Field label={t('media.attach')}>
                            <MediaUploadButton
                                value={mediaUrl}
                                onUploaded={setMediaUrl}
                                onRemove={() => setMediaUrl(null)}
                            />
                        </Field>
                        <PublishTime value={time} onChange={setTime}/>
                        <Button type="submit" variant="primary" block disabled={!title.trim() || !publishTimeValid(time) || saving}>
                            {saving ? t('action.saving') : t(time.later ? 'publish.schedule' : 'publish.now')}
                        </Button>
                    </div>
                </Sheet>
            )}

            {/* Delete confirm */}
            {delId !== null && (
                <Sheet open onClose={() => setDelId(null)} title={t('action.delete')}>
                    <div className="flex flex-col gap-3">
                        <p className="text-muted text-sm">{t('committee.announcement.deleteConfirm')}</p>
                        <Button variant="primary" block style={{background: 'var(--danger)', color: 'var(--on-danger)'}}
                                onClick={() => handleDelete(delId)}>
                            {t('action.confirmDelete')}
                        </Button>
                    </div>
                </Sheet>
            )}
        </div>
    )
}

// ── Trips Tab (Kegelfahrten) ──────────────────────────────────────────────────

function TripsTab({canWrite, search, setSearch, order, addOpen, setAddOpen, visible, deepLink, onDeepLinkHandled}: FeedProps & {
    deepLink: DeepLink | null
    onDeepLinkHandled: () => void
}) {
    const t = useT()
    const qc = useQueryClient()
    const [editTrip, setEditTrip] = useState<ClubTrip | null>(null)
    const [delId, setDelId] = useState<number | null>(null)
    const [openCommentTripId, setOpenCommentTripId] = useState<number | null>(null)
    const [highlightCommentId, setHighlightCommentId] = useState<number | null>(null)
    const [date, setDate] = useState(todayStr())
    const [endDate, setEndDate] = useState('')
    const [destination, setDestination] = useState('')
    const [note, setNote] = useState('')
    const [saving, setSaving] = useState(false)

    const {data: trips = []} = useQuery({
        queryKey: ['committee-trips'],
        queryFn: api.listTrips,
    })

    useDeepLinkScroll(
        trips as ClubTrip[], deepLink, onDeepLinkHandled, setOpenCommentTripId, setHighlightCommentId,
        setSearch, (tr: ClubTrip) => tr.destination,
    )

    function openEdit(trip: ClubTrip) {
        setEditTrip(trip)
        setDate(trip.date.slice(0, 10))
        setEndDate(trip.end_date ? trip.end_date.slice(0, 10) : '')
        setDestination(trip.destination)
        setNote(trip.note || '')
    }

    function resetForm() {
        setDate(todayStr())
        setEndDate('')
        setDestination('')
        setNote('')
        setEditTrip(null)
        setAddOpen(false)
    }

    async function handleCreate() {
        if (!destination.trim()) return
        setSaving(true)
        try {
            await api.createTrip({date, end_date: endDate || undefined, destination: destination.trim(), note: note.trim() || undefined})
            await qc.invalidateQueries({queryKey: ['committee-trips']})
            qc.invalidateQueries({queryKey: ['trips']})
            resetForm()
            showToast('✓ Kegelfahrt eingetragen')
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function handleUpdate() {
        if (!editTrip || !destination.trim()) return
        setSaving(true)
        try {
            await api.updateTrip(editTrip.id, {date, end_date: endDate, destination: destination.trim(), note: note.trim() || undefined})
            await qc.invalidateQueries({queryKey: ['committee-trips']})
            qc.invalidateQueries({queryKey: ['trips']})
            resetForm()
            showToast(t('club.savedOk'))
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function handleDelete(id: number) {
        try {
            await api.deleteTrip(id)
            await qc.invalidateQueries({queryKey: ['committee-trips']})
            qc.invalidateQueries({queryKey: ['committee-polls']}) // a date poll may show this trip as added
            qc.invalidateQueries({queryKey: ['trips']})
            setDelId(null)
        } catch (e) {
            toastError(e)
        }
    }

    const now = new Date()
    const tq = search.trim().toLowerCase()
    const filteredTrips = tq
        ? (trips as ClubTrip[]).filter(tr =>
            tr.destination.toLowerCase().includes(tq) || (tr.note ?? '').toLowerCase().includes(tq))
        : trips as ClubTrip[]
    return (
        <div style={{display: 'contents'}}>
            <div style={{display: 'contents'}}>
                {visible && filteredTrips.map((tr: ClubTrip) => (
                    // A running multi-day trip stays "upcoming" until its last day is over
                    <TripCard key={tr.id} trip={tr} canWrite={canWrite}
                              order={order[`trip-${tr.id}`]}
                              past={isTripPast(tr.date, tr.end_date, now)}
                              commentOpen={openCommentTripId === tr.id}
                              highlightCommentId={openCommentTripId === tr.id ? (highlightCommentId ?? undefined) : undefined}
                              onCommentToggle={() => setOpenCommentTripId(openCommentTripId === tr.id ? null : tr.id)}
                              onCommentClose={() => setOpenCommentTripId(null)}
                              onHighlightHandled={() => setHighlightCommentId(null)}
                              onEdit={() => openEdit(tr)}
                              onDelete={() => setDelId(tr.id)}/>
                ))}
            </div>

            {/* Add sheet */}
            {addOpen && (
                <Sheet open onClose={resetForm} title={t('committee.trip.new')} onSubmit={handleCreate}>
                    <div className="flex flex-col gap-3">
                        <TripFormFields date={date} endDate={endDate} destination={destination} note={note}
                                        onDate={setDate} onEndDate={setEndDate} onDestination={setDestination} onNote={setNote}/>
                        <Button type="submit" variant="primary" block disabled={!destination.trim() || saving}>
                            {saving ? t('action.saving') : t('action.save')}
                        </Button>
                    </div>
                </Sheet>
            )}

            {/* Edit sheet */}
            {editTrip && (
                <Sheet open onClose={resetForm} title={t('committee.trip.edit')} onSubmit={handleUpdate}>
                    <div className="flex flex-col gap-3">
                        <TripFormFields date={date} endDate={endDate} destination={destination} note={note}
                                        onDate={setDate} onEndDate={setEndDate} onDestination={setDestination} onNote={setNote}/>
                        <Button type="submit" variant="primary" block disabled={!destination.trim() || saving}>
                            {saving ? t('action.saving') : t('action.save')}
                        </Button>
                    </div>
                </Sheet>
            )}

            {/* Delete confirm */}
            {delId !== null && (
                <Sheet open onClose={() => setDelId(null)} title={t('action.delete')}>
                    <div className="flex flex-col gap-3">
                        <p className="text-muted text-sm">{t('committee.trip.deleteConfirm')}</p>
                        <Button variant="primary" block style={{background: 'var(--danger)', color: 'var(--on-danger)'}}
                                onClick={() => handleDelete(delId)}>
                            {t('action.confirmDelete')}
                        </Button>
                    </div>
                </Sheet>
            )}
        </div>
    )
}

function TripFormFields({date, endDate, destination, note, onDate, onEndDate, onDestination, onNote}: {
    date: string
    endDate: string
    destination: string
    note: string
    onDate: (v: string) => void
    onEndDate: (v: string) => void
    onDestination: (v: string) => void
    onNote: (v: string) => void
}) {
    const t = useT()
    return (
        <>
            <Field label={t('committee.trip.date')}>
                <input type="date" className="kce-input" value={date} onChange={e => onDate(e.target.value)}/>
            </Field>
            <Field label={t('committee.trip.endDate')}>
                <input type="date" className="kce-input" value={endDate} min={date}
                       aria-label={t('committee.trip.endDate')}
                       onChange={e => onEndDate(e.target.value)}/>
                <p className="text-xs text-muted mt-1">{t('committee.trip.endDateHint')}</p>
            </Field>
            <Field label={t('committee.trip.destination')}>
                <input
                    className="kce-input"
                    value={destination}
                    onChange={e => onDestination(e.target.value)}
                    placeholder={t('committee.trip.destinationPlaceholder')}
                    autoFocus
                />
            </Field>
            <MarkdownField
                id="trip-note"
                label={t('committee.trip.note')}
                value={note}
                onChange={onNote}
                rows={3}
                placeholder={t('common.optional')}
            />
        </>
    )
}

function TripCard({trip, canWrite, order, past = false, commentOpen, highlightCommentId, onCommentToggle, onCommentClose, onHighlightHandled, onEdit, onDelete}: {
    trip: ClubTrip
    canWrite: boolean
    order?: number
    past?: boolean
    commentOpen?: boolean
    highlightCommentId?: number
    onCommentToggle?: () => void
    onCommentClose?: () => void
    onHighlightHandled?: () => void
    onEdit: () => void
    onDelete: () => void
}) {
    const t = useT()
    const [linking, setLinking] = useState(false)
    return (
        <div id={`item-trip-${trip.id}`} style={{order}} className={`kce-card p-4 ${past ? 'opacity-60' : ''}`}>
            <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                        <span className="text-lg">🚌</span>
                        <p className="kce-feed-title font-bold text-ink text-sm leading-snug">{trip.destination}</p>
                    </div>
                    <p className="text-xs text-accent-fg font-bold">{formatTripRange(trip.date, trip.end_date)}</p>
                    {trip.note && (
                        <Markdown text={trip.note} className="kce-feed-text text-muted text-xs mt-1"/>
                    )}
                    {trip.created_by_name && (
                        <p className="text-xs text-muted mt-1.5">von {trip.created_by_name}</p>
                    )}
                </div>
                {canWrite && (
                    <CardActionMenu
                        title={trip.destination}
                        actions={[
                            {icon: '✏️', label: t('action.edit'), onClick: onEdit},
                            {icon: '🔗', label: t('committee.trip.evening.link'), onClick: () => setLinking(true)},
                            {icon: '🗑️', label: t('action.delete'), danger: true, onClick: onDelete},
                        ]}
                    />
                )}
            </div>
            {linking && <LinkEveningSheet trip={trip} onClose={() => setLinking(false)}/>}
            <TripRsvps trip={trip} canManage={canWrite}/>
            <TripEvening trip={trip}/>
            <TripExpenses trip={trip} canWrite={canWrite}/>
            <ItemReactionBar
                parentType="trip" parentId={trip.id}
                commentOpen={commentOpen}
                onCommentToggle={onCommentToggle}
            />
            <CommentThread
                parentType="trip" parentId={trip.id}
                open={commentOpen}
                onOpenChange={v => v ? onCommentToggle?.() : onCommentClose?.()}
                highlightCommentId={commentOpen ? highlightCommentId : undefined}
                onHighlightHandled={onHighlightHandled}
            />
        </div>
    )
}

// ── Polls Tab ─────────────────────────────────────────────────────────────────

function PollsTab({canWrite, order, addOpen, setAddOpen, visible, search, setSearch, deepLink, onDeepLinkHandled}: FeedProps & {
    deepLink?: DeepLink | null
    onDeepLinkHandled?: () => void
}) {
    const t = useT()
    const qc = useQueryClient()
    const [delId, setDelId] = useState<number | null>(null)
    const [saving, setSaving] = useState(false)
    const stopFlash = useRef<(() => void) | null>(null)
    useEffect(() => () => stopFlash.current?.(), [])

    // Create form state
    const [newTitle, setNewTitle] = useState('')
    const [newText, setNewText] = useState('')
    const [newMode, setNewMode] = useState<'single' | 'multi'>('single')
    const [newOptions, setNewOptions] = useState(['', ''])
    const [newKind, setNewKind] = useState<'text' | 'date'>('text')
    const [newDates, setNewDates] = useState([EMPTY_DATE_ROW, EMPTY_DATE_ROW])
    const [newMultiDay, setNewMultiDay] = useState(false)
    const [adoptPoll, setAdoptPoll] = useState<ClubPoll | null>(null)

    // Pending vote selections per poll (before submit)
    const [pendingVotes, setPendingVotes] = useState<Record<number, number[]>>({})
    const [voting, setVoting] = useState<number | null>(null)

    const {data: polls = []} = useQuery({
        queryKey: ['committee-polls'],
        queryFn: api.listPolls,
    })

    useEffect(() => {
        if (!deepLink || polls.length === 0) return
        const target = (polls as ClubPoll[]).find(p => p.id === deepLink.itemId)
        if (!target) return
        setSearch(target.title)
        onDeepLinkHandled?.()
        stopFlash.current?.()
        stopFlash.current = flashDeepLinkTarget(`item-poll-${target.id}`)
    }, [deepLink, polls.length]) // eslint-disable-line react-hooks/exhaustive-deps

    function resetForm() {
        setNewTitle('')
        setNewText('')
        setNewMode('single')
        setNewOptions(['', ''])
        setNewKind('text')
        setNewDates([EMPTY_DATE_ROW, EMPTY_DATE_ROW])
        setNewMultiDay(false)
        setAddOpen(false)
    }

    const newOptionTexts = newOptions.map(o => o.trim()).filter(Boolean)
    const optionsValid = newKind === 'date' ? dateRowsValid(newDates, newMultiDay) : newOptionTexts.length >= 2

    function changeKind(kind: 'text' | 'date') {
        setNewKind(kind)
        // Finding a date means naming every day that works, so several answers are the sensible default.
        setNewMode(kind === 'date' ? 'multi' : 'single')
    }

    async function handleCreate() {
        if (!newTitle.trim() || !optionsValid) return
        setSaving(true)
        try {
            await api.createPoll({title: newTitle.trim(), text: newText.trim() || undefined, mode: newMode,
                ...(newKind === 'date' ? {date_options: toDateOptions(newDates, newMultiDay)} : {options: newOptionTexts})})
            await qc.invalidateQueries({queryKey: ['committee-polls']})
            resetForm()
            showToast('✓ Abstimmung erstellt')
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function handleDelete(id: number) {
        try {
            await api.deletePoll(id)
            await qc.invalidateQueries({queryKey: ['committee-polls']})
            setDelId(null)
        } catch (e) {
            toastError(e)
        }
    }

    async function handleToggleClose(poll: ClubPoll) {
        try {
            await api.closePoll(poll.id, !poll.is_closed)
            await qc.invalidateQueries({queryKey: ['committee-polls']})
        } catch (e) {
            toastError(e)
        }
    }

    async function handleVote(poll: ClubPoll) {
        const selected = pendingVotes[poll.id] ?? []
        if (selected.length === 0) return
        setVoting(poll.id)
        try {
            await api.castVote(poll.id, selected)
            await qc.invalidateQueries({queryKey: ['committee-polls']})
            setPendingVotes(prev => {
                const next = {...prev}
                delete next[poll.id]
                return next
            })
        } catch (e) {
            toastError(e)
        } finally {
            setVoting(null)
        }
    }

    async function handleRetract(pollId: number) {
        setVoting(pollId)
        try {
            await api.retractVote(pollId)
            await qc.invalidateQueries({queryKey: ['committee-polls']})
        } catch (e) {
            toastError(e)
        } finally {
            setVoting(null)
        }
    }

    function toggleOption(poll: ClubPoll, optId: number) {
        if (poll.is_closed) return
        setPendingVotes(prev => {
            const current = prev[poll.id] ?? []
            if (poll.mode === 'single') {
                return {...prev, [poll.id]: [optId]}
            }
            // multi
            if (current.includes(optId)) {
                return {...prev, [poll.id]: current.filter(id => id !== optId)}
            }
            return {...prev, [poll.id]: [...current, optId]}
        })
    }

    function hasVoted(poll: ClubPoll) {
        return poll.options.some(o => o.voted_by_me)
    }

    function totalVotes(poll: ClubPoll) {
        // For single-choice: each voter contributed one vote; for multi: count unique voters roughly
        // We use max to show total participations
        return poll.options.reduce((s, o) => s + o.vote_count, 0)
    }

    const pq = search.trim().toLowerCase()
    const filteredPolls = pq
        ? (polls as ClubPoll[]).filter(p => p.title.toLowerCase().includes(pq) || (p.text ?? '').toLowerCase().includes(pq))
        : polls as ClubPoll[]

    return (
        <div style={{display: 'contents'}}>
            <div style={{display: 'contents'}}>
                {visible && filteredPolls.map(poll => {
                    const voted = hasVoted(poll)
                    const selected = pendingVotes[poll.id] ?? []
                    const maxCount = Math.max(...poll.options.map(o => o.vote_count), 1)

                    return (
                        <div key={poll.id} id={`item-poll-${poll.id}`} style={{order: order[`poll-${poll.id}`]}}
                             className={`kce-card p-4 ${poll.is_closed ? 'opacity-75' : ''}`}>
                            {/* Header */}
                            <div className="flex items-start justify-between gap-2 mb-2">
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        <p className="kce-feed-title font-bold text-ink text-sm leading-snug">{poll.title}</p>
                                        {poll.is_closed && (
                                            <span className="text-xs px-1.5 py-0.5 rounded font-bold bg-surface-2 text-muted border border-line/40">
                                                {t('committee.poll.closed')}
                                            </span>
                                        )}
                                        <span className="text-xs px-1.5 py-0.5 rounded font-bold bg-surface-2 text-muted border border-line/40">
                                            {poll.mode === 'multi' ? t('committee.poll.modeMulti') : t('committee.poll.modeSingle')}
                                        </span>
                                    </div>
                                    {poll.text && (
                                        <Markdown text={poll.text} className="kce-feed-text text-muted text-xs mt-1"/>
                                    )}
                                    {poll.created_by_name && (
                                        <p className="text-xs text-muted mt-1">
                                            {t('committee.poll.by')} {poll.created_by_name}
                                        </p>
                                    )}
                                </div>
                                {poll.can_edit && (
                                    <CardActionMenu
                                        title={poll.title}
                                        actions={[
                                            {icon: poll.is_closed ? '🔓' : '🔒',
                                                label: poll.is_closed ? t('committee.poll.reopen') : t('committee.poll.close'),
                                                onClick: () => handleToggleClose(poll)},
                                            {icon: '🗑️', label: t('action.delete'), danger: true,
                                                onClick: () => setDelId(poll.id)},
                                        ]}
                                    />
                                )}
                            </div>

                            {/* Options */}
                            <div className="flex flex-col gap-1.5 mt-3">
                                {poll.options.map(opt => {
                                    const isSelected = selected.includes(opt.id)
                                    const isMyVote = opt.voted_by_me
                                    const pct = totalVotes(poll) > 0 ? Math.round((opt.vote_count / maxCount) * 100) : 0
                                    const showResult = voted || poll.is_closed

                                    return (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            disabled={poll.is_closed || voted}
                                            onClick={() => toggleOption(poll, opt.id)}
                                            className={`kce-option relative w-full text-left rounded-lg px-3 py-2 text-sm transition overflow-hidden border ${
                                                isMyVote
                                                    ? 'border-accent bg-accent/10 text-ink'
                                                    : isSelected
                                                        ? 'border-accent-fg bg-accent/10 text-ink'
                                                        : 'border-line/40 bg-surface-2 text-muted'
                                            } ${poll.is_closed || voted ? 'cursor-default' : 'hover:border-accent-fg/60'}`}
                                        >
                                            {/* Progress bar */}
                                            {showResult && (
                                                <div
                                                    className="absolute inset-0 rounded-lg opacity-20 transition-[width,height]"
                                                    style={{
                                                        width: `${pct}%`,
                                                        background: isMyVote ? 'var(--accent)' : 'var(--accent-2)',
                                                    }}
                                                />
                                            )}
                                            <div className="relative flex items-center justify-between gap-2">
                                                <span>
                                                    {opt.date ? formatTripRange(opt.date, opt.end_date ?? null) : opt.text}
                                                    {(opt.scheduled_evening_id || opt.trip_id) && (
                                                        <span className="flex items-center gap-1 text-xs font-bold text-accent-fg">
                                                            <CalendarCheck size={14} strokeWidth={2} aria-hidden="true"/>
                                                            {t(opt.trip_id ? 'committee.poll.adoptedTrip' : 'committee.poll.adoptedEvening')}
                                                        </span>
                                                    )}
                                                </span>
                                                {showResult && (
                                                    <span className="text-xs font-bold flex-shrink-0">
                                                        {opt.vote_count} {t('committee.poll.votes')}
                                                    </span>
                                                )}
                                                {!showResult && isSelected && (
                                                    <span className="text-xs font-bold text-accent-fg flex-shrink-0">✓</span>
                                                )}
                                            </div>
                                        </button>
                                    )
                                })}
                            </div>

                            {poll.is_date_poll && poll.can_edit && adoptableOptions(poll).some(o => o.vote_count > 0) && (
                                <Button variant="secondary" size="sm" className="mt-3" onClick={() => setAdoptPoll(poll)}>
                                    <CalendarCheck size={16} strokeWidth={2} aria-hidden="true"/> {t('committee.poll.adopt')}
                                </Button>
                            )}

                            {/* Vote / Retract actions */}
                            {!poll.is_closed && (voted || selected.length > 0) && (
                                <div className="mt-3 flex gap-2">
                                    {!voted ? (
                                        <Button
                                            variant="primary" className="text-xs py-1.5 px-4"
                                            disabled={selected.length === 0 || voting === poll.id}
                                            onClick={() => handleVote(poll)}>
                                            {voting === poll.id ? t('action.saving') : t('committee.poll.vote')}
                                        </Button>
                                    ) : (
                                        <button
                                            className="kce-retract text-xs text-muted hover:text-danger-fg underline"
                                            disabled={voting === poll.id}
                                            onClick={() => handleRetract(poll.id)}>
                                            {t('committee.poll.retract')}
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>

            {/* Create sheet */}
            {addOpen && (
                <Sheet open onClose={resetForm} title={t('committee.poll.new')} onSubmit={handleCreate}>
                    <div className="flex flex-col gap-3">
                        <Field label={t('committee.poll.title')}>
                            <input
                                className="kce-input"
                                value={newTitle}
                                onChange={e => setNewTitle(e.target.value)}
                                placeholder={t('committee.poll.titlePlaceholder')}
                                autoFocus
                            />
                        </Field>
                        <MarkdownField
                            id="poll-text"
                            label={t('committee.poll.text')}
                            value={newText}
                            onChange={setNewText}
                            rows={3}
                            placeholder={t('committee.poll.text')}
                        />
                        <Field label={t('committee.poll.kind')}>
                            <ModeToggle value={newKind} onChange={v => changeKind(v as 'text' | 'date')} options={[
                                {value: 'text', label: t('committee.poll.kindText')},
                                {value: 'date', label: t('committee.poll.kindDate')},
                            ]}/>
                        </Field>
                        <Field label={t('committee.poll.mode')}>
                            <div className="flex gap-2">
                                {(['single', 'multi'] as const).map(m => (
                                    <button
                                        key={m}
                                        type="button"
                                        className={`flex-1 py-2 rounded-lg text-xs font-bold border transition ${
                                            newMode === m
                                                ? 'bg-accent text-on-accent border-accent'
                                                : 'bg-surface-2 text-muted border-line/40'
                                        }`}
                                        onClick={() => setNewMode(m)}>
                                        {m === 'single' ? t('committee.poll.modeSingle') : t('committee.poll.modeMulti')}
                                    </button>
                                ))}
                            </div>
                        </Field>
                        <Field label={t('committee.poll.options')}>
                            {newKind === 'date' ? (
                                <DatePollFields rows={newDates} multiDay={newMultiDay}
                                                onRows={setNewDates} onMultiDay={setNewMultiDay}/>
                            ) : <div className="flex flex-col gap-2">
                                {newOptions.map((opt, i) => (
                                    <div key={i} className="flex gap-2">
                                        <input
                                            className="kce-input flex-1"
                                            value={opt}
                                            onChange={e => setNewOptions(prev => prev.map((o, j) => j === i ? e.target.value : o))}
                                            placeholder={`${t('committee.poll.optionPlaceholder')} ${i + 1}`}
                                        />
                                        {newOptions.length > 2 && (
                                            <button
                                                type="button"
                                                aria-label={`${t('action.delete')}: ${t('committee.poll.optionPlaceholder')} ${i + 1}`}
                                                className="text-muted hover:text-danger-fg text-lg leading-none px-2"
                                                onClick={() => setNewOptions(prev => prev.filter((_, j) => j !== i))}>
                                                ×
                                            </button>
                                        )}
                                    </div>
                                ))}
                                <button
                                    type="button"
                                    className="text-xs text-accent-fg hover:text-accent-fg text-left py-1"
                                    onClick={() => setNewOptions(prev => [...prev, ''])}>
                                    {t('committee.poll.addOption')}
                                </button>
                            </div>}
                        </Field>
                        {!optionsValid && (
                            <p className="text-xs text-danger-fg">
                                {t(newKind === 'date' ? 'committee.poll.minDates' : 'committee.poll.minOptions')}
                            </p>
                        )}
                        <Button
                            type="submit"
                            variant="primary" block
                            disabled={!newTitle.trim() || !optionsValid || saving}>
                            {saving ? t('action.saving') : t('action.save')}
                        </Button>
                    </div>
                </Sheet>
            )}

            {adoptPoll && (
                <AdoptDateSheet poll={adoptPoll} canCreateTrip={canWrite} onClose={() => setAdoptPoll(null)}/>
            )}

            {/* Delete confirm */}
            {delId !== null && (
                <Sheet open onClose={() => setDelId(null)} title={t('action.delete')}>
                    <div className="flex flex-col gap-3">
                        <p className="text-muted text-sm">{t('committee.poll.deleteConfirm')}</p>
                        <Button variant="primary" block style={{background: 'var(--danger)', color: 'var(--on-danger)'}}
                                onClick={() => handleDelete(delId)}>
                            {t('action.confirmDelete')}
                        </Button>
                    </div>
                </Sheet>
            )}
        </div>
    )
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export function CommitteePage() {
    const t = useT()
    const user = useAppStore(s => s.user)
    const regularMembers = useAppStore(s => s.regularMembers)
    // `tab` doubles as the post-type filter of the single feed ('all' = everything).
    const [tab, setTab] = useHashTab<'all' | 'announcements' | 'trips' | 'polls' | 'documents'>('all', ['all', 'announcements', 'trips', 'polls', 'documents'])
    const [deepLink, setDeepLink] = useState<DeepLink | null>(null)
    const [search, setSearch] = useState('')
    const [adding, setAdding] = useState<FeedKind | null>(null)
    const [menuOpen, setMenuOpen] = useState(false)
    const hashVersion = useDeepLinkVersion()

    // User can write if they are admin OR their regular member has is_committee=true
    const myMember = regularMembers.find(m => m.id === user?.regular_member_id)
    const canWrite = isAdmin(user) || !!myMember?.is_committee

    // Same query keys as the item components, so these share the cache (no extra requests).
    const {data: announcements = [], isLoading: l1} = useQuery({queryKey: ['committee-announcements'], queryFn: api.listAnnouncements})
    const {data: scheduled = []} = useQuery({queryKey: ['scheduled-announcements'], queryFn: api.listScheduledAnnouncements})
    const {data: trips = [], isLoading: l2} = useQuery({queryKey: ['committee-trips'], queryFn: api.listTrips})
    const {data: polls = [], isLoading: l3} = useQuery({queryKey: ['committee-polls'], queryFn: api.listPolls})
    const {data: docData, isLoading: l4} = useQuery({queryKey: ['club-documents'], queryFn: api.listClubDocuments})
    const documents: ClubDocument[] = docData?.documents ?? []

    // Parse deep-link params (on mount and whenever the router search changes)
    useEffect(() => {
        const params = getHashParams()
        const itemId = params.get('item')
        if (!itemId) return
        const commentId = params.get('comment')
        setDeepLink({
            kind: tab === 'trips' ? 'trip' : tab === 'polls' ? 'poll' : 'announcement',
            itemId: parseInt(itemId, 10),
            commentId: commentId ? parseInt(commentId, 10) : null,
        })
        clearHashParams()
    }, [hashVersion]) // eslint-disable-line react-hooks/exhaustive-deps

    // One chronological feed (newest first): the item components render their cards with a CSS
    // `order` taken from this ranking, so announcements, polls, trips and documents interleave.
    const order = useMemo(() => {
        // Newest first by last change (falls back to the creation date).
        const ts = (x: {created_at: string | null; updated_at?: string | null}) =>
            Date.parse(x.updated_at ?? x.created_at ?? '') || 0
        const docTs = (d: ClubDocument) =>
            Date.parse(d.uploaded_at ?? d.decision_date ?? d.effective_date ?? '') || 0
        const all = [
            ...(announcements as ClubAnnouncement[]).map(a => ({key: `announcement-${a.id}`, ts: ts(a)})),
            ...(trips as ClubTrip[]).map(x => ({key: `trip-${x.id}`, ts: ts(x)})),
            ...(polls as ClubPoll[]).map(p => ({key: `poll-${p.id}`, ts: ts(p)})),
            ...documents.map(d => ({key: `document-${d.id}`, ts: docTs(d)})),
        ].sort((a, b) => b.ts - a.ts)
        return Object.fromEntries(all.map((x, i) => [x.key, i]))
    }, [announcements, trips, polls, documents])

    const FILTERS = [
        {id: 'all', label: t('home.filter.all')},
        {id: 'announcements', label: t('committee.tab.announcements')},
        {id: 'polls', label: t('committee.tab.polls')},
        {id: 'trips', label: t('committee.tab.trips')},
        {id: 'documents', label: t('nav.documents')},
    ] as const

    const loading = l1 || l2 || l3 || l4
    const sq = search.trim().toLowerCase()
    const wrappedYear = useWrappedNewsYear(!!user?.regular_member_id)
    const showWrapped = wrappedYear != null && tab === 'all' && !sq
    const match = (...fields: (string | null)[]) => !sq || fields.some(f => (f ?? '').toLowerCase().includes(sq))
    const filteredDocs = documents.filter(d => match(d.title, d.summary, d.change_summary))
    const empty =
        (tab !== 'all' && tab !== 'announcements' ? 0 : [...announcements, ...scheduled].filter(a => match(a.title, a.text)).length) +
        (tab !== 'all' && tab !== 'trips' ? 0 : (trips as ClubTrip[]).filter(x => match(x.destination, x.note)).length) +
        (tab !== 'all' && tab !== 'polls' ? 0 : (polls as ClubPoll[]).filter(p => match(p.title, p.text)).length) +
        (tab !== 'all' && tab !== 'documents' ? 0 : filteredDocs.length) === 0
    const common = {canWrite, search, setSearch, order}
    const shown = (k: typeof tab) => tab === 'all' || tab === k

    return (
        <div style={{position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column'}}>
            {/* Header */}
            <div className="flex-shrink-0 px-4 pt-3 pb-0">
                {/* One line instead of a second strip below the section navigation */}
                <div className="mb-2 border-b border-line/70 pb-1">
                    <AreaPicker label={t('committee.pick')} items={FILTERS} value={tab} onChange={setTab}/>
                </div>
                <div className="flex items-center gap-2 mb-2">
                    <input
                        className="kce-input flex-1 min-w-0"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder={t('committee.search')}
                        aria-label={t('committee.search')}
                    />
                    <AddButton iconOnly label={t('committee.new')} onClick={() => setMenuOpen(true)}/>
                </div>
            </div>

            <div className="page-scroll px-4 pb-24">
                {loading && <SkeletonRows rows={4}/>}
                {!loading && empty && !showWrapped && <p className="py-3 text-sm text-muted">{t(sq ? 'search.noResults' : 'committee.none')}</p>}
                <div className="kce-feed flex flex-col gap-3">
                    {showWrapped && <WrappedLauncher year={wrappedYear} news style={{order: -1}}/>}
                    <AnnouncementsTab {...common} visible={shown('announcements')}
                        addOpen={adding === 'announcement'} setAddOpen={v => setAdding(v ? 'announcement' : null)}
                        deepLink={deepLink?.kind === 'announcement' ? deepLink : null}
                        onDeepLinkHandled={() => setDeepLink(null)}/>
                    <PollsTab {...common} visible={shown('polls')}
                        addOpen={adding === 'poll'} setAddOpen={v => setAdding(v ? 'poll' : null)}
                        deepLink={deepLink?.kind === 'poll' ? deepLink : null}
                        onDeepLinkHandled={() => setDeepLink(null)}/>
                    <TripsTab {...common} visible={shown('trips')}
                        addOpen={adding === 'trip'} setAddOpen={v => setAdding(v ? 'trip' : null)}
                        deepLink={deepLink?.kind === 'trip' ? deepLink : null}
                        onDeepLinkHandled={() => setDeepLink(null)}/>
                    {shown('documents') && filteredDocs.map(doc => {
                        const dateStr = doc.uploaded_at ?? doc.decision_date ?? doc.effective_date
                        const summary = doc.change_summary || doc.summary
                        return (
                            <button
                                key={`document-${doc.id}`}
                                type="button"
                                style={{order: order[`document-${doc.id}`] ?? 0}}
                                onClick={() => router.navigate({to: '/documents', search: {item: doc.id}}).catch(() => {})}
                                className="kce-card p-3.5 text-left w-full flex items-center gap-3 active:opacity-80"
                            >
                                <span className="text-xl flex-shrink-0" aria-hidden="true">📄</span>
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="kce-feed-title text-sm font-bold text-ink truncate">{doc.title}</span>
                                        {dateStr && (
                                            <span className="text-xs text-muted flex-shrink-0">
                                                {fDateTime(dateStr)}
                                            </span>
                                        )}
                                    </div>
                                    {summary && (
                                        <p className="kce-feed-text text-xs text-muted mt-1 line-clamp-2"><InlineMarkdown text={summary}/></p>
                                    )}
                                </div>
                                <ChevronRight size={16} className="text-muted flex-shrink-0" aria-hidden="true"/>
                            </button>
                        )
                    })}
                </div>
            </div>

            {menuOpen && (
                <Sheet open onClose={() => setMenuOpen(false)} title={t('committee.new')}>
                    <div className="flex flex-col gap-2">
                        {([
                            ['announcement', '📣', 'committee.announcement.add'],
                            ['poll', '🗳️', 'committee.poll.add'],
                            ['trip', '🚌', 'committee.trip.add'],
                        ] as const).filter(([k]) => k !== 'trip' || canWrite).map(([k, icon, label]) => (
                            <Button key={k} variant="secondary" block
                                    onClick={() => {setMenuOpen(false); setAdding(k)}}>
                                {icon} {t(label)}
                            </Button>
                        ))}
                    </div>
                </Sheet>
            )}
        </div>
    )
}
