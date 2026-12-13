import {Markdown} from '@/components/ui/Markdown.tsx'
import {useAppStore} from '@/store/app.ts'
import type {Game} from '@/types.ts'

/**
 * The game's description from its template plus the game's own note, shown while entering the result:
 * that is where the club writes down who pays what, which matters most for manual penalties.
 */
export function GameRules({game}: { game: Pick<Game, 'template_id' | 'note'> }) {
    const templates = useAppStore(s => s.gameTemplates) ?? []
    const description = templates.find(tmpl => tmpl.id === game.template_id)?.description?.trim()
    const note = game.note?.trim()
    if (!description && !note) return null
    return (
        <div className="flex flex-col gap-2 rounded-xl bg-surface-2 p-3 text-sm text-muted" data-testid="game-rules">
            {description && <Markdown text={description}/>}
            {note && <Markdown text={note}/>}
        </div>
    )
}
