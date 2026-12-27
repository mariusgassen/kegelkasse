import {useMemo, useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {Check, Crown, Lock, Sparkles, X} from 'lucide-react'
import {api} from '@/api/client'
import {useT} from '@/i18n'
import {useKingTips} from '@/hooks/useClub.ts'
import {useAppStore} from '@/store/app'
import {Button} from '@/components/ui/Button.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {showToast} from '@/components/ui/Toast.tsx'
import {toastError} from '@/utils/error.ts'
import {MeBadge} from '@/components/ui/MemberBadges.tsx'
import type {Evening, KingPredictionContext} from '@/types.ts'

interface Candidate {
    id: number
    name: string
    isMe: boolean
}

function useKingCandidates(evening?: Evening | null): Candidate[] {
    const regularMembers = useAppStore(s => s.regularMembers)
    const myMemberId = useAppStore(s => s.user?.regular_member_id ?? null)

    return useMemo(() => {
        const byId = new Map<number, Candidate>()
        for (const m of regularMembers) {
            if (!m.is_active || m.is_guest || m.deactivated_at) continue
            byId.set(m.id, {
                id: m.id,
                name: m.nickname || m.name,
                isMe: myMemberId === m.id,
            })
        }
        if (evening) {
            for (const p of evening.players) {
                if (p.regular_member_id == null || byId.has(p.regular_member_id)) continue
                byId.set(p.regular_member_id, {
                    id: p.regular_member_id,
                    name: p.nickname || p.name,
                    isMe: myMemberId === p.regular_member_id,
                })
            }
        }
        return [...byId.values()].sort((a, b) => (
            a.isMe === b.isMe ? a.name.localeCompare(b.name) : a.isMe ? -1 : 1
        ))
    }, [regularMembers, evening, myMemberId])
}

function isConflictError(err: unknown): boolean {
    return typeof err === 'object' && err !== null && 'status' in err && (err as { status?: number }).status === 409
}

function useKingPredictionQuery(params: {
    eveningId?: number | null
    scheduledEveningId?: number | null
    enabled?: boolean
}) {
    const {eveningId, scheduledEveningId, enabled = true} = params
    const isRealEvening = eveningId != null && eveningId > 0
    const isSchedule = !isRealEvening && scheduledEveningId != null && scheduledEveningId > 0
    const queryKey = isRealEvening
        ? ['king-prediction', 'evening', eveningId]
        : ['king-prediction', 'schedule', scheduledEveningId]

    const query = useQuery({
        queryKey,
        queryFn: () => isRealEvening
            ? api.getEveningKingPrediction(eveningId as number)
            : api.getScheduleKingPrediction(scheduledEveningId as number),
        enabled: enabled && (isRealEvening || isSchedule),
        staleTime: 15_000,
    })

    return {query, queryKey, isRealEvening}
}

interface SheetProps {
    open: boolean
    onClose: () => void
    eveningId?: number | null
    scheduledEveningId?: number | null
    evening?: Evening | null
    title?: string
}

/**
 * Bottom sheet for placing, changing, or reviewing Königs-Tippspiel predictions.
 */
export function KingPredictionSheet({
    open,
    onClose,
    eveningId,
    scheduledEveningId,
    evening,
    title,
}: SheetProps) {
    const t = useT()
    const qc = useQueryClient()
    const myMemberId = useAppStore(s => s.user?.regular_member_id ?? null)
    const candidates = useKingCandidates(evening)
    const [busy, setBusy] = useState(false)
    const {query, queryKey, isRealEvening} = useKingPredictionQuery({
        eveningId,
        scheduledEveningId,
        enabled: open,
    })
    const ctx = query.data

    async function handleMutationError(err: unknown) {
        if (isConflictError(err)) {
            await qc.invalidateQueries({queryKey})
            await qc.invalidateQueries({queryKey: ['schedule']})
            showToast(t('kingTip.lockedNotice'), 'error')
            return
        }
        toastError(err)
    }

    async function handlePick(memberId: number) {
        if (busy || (!isRealEvening && !scheduledEveningId)) return
        setBusy(true)
        try {
            const next = isRealEvening
                ? await api.setEveningKingPrediction(eveningId as number, memberId)
                : await api.setScheduleKingPrediction(scheduledEveningId as number, memberId)
            qc.setQueryData<KingPredictionContext>(queryKey, next)
            await qc.invalidateQueries({queryKey: ['schedule']})
            showToast(t('kingTip.saved'))
            onClose()
        } catch (err) {
            await handleMutationError(err)
        } finally {
            setBusy(false)
        }
    }

    async function handleClear() {
        if (busy || (!isRealEvening && !scheduledEveningId)) return
        setBusy(true)
        try {
            const next = isRealEvening
                ? await api.deleteEveningKingPrediction(eveningId as number)
                : await api.deleteScheduleKingPrediction(scheduledEveningId as number)
            qc.setQueryData<KingPredictionContext>(queryKey, next)
            await qc.invalidateQueries({queryKey: ['schedule']})
            showToast(t('kingTip.cleared'))
        } catch (err) {
            await handleMutationError(err)
        } finally {
            setBusy(false)
        }
    }

    return (
        <Sheet open={open} onClose={onClose} title={title || t('kingTip.title')}>
            <div className="space-y-3" data-testid="king-prediction-sheet">
                <p className="text-xs text-muted">{t('kingTip.subtitle').replace('{pts}', String(ctx?.points_per_hit ?? 3))}</p>

                {query.isLoading && <p className="text-sm text-muted py-2">{t('action.loading')}</p>}

                {ctx && !ctx.locked && (
                    <>
                        {ctx.my_prediction && (
                            <div className="rounded-xl border border-accent/40 bg-accent-tint px-3 py-2 flex items-center justify-between gap-2">
                                <span className="text-sm font-bold text-accent-fg truncate">
                                    👑 {t('kingTip.yourPick').replace('{name}', ctx.my_prediction.predicted_name)}
                                </span>
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleClear()}
                                    aria-label={t('kingTip.clear')}
                                    className="w-11 h-11 -mr-1 rounded-full flex items-center justify-center text-accent-fg active:opacity-70 flex-shrink-0"
                                >
                                    <X size={16} strokeWidth={2.2} aria-hidden="true"/>
                                </button>
                            </div>
                        )}

                        {myMemberId == null ? (
                            <p className="text-sm text-muted">{t('kingTip.noMemberLinked')}</p>
                        ) : (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                {candidates.map(c => {
                                    const active = ctx.my_prediction?.predicted_member_id === c.id
                                    return (
                                        <button
                                            key={c.id}
                                            type="button"
                                            disabled={busy}
                                            aria-pressed={active}
                                            onClick={() => void handlePick(c.id)}
                                            className={`min-h-11 px-3 py-2 rounded-xl border text-left text-sm font-bold flex items-center justify-between gap-1.5 transition active:scale-95 ${
                                                active
                                                    ? 'border-accent bg-accent text-on-accent'
                                                    : 'border-line bg-surface-2 text-ink'
                                            }`}
                                        >
                                            <span className="min-w-0 flex items-center gap-1.5">
                                                <span className="truncate">{c.name}</span>
                                                {c.isMe && <MeBadge inverted={active}/>}
                                            </span>
                                            {active && <Check size={15} strokeWidth={2.5} aria-hidden="true" className="flex-shrink-0"/>}
                                        </button>
                                    )
                                })}
                            </div>
                        )}

                        <div className="text-xs text-muted">
                            {ctx.total_tips === 0
                                ? t('kingTip.noTipsYet')
                                : ctx.total_tips === 1
                                    ? t('kingTip.tipCountOne')
                                    : t('kingTip.tipCount').replace('{n}', String(ctx.total_tips))}
                        </div>
                    </>
                )}

                {ctx && ctx.locked && (
                    <PredictionResultsList ctx={ctx}/>
                )}
            </div>
        </Sheet>
    )
}

