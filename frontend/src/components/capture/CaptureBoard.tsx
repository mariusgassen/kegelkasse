import {useState} from 'react'
import {Mic, X} from 'lucide-react'
import {useT} from '@/i18n'
import {useMediaQuery, WIDE_SCREEN} from '@/hooks/useMediaQuery.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Switch} from '@/components/ui/Switch.tsx'
import type {CaptureController, DrinkKind} from '@/hooks/useCaptureController.ts'
import type {Evening, EveningPlayer, PenaltyType} from '@/types.ts'
import {PlayerTile} from './PlayerTile.tsx'
import {PenaltyPad} from './PenaltyPad.tsx'
import {RecentList} from './RecentList.tsx'
import {DrinkPanel} from './DrinkPanel.tsx'
import {HoldBar} from './HoldBar.tsx'
import {CaptureChips} from './CaptureChips.tsx'
import {CustomPenaltySheet} from './CustomPenaltySheet.tsx'
import {VoicePenaltySheet} from './VoicePenaltySheet.tsx'
import {QuickSelectStrip, buildTeamChips} from './QuickSelectStrip.tsx'
import {padCounts, sessionLines, trayLines as buildTrayLines} from './captureView.ts'

export interface PlayerOverview {
    penaltyEuro: number
    gameScore: number | null
    beerCount: number
    shotsCount: number
}

interface CaptureBoardProps {
    capture: CaptureController
    evening: Evening
    /** In list order: the signed-in member first. */
    players: EveningPlayer[]
    penaltyGroups: Array<[number, PenaltyType[]]>
    penaltyTypes: PenaltyType[]
    overview: Map<number, PlayerOverview>
    currentPlayerId: number | null
    isMe: (p: EveningPlayer) => boolean
    displayName: (p: EveningPlayer) => string
    money: (amount: number) => string
    time: (ts: number) => string
}

