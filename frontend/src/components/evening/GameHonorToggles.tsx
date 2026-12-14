import {useT} from '@/i18n'
import {Deco} from '@/components/ui/Deco.tsx'
import {usePresidentIcon} from '@/hooks/usePresidentIcon'

interface GameHonorTogglesProps {
    /** Opening game: its winner is the evening's king. */
    opener: boolean
    onOpener: (next: boolean) => void
    /** President game: its winner takes over the president pin. */
    president: boolean
    onPresident: (next: boolean) => void
    /** Another game of the evening is already the opening game. */
    openerTaken?: boolean
}

/**
 * King and president for a game. Only a single player can win either, so callers show these for
 * individual games only. The president is played out in a game of its own: one switch turns off the other.
 */
export function GameHonorToggles({opener, onOpener, president, onPresident, openerTaken}: GameHonorTogglesProps) {
    const t = useT()
    const icon = usePresidentIcon()
    const toggleClass = (on: boolean) =>
        `flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold transition border ${on ? 'border-accent text-accent-fg bg-accent/10' : 'border-line text-muted'}`

    return (
        <div className="flex flex-col gap-2">
            {openerTaken && !opener ? (
                <div className="text-xs text-muted px-3 py-2 rounded-lg border border-line opacity-50">
                    👑 {t('game.isOpener')} — {t('game.openerExists')}
                </div>
            ) : (
                <button type="button" aria-pressed={opener} className={toggleClass(opener)}
                        onClick={() => {
                            if (!opener && president) onPresident(false)
                            onOpener(!opener)
                        }}>
                    <span>{opener ? '✓' : '+'}</span>
                    <Deco>👑 </Deco>{t('game.isOpener')}
                </button>
            )}
            <button type="button" aria-pressed={president} className={toggleClass(president)}
                    onClick={() => {
                        if (!president && opener) onOpener(false)
                        onPresident(!president)
                    }}>
                <span>{president ? '✓' : '+'}</span>
                <Deco>{icon} </Deco>{t('game.presidentGameLabel')}
            </button>
        </div>
    )
}
