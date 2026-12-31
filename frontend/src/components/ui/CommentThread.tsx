import {useState, useRef} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import EmojiPicker, {EmojiClickData, Theme} from 'emoji-picker-react'
import {createPortal} from 'react-dom'
import {useEffect} from 'react'
import {Pencil, SendHorizontal, SmilePlus, Trash2, X, MessageCircle, ChevronDown} from 'lucide-react'
import {flashDeepLinkTarget} from '@/hooks/useDeepLink.ts'
import {api} from '@/api/client'
import {isAdmin, useAppStore} from '@/store/app'
import {useT} from '@/i18n'
import {toastError} from '@/utils/error'
import {MediaUploadButton} from '@/components/ui/MediaUploadButton'
import {ReactionPill} from '@/components/ui/ReactionPill'
import {ZoomableImage} from '@/components/ui/ZoomableImage'
import type {Comment} from '@/types'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {Button} from '@/components/ui/Button.tsx'
import {Markdown} from '@/components/ui/Markdown.tsx'

const PICKER_W = 300
const PICKER_H = 380

function fRelTime(isoStr: string): string {
    const diff = Date.now() - new Date(isoStr).getTime()
    const mins = Math.floor(diff / 60000)
    if (mins < 1) return 'gerade eben'
    if (mins < 60) return `vor ${mins} Min`
    const hours = Math.floor(mins / 60)
    if (hours < 24) return `vor ${hours} Std`
    const days = Math.floor(hours / 24)
    if (days < 7) return `vor ${days} T`
    return new Date(isoStr).toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit'})
}

export function Avatar({src, name, size = 28}: {src: string | null; name: string | null; size?: number}) {
    const initial = name ? name.slice(0, 1).toUpperCase() : '?'
    if (src) {
        return (
            <img
                src={src}
                alt=""
                className="rounded-full object-cover flex-shrink-0 border border-line/30"
                style={{width: size, height: size}}
            />
        )
    }
    return (
        <div
            className="rounded-full bg-surface-2 flex items-center justify-center flex-shrink-0 text-muted font-bold border border-line/30"
            style={{width: size, height: size, fontSize: Math.round(size * 0.42)}}
        >
            {initial}
        </div>
    )
}

function ReactionPicker({onPick}: {onPick: (emoji: string) => void}) {
    const t = useT()
    const [open, setOpen] = useState(false)
    const [pos, setPos] = useState({top: 0, left: 0})
    const btnRef = useRef<HTMLButtonElement>(null)
    const pickerRef = useRef<HTMLDivElement>(null)

    function openPicker() {
        if (!btnRef.current) return
        const rect = btnRef.current.getBoundingClientRect()
        const spaceAbove = rect.top
        const spaceBelow = window.innerHeight - rect.bottom
        const top = spaceAbove >= PICKER_H + 8 || spaceAbove > spaceBelow
            ? rect.top - PICKER_H - 8
            : rect.bottom + 8
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - PICKER_W - 8))
        setPos({top, left})
        setOpen(true)
    }

    useEffect(() => {
        if (!open) return
        function onMouseDown(e: MouseEvent) {
            const t = e.target as Node
            if (!btnRef.current?.contains(t) && !pickerRef.current?.contains(t)) setOpen(false)
        }
        function onScroll(e: Event) {
            if (pickerRef.current?.contains(e.target as Node)) return
            setOpen(false)
        }
        document.addEventListener('mousedown', onMouseDown)
        document.addEventListener('scroll', onScroll, true)
        return () => {
            document.removeEventListener('mousedown', onMouseDown)
            document.removeEventListener('scroll', onScroll, true)
        }
    }, [open])

    return (
        <>
            <button
                ref={btnRef}
                type="button"
                className="text-muted hover:text-ink transition-colors leading-none px-1 py-0.5 rounded"
                onClick={openPicker}
                aria-label={t('comment.reaction.pick')}
            >
                <SmilePlus size={14} strokeWidth={2} aria-hidden="true"/>
            </button>
            {open && createPortal(
                <div ref={pickerRef} style={{position: 'fixed', top: pos.top, left: pos.left, zIndex: 9999}}>
                    <EmojiPicker
                        onEmojiClick={(data: EmojiClickData) => {onPick(data.emoji); setOpen(false)}}
                        theme={Theme.DARK}
                        height={PICKER_H}
                        width={PICKER_W}
                        searchDisabled
                        skinTonesDisabled
                        previewConfig={{showPreview: false}}
                    />
                </div>,
                document.body,
            )}
        </>
    )
}

