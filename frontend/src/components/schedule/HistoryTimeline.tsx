import {useT} from '@/i18n'
import {PenaltyTimeline} from '@/components/evening/PenaltyTimeline.tsx'
import {buildPenaltyTimeline, gamesWithPenalties, hasManualPenalties} from '@/lib/protocolTimeline.ts'
import type {SheetAction} from '@/components/ui/ActionSheet.tsx'
import type {Evening, PenaltyLogEntry} from '@/types.ts'

/** A past evening's penalties in order, narrowed by player and game chips. */
export function HistoryTimeline({detail, playerId, onPlayer, gameId: chosenGame, onGame, actions}: {
    detail: Evening
    playerId: number | null
    onPlayer: (id: number | null) => void
    /** -1 stands for the penalties booked outside a game. */
    gameId: number | null
    onGame: (id: number | null) => void
    /** What can be done with an entry, for those who may correct it. */
    actions?: (entry: PenaltyLogEntry) => SheetAction[]
}) {
    const t = useT()
    const gamesWithPen = gamesWithPenalties(detail)
    // Deleting the last penalty of a game takes its chip away, and the filter with it
    const gameId = (chosenGame === -1 ? hasManualPenalties(detail) : gamesWithPen.some(g => g.id === chosenGame))
        ? chosenGame : null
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
                actions={actions}
                events={buildPenaltyTimeline(detail, {filterPlayerId: playerId, filterGameId: gameId})}/>
        </>
    )
}
