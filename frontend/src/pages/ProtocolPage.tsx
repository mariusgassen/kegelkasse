import {useEffect, useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {useActiveEvening} from '@/hooks/useEvening.ts'
import {useAppStore} from '@/store/app.ts'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {ChipSelect} from '@/components/ui/ChipSelect.tsx'
import {Empty} from '@/components/ui/Empty.tsx'
import {CardActionMenu} from '@/components/ui/ActionSheet.tsx'
import {toastError} from '@/utils/error.ts'
import type {PenaltyLogEntry} from '@/types.ts'
import {PinBadges} from '@/components/ui/MemberBadges.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {countedEvening} from '@/lib/liveEvening.ts'
import {protocolSections} from '@/lib/protocolTimeline.ts'
import {ProtocolSections} from '@/components/evening/ProtocolSections.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {Beer, ListFilter, Plus, X, Zap} from 'lucide-react'
import {PenaltyAddSheet} from '@/components/evening/PenaltyAddSheet.tsx'
import {PenaltyEditSheet} from '@/components/evening/PenaltyEditSheet.tsx'
import {CaptureSheet} from '@/components/capture/CaptureSheet.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton.tsx'
import {euro as fe} from '@/lib/format.ts'

function fTime(ms: number) {
    return new Date(ms).toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'})
}

interface ProtocolPageProps {
    onQuickEntry?: () => void
    /** Set by an app shortcut: open the capture sheet, by tapping or by voice. */
    captureRequest?: 'penalty' | 'voice' | null
    onCaptureRequestHandled?: () => void
}

export function ProtocolPage({onQuickEntry, captureRequest, onCaptureRequestHandled}: ProtocolPageProps) {
    const t = useT()
    const qc = useQueryClient()
    const {evening, isLoading, invalidate, cancelPendingItem} = useActiveEvening()
    const penaltyTypes = useAppStore(s => s.penaltyTypes)
    const regularMembers = useAppStore(s => s.regularMembers)
    const guestPenaltyCap = useAppStore(s => s.guestPenaltyCap)
    const {data: pins = []} = useQuery({queryKey: ['pins'], queryFn: api.listPins, staleTime: 60000})
    const [sheet, setSheet] = useState(false)

    // Drink sheet
    const [drinkSheet, setDrinkSheet] = useState(false)
    const [drinkType, setDrinkType] = useState<'beer' | 'shots'>('beer')
    const [drinkVariety, setDrinkVariety] = useState('')
    const [drinkPlayerIds, setDrinkPlayerIds] = useState<(number | string)[]>([])

    // Delete confirmation
    const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
    const [confirmDeleteDrinkId, setConfirmDeleteDrinkId] = useState<number | null>(null)

    // Filters
    const [filterPlayer, setFilterPlayer] = useState<number | null>(() => {
        const p = new URLSearchParams(window.location.hash.includes('?') ? window.location.hash.slice(window.location.hash.indexOf('?') + 1) : '').get('player')
        return p ? parseInt(p, 10) : null
    })
    const [filterGame, setFilterGame] = useState<number | null>(null)

    // Capture sheet, filters behind one button, entries under their game
    const [captureOpen, setCaptureOpen] = useState(false)
    const [captureByVoice, setCaptureByVoice] = useState(false)
    useEffect(() => {
        if (!captureRequest) return
        setCaptureByVoice(captureRequest === 'voice')
        setCaptureOpen(true)
        onCaptureRequestHandled?.()
    }, [captureRequest]) // eslint-disable-line react-hooks/exhaustive-deps
    const [filterOpen, setFilterOpen] = useState(false)

    const [editEntry, setEditEntry] = useState<PenaltyLogEntry | null>(null)

    if (!evening && isLoading) return <div className="page-scroll px-3 py-3"><SkeletonRows rows={6}/></div>
    if (!evening) {
        return (
            <div className="page-scroll px-3 py-3 pb-24">
                <div className="sec-heading kce-tab-title">{t('evening.tab.log')}</div>
                <Empty text={t('evening.noActive')}/>
            </div>
        )
    }

    const players = evening.players
    const playerOptions = players.map(p => ({id: p.id, label: p.nickname || p.name}))

    // Per-player euro contribution (full uncapped)
    function entryEuroValue(l: typeof players[0] extends never ? never : {
        mode: string;
        amount: number;
        unit_amount: number | null;
        penalty_type_name: string
    }): number {
        if (l.mode === 'euro') return l.amount
        if (l.unit_amount != null) return l.amount * l.unit_amount
        const pt = penaltyTypes.find(pt => pt.name === l.penalty_type_name)
        return pt ? l.amount * pt.default_amount : 0
    }

    // Treasury total: group by player, cap guests, add absence entries at face value
    const euroTotal = (() => {
        // Absence entries (player_id = null): add directly, no cap
        const {penalty_log} = countedEvening(evening)
        let total = penalty_log
            .filter(l => l.player_id === null)
            .reduce((s, l) => s + entryEuroValue(l), 0)

        // Present players: group, then cap guests
        const byPlayer = new Map<number, number>()
        for (const l of penalty_log.filter(l => l.player_id !== null)) {
            byPlayer.set(l.player_id!, (byPlayer.get(l.player_id!) ?? 0) + entryEuroValue(l))
        }
        for (const [pid, sum] of byPlayer) {
            const player = players.find(p => p.id === pid)
            const member = regularMembers.find(m => m.id === player?.regular_member_id)
            const capped = member?.is_guest && guestPenaltyCap != null
                ? Math.min(sum, guestPenaltyCap)
                : sum
            total += capped
        }
        return total
    })()

    function openDrinkSheet() {
        setDrinkType('beer')
        setDrinkVariety('')
        setDrinkPlayerIds(players.map(p => p.id))
        setDrinkSheet(true)
    }

    async function confirmDelete(lid: number) {
        try {
            if (lid < 0) {
                await cancelPendingItem(lid, 'penalty')
            } else {
                await api.deletePenalty(evening!.id, lid)
                onPenaltySaved()
            }
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setConfirmDeleteId(null)
        }
    }

    async function confirmDeleteDrink(rid: number) {
        try {
            if (rid < 0) {
                await cancelPendingItem(rid, 'drink')
            } else {
                await api.deleteDrinkRound(evening!.id, rid)
                invalidate()
            }
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setConfirmDeleteDrinkId(null)
        }
    }

    function onPenaltySaved() {
        invalidate()
        qc.invalidateQueries({queryKey: ['member-balances']})
        qc.invalidateQueries({queryKey: ['guest-balances']})
    }

    const allLog = [...evening.penalty_log].reverse()
    const logByPlayer = filterPlayer !== null
        ? allLog.filter(l => l.player_id === filterPlayer)
        : allLog
    const log = filterGame !== null
        ? logByPlayer.filter(l => filterGame === -1 ? l.game_id === null : l.game_id === filterGame)
        : logByPlayer
    const isFiltered = filterPlayer !== null || filterGame !== null

    // Treasury-style total (grouped by player, guest-capped) but restricted to the filtered log
    const filteredEuroTotal = (() => {
        let total = log
            .filter(l => l.player_id === null)
            .reduce((s, l) => s + entryEuroValue(l), 0)
        const byPlayer = new Map<number, number>()
        for (const l of log.filter(l => l.player_id !== null)) {
            byPlayer.set(l.player_id!, (byPlayer.get(l.player_id!) ?? 0) + entryEuroValue(l))
        }
        for (const [pid, sum] of byPlayer) {
            const player = players.find(p => p.id === pid)
            const member = regularMembers.find(m => m.id === player?.regular_member_id)
            const capped = member?.is_guest && guestPenaltyCap != null
                ? Math.min(sum, guestPenaltyCap)
                : sum
            total += capped
        }
        return total
    })()

    // Games that have at least one associated penalty
    const gamesWithPenalties = evening.games.filter(g => evening.penalty_log.some(l => l.game_id === g.id))
    const hasManualPenalties = evening.penalty_log.some(l => l.game_id === null)
    const showGameFilter = gamesWithPenalties.length > 0

    const sections = protocolSections(evening.games, log, {emptyGames: !isFiltered})
    const drinkRounds = [...evening.drink_rounds].reverse()

    const renderEntry = (entry: PenaltyLogEntry) => {
            const isAbsence = entry.player_id === null && entry.penalty_type_name === 'Abwesenheit'
            const entryPlayer = players.find(p => p.id === entry.player_id)
            const entryMember = regularMembers.find(m => m.id === entryPlayer?.regular_member_id)
            const playerTotal = entryMember?.is_guest && guestPenaltyCap != null
                ? evening.penalty_log
                    .filter(l => l.player_id === entry.player_id)
                    .reduce((s, l) => s + entryEuroValue(l), 0)
                : null
            const isCapped = playerTotal != null && playerTotal > guestPenaltyCap!
            const isPendingEntry = entry.id < 0
            const value = entryEuroValue(entry)
            const times = entry.mode === 'count' && entry.amount > 1 ? ` ×${entry.amount}` : ''
            return (
                <div key={`p-${entry.id}`}
                     className={`kce-card flex items-center gap-3 py-2 ${isAbsence ? 'opacity-70' : ''}`}>
                    <span className="text-xl flex-shrink-0">{entry.icon}</span>
                    <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold truncate flex items-center gap-1.5">
                            <span className="truncate">{entry.player_name}</span>
                            {isPendingEntry && (
                                <span className="text-xs px-1.5 py-0.5 rounded font-bold flex-shrink-0"
                                      style={{background: 'var(--accent-tint)', color: 'var(--accent-fg)'}}>
                                    ⏳ {t('sync.pendingBadge')}
                                </span>
                            )}
                        </div>
                        <div className="text-xs text-muted truncate flex items-center gap-1">
                            {entry.penalty_type_name}{value > 0 && times}
                            {/* The game is the heading above, the time moves down here */}
                            <span>· {fTime(entry.client_timestamp)}</span>
                            {isCapped && <span className="text-accent-fg">· ≤ {fe(guestPenaltyCap!)}</span>}
                        </div>
                    </div>
                    <span className="flex-shrink-0 text-sm font-bold">
                        {entry.mode === 'count' && value === 0 ? `×${entry.amount}` : fe(value)}
                    </span>
                    <CardActionMenu
                        title={`${entry.icon} ${entry.penalty_type_name} · ${entry.player_name}`}
                        label={`${t('action.more')}: ${entry.penalty_type_name} · ${entry.player_name}`}
                        actions={[
                            // A queued entry has no server row yet, so there is nothing to edit —
                            // only the queued creation itself can be cancelled.
                            ...(isPendingEntry ? [] : [{
                                icon: '✏️', label: t('action.edit'),
                                onClick: () => setEditEntry(entry),
                            }]),
                            {
                                icon: '🗑️', label: t('action.delete'), danger: true,
                                onClick: () => setConfirmDeleteId(entry.id),
                            },
                        ]}/>
                </div>
            )
    }

    const filters = (
        <>
            {/* ── Player filter chips ── */}
            {players.length > 1 && (
                <div className="flex flex-wrap gap-1.5 mb-3">
                    <button className={`chip ${filterPlayer === null ? 'active' : ''}`}
                            onClick={() => setFilterPlayer(null)}>
                        {t('action.all')}
                    </button>
                    {players.map(p => (
                        <button key={p.id}
                                className={`chip ${filterPlayer === p.id ? 'active' : ''}`}
                                onClick={() => setFilterPlayer(filterPlayer === p.id ? null : p.id)}>
                            {p.is_king && <span role="img" aria-label={t('achievement.king.title')}>👑 </span>}
                            {p.name}<PinBadges pins={pins} memberId={p.regular_member_id}/>
                        </button>
                    ))}
                </div>
            )}

            {/* ── Game filter chips ── */}
            {showGameFilter && (
                <div className="flex flex-wrap gap-1.5 mb-3">
                    <button className={`chip ${filterGame === null ? 'active' : ''}`}
                            onClick={() => setFilterGame(null)}>
                        {t('action.all')}
                    </button>
                    {gamesWithPenalties.map((g, i) => (
                        <button key={g.id}
                                className={`chip ${filterGame === g.id ? 'active' : ''}`}
                                onClick={() => setFilterGame(filterGame === g.id ? null : g.id)}>
                            🏆 {g.name || `${t('game.game')} ${i + 1}`}
                        </button>
                    ))}
                    {hasManualPenalties && (
                        <button className={`chip ${filterGame === -1 ? 'active' : ''}`}
                                onClick={() => setFilterGame(filterGame === -1 ? null : -1)}>
                            ✋ {t('penalty.manual')}
                        </button>
                    )}
                </div>
            )}
        </>
    )

    return (
        <div className="page-scroll px-3 pt-3 flex flex-col">

            <div className="mb-2 flex items-center gap-3">
                <p className="font-display text-4xl font-bold">{fe(euroTotal)}</p>
                <p className="flex-1 text-sm text-muted">{evening.penalty_log.length} {t('capture.penalties')}</p>
                {(players.length > 1 || showGameFilter) && (
                    <Button variant="secondary" onClick={() => setFilterOpen(true)}>
                        <ListFilter size={18} strokeWidth={2} aria-hidden="true"/> {t('protocol.filter')}
                    </Button>
                )}
            </div>

            {/* ── STRAFEN section heading ── */}
            <div className="flex items-center justify-between gap-2 mb-2">
                {isFiltered && (
                    <Button variant="secondary" size="xs"
                            onClick={() => { setFilterPlayer(null); setFilterGame(null) }}>
                        <X size={14} strokeWidth={2.5} aria-hidden="true"/> {t('protocol.clearFilter')}
                    </Button>
                )}
                {isFiltered && (
                    <div className="ml-auto text-xs font-extrabold text-accent-fg">
                        {t('penalty.filteredTotal')}: {fe(filteredEuroTotal)}
                    </div>
                )}
            </div>

            {/* Log */}
            {sections.length === 0
                ? <Empty text={t('penalty.none')}/>
                : (
                    <ProtocolSections sections={sections}
                                      headings={evening.games.some(g => g.started_at)}
                                      foldOlder={!isFiltered}
                                      renderEntry={renderEntry} euroValue={entryEuroValue}/>
                )
            }

            {/* Delete penalty confirm */}
            {confirmDeleteId !== null && (
                <ConfirmSheet open onClose={() => setConfirmDeleteId(null)} title={t('action.delete')}
                              message={t('penalty.deleteConfirm')} onConfirm={() => confirmDelete(confirmDeleteId)}/>
            )}

            {/* ── GETRÄNKE section ── */}
            <div className="text-xs font-extrabold text-muted uppercase tracking-wider mb-2 mt-5">
                {t('drinks.title')} ({drinkRounds.length})
            </div>
            {drinkRounds.length === 0
                ? <Empty text={t('drinks.noRounds')}/>
                : drinkRounds.map(r => {
                    const isPendingDrink = r.id < 0
                    const icon = r.drink_type === 'beer' ? '🍺' : '🥃'
                    const label = r.drink_type === 'beer' ? t('drinks.beer') : t('drinks.shots')
                    return (
                        <div key={r.id} className="kce-card p-3 mb-2 flex items-center gap-3">
                            <span className="text-xl flex-shrink-0">{icon}</span>
                            <div className="flex-1 min-w-0">
                                <div className="text-sm font-bold flex items-center gap-1.5">
                                    <span>{label}{r.variety ? ` · ${r.variety}` : ''}</span>
                                    {isPendingDrink && (
                                        <span className="text-xs px-1.5 py-0.5 rounded font-bold flex-shrink-0"
                                              style={{background: 'var(--accent-tint)', color: 'var(--accent-fg)'}}>
                                            ⏳ {t('sync.pendingBadge')}
                                        </span>
                                    )}
                                </div>
                                <div className="text-xs text-muted">{r.participant_ids.length} {t('drinks.playerCount')} · {fTime(r.client_timestamp)}</div>
                            </div>
                            {!evening.is_closed && (
                                <CardActionMenu
                                    title={`${icon} ${label}`}
                                    label={`${t('action.more')}: ${label}`}
                                    actions={[{
                                        icon: '🗑️', label: t('action.delete'), danger: true,
                                        onClick: () => setConfirmDeleteDrinkId(r.id),
                                    }]}/>
                            )}
                        </div>
                    )
                })
            }

            {/* The capture buttons stay within the thumb's reach */}
            <div className="sticky bottom-0 z-10 -mx-3 mt-auto flex flex-shrink-0 gap-2 border-t border-line bg-canvas px-3 py-2.5">
                <Button variant="primary" className="flex-1 !min-h-12" onClick={() => { setCaptureByVoice(false); setCaptureOpen(true) }}>
                    <Plus size={20} strokeWidth={2.5} aria-hidden="true"/> {t('protocol.addPenalty')}
                </Button>
                {players.length > 0 && (
                    <Button variant="secondary" className="!min-h-12" onClick={openDrinkSheet}>
                        <Beer size={20} strokeWidth={2} aria-hidden="true"/> {t('protocol.addDrink')}
                    </Button>
                )}
                {onQuickEntry && players.length > 0 && (
                    <Button variant="secondary" className="!min-h-12" aria-label={t('quickEntry.open')} onClick={onQuickEntry}>
                        <Zap size={20} strokeWidth={2} aria-hidden="true"/>
                    </Button>
                )}
            </div>

            {/* Delete drink round confirm */}
            {confirmDeleteDrinkId !== null && (
                <ConfirmSheet open onClose={() => setConfirmDeleteDrinkId(null)} title={t('action.delete')}
                              message={t('drinks.deleteConfirm')} onConfirm={() => confirmDeleteDrink(confirmDeleteDrinkId)}/>
            )}

            {filterOpen && (
                <Sheet open onClose={() => setFilterOpen(false)} title={t('protocol.filter')}>
                    {filters}
                    <Button variant="primary" block onClick={() => setFilterOpen(false)}>{t('action.done')}</Button>
                </Sheet>
            )}
            {captureOpen && (
                <CaptureSheet evening={evening} invalidate={invalidate} cancelPendingItem={cancelPendingItem}
                              startWithVoice={captureByVoice}
                              onClose={() => setCaptureOpen(false)}
                              onCustom={() => {
                                  setCaptureOpen(false)
                                  setSheet(true)
                              }}/>
            )}

            {sheet && <PenaltyAddSheet evening={evening} onClose={() => setSheet(false)} onSaved={onPenaltySaved}/>}

            {/* Drink sheet */}
            <Sheet open={drinkSheet} onClose={() => setDrinkSheet(false)} title={t('drinks.round')}>
                <div className="flex flex-col gap-3">
                    <div className="kce-segment flex gap-1">
                        {(['beer', 'shots'] as const).map(dt => (
                            <button key={dt} type="button" aria-pressed={drinkType === dt}
                                    className={`flex-1 py-2 rounded-lg text-sm font-bold transition ${drinkType === dt ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'}`}
                                    onClick={() => setDrinkType(dt)}>
                                {dt === 'beer' ? `🍺 ${t('drinks.beer')}` : `🥃 ${t('drinks.shots')}`}
                            </button>
                        ))}
                    </div>
                    <Field label={t('drinks.variety')}>
                        <input className="kce-input" value={drinkVariety}
                               onChange={e => setDrinkVariety(e.target.value)}
                               placeholder={t('drinks.sortPlaceholder')}/>
                    </Field>
                    <ChipSelect
                        label={t('drinks.who')}
                        options={playerOptions}
                        selected={drinkPlayerIds}
                        onChange={setDrinkPlayerIds}
                        onSelectAll={() => setDrinkPlayerIds(players.map(p => p.id))}
                        onSelectNone={() => setDrinkPlayerIds([])}/>
                    <div className="flex gap-2">
                        <Button type="button" variant="primary" block disabled={drinkPlayerIds.length === 0}
                                onClick={async () => {
                                    await api.addDrinkRound(evening!.id, {
                                        drink_type: drinkType,
                                        variety: drinkVariety || undefined,
                                        participant_ids: drinkPlayerIds as number[],
                                        client_timestamp: Date.now(),
                                    })
                                    invalidate()
                                    setDrinkSheet(false)
                                }}>{t('action.done')}</Button>
                    </div>
                </div>
            </Sheet>

            {editEntry && (
                <PenaltyEditSheet evening={evening} entry={editEntry} onClose={() => setEditEntry(null)}
                                  onSaved={onPenaltySaved}/>
            )}
        </div>
    )
}