function PredictionResultsList({ctx}: { ctx: KingPredictionContext }) {
    const t = useT()
    return (
        <div className="space-y-2">
            {ctx.actual_king_name ? (
                <div className="rounded-xl border border-positive/40 bg-positive-tint px-3 py-2 text-sm font-bold text-positive-fg flex items-center gap-2">
                    <Crown size={16} strokeWidth={2.2} aria-hidden="true"/>
                    <span>{t('kingTip.actualKing').replace('{name}', ctx.actual_king_name)}</span>
                </div>
            ) : (
                <div className="text-xs text-muted flex items-center gap-1.5">
                    <Lock size={13} strokeWidth={2} aria-hidden="true"/>
                    <span>{t('kingTip.lockedNotice')}</span>
                </div>
            )}

            {ctx.predictions.length === 0 ? (
                <p className="text-sm text-muted py-1">{t('kingTip.noTipsYet')}</p>
            ) : (
                <div className="divide-y divide-line/60 rounded-xl border border-line/70 bg-surface-2 px-3">
                    {ctx.predictions.map(p => (
                        <div key={p.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                            <div className="min-w-0 truncate">
                                <span className="font-bold text-ink">{p.predictor_name}</span>
                                <span className="text-muted"> → </span>
                                <span className="font-semibold text-ink">{p.predicted_name}</span>
                            </div>
                            {p.is_correct === true && (
                                <span className="text-xs font-extrabold px-2 py-0.5 rounded-full bg-positive-tint text-positive-fg flex-shrink-0 inline-flex items-center gap-1">
                                    <Sparkles size={12} strokeWidth={2.2} aria-hidden="true"/>
                                    +{ctx.points_per_hit}
                                </span>
                            )}
                            {p.is_correct === false && (
                                <span className="text-xs font-bold text-muted flex-shrink-0">✕</span>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}

/**
 * Compact card embedded in the live evening view and games tab.
 * Only shown when the club plays it.
 * Lets members pick a king before the opening game starts and reveals everyone's picks afterward.
 */
export function KingPredictionCard({evening}: { evening: Evening }) {
    const t = useT()
    const kingTips = useKingTips()
    const [sheetOpen, setSheetOpen] = useState(false)
    const {query} = useKingPredictionQuery({
        eveningId: evening.id,
        enabled: kingTips && evening.id > 0,
    })
    const ctx = query.data
    if (!kingTips || !ctx) return null

    // If the evening already finished/locked with 0 tips placed, stay out of the way.
    if (ctx.locked && ctx.total_tips === 0) return null

    return (
        <>
            <div
                data-testid="king-prediction-card"
                className="kce-card p-3.5 space-y-2.5"
                style={!ctx.locked ? {
                    background: 'color-mix(in srgb, var(--accent) 10%, var(--surface))',
                    borderColor: 'color-mix(in srgb, var(--accent) 35%, transparent)',
                } : undefined}
            >
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        <Crown size={17} strokeWidth={2.2} className="text-accent-fg flex-shrink-0" aria-hidden="true"/>
                        <span className="text-sm font-bold text-ink truncate">{t('kingTip.title')}</span>
                        <span className="text-xs text-muted flex-shrink-0">
                            {ctx.total_tips === 1
                                ? t('kingTip.tipCountOne')
                                : t('kingTip.tipCount').replace('{n}', String(ctx.total_tips))}
                        </span>
                    </div>

                    {!ctx.locked && (
                        <Button type="button" variant="primary" size="xs" onClick={() => setSheetOpen(true)}>
                            {ctx.my_prediction ? t('kingTip.change') : t('kingTip.pickAction')}
                        </Button>
                    )}
                </div>

                {!ctx.locked ? (
                    <p className="text-xs text-muted">
                        {ctx.my_prediction
                            ? t('kingTip.yourPick').replace('{name}', ctx.my_prediction.predicted_name)
                            : t('kingTip.openPrompt')}
                    </p>
                ) : (
                    <PredictionResultsList ctx={ctx}/>
                )}
            </div>

            <KingPredictionSheet
                open={sheetOpen}
                onClose={() => setSheetOpen(false)}
                eveningId={evening.id}
                evening={evening}
            />
        </>
    )
}