function flattenAllComments(comments: Comment[]): {comment: Comment; depth: number}[] {
    const result: {comment: Comment; depth: number}[] = []
    for (const root of comments) {
        result.push({comment: root, depth: 0})
        // Collect all nested replies recursively, then sort by creation time
        const replies: Comment[] = []
        function collectReplies(list: Comment[]) {
            for (const r of list) {
                replies.push(r)
                if (r.replies?.length) collectReplies(r.replies)
            }
        }
        collectReplies(root.replies ?? [])
        replies.sort((a, b) => {
            if (!a.created_at || !b.created_at) return 0
            return new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        })
        for (const reply of replies) {
            result.push({comment: reply, depth: 1})
        }
    }
    return result
}

export interface CommentVersion {label: string; current: boolean}

interface Props {
    parentType: 'highlight' | 'announcement' | 'trip' | 'sticker' | 'roadmap' | 'document'
    parentId: number
    /** Threads spanning several versions: the version a comment was written on, shown as a badge. */
    versionOf?: (parentId: number) => CommentVersion | undefined
    placeholder?: string
    /** Controlled mode: when provided, the built-in toggle button is hidden */
    open?: boolean
    onOpenChange?: (v: boolean) => void
    /** Deep-link: scroll to + flash this specific comment once the thread opens and data loads. */
    highlightCommentId?: number
    onHighlightHandled?: () => void
}

