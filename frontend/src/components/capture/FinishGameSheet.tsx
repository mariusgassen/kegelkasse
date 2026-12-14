import {Check} from 'lucide-react'
import {useT} from '@/i18n'
import {useUiDesign} from '@/lib/design'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {ScoreEntry} from '@/components/evening/ScoreEntry.tsx'
import {GameRules} from '@/components/evening/GameRules.tsx'
import {manualPenaltiesComplete} from '@/lib/liveEvening.ts'
import {showAmountEntry} from '@/utils/parse.ts'
import type {EveningPlayer, Game, Team} from '@/types.ts'

interface FinishGameSheetProps {
    open: boolean
    game: Game
    teams: Team[]
    players: EveningPlayer[]
    /** `p:<id>` or `t:<id>`; empty until a winner is picked. */
    winnerRef: string
    onWinner: (ref: string) => void
    /** The winner was preselected from the scores (`winner_from_score`) and nobody has picked one yet. */
    winnerPreselected?: boolean
    scores: Record<string, string>
    onScore: (ref: string, value: string) => void
    /** Manual-penalties game: the amount typed per `p:<id>` (per `t:<id>` in team games), booked instead of the loser penalty. */
    playerPenalties: Record<string, string>
    onPlayerPenalty: (ref: string, value: string) => void
    /** The camera's running total, shown while picking the winner. */
    lastCumulative: number | null
    saving: boolean
    displayName: (p: EveningPlayer) => string
    money: (amount: number) => string
    onClose: () => void
    onSubmit: () => void
}

