import {type ReactNode, useState} from 'react'
import {ChevronDown} from 'lucide-react'
import {useT} from '@/i18n'
import type {ProtocolSection} from '@/lib/protocolTimeline.ts'
import type {PenaltyLogEntry} from '@/types.ts'

/** How many entries of a section show before the older ones fold away. */
export const FOLD_AFTER = 4

const money = (v: number) => new Intl.NumberFormat('de-DE', {style: 'currency', currency: 'EUR'}).format(v)
const time = (ms: number) => new Date(ms).toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'})

interface ProtocolSectionsProps {
    sections: ProtocolSection[]
    /** Without a single game there is nothing to head the entries with. */
    headings: boolean
    /** Off while filtering: whoever searches wants to see every match. */
    foldOlder: boolean
    renderEntry: (entry: PenaltyLogEntry) => ReactNode
    euroValue: (entry: PenaltyLogEntry) => number
}

/** The new design's penalty log: headed by game, a game's loser penalties and older entries folded. */
export function ProtocolSections({sections, headings, foldOlder, renderEntry, euroValue}: ProtocolSectionsProps) {
    const t = useT()
    const [openLosers, setOpenLosers] = useState<string[]>([])
    const [openOlder, setOpenOlder] = useState<string[]>([])
    const toggle = (set: typeof setOpenOlder, key: string) =>
        set(keys => keys.includes(key) ? keys.filter(k => k !== key) : [...keys, key])

    function status({game}: ProtocolSection) {
        if (!game) return null
        if (game.status === 'running' && game.started_at) {
            const minutes = Math.max(0, Math.floor((Date.now() - new Date(game.started_at).getTime()) / 60000))
            return <span className="text-positive-fg">{t('protocol.running').replace('{n}', String(minutes))}</span>
        }
        return game.winner_name ? <span>{t('protocol.wins').replace('{name}', game.winner_name)}</span> : null
    }

    return <>{sections.map(section => {
        const {key, game, entries} = section
        const losers = entries.filter(e => e.game_id !== null)
        const grouped = losers.length >= 2
        const single = grouped ? entries.filter(e => e.game_id === null) : entries
        // Folding away a single entry would cost the line it saves
        const older = foldOlder && single.length > FOLD_AFTER + 1 ? single.slice(FOLD_AFTER) : []
        const expanded = openOlder.includes(key)
        const hidden = new Set(expanded ? [] : older.map(e => e.id))
        const losersOpen = openLosers.includes(key)
        const amounts = new Set(losers.map(euroValue))
        const pending = !!game && (game.id < 0 || game._pendingStart || game._pendingFinish)

        return (
            <section key={key} data-testid="protocol-section">
                {headings && (
                    <h2 className="mt-3 flex items-baseline justify-between gap-3 pb-1 text-sm font-bold text-muted">
                        <span className="min-w-0 truncate">
                            {game ? game.name : t(section.kind === 'absence' ? 'protocol.absence' : 'protocol.noGame')}
                            {pending && <span className="ml-1.5 text-xs text-accent-fg">⏳ {t('sync.pendingBadge')}</span>}
                        </span>
                        {status(section)}
                    </h2>
                )}
                {entries.map(entry => {
                    if (!grouped || entry.game_id === null) return hidden.has(entry.id) ? null : renderEntry(entry)
                    // The group is shown once, where its newest entry would be
                    if (entry.id !== losers[0].id) return null
                    return (
                        <div key="losers" className="kce-card">
                            <button type="button" aria-expanded={losersOpen}
                                    className="flex min-h-14 w-full items-center gap-3 text-left"
                                    onClick={() => toggle(setOpenLosers, key)}>
                                <span className="text-xl" aria-hidden="true">🏆</span>
                                <span className="min-w-0 flex-1">
                                    <span className="block text-sm font-bold">{losers.length} {t('protocol.loserPenalties')}</span>
                                    <span className="block truncate text-xs text-muted">
                                        {amounts.size === 1 && `${t('protocol.each').replace('{amount}', money(euroValue(losers[0])))} · `}
                                        {time(entry.client_timestamp)}
                                    </span>
                                </span>
                                <span className="text-sm font-bold">{money(losers.reduce((s, l) => s + euroValue(l), 0))}</span>
                                <ChevronDown size={18} strokeWidth={2} aria-hidden="true"
                                             className={`text-muted ${losersOpen ? 'rotate-180' : ''}`}/>
                            </button>
                            {losersOpen && <div className="pl-8">{losers.map(renderEntry)}</div>}
                        </div>
                    )
                })}
                {older.length > 0 && (
                    <button type="button" aria-expanded={expanded} onClick={() => toggle(setOpenOlder, key)}
                            className="flex min-h-11 w-full items-center justify-center gap-1.5 text-sm font-bold text-muted">
                        {expanded ? t('protocol.less')
                            : t('protocol.older').replace('{n}', String(older.length))
                                .replace('{time}', time(older[older.length - 1].client_timestamp))}
                        <ChevronDown size={18} strokeWidth={2} aria-hidden="true" className={expanded ? 'rotate-180' : ''}/>
                    </button>
                )}
            </section>
        )
    })}</>
}
