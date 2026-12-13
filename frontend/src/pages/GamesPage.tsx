import {useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {Camera} from 'lucide-react'
import {router} from '@/router'
import {useActiveEvening} from '@/hooks/useEvening.ts'
import {useUiDesign} from '@/lib/design'
import {ScoreEntry} from '@/components/evening/ScoreEntry.tsx'
import {GameRules} from '@/components/evening/GameRules.tsx'
import {useAppStore, isAdmin} from '@/store/app.ts'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {Empty} from '@/components/ui/Empty.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {CardActionMenu, type SheetAction} from '@/components/ui/ActionSheet.tsx'
import {toDateTimeInput} from '@/lib/datetime.ts'
import {toastError} from '@/utils/error.ts'
import {showToast} from '@/components/ui/Toast'
import {celebrate} from '@/lib/celebrate'
import {
    bookedManualPenalties, hasOpenerGame, manualPenaltiesComplete, manualPenaltyPayload, manualPenaltyRefs,
    scoreLeader, shouldCelebrateKing,
} from '@/lib/liveEvening.ts'
import {useThrowTracking} from '@/hooks/useClub.ts'
import {parseAmount, showAmountEntry} from '@/utils/parse.ts'
import type {Game, TurnMode, WinnerType} from '@/types.ts'
import {CameraCapturePage} from '@/pages/CameraCapturePage.tsx'
import {KingPredictionCard} from '@/components/evening/KingPredictionPanel.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {MarkdownField} from '@/components/ui/MarkdownField.tsx'
import {AddButton} from '@/components/ui/AddButton.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton.tsx'
import {euro as fe} from '@/lib/format.ts'
import {Deco} from '@/components/ui/Deco.tsx'
import {usePresidentIcon} from '@/hooks/usePresidentIcon'

function fTime(iso: string) {
    return new Date(iso).toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'})
}

function playerLabel(p: { name: string; nickname?: string | null; is_king: boolean }) {
    const display = p.nickname || p.name
    return p.is_king ? `👑 ${display}` : display
}

const STATUS_COLOR: Record<string, string> = {
    open: 'bg-muted',
    running: 'bg-positive',
    finished: 'bg-accent',
}

export function GamesPage() {
    const t = useT()
    const {evening, isLoading, invalidate, cancelPendingItem} = useActiveEvening()
    const isNewDesign = useUiDesign() === 'new'
    const qc = useQueryClient()
    const presidentIcon = usePresidentIcon()
    // A president game hands over the president pin, shown next to names everywhere
    const refreshPresident = () => {
        qc.invalidateQueries({queryKey: ['pins']})
        qc.invalidateQueries({queryKey: ['president-history']})
    }
    const gameTemplates = useAppStore(s => s.gameTemplates)
    const user = useAppStore(s => s.user)

    // ── Add sheet ──
    const [addSheet, setAddSheet] = useState(false)
    const [templateId, setTemplateId] = useState<number | null>(null)
    const [gameName, setGameName] = useState('')
    const [isOpener, setIsOpener] = useState(false)
    const [isPresidentGame, setIsPresidentGame] = useState(false)
    const [winnerType, setWinnerType] = useState<WinnerType>('individual')
    const [turnMode, setTurnMode] = useState<TurnMode>('alternating')
    const [loserPenalty, setLoserPenalty] = useState('0')
    const [perPointPenalty, setPerPointPenalty] = useState('0')
    const [gameNote, setGameNote] = useState('')
    const [autoAddTeams, setAutoAddTeams] = useState(true)

    // ── Finish sheet (also used for re-editing finished games) ──
    const [finishTarget, setFinishTarget] = useState<Game | null>(null)
    // The winner picked by hand; with `winner_from_score` the scores preselect it until someone picks
    const [pickedWinner, setPickedWinner] = useState('')
    const [winnerPicked, setWinnerPicked] = useState(false)
    const [scoresInput, setScoresInput] = useState<Record<string, string>>({})
    const [finishPenalty, setFinishPenalty] = useState('')
    const [templateManualPenalties, setTemplateManualPenalties] = useState(false)
    // Keyed `p:<id>`, or `t:<id>` in team games
    const [playerPenaltyInput, setPlayerPenaltyInput] = useState<Record<string, string>>({})
    const [finishManual, setFinishManual] = useState(false)


    // ── Edit metadata sheet (open/running games) ──
    const [editTarget, setEditTarget] = useState<Game | null>(null)
    const [editName, setEditName] = useState('')
    const [editIsOpener, setEditIsOpener] = useState(false)
    const [editIsPresidentGame, setEditIsPresidentGame] = useState(false)
    const [editWinnerType, setEditWinnerType] = useState<WinnerType>('individual')
    const [editTurnMode, setEditTurnMode] = useState<TurnMode>('alternating')
    const [editLoserPenalty, setEditLoserPenalty] = useState('0')
    const [editPerPointPenalty, setEditPerPointPenalty] = useState('0')
    const [editNote, setEditNote] = useState('')

    // ── Time edit sheet (admin-only retroactive start/end correction) ──
    const [timeEditTarget, setTimeEditTarget] = useState<Game | null>(null)
    const [editStartedAt, setEditStartedAt] = useState('')
    const [editFinishedAt, setEditFinishedAt] = useState('')

    const [saving, setSaving] = useState(false)
    const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
    const [confirmFinishGame, setConfirmFinishGame] = useState<Game | null>(null)
    const [cameraOpen, setCameraOpen] = useState(false)
    const throwTracking = useThrowTracking()

    if (!evening && isLoading) return <div className="page-scroll px-3 py-3"><SkeletonRows rows={4}/></div>
    if (!evening) {
        return (
            <div className="page-scroll px-3 py-3 pb-24">
                <div className="sec-heading kce-tab-title"><Deco>🏆 </Deco>{t('nav.games')}</div>
                <Empty icon="🏆" text={t('evening.noActive')}/>
            </div>
        )
    }

    const players = evening.players
    const teams = evening.teams
    const games = [...evening.games].filter(g => !g.is_deleted).sort((a, b) => a.sort_order - b.sort_order)
    const hasOpener = hasOpenerGame(evening)
    const runningGame = games.find(g => g.status === 'running') ?? null
    // Players without a team assignment (relevant for team games)
    const unassignedPlayers = teams.length > 0 ? players.filter(p => p.team_id === null) : []

    // ── Helpers ──

    function selectTemplate(tid: number) {
        const tmpl = gameTemplates.find(t => t.id === tid)
        if (!tmpl) return
        setTemplateId(tid)
        setGameName(tmpl.name)
        const isOpenerFromTmpl = tmpl.is_opener && !hasOpener
        setIsOpener(isOpenerFromTmpl)
        setIsPresidentGame(false)
        setLoserPenalty(String(tmpl.default_loser_penalty))
        setPerPointPenalty(String(tmpl.per_point_penalty ?? 0))
        setTemplateManualPenalties(!!tmpl.manual_penalties)
        const tmplWt = (tmpl.winner_type === 'team' || tmpl.winner_type === 'individual') ? tmpl.winner_type : 'individual'
        // Opener (König-Spiel) is always individual, regardless of the template's winner_type.
        setWinnerType(isOpenerFromTmpl ? 'individual' : tmplWt)
        if (tmpl.turn_mode) setTurnMode(tmpl.turn_mode)
    }

    function openAddSheet() {
        setTemplateId(null);
        setGameName('');
        setIsOpener(false)
        setIsPresidentGame(false)
        setWinnerType('individual');
        setTurnMode('alternating');
        setLoserPenalty('0');
        setPerPointPenalty('0');
        setTemplateManualPenalties(false)
        setGameNote('')
        setAddSheet(true)
    }

    function openFinishSheet(game: Game) {
        setFinishTarget(game)
        setPickedWinner(game.winner_ref ?? '')
        // A finished game whose winner is not the score leader was overruled by hand: keep that choice
        const savedScores = Object.fromEntries(Object.entries(game.scores ?? {}).map(([k, v]) => [k, String(v)]))
        setWinnerPicked(!!game.winner_ref && game.winner_ref !== scoreLeader(
            savedScores, manualPenaltyRefs(game, players, teams), !!game.lower_score_wins))
        setScoresInput(Object.fromEntries(Object.entries(game.scores ?? {}).map(([k, v]) => [k, String(v)])))
        setFinishPenalty(String(game.loser_penalty))
        setFinishManual(!!game.manual_penalties)
        // Prefill the penalties booked so far, also for switching a finished game to manual penalties
        setPlayerPenaltyInput(evening ? bookedManualPenalties(game, evening) : {})
    }

    function openEditSheet(game: Game) {
        setEditTarget(game)
        setEditName(game.name)
        setEditIsOpener(game.is_opener)
        setEditIsPresidentGame(!!game.is_president_game)
        setEditWinnerType((game.winner_type === 'team' || game.winner_type === 'individual') ? game.winner_type : 'individual')
        setEditTurnMode(game.turn_mode ?? 'alternating')
        setEditLoserPenalty(String(game.loser_penalty))
        setEditPerPointPenalty(String(game.per_point_penalty ?? 0))
        setEditNote(game.note ?? '')
    }

    function openTimeEditSheet(game: Game) {
        setTimeEditTarget(game)
        setEditStartedAt(toDateTimeInput(game.started_at))
        setEditFinishedAt(toDateTimeInput(game.finished_at))
    }

    function winnerDisplayName(ref: string) {
        if (!ref) return ''
        if (ref.startsWith('p:')) {
            const p = players.find(p => p.id === parseInt(ref.slice(2)))
            return p ? playerLabel(p) : ref
        }
        if (ref.startsWith('t:')) {
            const t = teams.find(t => t.id === parseInt(ref.slice(2)))
            return t ? t.name : ref
        }
        return ref
    }

    // ── Handlers ──

    async function submitAdd() {
        if (!gameName.trim()) return
        const selectedTemplate = gameTemplates.find(tmpl => tmpl.id === templateId)
        setSaving(true)
        try {
            await api.addGame(evening!.id, {
                name: gameName.trim(),
                template_id: templateId ?? undefined,
                is_opener: isOpener,
                is_president_game: isPresidentGame || undefined,
                winner_type: winnerType,
                turn_mode: winnerType === 'team' ? turnMode : null,
                loser_penalty: parseAmount(loserPenalty),
                per_point_penalty: parseAmount(perPointPenalty),
                manual_penalties: templateManualPenalties || undefined,
                winner_from_score: selectedTemplate?.winner_from_score || undefined,
                lower_score_wins: selectedTemplate?.lower_score_wins || undefined,
                note: gameNote.trim() || undefined,
                sort_order: games.length,
                client_timestamp: Date.now(),
            })
            // Auto-add standard teams if toggled and no teams exist yet
            if (autoAddTeams && teams.length === 0) {
                try { await api.applyClubTeamsToEvening(evening!.id) } catch {}
            }
            invalidate()
            setAddSheet(false)
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function startGame(gid: number) {
        // If another game is already running, ask user to finish it first
        if (runningGame && runningGame.id !== gid) {
            setConfirmFinishGame(runningGame)
            return
        }
        // Teams are set up as the first step of configuring an evening — no game can start without them
        if (teams.length === 0) {
            showToast(t('game.teamsRequired'), 'error')
            return
        }
        // Block starting until every player is assigned to a team
        if (unassignedPlayers.length > 0) {
            showToast(t('team.cannotStartUnassigned'), 'error')
            return
        }
        try {
            await api.startGame(evening!.id, gid)
            invalidate()
        } catch (e: unknown) {
            toastError(e)
        }
    }

    // One line per team in team games, else per player — for the scores and the manual penalties (each team member pays the team's)
    const resultRows = finishTarget?.winner_type === 'team'
        ? teams.map(team => ({key: `t:${team.id}`, label: team.name}))
        : players.map(p => ({key: `p:${p.id}`, label: playerLabel(p)}))
    const scoreLeaderRef = finishTarget?.winner_from_score
        ? scoreLeader(scoresInput, resultRows.map(r => r.key), !!finishTarget.lower_score_wins) : null
    const winnerPreselected = !!finishTarget?.winner_from_score && !winnerPicked
    const winnerRef = winnerPreselected ? scoreLeaderRef ?? '' : pickedWinner
    function pickWinner(ref: string) {
        setPickedWinner(ref)
        setWinnerPicked(true)
    }
    const finishBlocked = finishManual && !manualPenaltiesComplete(resultRows.map(r => r.key), playerPenaltyInput)

    async function submitFinish() {
        if (!finishTarget || !winnerRef || finishBlocked) return
        setSaving(true)
        try {
            const scores: Record<string, number> = {}
            for (const [k, v] of Object.entries(scoresInput)) {
                if (v.trim()) scores[k] = parseFloat(v) || 0
            }
            await api.finishGame(evening!.id, finishTarget.id, {
                winner_ref: winnerRef,
                winner_name: winnerDisplayName(winnerRef),
                scores,
                ...(finishManual
                    ? {player_penalties: manualPenaltyPayload(playerPenaltyInput)}
                    : {loser_penalty: parseAmount(finishPenalty) || finishTarget.loser_penalty}),
            })
            if (shouldCelebrateKing(evening, finishTarget, winnerRef)) {
                celebrate('king', `👑 ${t('celebration.king')}`)
            }
            invalidate()
            if (finishTarget.is_president_game) refreshPresident()
            setFinishTarget(null)
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function submitEdit() {
        if (!editTarget) return
        setSaving(true)
        try {
            await api.updateGame(evening!.id, editTarget.id, {
                name: editName.trim() || undefined,
                is_opener: editIsOpener,
                is_president_game: editIsPresidentGame,
                winner_type: editWinnerType,
                turn_mode: editWinnerType === 'team' ? editTurnMode : null,
                loser_penalty: parseAmount(editLoserPenalty),
                per_point_penalty: parseAmount(editPerPointPenalty),
                note: editNote.trim() || undefined,
            })
            invalidate()
            if (editIsPresidentGame || editTarget.is_president_game) refreshPresident()
            setEditTarget(null)
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function submitTimeEdit() {
        if (!timeEditTarget) return
        if (editStartedAt && editFinishedAt && new Date(editFinishedAt) < new Date(editStartedAt)) {
            showToast(t('game.editTimesError'), 'error')
            return
        }
        setSaving(true)
        try {
            const payload: Partial<{ started_at: string; finished_at: string }> = {}
            if (editStartedAt) payload.started_at = new Date(editStartedAt).toISOString()
            if (editFinishedAt) payload.finished_at = new Date(editFinishedAt).toISOString()
            await api.updateGame(evening!.id, timeEditTarget.id, payload)
            invalidate()
            setTimeEditTarget(null)
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function doDelete(gid: number) {
        try {
            if (gid < 0) {
                // Pending game — cancel the queued creation instead of hitting the server
                await cancelPendingItem(gid, 'game')
            } else {
                await api.deleteGame(evening!.id, gid)
                invalidate()
            }
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setConfirmDeleteId(null)
        }
    }

    // ── Finish sheet: which entities can win ──
    const canPickTeam = finishTarget?.winner_type === 'team'
    const canPickPlayer = finishTarget?.winner_type === 'individual'

    return (
        <div className="page-scroll px-3 py-3 pb-24">
            <div className="sec-heading kce-tab-title"><Deco>🏆 </Deco>{t('nav.games')}</div>

            {/* ── Unassigned-players warning (teams exist but not all players assigned) ── */}
            {unassignedPlayers.length > 0 && (
                <div className="rounded-lg px-3 py-2 mb-3 flex items-center gap-2"
                     style={{background: 'var(--accent-tint)', border: '1px solid color-mix(in srgb, var(--accent) 35%, transparent)'}}>
                    <span className="text-xs text-accent-fg flex-1">
                        <Deco>⚠️ </Deco>{unassignedPlayers.length} {t('team.playersUnassigned')}
                    </span>
                    <Button variant="secondary" size="xs" className="flex-shrink-0"
                            onClick={() => { router.navigate({to: '/evening', search: {tab: 'manage'}}).catch(() => {}) }}>
                        → {t('nav.evening')}
                    </Button>
                </div>
            )}

            <div className="flex gap-2 mb-4">
                <AddButton label={t('game.add')} className="flex-1" onClick={openAddSheet}/>
                {throwTracking && (
                    <Button variant="secondary" aria-label={t('camera.title')} onClick={() => setCameraOpen(true)}>
                        <Camera size={16} strokeWidth={2} aria-hidden="true"/>
                    </Button>
                )}
            </div>

            <div className="mb-3">
                <KingPredictionCard evening={evening}/>
            </div>

            {games.length === 0
                ? <Empty icon="🏆" text={t('game.none')}/>
                : games.map(game => (
                    <div key={game.id} className={`kce-card p-3 mb-2${game.id < 0 ? ' opacity-70' : ''}`}>
                        {/* Header row */}
                        <div className="flex items-center gap-2 mb-2">
                            <span
                                className={`w-2 h-2 rounded-full flex-shrink-0 ${STATUS_COLOR[game.status] ?? 'bg-muted'}`}/>
                            <span className="text-sm font-bold flex-1 truncate">
                                {game.is_opener ? '👑 ' : ''}{game.is_president_game ? `${presidentIcon} ` : ''}{game.name}
                            </span>
                            {game.id < 0 && (
                                <span className="text-xs px-1.5 py-0.5 rounded font-bold flex-shrink-0"
                                      style={{background: 'var(--accent-tint)', color: 'var(--accent-fg)'}}>
                                    ⏳ {t('sync.pendingBadge')}
                                </span>
                            )}
                            {game.status === 'running' && game.started_at && (
                                <span
                                    className="text-xs text-positive-fg font-mono flex-shrink-0"><Deco>⏱ </Deco>{fTime(game.started_at)}</span>
                            )}
                            {game.status === 'finished' && game.finished_at && (
                                <span className="text-xs text-muted flex-shrink-0">{fTime(game.finished_at)}</span>
                            )}
                        </div>

                        {/* Live camera throw indicator */}
                        {throwTracking && game.status === 'running' && game.throws && game.throws.length > 0 && (() => {
                            const last = game.throws[game.throws.length - 1]
                            return (
                                <div className="flex items-center gap-1.5 mb-2">
                                    <span className="text-xs font-bold px-1.5 py-0.5 rounded"
                                          style={{background: 'color-mix(in srgb, var(--accent) 15%, transparent)', color: 'var(--accent-fg)'}}>
                                        <Camera size={12} aria-hidden="true"/>
                                    </span>
                                    <span className="text-xs text-muted">
                                        {t('camera.throw')} #{last.throw_num} &nbsp;·&nbsp;
                                        <span className="font-bold text-ink font-mono">{last.pins}</span>
                                        {' '}{t('camera.pins')}
                                        {last.cumulative !== null && (
                                            <> &nbsp;·&nbsp; Σ <span className="font-bold text-ink font-mono">{last.cumulative}</span></>
                                        )}
                                    </span>
                                </div>
                            )
                        })()}

                        {/* Winner / status info */}
                        {game.status === 'finished' && game.winner_ref && (
                            <div className="flex items-center gap-2 mb-2">
                                <span className="text-xs text-muted">🏆 {winnerDisplayName(game.winner_ref)}</span>
                                {game.loser_penalty > 0 && (
                                    <span className="text-xs text-danger-fg ml-auto">
                                        {fe(game.loser_penalty)}{(game.per_point_penalty ?? 0) > 0 ? ` +${fe(game.per_point_penalty)}/P` : ''}
                                    </span>
                                )}
                            </div>
                        )}
                        {game.status === 'open' && (
                            <p className="text-xs text-muted mb-2">{t('game.status.open')}</p>
                        )}
                        {game.status === 'open' && teams.length === 0 && (
                            <p className="text-xs mb-2" style={{color: 'var(--danger-fg)'}}>⚠️ {t('game.teamsRequired')}</p>
                        )}

                        {/* Action buttons — the status action stays a labelled button, everything
                            else (edit, times, delete) lives behind the shared ⋮ menu. */}
                        <div className="flex items-center gap-1 justify-end">
                            {game.status === 'open' && (
                                <Button variant="primary" size="sm" onClick={() => startGame(game.id)}>
                                    ▶ {t('game.start')}
                                </Button>
                            )}
                            {game.status === 'running' && (
                                <Button variant="primary" size="sm" onClick={() => openFinishSheet(game)}>
                                    <Deco>🏁 </Deco>{t('game.finish')}
                                </Button>
                            )}
                            {game.status === 'finished' && (
                                <Button variant="secondary" size="sm" onClick={() => openFinishSheet(game)}>
                                    <Deco>✏️ </Deco>{t('game.editResult')}
                                </Button>
                            )}
                            <CardActionMenu
                                title={game.name}
                                label={`${t('action.more')}: ${game.name}`}
                                actions={[
                                    ...(game.status !== 'finished'
                                        ? [{icon: '✏️', label: t('action.edit'), onClick: () => openEditSheet(game)}]
                                        : []),
                                    ...((!evening.is_closed || isAdmin(user)) && game.id > 0 && (game.status === 'running' || game.status === 'finished')
                                        ? [{icon: '🕐', label: t('game.editTimes'), onClick: () => openTimeEditSheet(game)}]
                                        : []),
                                    {
                                        icon: '🗑️', label: t('action.delete'), danger: true,
                                        onClick: () => setConfirmDeleteId(game.id),
                                    },
                                ] satisfies SheetAction[]}/>
                        </div>
                    </div>
                ))
            }

            {/* ── Delete game confirm ── */}
            {confirmDeleteId !== null && (
                <ConfirmSheet open onClose={() => setConfirmDeleteId(null)} title={t('action.delete')}
                              message={t('game.deleteConfirm')} onConfirm={() => doDelete(confirmDeleteId)}/>
            )}

            {/* ── Add game sheet ── */}
            <Sheet open={addSheet} onClose={() => setAddSheet(false)} title={t('game.add')} onSubmit={submitAdd}>
                <div className="flex flex-col gap-3">
                    {/* Template chips */}
                    {gameTemplates.length > 0 && (
                        <div>
                            <div className="field-label">{t('game.template.select')}</div>
                            <div className="flex flex-wrap gap-1.5">
                                {gameTemplates.map(tmpl => (
                                    <button key={tmpl.id} type="button"
                                            className={`chip ${templateId === tmpl.id ? 'active' : ''}`}
                                            onClick={() => selectTemplate(tmpl.id)}>
                                        {tmpl.is_opener ? '👑 ' : ''}{tmpl.name}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Name */}
                    <Field label={t('game.name')}>
                        <input className="kce-input" value={gameName} onChange={e => setGameName(e.target.value)}
                               placeholder={t('game.name')}/>
                    </Field>

                    {/* is_opener toggle */}
                    {hasOpener && !isOpener ? (
                        <div
                            className="text-xs text-muted px-3 py-2 rounded-lg border border-line opacity-50">
                            👑 {t('game.isOpener')} — {t('game.openerExists')}
                        </div>
                    ) : (
                        <button type="button"
                                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold transition border ${isOpener ? 'border-accent text-accent-fg bg-accent/10' : 'border-line text-muted'}`}
                                onClick={() => {
                                    setIsOpener(v => {
                                        const next = !v
                                        if (next) setWinnerType('individual')
                                        return next
                                    })
                                }}>
                            <span>{isOpener ? '✓' : '+'}</span>
                            {t('game.isOpener')}
                        </button>
                    )}
                    <PresidentGameToggle on={isPresidentGame} onToggle={next => {
                        setIsPresidentGame(next)
                        // The president is played out in a game of its own: the king game stays a separate one
                        if (next) { setIsOpener(false); setWinnerType('individual') }
                    }}/>

                    {/* Winner type — opener (König-Spiel) is always individual */}
                    <div>
                        <div className="field-label">{t('club.template.winnerType')}</div>
                        <div className="flex gap-1.5">
                            {(['individual', 'team'] as WinnerType[]).map(wt => (
                                <button key={wt} type="button"
                                        disabled={isOpener && wt === 'team'}
                                        className={`chip flex-1 text-center ${winnerType === wt ? 'active' : ''} ${isOpener && wt === 'team' ? 'opacity-40 cursor-not-allowed' : ''}`}
                                        onClick={() => { if (!(isOpener && wt === 'team')) setWinnerType(wt) }}>
                                    {t(`club.template.winnerType.${wt}` as any)}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Turn mode — only for team games */}
                    {winnerType === 'team' && (
                        <div>
                            <div className="field-label">{t('game.turnMode')}</div>
                            <div className="flex gap-1.5">
                                {(['alternating', 'block'] as TurnMode[]).map(tm => (
                                    <button key={tm} type="button"
                                            className={`chip flex-1 text-center ${turnMode === tm ? 'active' : ''}`}
                                            onClick={() => setTurnMode(tm)}>
                                        {t(`game.turnMode.${tm}` as any)}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Loser penalty */}
                    <Field label={t('game.loserPenalty')}>
                        <div className="flex items-center gap-2">
                            <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">€</span>
                            <input className="kce-input flex-1" type="text" inputMode="decimal"
                                   value={loserPenalty} onChange={e => setLoserPenalty(e.target.value)}/>
                        </div>
                        <p className="text-xs text-muted mt-1">{t('game.loserNote')}</p>
                    </Field>

                    {/* Per-point penalty */}
                    <Field label={t('game.perPointPenalty')}>
                        <div className="flex items-center gap-2">
                            <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">€</span>
                            <input className="kce-input flex-1" type="text" inputMode="decimal"
                                   value={perPointPenalty} onChange={e => setPerPointPenalty(e.target.value)}/>
                        </div>
                        <p className="text-xs text-muted mt-1">{t('game.perPointNote')}</p>
                    </Field>

                    {/* Note */}
                    <MarkdownField id="game-add-note" label={t('game.note')} value={gameNote} onChange={setGameNote}
                                   rows={3} placeholder="…"/>

                    {/* Auto-add teams toggle (only when no teams exist yet) */}
                    {teams.length === 0 && (
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" checked={autoAddTeams}
                                   onChange={e => setAutoAddTeams(e.target.checked)}
                                   className="accent-amber-500"/>
                            <span className="text-xs text-muted">{t('game.autoAddTeams')}</span>
                        </label>
                    )}

                    <Button type="submit" variant="primary" block className="mt-1"
                            disabled={saving || !gameName.trim()}>
                        {t('action.add')}
                    </Button>
                </div>
            </Sheet>

            {/* ── Finish / re-edit game sheet ── */}
            <Sheet open={!!finishTarget} onClose={() => setFinishTarget(null)}
                   title={finishTarget?.status === 'finished' ? t('game.editResult') : t('game.finish')}
                   onSubmit={submitFinish}>
                {finishTarget && (
                    <div className="flex flex-col gap-3">
                        <GameRules game={finishTarget}/>
                        {/* Winner selection */}
                        {<div>
                            <div className="field-label">{t('game.winner')}</div>
                            {winnerPreselected && winnerRef && (
                                <p className="text-xs text-muted mb-1">{t('game.winnerFromScoreHint')}</p>
                            )}
                            {canPickTeam && teams.length > 0 && (
                                <div className="mb-2">
                                    <div className="text-xs text-muted mb-1">{t('game.winnerType.team')}</div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {teams.map(team => (
                                            <button key={`t:${team.id}`} type="button"
                                                    className={`chip ${winnerRef === `t:${team.id}` ? 'active' : ''}`}
                                                    onClick={() => pickWinner(`t:${team.id}`)}>
                                                {team.name}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                            {canPickPlayer && players.length > 0 && (
                                <div>
                                    {canPickTeam && <div
                                        className="text-xs text-muted mb-1">{t('game.winnerType.player')}</div>}
                                    <div className="flex flex-wrap gap-1.5">
                                        {players.map(p => (
                                            <button key={`p:${p.id}`} type="button"
                                                    className={`chip ${winnerRef === `p:${p.id}` ? 'active' : ''}`}
                                                    onClick={() => pickWinner(`p:${p.id}`)}>
                                                {playerLabel(p)}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>}

                        {/* Scores */}
                        {(players.length > 0 || teams.length > 0) && (
                            <div>
                                <div className="field-label">{t('game.scores')}</div>
                                {isNewDesign ? (
                                    <ScoreEntry key={finishTarget.id} values={scoresInput} rows={resultRows}
                                                onChange={(key, value) => setScoresInput(prev => ({...prev, [key]: value}))}/>
                                ) : <div className="flex flex-col gap-1.5">
                                    {finishTarget.winner_type === 'team'
                                        ? teams.map(team => (
                                            <div key={`t:${team.id}`} className="flex items-center gap-2">
                                                <span className="text-xs text-ink flex-1">{team.name}</span>
                                                <input className="kce-input w-20" type="number" min="0"
                                                       value={scoresInput[`t:${team.id}`] ?? ''}
                                                       onChange={e => setScoresInput(prev => ({
                                                           ...prev,
                                                           [`t:${team.id}`]: e.target.value
                                                       }))}
                                                       placeholder="0"/>
                                            </div>
                                        ))
                                        : players.map(p => (
                                            <div key={`p:${p.id}`} className="flex items-center gap-2">
                                                <span className="text-xs text-ink flex-1">{playerLabel(p)}</span>
                                                <input className="kce-input w-20" type="number" min="0"
                                                       value={scoresInput[`p:${p.id}`] ?? ''}
                                                       onChange={e => setScoresInput(prev => ({
                                                           ...prev,
                                                           [`p:${p.id}`]: e.target.value
                                                       }))}
                                                       placeholder="0"/>
                                            </div>
                                        ))
                                    }
                                </div>}
                            </div>
                        )}

                        {/* Loser penalty */}
                        {!finishManual && <Field label={t('game.loserPenalty')}>
                            <div className="flex items-center gap-2">
                                <span
                                    className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">€</span>
                                <input className="kce-input flex-1" type="text" inputMode="decimal"
                                       value={finishPenalty}
                                       onChange={e => setFinishPenalty(e.target.value)}/>
                            </div>
                        </Field>}

                        {/* Loser penalty preview */}
                        {!finishManual && winnerRef && (
                            <div className="rounded-lg p-3" style={{background: 'var(--surface-2)'}}>
                                <div className="text-xs font-bold text-muted mb-2">
                                    {t('game.perPointPreview')}
                                    {(finishTarget.per_point_penalty ?? 0) > 0
                                        ? ` (+${fe(finishTarget.per_point_penalty)}/${t('game.perPointUnit')})`
                                        : ''}
                                </div>
                                {(() => {
                                    const base = parseAmount(finishPenalty)
                                    const ppp = finishTarget.per_point_penalty ?? 0
                                    const wScore = parseFloat(scoresInput[winnerRef] ?? '') || 0
                                    const isTeamGame = winnerRef.startsWith('t:')
                                    const losers = players.filter(p =>
                                        `p:${p.id}` !== winnerRef &&
                                        (!p.team_id || `t:${p.team_id}` !== winnerRef)
                                    )
                                    const seen = new Set<string>()
                                    return losers.map(p => {
                                        const ref = isTeamGame && p.team_id ? `t:${p.team_id}` : `p:${p.id}`
                                        if (seen.has(ref)) return null
                                        seen.add(ref)
                                        const lScore = parseFloat(scoresInput[ref] ?? '') || 0
                                        const diff = Math.abs(wScore - lScore)
                                        const total = base + diff * ppp
                                        const label = isTeamGame && p.team_id
                                            ? teams.find(t => t.id === p.team_id)?.name ?? p.name
                                            : playerLabel(p)
                                        return (
                                            <div key={ref} className="flex justify-between text-xs py-0.5">
                                                <span className="text-ink">{label}</span>
                                                <span className="text-danger-fg font-bold">{fe(total)}</span>
                                            </div>
                                        )
                                    })
                                })()}
                            </div>
                        )}

                        {/* Switch while correcting a finished game, e.g. when it was booked with the wrong mode */}
                        {(finishTarget.status === 'finished' || finishTarget.manual_penalties) && (
                            <label className="flex items-center gap-2 text-sm text-ink">
                                <input type="checkbox" checked={finishManual}
                                       onChange={e => setFinishManual(e.target.checked)}/>
                                {t('game.manualPenalties')}
                            </label>
                        )}

                        {finishManual && (
                            <div>
                                <div className="field-label">
                                    {t(finishTarget.winner_type === 'team' ? 'game.manualPenaltiesHintTeam' : 'game.manualPenaltiesHint')}
                                </div>
                                {isNewDesign ? (
                                    <ScoreEntry key={`penalties-${finishTarget.id}`} rows={resultRows}
                                                values={playerPenaltyInput} label={t('game.manualPenalties')}
                                                format={showAmountEntry}
                                                onChange={(key, value) => setPlayerPenaltyInput(prev => ({...prev, [key]: value}))}/>
                                ) : <div className="flex flex-col gap-1.5">
                                    {resultRows.map(row => (
                                        <div key={row.key} className="flex items-center gap-2">
                                            <span className="text-xs text-ink flex-1">{row.label}</span>
                                            <span className="text-muted font-bold text-sm">€</span>
                                            <input className="kce-input w-24" type="text" inputMode="decimal"
                                                   aria-label={`${t('game.manualPenalties')}: ${row.label}`}
                                                   value={playerPenaltyInput[row.key] ?? ''}
                                                   onChange={e => setPlayerPenaltyInput(prev => ({
                                                       ...prev, [row.key]: e.target.value
                                                   }))}
                                                   placeholder="0"/>
                                        </div>
                                    ))}
                                </div>}
                            </div>
                        )}

                        <Button type="submit" variant="primary" block className="mt-1"
                                disabled={saving || !winnerRef || finishBlocked}>
                            {finishTarget.status === 'finished' ? t('action.save') : t('game.finish')}
                        </Button>
                    </div>
                )}
            </Sheet>

            {/* ── Camera overlay ── */}
            {cameraOpen && <CameraCapturePage onClose={() => setCameraOpen(false)}/>}

            {/* ── Confirm finish running game (triggered by starting another) ── */}
            <Sheet open={!!confirmFinishGame} onClose={() => setConfirmFinishGame(null)}
                   title={`"${confirmFinishGame?.name}" – ${t('game.mustFinishFirst')}`}
                   onSubmit={() => { openFinishSheet(confirmFinishGame!); setConfirmFinishGame(null) }}>
                <p className="text-sm text-muted">{t('game.mustFinishFirstHint')}</p>
            </Sheet>

            {/* ── Edit metadata sheet (open/running games) ── */}
            <Sheet open={!!editTarget} onClose={() => setEditTarget(null)} title={t('action.edit')}
                   onSubmit={submitEdit}>
                <div className="flex flex-col gap-3">
                    <Field label={t('game.name')}>
                        <input className="kce-input" value={editName} onChange={e => setEditName(e.target.value)}/>
                    </Field>
                    {/* Opener toggle — only show if this game IS the opener, or no opener exists yet */}
                    {(editIsOpener || !hasOpener || editTarget?.is_opener) && (
                        <button type="button"
                                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold transition border ${editIsOpener ? 'border-accent text-accent-fg bg-accent/10' : 'border-line text-muted'}`}
                                onClick={() => {
                                    setEditIsOpener(v => {
                                        const next = !v
                                        if (next) setEditWinnerType('individual')
                                        return next
                                    })
                                }}>
                            <span>{editIsOpener ? '✓' : '+'}</span>
                            {t('game.isOpener')}
                        </button>
                    )}
                    <PresidentGameToggle on={editIsPresidentGame} onToggle={next => {
                        setEditIsPresidentGame(next)
                        if (next) { setEditIsOpener(false); setEditWinnerType('individual') }
                    }}/>

                    {/* Winner type — opener (König-Spiel) is always individual */}
                    <div>
                        <div className="field-label">{t('club.template.winnerType')}</div>
                        <div className="flex gap-1.5">
                            {(['individual', 'team'] as WinnerType[]).map(wt => (
                                <button key={wt} type="button"
                                        disabled={editIsOpener && wt === 'team'}
                                        className={`chip flex-1 text-center ${editWinnerType === wt ? 'active' : ''} ${editIsOpener && wt === 'team' ? 'opacity-40 cursor-not-allowed' : ''}`}
                                        onClick={() => { if (!(editIsOpener && wt === 'team')) setEditWinnerType(wt) }}>
                                    {t(`club.template.winnerType.${wt}` as any)}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Turn mode — only for team games */}
                    {editWinnerType === 'team' && (
                        <div>
                            <div className="field-label">{t('game.turnMode')}</div>
                            <div className="flex gap-1.5">
                                {(['alternating', 'block'] as TurnMode[]).map(tm => (
                                    <button key={tm} type="button"
                                            className={`chip flex-1 text-center ${editTurnMode === tm ? 'active' : ''}`}
                                            onClick={() => setEditTurnMode(tm)}>
                                        {t(`game.turnMode.${tm}` as any)}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    <Field label={t('game.loserPenalty')}>
                        <div className="flex items-center gap-2">
                            <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">€</span>
                            <input className="kce-input flex-1" type="text" inputMode="decimal"
                                   value={editLoserPenalty} onChange={e => setEditLoserPenalty(e.target.value)}/>
                        </div>
                    </Field>
                    <Field label={t('game.perPointPenalty')}>
                        <div className="flex items-center gap-2">
                            <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0">€</span>
                            <input className="kce-input flex-1" type="text" inputMode="decimal"
                                   value={editPerPointPenalty} onChange={e => setEditPerPointPenalty(e.target.value)}/>
                        </div>
                        <p className="text-xs text-muted mt-1">{t('game.perPointNote')}</p>
                    </Field>
                    <MarkdownField id="game-edit-note" label={t('game.note')} value={editNote} onChange={setEditNote}
                                   rows={3} placeholder="…"/>
                    <Button type="submit" variant="primary" block className="mt-1"
                            disabled={saving}>{t('action.save')}
                    </Button>
                </div>
            </Sheet>

            {/* ── Retroactive start/end time correction sheet (admin-only) ── */}
            <Sheet open={!!timeEditTarget} onClose={() => setTimeEditTarget(null)} title={t('game.editTimes')}
                   onSubmit={submitTimeEdit}>
                {timeEditTarget && (
                    <div className="flex flex-col gap-3">
                        <p className="text-xs text-muted">{t('game.editTimesHint')}</p>
                        <Field label={t('game.startedAt')}>
                            <input className="kce-input" type="datetime-local" value={editStartedAt}
                                   onChange={e => setEditStartedAt(e.target.value)}/>
                        </Field>
                        {timeEditTarget.status === 'finished' && (
                            <Field label={t('game.finishedAt')}>
                                <input className="kce-input" type="datetime-local" value={editFinishedAt}
                                       onChange={e => setEditFinishedAt(e.target.value)}/>
                            </Field>
                        )}
                        <Button type="submit" variant="primary" block className="mt-1"
                                disabled={saving}>{t('action.save')}
                        </Button>
                    </div>
                )}
            </Sheet>

        </div>
    )
}

/** Marks a game as the one that decides the president; its winner takes over the president pin. */
function PresidentGameToggle({on, onToggle}: { on: boolean; onToggle: (next: boolean) => void }) {
    const t = useT()
    const icon = usePresidentIcon()
    return (
        <button type="button" aria-pressed={on} onClick={() => onToggle(!on)}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold transition border ${on ? 'border-accent text-accent-fg bg-accent/10' : 'border-line text-muted'}`}>
            <span>{on ? '✓' : '+'}</span>
            <Deco>{icon} </Deco>{t('game.presidentGameLabel')}
        </button>
    )
}
