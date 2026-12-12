import type {ReactNode} from 'react'
import {ArrowRightLeft, ChevronRight, Flag, Play, Plus, TriangleAlert} from 'lucide-react'
import {useT} from '@/i18n'
import {Button} from '@/components/ui/Button.tsx'
import type {Game} from '@/types.ts'

interface GameBarProps {
    /** The open or running game; none shows the way to start one. */
    game: Game | undefined
    /** The evening has no teams yet, so no game can start. */
    noTeams: boolean
    /** Players on no team while teams exist. */
    unassigned: number
    onNewGame: () => void
    onStart: () => void
    onFinish: () => void
    /** Whose throw it is, when throws are tracked. */
    turn?: {
        current: string
        queue: string[]
        onAdvance: () => void
        /** Block games hand over to the next team; `next` names it when there is more than one. */
        switchTeam?: {next: string | null; onPress: () => void}
    }
    /** The throws of the game, see `ThrowRibbon`. */
    ribbon?: ReactNode
}

/**
 * The quick entry's game zone under the island: one line for the game and its single action, then
 * whose turn it is and the throws. On a landscape tablet all of it shares one line (`.qe-gamebar`).
 */
export function GameBar({game, noTeams, unassigned, onNewGame, onStart, onFinish, turn, ribbon}: GameBarProps) {
    const t = useT()

    if (!game) {
        return (
            <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-muted">{t('quickEntry.noGame')}</span>
                <Button type="button" variant="secondary" size="sm" onClick={onNewGame}>
                    <Plus size={18} strokeWidth={2} aria-hidden="true"/>{t('quickEntry.newGame')}
                </Button>
            </div>
        )
    }

    const warning = noTeams
        ? t('quickEntry.noTeams')
        : unassigned > 0 ? t('quickEntry.unassigned').replace('{n}', String(unassigned)) : null

    return (
        <div className="qe-gamebar" data-testid="game-bar">
            {/* A warning gets its own line on a phone, so the game's name keeps its room */}
            <div data-area="game" className="flex min-w-0 flex-wrap items-baseline gap-x-2 lg:max-w-sm lg:flex-nowrap">
                <span className="min-w-0 truncate text-base font-bold text-ink">{game.name}</span>
                {game.turn_mode && (
                    <span className="flex-shrink-0 text-sm text-muted">{t(`game.turnMode.${game.turn_mode}`)}</span>
                )}
                {warning && (
                    <span className="inline-flex min-w-0 basis-full items-center gap-1 text-sm text-danger-fg lg:basis-auto lg:self-center">
                        <TriangleAlert size={16} strokeWidth={2} className="flex-shrink-0" aria-hidden="true"/>
                        <span className="truncate">{warning}</span>
                    </span>
                )}
            </div>

            <div data-area="action">
                {game.status === 'open' ? (
                    <Button type="button" variant="primary" size="sm" onClick={onStart}>
                        <Play size={18} strokeWidth={2} aria-hidden="true"/>{t('game.start')}
                    </Button>
                ) : (
                    <Button type="button" variant="secondary" size="sm" onClick={onFinish}>
                        <Flag size={18} strokeWidth={2} aria-hidden="true"/>{t('quickEntry.finishGame')}
                    </Button>
                )}
            </div>

            {turn && (
                <div data-area="turn" className="flex min-w-0 items-center gap-3">
                    <div className="flex min-w-0 flex-col leading-tight">
                        <span className="text-xs text-muted">{t('quickEntry.currentPlayer')}</span>
                        <span className="truncate text-lg font-extrabold text-accent-fg">{turn.current || '—'}</span>
                    </div>
                    {turn.queue.length > 0 && (
                        <span className="min-w-0 flex-1 truncate text-sm text-muted lg:max-w-48">
                            {turn.queue.join(' · ')}
                        </span>
                    )}
                    <div className="ml-auto flex flex-shrink-0 items-center gap-2">
                        {turn.switchTeam && (
                            <Button type="button" variant="secondary" size="sm" onClick={turn.switchTeam.onPress}
                                    aria-label={turn.switchTeam.next
                                        ? `${t('quickEntry.switchTeam')}: ${turn.switchTeam.next}`
                                        : t('quickEntry.switchTeam')}>
                                <ArrowRightLeft size={18} strokeWidth={2} aria-hidden="true"/>
                                {turn.switchTeam.next ?? t('quickEntry.switchTeam')}
                            </Button>
                        )}
                        <Button type="button" variant="primary" size="sm" onClick={turn.onAdvance}>
                            {t('quickEntry.advanceTurn')}<ChevronRight size={18} strokeWidth={2} aria-hidden="true"/>
                        </Button>
                    </div>
                </div>
            )}

            {ribbon && <div data-area="ribbon" className="min-w-0">{ribbon}</div>}
        </div>
    )
}