function CommentItem({
    comment,
    onDeleted,
    onReacted,
    onReply,
    version,
    depth = 0,
}: {
    comment: Comment
    onDeleted: () => void
    onReacted: () => void
    onReply?: (comment: Comment) => void
    version?: CommentVersion
    depth?: number
}) {
    const t = useT()
    const {user} = useAppStore()
    const isOwn = comment.created_by_id === user?.id
    const canDelete = isOwn || isAdmin(user)
    const [confirmDelete, setConfirmDelete] = useState(false)
    const [editing, setEditing] = useState(false)
    const [editText, setEditText] = useState(comment.text ?? '')
    const [editMediaUrl, setEditMediaUrl] = useState<string | null>(comment.media_url)

    const heartReaction = comment.reactions.find(r => r.emoji === '❤️')
    const otherReactions = comment.reactions.filter(r => r.emoji !== '❤️')

    async function handleDelete() {
        try {
            await api.deleteComment(comment.id)
            onDeleted()
        } catch (e) {
            toastError(e)
        }
    }

    async function handleReaction(emoji: string) {
        try {
            await api.toggleReaction(comment.id, emoji)
            onReacted()
        } catch (e) {
            toastError(e)
        }
    }

    async function handleSaveEdit() {
        if (!editText.trim() && !editMediaUrl) return
        try {
            await api.editComment(comment.id, editText.trim() || null, editMediaUrl)
            setEditing(false)
            onReacted()
        } catch (e) {
            toastError(e)
        }
    }

    return (
        <div id={`comment-${comment.id}`} className={depth > 0 ? 'pl-4 border-l-2 border-line/20' : ''}>
            <div className="flex gap-2">
                <Avatar src={comment.created_by_avatar} name={comment.created_by_name} size={28}/>

                <div className="flex-1 min-w-0">
                    {/* Bubble + heart */}
                    <div className="flex items-start gap-1">
                        <div className="flex-1 min-w-0 bg-surface-2 rounded-2xl rounded-tl-sm px-3 py-2">
                            <span className="text-xs font-bold text-ink">
                                {comment.created_by_name || t('comment.unknown')}
                            </span>
                            {version && (
                                <span data-testid="comment-version"
                                      className={`ml-1.5 text-xs px-1.5 py-0.5 rounded-full border whitespace-nowrap ${version.current ? 'border-accent-fg text-ink' : 'border-line text-muted'}`}>
                                    {version.label}
                                </span>
                            )}

                            {editing ? (
                                <div className="flex flex-col gap-1.5 mt-1.5">
                                    <div className="flex gap-1.5 items-start">
                                        <textarea
                                            rows={2}
                                            className="kce-input flex-1 py-1 resize-none"
                                            value={editText}
                                            onChange={e => setEditText(e.target.value)}
                                            autoFocus
                                            onKeyDown={e => {
                                                if (e.key === 'Enter' && !e.shiftKey) {e.preventDefault(); handleSaveEdit()}
                                                if (e.key === 'Escape') setEditing(false)
                                            }}
                                        />
                                        <MediaUploadButton
                                            value={editMediaUrl}
                                            onUploaded={setEditMediaUrl}
                                            onRemove={() => setEditMediaUrl(null)}
                                        />
                                    </div>
                                    <div className="flex gap-1.5">
                                        <Button type="button" variant="primary" size="xs"
                                                disabled={!editText.trim() && !editMediaUrl}
                                                onClick={handleSaveEdit}>
                                            {t('action.save')}
                                        </Button>
                                        <Button type="button" variant="secondary" size="xs"
                                                onClick={() => {setEditing(false); setEditText(comment.text ?? ''); setEditMediaUrl(comment.media_url)}}>
                                            {t('action.cancel')}
                                        </Button>
                                    </div>
                                </div>
                            ) : (
                                <>
                                    {comment.media_url && (
                                        <ZoomableImage
                                            src={comment.media_url}
                                            className="mt-1.5 rounded-xl max-h-48 max-w-full object-contain"
                                        />
                                    )}
                                    {comment.text && (
                                        <Markdown text={comment.text} className="text-xs text-ink/90 mt-0.5"/>
                                    )}
                                </>
                            )}
                        </div>

                        {/* Heart reaction — right side, vertically centered */}
                        {!editing && (
                            <ReactionPill
                                className="flex flex-col items-center justify-center gap-0.5 self-center px-0.5 flex-shrink-0 min-w-[28px]"
                                onClick={() => handleReaction('❤️')}
                                allReactions={comment.reactions}
                                label={heartReaction?.reacted_by_me ? t('comment.reaction.remove') : t('comment.reaction.add')}
                            >
                                <span className={`text-base leading-none transition-colors ${heartReaction?.reacted_by_me ? 'text-danger-fg' : 'text-line hover:text-danger-fg/60'}`}>
                                    {heartReaction?.reacted_by_me ? '❤️' : '🤍'}
                                </span>
                                {heartReaction && heartReaction.count > 0 && (
                                    <span className="text-xs text-muted leading-none">{heartReaction.count}</span>
                                )}
                            </ReactionPill>
                        )}
                    </div>

                    {/* Action row */}
                    {!editing && (
                        <div className="flex items-center gap-2.5 mt-1 ml-1 flex-wrap">
                            {comment.created_at && (
                                <span className="text-xs text-muted">{fRelTime(comment.created_at)}</span>
                            )}
                            {comment.edited_at && (
                                <span className="text-xs text-muted italic">· {t('comment.edited')}</span>
                            )}
                            {/* Show Antworten at any depth — reply always posts flat to the thread */}
                            {onReply && (
                                <button type="button"
                                        className="text-xs font-semibold text-muted hover:text-ink transition-colors"
                                        onClick={() => onReply(comment)}>
                                    {t('comment.reply')}
                                </button>
                            )}
                            {isOwn && (
                                <button type="button"
                                        className="text-xs font-semibold text-muted hover:text-ink transition-colors flex items-center gap-1"
                                        onClick={() => {setEditing(true); setEditText(comment.text ?? ''); setEditMediaUrl(comment.media_url)}}>
                                    <Pencil size={12} strokeWidth={2.5} aria-hidden="true"/>
                                    {t('action.edit')}
                                </button>
                            )}
                            {canDelete && !confirmDelete && (
                                <button type="button"
                                        className="text-xs font-semibold text-muted hover:text-danger-fg transition-colors flex items-center gap-1"
                                        onClick={() => setConfirmDelete(true)}>
                                    <Trash2 size={12} strokeWidth={2.5} aria-hidden="true"/>
                                    {t('action.delete')}
                                </button>
                            )}
                            {confirmDelete && (
                                <>
                                    <button type="button"
                                            className="text-xs text-danger-fg font-bold px-1 py-0.5 rounded hover:bg-danger/10"
                                            onClick={handleDelete}>
                                        {t('action.confirmDelete')}
                                    </button>
                                    <button type="button"
                                            className="text-xs text-muted px-1 py-0.5 rounded"
                                            onClick={() => setConfirmDelete(false)}>
                                        {t('action.cancel')}
                                    </button>
                                </>
                            )}
                            {/* Other emoji reactions as small pills */}
                            {otherReactions.map(r => (
                                <ReactionPill
                                    key={r.emoji}
                                    onClick={() => handleReaction(r.emoji)}
                                    allReactions={comment.reactions}
                                    className={[
                                        'text-sm px-1.5 py-0.5 rounded-full border leading-none transition-colors',
                                        r.reacted_by_me
                                            ? 'border-accent-fg bg-accent/20 text-ink'
                                            : 'border-line text-muted hover:border-accent-fg/50',
                                    ].join(' ')}
                                    label={`${r.emoji} — ${r.reacted_by_me ? t('comment.reaction.remove') : t('comment.reaction.add')}`}
                                >
                                    {r.emoji} {r.count}
                                </ReactionPill>
                            ))}
                            <ReactionPicker onPick={emoji => handleReaction(emoji)}/>
                        </div>
                    )}
                </div>
            </div>

        </div>
    )
}

