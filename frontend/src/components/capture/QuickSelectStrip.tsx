import {Target, Users} from 'lucide-react'
import {useT} from '@/i18n'
import type {EveningPlayer, Team} from '@/types.ts'

export interface TeamChipItem {
    id: number
    name: string
    playerIds: number[]
}

export function buildTeamChips(teams: Team[], players: EveningPlayer[]): TeamChipItem[] {
    return teams
        .map(tm => ({
            id: tm.id,
            name: tm.name,
            playerIds: players.filter(p => p.team_id === tm.id).map(p => p.id),
        }))
        .filter(tm => tm.playerIds.length > 0)
}

interface QuickSelectStripProps {
    teams: TeamChipItem[]
    currentPlayer?: { id: number; name: string } | null
    selectedIds: number[]
    appliedIds?: number[]
    onTapCurrent?: () => void
    onTapTeam: (playerIds: number[]) => void
    compact?: boolean
    className?: string
}

/**
 * One-tap chips above the player grid for picking the active thrower or toggling a whole team at once.
 */
export function QuickSelectStrip({
    teams,
    currentPlayer,
    selectedIds,
    appliedIds,
    onTapCurrent,
    onTapTeam,
    compact = false,
    className = '',
}: QuickSelectStripProps) {
    const t = useT()
    if (!currentPlayer && teams.length === 0) return null

    const currentPressed = currentPlayer != null && selectedIds.includes(currentPlayer.id)
    const currentDelivered = currentPlayer != null && !!appliedIds?.includes(currentPlayer.id)
    const sizeClass = compact ? 'min-h-9 px-2.5 py-1' : 'min-h-11 px-3 py-1.5'

    return (
        <div
            role="group"
            aria-label={t('quickEntry.quickSelect')}
            data-testid="quick-select-strip"
            className={`flex flex-wrap gap-1.5 ${className}`.trim()}
        >
            {currentPlayer && onTapCurrent && (
                <button
                    type="button"
                    aria-pressed={currentPressed}
                    data-testid="quick-select-current"
                    onClick={onTapCurrent}
                    className={`${sizeClass} text-xs rounded-full border font-bold inline-flex items-center gap-1 transition active:scale-95 ${
                        currentPressed
                            ? 'border-accent bg-accent text-on-accent'
                            : 'border-accent/50 bg-accent-tint text-accent-fg'
                    }`}
                >
                    <Target size={13} strokeWidth={2.2} aria-hidden="true"/>
                    <span className="truncate max-w-36">
                        {t('quickEntry.onTurnChip')}: {currentPlayer.name}
                    </span>
                    {currentDelivered && <span aria-hidden="true">✓</span>}
                </button>
            )}

            {teams.map(team => {
                const allSelected = team.playerIds.every(id => selectedIds.includes(id))
                const someSelected = !allSelected && team.playerIds.some(id => selectedIds.includes(id))
                const allDelivered = !!appliedIds && appliedIds.length > 0
                    && team.playerIds.every(id => appliedIds.includes(id))
                return (
                    <button
                        key={team.id}
                        type="button"
                        aria-pressed={allSelected}
                        data-testid={`quick-select-team-${team.id}`}
                        onClick={() => onTapTeam(team.playerIds)}
                        className={`${sizeClass} text-xs rounded-full border font-bold inline-flex items-center gap-1 transition active:scale-95 ${
                            allSelected
                                ? 'border-accent bg-accent text-on-accent'
                                : someSelected || allDelivered
                                    ? 'border-accent bg-accent-tint text-accent-fg'
                                    : 'border-line bg-surface-2 text-ink'
                        }`}
                    >
                        <Users size={13} strokeWidth={2.2} aria-hidden="true"/>
                        <span className="truncate max-w-32">{team.name}</span>
                        <span className="opacity-75">({team.playerIds.length})</span>
                        {allDelivered && <span aria-hidden="true">✓</span>}
                    </button>
                )
            })}
        </div>
    )
}