/** Winner, scores and the penalties that follow (calculated or typed per player), for the game running in the quick entry. */
export function FinishGameSheet({
    open, game, teams, players, winnerRef, onWinner, winnerPreselected, scores, onScore, playerPenalties, onPlayerPenalty, lastCumulative, saving, displayName, money,
    onClose, onSubmit,
}: FinishGameSheetProps) {
    const t = useT()
    const design = useUiDesign()
    const rows = game.winner_type === 'team'
        ? teams.map(team => ({key: `t:${team.id}`, label: team.name}))
        : players.map(p => ({key: `p:${p.id}`, label: displayName(p)}))
    // Manual penalties: every player (every team in team games) needs an amount, 0 included, before the game can be finished
    const penaltyHint = t(game.winner_type === 'team' ? 'game.manualPenaltiesHintTeam' : 'game.manualPenaltiesHint')
    const canFinish = !!winnerRef && !saving
        && (!game.manual_penalties || manualPenaltiesComplete(rows.map(row => row.key), playerPenalties))

    return (
        <Sheet open={open} onClose={onClose} title={game.name} onSubmit={() => { if (canFinish) onSubmit() }}>
            <div data-testid="finish-panel" className="flex flex-col gap-4">
                <div data-testid="finish-panel-body" className="flex flex-col gap-4">
                    <GameRules game={game}/>
                    <div>
                        <div className="field-label flex items-baseline justify-between gap-2">
                            <span>{t('quickEntry.selectWinner')}</span>
                            {lastCumulative != null && (
                                <span className="text-xs text-muted">{t('quickEntry.gameScore')}: {lastCumulative}</span>
                            )}
                        </div>
                        {winnerPreselected && <p className="mb-1 text-xs text-muted">{t('game.winnerFromScoreHint')}</p>}
                        <div className="flex flex-wrap gap-2">
                            {rows.map(row => (
                                <button key={row.key} type="button"
                                        className={`chip ${winnerRef === row.key ? 'active' : ''}`}
                                        onClick={() => onWinner(row.key)}>
                                    {row.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div>
                        <div className="field-label">{t('game.scores')}</div>
                        {design === 'new' ? <>
                            {game.manual_penalties && <p className="mb-2 text-xs text-muted">{penaltyHint}</p>}
                            {/* One pad for points and penalties: the penalty follows each person's points */}
                            <ScoreEntry key={game.id} values={scores} rows={rows} onChange={onScore}
                                        label={game.manual_penalties ? t('score.points') : undefined}
                                        extra={game.manual_penalties ? {
                                            label: t('score.penalty'), values: playerPenalties,
                                            onChange: onPlayerPenalty, format: showAmountEntry,
                                        } : undefined}/>
                        </> : (
                            <div className="flex flex-col gap-2">
                                {rows.map(row => (
                                    <div key={row.key} className="flex items-center gap-2">
                                        <span className="flex-1 text-sm text-ink">{row.label}</span>
                                        <input className="kce-input w-20" type="number" min="0" placeholder="0"
                                               aria-label={row.label}
                                               value={scores[row.key] ?? ''}
                                               onChange={e => onScore(row.key, e.target.value)}/>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {game.manual_penalties ? design !== 'new' && (
                        <div>
                            <div className="field-label">{penaltyHint}</div>
                            <div className="flex flex-col gap-2">
                                {rows.map(row => (
                                    <div key={row.key} className="flex items-center gap-2">
                                        <span className="flex-1 text-sm text-ink">{row.label}</span>
                                        <span className="text-sm font-bold text-muted">€</span>
                                        <input className="kce-input w-24" type="text" inputMode="decimal" placeholder="0"
                                               aria-label={`${t('game.manualPenalties')}: ${row.label}`}
                                               value={playerPenalties[row.key] ?? ''}
                                               onChange={e => onPlayerPenalty(row.key, e.target.value)}/>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : winnerRef && (
                        <LoserPreview game={game} teams={teams} players={players} winnerRef={winnerRef}
                                      scores={scores} displayName={displayName} money={money}/>
                    )}
                </div>
                <Button type="submit" variant="primary" block disabled={!canFinish}>
                    <Check size={18} strokeWidth={2} aria-hidden="true"/>{t('game.finish')}
                </Button>
            </div>
        </Sheet>
    )
}

/** What each losing player or team will pay: base penalty plus the per-point difference. */
function LoserPreview({game, teams, players, winnerRef, scores, displayName, money}: {
    game: Game
    teams: Team[]
    players: EveningPlayer[]
    winnerRef: string
    scores: Record<string, string>
    displayName: (p: EveningPlayer) => string
    money: (amount: number) => string
}) {
    const t = useT()
    const base = game.loser_penalty
    const ppp = game.per_point_penalty ?? 0
    const wScore = parseFloat(scores[winnerRef] ?? '') || 0
    const isTeamGame = winnerRef.startsWith('t:')
    const losers = players.filter(p =>
        `p:${p.id}` !== winnerRef && (!p.team_id || `t:${p.team_id}` !== winnerRef))
    const seen = new Set<string>()
    const lines: Array<{ref: string; label: string; total: number}> = []
    for (const p of losers) {
        const ref = isTeamGame && p.team_id ? `t:${p.team_id}` : `p:${p.id}`
        if (seen.has(ref)) continue
        seen.add(ref)
        const lScore = parseFloat(scores[ref] ?? '') || 0
        lines.push({
            ref,
            label: isTeamGame && p.team_id ? teams.find(team => team.id === p.team_id)?.name ?? p.name : displayName(p),
            total: base + Math.abs(wScore - lScore) * ppp,
        })
    }
    return (
        <div className="rounded-xl bg-surface-2 p-3">
            <div className="mb-2 text-xs text-muted">
                {t('game.perPointPreview')}
                {ppp > 0 ? ` (+${money(ppp)}/${t('game.perPointUnit')})` : ''}
            </div>
            {lines.map(line => (
                <div key={line.ref} className="flex justify-between py-0.5 text-sm">
                    <span className="text-ink">{line.label}</span>
                    <span className="font-bold text-danger-fg">{money(line.total)}</span>
                </div>
            ))}
        </div>
    )
}
