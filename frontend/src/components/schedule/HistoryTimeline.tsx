import {useT} from '@/i18n'
import {PenaltyTimeline} from '@/components/evening/PenaltyTimeline.tsx'
import {buildPenaltyTimeline, gamesWithPenalties, hasManualPenalties} from '@/lib/protocolTimeline.ts'
import type {Evening} from '@/types.ts'

/** A past evening's penalties in order, narrowed by player and game chips. */
export function HistoryTimeline({detail, playerId, onPlayer, gameId, onGame}: {
    detail: Evening
    playerId: number | null
    onPlayer: (id: number | null) => void
    /** -1 stands for the penalties booked outside a game. */
    gameId: number | null
    onGame: (id: number | null) => void
}) {
    const t = useT()
    const gamesWithPen = gamesWithPenalties(detail)
    return (
        <>
            {/* Player filter chips */}
            {detail.players.length > 1 && (
                <div className="kce-filters flex flex-wrap gap-1.5 mb-1.5">
                    <button className={`chip ${playerId === null ? 'active' : ''}`}
                            onClick={() => onPlayer(null)}>
                        {t('action.all')}
                    </button>
                    {detail.players.map(p => (
                        <button key={p.id}
                                className={`chip ${playerId === p.id ? 'active' : ''}`}
                                onClick={() => onPlayer(playerId === p.id ? null : p.id)}>
                            {p.is_king ? '👑 ' : ''}{p.name}
                        </button>
                    ))}
                </div>
            )}
            {/* Game filter chips */}
            {gamesWithPen.length > 0 && (
                <div className="kce-filters flex flex-wrap gap-1.5 mb-2">
                    <button className={`chip ${gameId === null ? 'active' : ''}`}
                            onClick={() => onGame(null)}>
                        {t('action.all')}
                    </button>
                    {gamesWithPen.map((g, i) => (
                        <button key={g.id}
                                className={`chip ${gameId === g.id ? 'active' : ''}`}
                                onClick={() => onGame(gameId === g.id ? null : g.id)}>
                            🏆 {g.name || `${t('game.game')} ${i + 1}`}
                        </button>
                    ))}
                    {hasManualPenalties(detail) && (
                        <button className={`chip ${gameId === -1 ? 'active' : ''}`}
                                onClick={() => onGame(gameId === -1 ? null : -1)}>
                            ✋ {t('penalty.manual')}
                        </button>
                    )}
                </div>
            )}
            <PenaltyTimeline
                events={buildPenaltyTimeline(detail, {filterPlayerId: playerId, filterGameId: gameId})}/>
        </>
    )
}