/** The quick entry: people · penalties · what just happened (see `lib/capture.ts`). */
export function CaptureBoard({
    capture, evening, players, penaltyGroups, penaltyTypes, overview, currentPlayerId, isMe, displayName, money, time,
}: CaptureBoardProps) {
    const t = useT()
    // Three columns on a landscape tablet, one below the other elsewhere
    const wide = useMediaQuery(WIDE_SCREEN, true)
    // `null`: capturing penalties. Otherwise a drink round is being put together.
    const [round, setRound] = useState<{ kind: DrinkKind; without: number[] } | null>(null)
    const [customOpen, setCustomOpen] = useState(false)
    const [voiceOpen, setVoiceOpen] = useState(false)
    const {selected, tray, applied, multi} = capture.state
    const collecting = !round && tray.length > 0
    const joining = round ? players.filter(p => !round.without.includes(p.id)) : []

    const lines = sessionLines(capture, evening)
    const counts = padCounts(capture, lines, new Map(penaltyTypes.map(pt => [pt.name, pt.id])))

    const trayLines = buildTrayLines(tray, penaltyTypes, capture.untray)
    const rows = selected.length ? lines : trayLines
    const sum = rows.reduce((total, line) => total + line.value, 0)
    const nameOf = (id: number) => {
        const p = players.find(pl => pl.id === id)
        return p ? displayName(p) : '?'
    }

    const status = selected.length
        ? {kicker: t('capture.instant'), title: selected.length === 1 ? nameOf(selected[0]) : `${selected.length} ${t('capture.people')}`}
        : collecting
            ? {kicker: t(applied.length ? 'capture.nextPerson' : 'capture.unsaved'), title: t('capture.whoWasIt')}
            : {kicker: t('capture.nobody'), title: t('capture.ready')}

    const toggleRound = (id: number) => setRound(r => r && ({
        ...r, without: r.without.includes(id) ? r.without.filter(x => x !== id) : [...r.without, id],
    }))
    const teamChips = buildTeamChips(evening.teams, players)
    const currentPlayerObj = currentPlayerId != null ? players.find(p => p.id === currentPlayerId) ?? null : null

    function startRound(kind: DrinkKind) {
        capture.release()
        setRound({kind, without: []})
    }

    const people = (
        <section aria-label={t('penalty.who')}
                 className={`flex flex-shrink-0 flex-col border-line ${wide ? 'w-[19rem] gap-2 overflow-y-auto border-r p-3' : 'max-h-[44vh] gap-1.5 overflow-y-auto border-b px-2 pb-2'}`}>
            <div className="flex min-h-11 items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-muted">{t(round ? 'capture.drinkWho' : 'penalty.who')}</h2>
                {round ? (
                    <div className="flex gap-1.5">
                        <Button type="button" onClick={() => setRound({...round, without: []})}>{t('action.all')}</Button>
                        <Button type="button" onClick={() => setRound({...round, without: players.map(p => p.id)})}>{t('action.none')}</Button>
                    </div>
                ) : (
                    <div className="flex items-center gap-2 [&>label]:min-h-11">
                        <Button type="button" className="!h-11 !w-11 !p-0 justify-center" aria-label={t('voice.title')}
                                onClick={() => setVoiceOpen(true)}>
                            <Mic size={18} strokeWidth={2} aria-hidden="true"/>
                        </Button>
                        <Switch checked={multi} onChange={capture.toggleMulti} label={t('capture.several')}/>
                    </div>
                )}
            </div>
            {!round && (
                <QuickSelectStrip
                    teams={teamChips}
                    currentPlayer={currentPlayerObj ? {id: currentPlayerObj.id, name: displayName(currentPlayerObj)} : null}
                    selectedIds={selected}
                    appliedIds={collecting ? applied : undefined}
                    onTapCurrent={currentPlayerObj ? () => capture.tapPlayer(currentPlayerObj.id) : undefined}
                    onTapTeam={capture.tapTeam}
                />
            )}
            <div className={`grid content-start gap-2 ${wide ? 'grid-cols-2' : 'grid-cols-3 sm:grid-cols-4'}`}>
                {players.map(p => {
                    const o = overview.get(p.id)
                    const joins = round ? !round.without.includes(p.id) : false
                    const drinks = [
                        o?.beerCount ? `🍺 ${o.beerCount}` : '',
                        o?.shotsCount ? `🥃 ${o.shotsCount}` : '',
                        o?.gameScore != null ? `🎳 ${o.gameScore}` : '',
                    ].filter(Boolean).join(' · ')
                    const saving = capture.saving.filter(s => s.playerIds.includes(p.id))
                        .reduce((total, s) => total + s.type.default_amount * s.count, 0)
                    return (
                        <PlayerTile key={p.id} name={displayName(p)} isMe={isMe(p)} isKing={p.is_king}
                                    isCurrent={!round && currentPlayerId === p.id}
                                    pressed={round ? joins : selected.includes(p.id)}
                                    waiting={collecting} delivered={collecting && applied.includes(p.id)}
                                    compact={!wide}
                                    value={money(o?.penaltyEuro ?? 0)}
                                    detail={round ? (joins ? '✓' : t('capture.drinkOut')) : drinks}
                                    pending={saving > 0 ? `+${money(saving)}` : undefined}
                                    onClick={() => round ? toggleRound(p.id) : capture.tapPlayer(p.id)}/>
                    )
                })}
            </div>
        </section>
    )

    const trayAction = collecting ? (
        applied.length > 0
            ? <Button type="button" variant="primary" className={wide ? 'mt-1' : undefined} onClick={capture.finish}>{t('action.done')}</Button>
            : <Button type="button" className={wide ? 'mt-1' : undefined} onClick={capture.discard}>{t('capture.discard')}</Button>
    ) : null

    const selectionActions = selected.length > 0 ? (
        <div className={wide ? 'mt-1 flex gap-2' : 'flex flex-shrink-0 gap-1.5'}>
            <Button type="button" className={wide ? 'flex-1' : undefined} disabled={capture.undoing} onClick={capture.cancel}>
                {t('action.cancel')}
            </Button>
            <Button type="button" variant="primary" className={wide ? 'flex-1' : undefined} onClick={capture.finish}>
                {t('action.done')}
            </Button>
        </div>
    ) : null

    /* What is selected or collected. On narrow screens it stays above the scrolling penalties
       with removable chips; wide screens show the full itemized list in the sidebar. */
    const statusPanel = (
        <div className={`flex flex-col gap-1 ${wide ? '' : 'flex-shrink-0 border-b border-line px-3 pb-1 pt-1.5'}`} data-testid="capture-status">
            <p className="flex justify-between gap-3 text-xs text-muted">
                <span className="min-w-0 truncate">{status.kicker}</span>
                {!wide && rows.length > 0 && (
                    <span className="whitespace-nowrap font-bold text-ink">
                        {rows.reduce((n, l) => n + l.count, 0)} {t('capture.penalties')} · {money(sum)}
                    </span>
                )}
            </p>
            <div className={`flex items-center justify-between gap-3 ${wide ? '' : 'min-h-11'}`}>
                <h2 className={`min-w-0 truncate font-display font-bold ${wide ? 'text-2xl' : 'text-xl'}`} aria-live="polite">{status.title}</h2>
                {!wide && trayAction}
                {!wide && selectionActions}
            </div>
            <HoldBar holdKey={capture.holdKey} durationMs={capture.holdMs} active={capture.holdActive}/>
            {/* Wide: the actions sit right under the name, so they never move while lines pile up */}
            {wide && trayAction}
            {wide && selectionActions}
            {!wide && <CaptureChips lines={rows} multiPerson={selected.length > 1} nameOf={nameOf} className="pt-1"/>}
            {wide && (rows.length > 0 ? (
                <>
                    <p className="flex items-baseline justify-between border-b border-line pt-2">
                        <span className="text-sm text-muted">
                            {rows.reduce((n, l) => n + l.count, 0)} {t('capture.penalties')}
                        </span>
                        <span className="font-display text-2xl font-bold">{money(sum)}</span>
                    </p>
                    {/* Newest first; the list scrolls on its own so the recent entries stay reachable */}
                    <ul className="max-h-[40vh] overflow-y-auto overscroll-contain">
                        {[...rows].reverse().map(line => (
                            <li key={line.key} className="flex min-h-12 items-center gap-2 border-b border-line/70">
                                <span aria-hidden="true">{line.icon}</span>
                                <span className="min-w-0 flex-1 truncate text-sm font-bold">
                                    {line.name}{line.count > 1 ? ` ×${line.count}` : ''}
                                    {selected.length > 1 && line.playerId != null && ` · ${nameOf(line.playerId)}`}
                                </span>
                                <span className="text-sm font-extrabold">{money(line.value)}</span>
                                {line.remove ? (
                                    <button type="button" onClick={line.remove}
                                            aria-label={`${t('capture.remove')}: ${line.name}`}
                                            className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-lg text-muted">
                                        <X size={18} strokeWidth={2} aria-hidden="true"/>
                                    </button>
                                ) : (
                                    <span className="w-11 text-center text-xs text-muted">{t('capture.saving')}</span>
                                )}
                            </li>
                        ))}
                    </ul>
                </>
            ) : (
                <p className="text-sm text-muted">{t(selected.length ? 'capture.hintSelected' : 'capture.hintIdle')}</p>
            ))}
        </div>
    )

    const pad = (
        <div className="flex flex-col gap-2.5">
            <div className="grid grid-cols-2 gap-2.5 border-b border-line pb-2.5">
                {(['beer', 'shots'] as const).map(kind => (
                    <button key={kind} type="button" onClick={() => startRound(kind)}
                            className={`rounded-xl border border-line font-extrabold transition-transform active:scale-[.97] ${wide ? 'min-h-14' : 'min-h-11 text-sm'}`}>
                        <span aria-hidden="true">{kind === 'beer' ? '🍺' : '🥃'}</span> {t(kind === 'beer' ? 'capture.beerRound' : 'capture.shotsRound')}
                    </button>
                ))}
            </div>
            {/* On a phone the price sits on each button, which leaves room for three of them side by side */}
            <PenaltyPad layout={wide ? 'tablet' : 'phone'} groups={penaltyGroups} counts={counts} money={money}
                        onTap={capture.tapPenalty} onCustom={() => setCustomOpen(true)}/>
        </div>
    )

    const recent = (
        <RecentList capture={capture} evening={evening} players={players}
                    displayName={displayName} money={money} time={time}/>
    )

    return (
        <div data-testid="capture-board"
             className={`flex min-h-0 flex-1 overflow-hidden ${wide ? 'flex-row' : 'flex-col'}`}
             style={{paddingLeft: 'env(safe-area-inset-left)', paddingRight: 'env(safe-area-inset-right)'}}>
            {people}
            {round ? (
                <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
                    <DrinkPanel kind={round.kind} onKind={kind => setRound({...round, kind})}
                                joining={joining.length} total={players.length}
                                onCancel={() => setRound(null)}
                                onBook={(variety) => {
                                    capture.bookDrinks(round.kind, joining.map(p => p.id), variety)
                                    setRound(null)
                                }}
                                celebrations={evening.celebrations}
                                rounds={evening.drink_rounds} time={time}/>
                </div>
            ) : wide ? (
                <>
                    <section aria-label={t('capture.penalties')} className="min-w-0 flex-1 overflow-y-auto p-3">{pad}</section>
                    <aside className="flex w-[18rem] flex-shrink-0 flex-col gap-4 overflow-y-auto border-l border-line p-3">
                        {statusPanel}
                        {recent}
                    </aside>
                </>
            ) : (
                <>
                    {statusPanel}
                    <section aria-label={t('capture.penalties')} className="min-h-0 flex-1 overflow-y-auto p-3">
                        {pad}
                        <div className="pt-4">{recent}</div>
                    </section>
                </>
            )}
            {voiceOpen && (
                <VoicePenaltySheet players={players} penaltyTypes={penaltyTypes} displayName={displayName} isMe={isMe}
                                   money={money} onClose={() => setVoiceOpen(false)} onBook={capture.bookAll}/>
            )}
            <CustomPenaltySheet
                open={customOpen}
                onClose={() => setCustomOpen(false)}
                players={players}
                initialPlayerIds={selected}
                displayName={displayName}
                isMe={isMe}
                onSubmit={capture.bookCustom}
            />
        </div>
    )
}