export function CommentThread({parentType, parentId, open: controlledOpen, onOpenChange, highlightCommentId, onHighlightHandled, versionOf, placeholder}: Props) {
    const t = useT()
    const qc = useQueryClient()
    const {user} = useAppStore()
    const isControlled = controlledOpen !== undefined
    const [internalOpen, setInternalOpen] = useState(false)
    const open = isControlled ? (controlledOpen ?? false) : internalOpen
    const setOpen = (v: boolean) => {
        if (isControlled) onOpenChange?.(v)
        else setInternalOpen(v)
    }

    // Auto-open when a specific comment is targeted via deep link (uncontrolled mode)
    useEffect(() => {
        if (highlightCommentId && !isControlled && !internalOpen) setInternalOpen(true)
    }, [highlightCommentId]) // eslint-disable-line react-hooks/exhaustive-deps

    const [text, setText] = useState('')
    const [mediaUrl, setMediaUrl] = useState<string | null>(null)
    const [replyTo, setReplyTo] = useState<Comment | null>(null)
    const [saving, setSaving] = useState(false)
    const inputRef = useRef<HTMLTextAreaElement>(null)

    const queryKey = ['comments', parentType, parentId]
    const {data: comments = [], isLoading} = useQuery({
        queryKey,
        queryFn: () => api.listComments(parentType, parentId),
        staleTime: 30000,
    })

    const feedKey = parentType === 'announcement' ? ['announcements']
        : parentType === 'trip' ? ['trips']
        : parentType === 'sticker' ? ['stickers']
        : null

    function invalidate() {
        qc.invalidateQueries({queryKey})
        if (feedKey) qc.invalidateQueries({queryKey: feedKey})
    }

    // Scroll to + flash the specific comment once thread is open and data loaded;
    // also flash the parent item card so the context is visible.
    const flashedCommentRef = useRef<number | null>(null)
    useEffect(() => {
        if (!highlightCommentId || !open || comments.length === 0) return
        if (flashedCommentRef.current === highlightCommentId) return
        flashedCommentRef.current = highlightCommentId
        onHighlightHandled?.()
        return flashDeepLinkTarget(`comment-${highlightCommentId}`, {delay: 100, duration: 2000})
    }, [highlightCommentId, open, comments.length]) // eslint-disable-line react-hooks/exhaustive-deps

    function handleReply(comment: Comment) {
        // Always display the actual comment clicked as reply target
        setReplyTo(comment)
        const name = comment.created_by_name || t('comment.unknown')
        // Set directly (not prepend) to avoid duplicate @handle on repeated clicks
        setText(`@${name} `)
        setOpen(true)
        setTimeout(() => inputRef.current?.focus(), 150)
    }

    async function handleAdd() {
        if ((!text.trim() && !mediaUrl) || saving) return
        setSaving(true)
        try {
            await api.addComment(parentType, parentId, text.trim(), mediaUrl ?? undefined, replyTo?.id)
            setText('')
            setMediaUrl(null)
            setReplyTo(null)
            await qc.invalidateQueries({queryKey})
            if (feedKey) qc.invalidateQueries({queryKey: feedKey})
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    function countComments(list: Comment[]): number {
        return list.reduce((sum, c) => sum + 1 + countComments(c.replies ?? []), 0)
    }
    const totalCount = countComments(comments)
    const canSubmit = (text.trim() || mediaUrl) && !saving

    return (
        <div className="mt-2">
            {/* Built-in toggle — hidden in controlled mode (caller renders it) */}
            {!isControlled && (
                <button
                    type="button"
                    onClick={() => {
                        setOpen(!open)
                        if (!open) setTimeout(() => inputRef.current?.focus(), 150)
                    }}
                    className="flex items-center gap-1.5 text-sm text-muted hover:text-ink transition-colors"
                    aria-expanded={open}
                    aria-label={`${open ? t('comment.collapse') : t('comment.show')} (${totalCount})`}
                >
                    <MessageCircle size={16} strokeWidth={2} aria-hidden="true"/>
                    <span>({totalCount})</span>
                    <ChevronDown size={14} strokeWidth={2} aria-hidden="true" className={open ? 'rotate-180' : ''}/>
                </button>
            )}

            {open && (
                <div className="mt-3 flex flex-col gap-3">
                    {isLoading && <SkeletonRows rows={2}/>}
                    {!isLoading && comments.length === 0 && (
                        <p className="text-xs text-muted italic pl-1">{t('comment.none')}</p>
                    )}
                    {flattenAllComments(comments).map(({comment: c, depth}) => (
                        <CommentItem
                            key={c.id}
                            comment={c}
                            onDeleted={invalidate}
                            onReacted={invalidate}
                            onReply={handleReply}
                            version={versionOf?.(c.parent_id)}
                            depth={depth}
                        />
                    ))}

                    {/* New comment input */}
                    <div className="flex flex-col gap-1.5">
                        {replyTo && (
                            <div className="flex items-center gap-1 text-xs text-muted pl-9">
                                <span>↩ {t('comment.replyingTo')} <strong className="text-ink/80">{replyTo.created_by_name || t('comment.unknown')}</strong></span>
                                <button type="button" className="hover:text-ink ml-1 p-1 -m-1"
                                        aria-label={t('action.cancel')}
                                        onClick={() => {setReplyTo(null); setText('')}}>
                                    <X size={14} strokeWidth={2.5} aria-hidden="true"/>
                                </button>
                            </div>
                        )}
                        <div className="flex items-center gap-2">
                            <Avatar src={user?.avatar ?? null} name={user?.name ?? null} size={28}/>
                            <div className="flex-1 flex items-center bg-surface-2 rounded-2xl border border-line/40 px-3 gap-1.5 min-w-0"
                                 style={{paddingTop: '6px', paddingBottom: '6px'}}>
                                <textarea
                                    ref={inputRef}
                                    rows={1}
                                    className="flex-1 bg-transparent text-ink outline-none placeholder:text-muted min-w-0 resize-none"
                                    value={text}
                                    onChange={e => setText(e.target.value)}
                                    placeholder={replyTo ? `@${replyTo.created_by_name || ''}…` : placeholder ?? t('comment.placeholder')}
                                    onKeyDown={e => {
                                        if (e.key === 'Enter' && !e.shiftKey) {
                                            e.preventDefault()
                                            handleAdd()
                                        }
                                    }}
                                />
                                <MediaUploadButton
                                    value={mediaUrl}
                                    onUploaded={setMediaUrl}
                                    onRemove={() => setMediaUrl(null)}
                                />
                                <button
                                    type="button"
                                    className={`leading-none transition-colors flex-shrink-0 p-1 -m-1 ${canSubmit ? 'text-accent-fg hover:text-accent-fg/80' : 'text-muted'}`}
                                    disabled={!canSubmit}
                                    aria-label={t('comment.send')}
                                    onClick={handleAdd}
                                >
                                    <SendHorizontal size={18} strokeWidth={2} aria-hidden="true"/>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
