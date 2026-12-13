import {useId, useRef, type ReactNode} from 'react'
import {ArrowRightLeft, ChevronDown, ChevronRight, ChevronUp, Flag, Play, Plus, TriangleAlert} from 'lucide-react'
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
    /** Collapse the mobile (< lg) cockpit down to a single line for more booking space; only offered with a turn or throws. */
    collapsed?: boolean
    onToggleCollapse?: () => void
}

/** No game running: the bar stands out until one is started. */
const IDLE = 'rounded-xl border border-accent bg-accent-tint px-3 py-2'

/**
 * The quick entry's game zone under the island: one line for the game and its single action, then
 * whose turn it is and the throws. On a landscape tablet all of it shares one line (`.qe-gamebar`).
 * On phones (< lg) it can collapse to one compact line while keeping the next-turn/start action handy.
 */
export function GameBar({
    game,
    noTeams,
    unassigned,
    onNewGame,
    onStart,
    onFinish,
    turn,
    ribbon,
    collapsed = false,
    onToggleCollapse,
}: GameBarProps) {
    const t = useT()
    const gameBarId = useId()
    const expandBtnRef = useRef<HTMLButtonElement>(null)
    const collapseBtnRef = useRef<HTMLButtonElement>(null)

    if (!game) {
        return (
            <div className={`flex items-center justify-between gap-2 ${IDLE}`} data-testid="game-bar-idle">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-bold text-accent-tint-fg">
                    <TriangleAlert size={16} strokeWidth={2} className="flex-shrink-0" aria-hidden="true"/>
                    <span className="truncate">{t('quickEntry.noGame')}</span>
                </span>
                <Button type="button" variant="primary" size="sm" onClick={onNewGame}>
                    <Plus size={18} strokeWidth={2} aria-hidden="true"/>{t('quickEntry.newGame')}
                </Button>
            </div>
        )
    }

    // Not started yet: tinted like the empty bar, so nobody books a whole game against it unnoticed
    const notStarted = game.status === 'open'
    const warning = noTeams
        ? t('quickEntry.noTeams')
        : unassigned > 0 ? t('quickEntry.unassigned').replace('{n}', String(unassigned)) : null

    // Only whose turn it is and the throws fold away; without throw tracking the bar is one line already
    const collapsible = !!onToggleCollapse && (!!turn || !!ribbon)
    const isCollapsed = collapsible && collapsed

    function handleToggle() {
        onToggleCollapse?.()
        requestAnimationFrame(() => {
            if (collapsed) collapseBtnRef.current?.focus()
            else expandBtnRef.current?.focus()
        })
    }

    return (
        <>
            {isCollapsed && (
                <div className={`flex lg:hidden items-center gap-2 min-w-0 ${notStarted ? IDLE : ''}`} data-testid="game-bar-collapsed">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        {warning && (
                            <>
                                <TriangleAlert size={16} strokeWidth={2} className="flex-shrink-0 text-danger-fg" aria-hidden="true"/>
                                <span className="sr-only">{warning}</span>
                            </>
                        )}
                        <span className="min-w-0 truncate text-base font-bold text-ink">{game.name}</span>
                        {turn?.current && (
                            <span className="min-w-0 max-w-[42%] truncate text-base font-extrabold text-accent-fg flex-shrink-0">
                                <span aria-hidden="true">🎳 </span>{turn.current}
                            </span>
                        )}
                    </div>
                    <div className="flex flex-shrink-0 items-center gap-1.5">
                        {game.status === 'open' ? (
                            <Button type="button" variant="primary" size="sm" onClick={onStart}>
                                <Play size={16} strokeWidth={2} aria-hidden="true"/>{t('game.start')}
                            </Button>
                        ) : turn ? (
                            <>
                                {turn.switchTeam && (
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        className="!px-2.5"
                                        onClick={turn.switchTeam.onPress}
                                        aria-label={turn.switchTeam.next
                                            ? `${t('quickEntry.switchTeam')}: ${turn.switchTeam.next}`
                                            : t('quickEntry.switchTeam')}
                                    >
                                        <ArrowRightLeft size={16} strokeWidth={2} aria-hidden="true"/>
                                    </Button>
                                )}
                                <Button type="button" variant="primary" size="sm" onClick={turn.onAdvance}>
                                    {t('quickEntry.advanceTurn')}<ChevronRight size={16} strokeWidth={2} aria-hidden="true"/>
                                </Button>
                            </>
                        ) : (
                            <Button type="button" variant="secondary" size="sm" onClick={onFinish}>
                                <Flag size={16} strokeWidth={2} aria-hidden="true"/>{t('quickEntry.finishGame')}
                            </Button>
                        )}
                        <Button
                            ref={expandBtnRef}
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="!px-2.5"
                            aria-expanded={false}
                            aria-controls={gameBarId}
                            aria-label={t('quickEntry.expandCockpit')}
                            onClick={handleToggle}
                        >
                            <ChevronDown size={18} strokeWidth={2} aria-hidden="true"/>
                        </Button>
                    </div>
                </div>
            )}

            <div
                id={gameBarId}
                className={`${isCollapsed ? 'hidden lg:grid' : ''} qe-gamebar ${notStarted ? IDLE : ''}`}
                data-testid="game-bar"
            >
                {/* A warning gets its own line on a phone, so the game's name keeps its room */}
                <div data-area="game" className="flex min-w-0 flex-wrap items-baseline gap-x-2 lg:max-w-sm lg:flex-nowrap">
                    <span className="min-w-0 truncate text-base font-bold text-ink">{game.name}</span>
                    {notStarted && !warning && (
                        <span className="inline-flex flex-shrink-0 items-center gap-1 text-sm font-bold text-accent-tint-fg">
                            <TriangleAlert size={16} strokeWidth={2} aria-hidden="true"/>{t('quickEntry.notStarted')}
                        </span>
                    )}
                    {warning && (
                        <span className="inline-flex min-w-0 basis-full items-center gap-1 text-sm text-danger-fg lg:basis-auto lg:self-center">
                            <TriangleAlert size={16} strokeWidth={2} className="flex-shrink-0" aria-hidden="true"/>
                            <span className="truncate">{warning}</span>
                        </span>
                    )}
                </div>

                <div data-area="action" className="flex items-center gap-1.5">
                    {game.status === 'open' ? (
                        <Button type="button" variant="primary" size="sm" onClick={onStart}>
                            <Play size={18} strokeWidth={2} aria-hidden="true"/>{t('game.start')}
                        </Button>
                    ) : (
                        <Button type="button" variant="secondary" size="sm" onClick={onFinish}>
                            <Flag size={18} strokeWidth={2} aria-hidden="true"/>{t('quickEntry.finishGame')}
                        </Button>
                    )}
                    {collapsible && (
                        <Button
                            ref={collapseBtnRef}
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="lg:hidden !px-2.5"
                            aria-expanded={true}
                            aria-controls={gameBarId}
                            aria-label={t('quickEntry.collapseCockpit')}
                            onClick={handleToggle}
                        >
                            <ChevronUp size={18} strokeWidth={2} aria-hidden="true"/>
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
        </>
    )
}
