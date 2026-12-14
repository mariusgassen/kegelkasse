/**
 * Quick Entry overlay — fullscreen panel for fast penalty logging.
 * The header holds the island band and `GameBar` (game, whose turn, the throw ribbon); starting a
 * game, finishing it and correcting a throw happen in sheets. The new design replaces the body below with
 * `components/capture/CaptureBoard`; the classic body is three columns: players (selection) | penalties + drinks | per-player overview.
 * Drink rounds live as 🍺/🥃 buttons in the middle panel and reuse the same
 * player multi-selection as penalties (no separate sheet / hidden CTA).
 * Fully respects iOS safe-area insets (notch, home indicator, rounded corners).
 */
import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {useActiveEvening} from '@/hooks/useEvening.ts'
import {useIslandFullscreenStore} from '@/store/idleIsland.ts'
import {useAppStore, isAdmin} from '@/store/app.ts'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {toastError} from '@/utils/error.ts'
import {showToast} from '@/components/ui/Toast'
import {celebrate} from '@/lib/celebrate'
import {playSound} from '@/lib/soundboard'
import {sortPenaltyTypes} from '@/lib/penaltyTypes'
import {
    hasOpenerGame, manualPenaltyPayload, manualPenaltyRefs, penaltiesWithoutGame, scoreLeader, shouldCelebrateKing,
} from '@/lib/liveEvening.ts'
import {PenaltyPickButton} from '@/components/evening/PenaltyPickButton'
import {useThrowTracking, useAudioCallouts} from '@/hooks/useClub.ts'
import {buildTurnOrder} from '@/lib/turnOrder.ts'
import type {EveningPlayer, Game, GameTemplate, PenaltyLogEntry, PenaltyType} from '@/types.ts'
import {MeBadge} from '@/components/ui/MemberBadges.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {ProportionBar} from '@/components/ui/ProportionBar.tsx'
import {CountUp} from '@/components/ui/CountUp.tsx'
import {drinkTimeline} from '@/lib/quickEntryVisuals.ts'
import {announceQuickEntryEvent, QUICK_ENTRY_GAME_ACTION_EVENT} from '@/lib/quickEntryEvents.ts'
import {useUiDesign} from '@/lib/design'
import {useCaptureController} from '@/hooks/useCaptureController.ts'
import {CaptureBoard} from '@/components/capture/CaptureBoard.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {GameBar} from '@/components/capture/GameBar.tsx'
import {QuickSelectStrip, buildTeamChips} from '@/components/capture/QuickSelectStrip.tsx'
import {ThrowRibbon} from '@/components/capture/ThrowRibbon.tsx'
import {ThrowSheet} from '@/components/capture/ThrowSheet.tsx'
import {PinHeatmap} from '@/components/capture/PinHeatmap.tsx'
import {FinishGameSheet} from '@/components/capture/FinishGameSheet.tsx'
import {GameHonorToggles} from '@/components/evening/GameHonorToggles.tsx'
import {CustomPenaltySheet} from '@/components/capture/CustomPenaltySheet.tsx'
import {
    formatCustomPenaltyReceipt,
    saveCustomPenaltyTemplate,
    type CustomPenaltyPayload,
} from '@/lib/customPenalty.ts'
import {Play, Plus, X} from 'lucide-react'

function fe(v: number) {
    return v.toLocaleString('de-DE', {style: 'currency', currency: 'EUR'})
}

function fTime(ms: number) {
    return new Date(ms).toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'})
}


interface Props {
    eveningId: number
    players: EveningPlayer[]
    onClose: () => void
}

export function TabletQuickEntryPage({eveningId, players, onClose}: Props) {
    const t = useT()
    const qc = useQueryClient()
    const {evening, invalidate, cancelPendingItem} = useActiveEvening()
    const penaltyTypes = useAppStore(s => s.penaltyTypes)
    const regularMembers = useAppStore(s => s.regularMembers)
    const setIslandFullscreen = useIslandFullscreenStore(s => s.setFullscreen)
    useEffect(() => {
        setIslandFullscreen(true)
        return () => setIslandFullscreen(false)
    }, [setIslandFullscreen])
    // Kegelname: evening-player nickname, else the roster member's nickname, else the full name
    const dn = (p: {nickname?: string | null; name: string; regular_member_id?: number | null} | null | undefined): string => {
        if (!p) return ''
        const rm = p.regular_member_id != null
            ? regularMembers.find(m => m.id === p.regular_member_id)
            : regularMembers.find(m => m.name === p.name)
        return p.nickname || rm?.nickname || p.name
    }
    const gameTemplates: GameTemplate[] = useAppStore(s => s.gameTemplates) ?? []
    const user = useAppStore(s => s.user)
    const throwTracking = useThrowTracking()
    const audioCallouts = useAudioCallouts()

    // Mobile phone pane switcher ('book' = players + drinks/penalties, 'overview' = standings)
    const [mobilePane, setMobilePane] = useState<'book' | 'overview'>('book')
    const [cockpitCollapsed, setCockpitCollapsed] = useState<boolean>(() => {
        try {
            return localStorage.getItem('kegelkasse-qe-cockpit-collapsed') === 'true'
        } catch {
            return false
        }
    })
    function toggleCockpitCollapse() {
        const next = !cockpitCollapsed
        setCockpitCollapsed(next)
        try {
            localStorage.setItem('kegelkasse-qe-cockpit-collapsed', String(next))
        } catch {
            // Ignore unavailable localStorage.
        }
    }

    // Penalty / drink state
    const [selectedPlayerIds, setSelectedPlayerIds] = useState<number[]>([])
    function toggleTeam(ids: number[]) {
        if (!ids.length) return
        setSelectedPlayerIds(prev => {
            const allSelected = ids.every(id => prev.includes(id))
            if (allSelected) return prev.filter(id => !ids.includes(id))
            const added = ids.filter(id => !prev.includes(id))
            return [...prev, ...added]
        })
    }
    const [customOpen, setCustomOpen] = useState(false)
    const [flashingPenaltyId, setFlashingPenaltyId] = useState<number | null>(null)
    const [flashingDrink, setFlashingDrink] = useState<'beer' | 'shots' | null>(null)
    const [confirmingKey, setConfirmingKey] = useState<string | null>(null)
    const [deletingKey, setDeletingKey] = useState<string | null>(null)

    // Tap/click anywhere outside the recent event buttons (or press Escape) cancels delete confirmation.
    // Relying on onBlur alone fails on touch devices (iOS/iPadOS Safari does not focus buttons on tap,
    // and tapping a non-focusable area does not blur).
    useEffect(() => {
        if (!confirmingKey) return
        function cancelConfirm(e: Event) {
            const el = e.target instanceof Element
                ? e.target
                : e.target instanceof Node ? e.target.parentElement : null
            if (el?.closest('[data-recent-event]')) return
            setConfirmingKey(null)
        }
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === 'Escape') setConfirmingKey(null)
        }
        document.addEventListener('pointerdown', cancelConfirm, true)
        document.addEventListener('click', cancelConfirm, true)
        document.addEventListener('keydown', onKeyDown)
        return () => {
            document.removeEventListener('pointerdown', cancelConfirm, true)
            document.removeEventListener('click', cancelConfirm, true)
            document.removeEventListener('keydown', onKeyDown)
        }
    }, [confirmingKey])

    // Rows that just received a booking light up with a "+0,50 €" chip, so a mistap shows at once.
    const [booked, setBooked] = useState<{ids: number[]; label: string; key: number} | null>(null)
    const bookedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const flashingPenaltyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const flashingDrinkTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    function flashBooked(ids: number[], label: string) {
        if (bookedTimer.current) clearTimeout(bookedTimer.current)
        setBooked({ids, label, key: Date.now()})
        bookedTimer.current = setTimeout(() => setBooked(null), 1800)
    }
    useEffect(() => () => {
        if (bookedTimer.current) clearTimeout(bookedTimer.current)
        if (flashingPenaltyTimer.current) clearTimeout(flashingPenaltyTimer.current)
        if (flashingDrinkTimer.current) clearTimeout(flashingDrinkTimer.current)
    }, [])

    function playerNamesLabel(ids: number[]): string {
        const names = ids
            .map(id => players.find(p => p.id === id))
            .filter((p): p is EveningPlayer => Boolean(p))
            .map(p => dn(p))
        if (names.length <= 2) return names.join(', ')
        return `${names.slice(0, 2).join(', ')} +${names.length - 2}`
    }

    // Turn order state (mode comes from the game's turn_mode field)
    const [blockTeamIdx, setBlockTeamIdx] = useState(0)
    const [currentTurnIdx, setCurrentTurnIdx] = useState(0)

    // Finish game state
    const [finishGameOpen, setFinishGameOpen] = useState(false)
    // Picked by hand; with `winner_from_score` the scores preselect the winner until someone picks
    const [finishPickedWinner, setFinishPickedWinner] = useState('')
    const [finishScores, setFinishScores] = useState<Record<string, string>>({})
    const [finishPlayerPenalties, setFinishPlayerPenalties] = useState<Record<string, string>>({})
    const [finishSaving, setFinishSaving] = useState(false)

    // The throw tapped in the ribbon, corrected or voided in its sheet
    const [pickedThrowId, setPickedThrowId] = useState<number | null>(null)

    // New-game creation (admin-only, shown when no active game)
    const [showNewGame, setShowNewGame] = useState(false)
    const [creatingGame, setCreatingGame] = useState(false)
    // Set when the new game is picked from the "no game running" question: it starts at that penalty
    const [newGameStartAt, setNewGameStartAt] = useState<number | null>(null)
    // The template picked for the new game, and whether it decides the king or the president
    const [newGameTmpl, setNewGameTmpl] = useState<GameTemplate | null>(null)
    const [newGameOpener, setNewGameOpener] = useState(false)
    const [newGamePresident, setNewGamePresident] = useState(false)

    // "No game running" question after a penalty: only for bookings made since the quick entry opened,
    // asked again after the next booking when closed, not again for this game when declined
    const [openedAt] = useState(() => Date.now())
    const [noGameHandledUntil, setNoGameHandledUntil] = useState(0)
    const [noGameDeclinedKey, setNoGameDeclinedKey] = useState<string | null>(null)

    // Auto-advance refs — track game + throw count to detect new arrivals without false-positives
    const autoGameIdRef = useRef<number | undefined>(undefined)   // undefined = uninitialized
    const autoThrowsLenRef = useRef<number>(0)
    // Ref to turn order — avoids stale closure in init effect without adding turnOrder to deps
    const turnOrderRef = useRef<EveningPlayer[]>([])
    // Track which game we already did the active_player_id correction for (handles late-loading turnOrder)
    const correctedForGameRef = useRef<number | undefined>(undefined)

    // Pin heatmap sheet
    const [showHeatmap, setShowHeatmap] = useState(false)

    // The new design captures through its own model (see lib/capture.ts); the classic one is above
    const design = useUiDesign()
    const capture = useCaptureController({
        eveningId, evening, invalidate, cancelPendingItem, players, penaltyTypes, displayName: dn, money: fe,
    })
    const [confirmClose, setConfirmClose] = useState(false)
    // Collected penalties nobody has received yet would be lost: ask first
    const requestClose = () => capture.state.tray.length && !capture.state.applied.length
        ? setConfirmClose(true) : onClose()

    // Sort: current user first, then alphabetical
    const sortedPlayers = useMemo(() =>
        [...players].sort((a, b) => {
            const myId = user?.regular_member_id
            if (myId && a.regular_member_id === myId) return -1
            if (myId && b.regular_member_id === myId) return 1
            return a.name.localeCompare(b.name)
        }), [players, user?.regular_member_id])

    // Group penalty types by default_amount, sort groups ascending by amount; skip 0€ groups.
    // Within a group, alphabetical — the same order the API returns (price, then name).
    const penaltyGroups = useMemo(() => {
        const map = new Map<number, PenaltyType[]>()
        const sorted = sortPenaltyTypes(penaltyTypes)
        for (const pt of sorted) {
            if (pt.default_amount === 0) continue
            const key = pt.default_amount
            if (!map.has(key)) map.set(key, [])
            map.get(key)!.push(pt)
        }
        return [...map.entries()].sort(([a], [b]) => a - b)
    }, [penaltyTypes])

    // Per-entry euro value (matches ProtocolPage logic so totals stay consistent across views)
    const entryEuroValue = (l: PenaltyLogEntry): number => {
        if (l.mode === 'euro') return l.amount
        if (l.unit_amount != null) return l.amount * l.unit_amount
        const pt = penaltyTypes.find(pt => pt.name === l.penalty_type_name)
        return pt ? l.amount * pt.default_amount : 0
    }

    // Last 8 events mixed (manual penalties + drinks), newest first.
    // Exclude absence entries (player_id === null) and auto-created game loser penalties (game_id !== null).
    const recentEvents = useMemo(() => {
        if (!evening) return []
        type Event = {key: string; icon: string; label: string; time: number; id: number; type: 'penalty' | 'drink'}
        const events: Event[] = []
        for (const p of evening.penalty_log.filter(p => p.player_id !== null && p.game_id === null)) {
            const count = p.amount > 1 ? ` ×${p.amount}` : ''
            events.push({
                key: `p-${p.id}`,
                icon: p.icon,
                label: `${dn(players.find(pl => pl.id === p.player_id)) || p.player_name}${count}`,
                time: p.client_timestamp,
                id: p.id,
                type: 'penalty',
            })
        }
        for (const d of evening.drink_rounds) {
            const icon = d.drink_type === 'beer' ? '🍺' : '🥃'
            events.push({
                key: `d-${d.id}`,
                icon,
                label: `${d.participant_ids.length}×`,
                time: d.client_timestamp,
                id: d.id,
                type: 'drink',
            })
        }
        return events.sort((a, b) => b.time - a.time).slice(0, 30)
    }, [evening, players, regularMembers])

    // Active game for the strip: show for any open or running game (turn order is useful pre-start too)
    const activeGame: Game | undefined = useMemo(() =>
        evening?.games.find(g => (g.status === 'running' || g.status === 'open') && !(g as any).is_deleted),
        [evening])

    // Per-player overview for the right column (penalty € total, current game score, drink counts).
    // NO guest cap here: the cap is a treasury-only settlement rule. This preliminary overview shows
    // the penalties each player *actually* incurred (a guest with 70 € shows 70 €), so the displayed
    // rows, the Σ total and the Ø average all reflect real amounts.
    const playerOverview = useMemo(() => {
        type Agg = {penaltyEuro: number; gameScore: number | null; beerCount: number; shotsCount: number}
        if (!evening) return new Map<number, Agg>()
        const map = new Map<number, Agg>()
        for (const p of players) {
            map.set(p.id, {penaltyEuro: 0, gameScore: null, beerCount: 0, shotsCount: 0})
        }
        // Actual penalty totals per present player (uncapped)
        for (const l of evening.penalty_log) {
            if (l.player_id == null) continue
            const cur = map.get(l.player_id)
            if (!cur) continue
            cur.penaltyEuro += entryEuroValue(l)
        }
        // Drink rounds
        for (const r of evening.drink_rounds) {
            for (const pid of r.participant_ids) {
                const cur = map.get(pid)
                if (!cur) continue
                if (r.drink_type === 'beer') cur.beerCount += 1
                else cur.shotsCount += 1
            }
        }
        // Current game score per player (last cumulative on their throws, fallback to sum of pins)
        const game = evening.games.find(g => (g.status === 'running' || g.status === 'open') && !(g as any).is_deleted)
        if (game?.status === 'running') {
            for (const p of players) {
                const myThrows = game.throws.filter(th => th.player_id === p.id)
                if (myThrows.length === 0) continue
                const last = myThrows[myThrows.length - 1]
                const cur = map.get(p.id)!
                cur.gameScore = last.cumulative ?? myThrows.reduce((s, th) => s + th.pins, 0)
            }
        }
        return map
        // entryEuroValue is closure over penaltyTypes so penaltyTypes covers it
    }, [evening, players, penaltyTypes])

    // Σ Strafen — sum of the actual penalties of the present players only (uncapped).
    // Absence / retroactive entries (player_id === null) are deliberately excluded: they belong to
    // members who aren't at the table and would distort this preliminary present-players overview.
    const overviewTotalEuro = useMemo(() => {
        let s = 0
        for (const v of playerOverview.values()) s += v.penaltyEuro
        return s
    }, [playerOverview])
    // Ø Strafen — average of the actual penalties incurred per present player (uncapped).
    const overviewAvgEuro = useMemo(() => {
        const n = playerOverview.size
        if (n === 0) return 0
        let s = 0
        for (const v of playerOverview.values()) s += v.penaltyEuro
        return s / n
    }, [playerOverview])

    // Shared scale for the per-player bars: the evening's highest total is a full bar.
    const overviewMaxEuro = useMemo(() => {
        let m = 0
        for (const v of playerOverview.values()) m = Math.max(m, v.penaltyEuro)
        return m
    }, [playerOverview])

    // Drink rounds on a time axis (first round → now) instead of only a total.
    const drinksTimeline = useMemo(() => drinkTimeline(evening?.drink_rounds ?? [], Date.now()), [evening])

    // Overview column: sort by penalty € descending, alphabetical tiebreak.
    const overviewSortedPlayers = useMemo(() =>
        [...players].sort((a, b) => {
            const pa = playerOverview.get(a.id)?.penaltyEuro ?? 0
            const pb = playerOverview.get(b.id)?.penaltyEuro ?? 0
            if (pb !== pa) return pb - pa
            return a.name.localeCompare(b.name)
        }), [players, playerOverview])

    // FLIP animation refs for the overview column.
    const overviewRowRefs = useRef<Map<number, HTMLDivElement>>(new Map())
    const overviewPrevTopRef = useRef<Map<number, number>>(new Map())
    useLayoutEffect(() => {
        const prev = overviewPrevTopRef.current
        const next = new Map<number, number>()
        overviewRowRefs.current.forEach((el, id) => {
            next.set(id, el.getBoundingClientRect().top)
        })
        next.forEach((top, id) => {
            const old = prev.get(id)
            if (old != null && old !== top) {
                const el = overviewRowRefs.current.get(id)
                if (el) {
                    el.animate(
                        [{transform: `translateY(${old - top}px)`}, {transform: 'translateY(0)'}],
                        {duration: 350, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)'},
                    )
                }
            }
        })
        overviewPrevTopRef.current = next
    }, [overviewSortedPlayers])
    // Keep `runningGame` as alias for the finish-game actions (only valid when actually running)
    const runningGame = activeGame?.status === 'running' ? activeGame : undefined

    // Penalties booked while no game runs usually mean nobody pressed start: ask right after the booking.
    // The key changes with the next game or the next finished one, so declining holds until then.
    const noGameKey = `${activeGame?.id ?? 'none'}:${evening?.games.filter(g => g.status === 'finished').length ?? 0}`
    const unstartedPenalties = noGameDeclinedKey === noGameKey ? null
        : penaltiesWithoutGame(evening, Math.max(openedAt, noGameHandledUntil))
    const settleNoGamePrompt = () => { if (unstartedPenalties) setNoGameHandledUntil(unstartedPenalties.latest) }

    // A half-filled finish panel belongs to one game. Another device can finish or delete that game,
    // and its winner and scores must not reappear for whatever is running next. A game started offline
    // changes from its temporary (negative) id to the real one when it syncs — that is the same game.
    const finishGameIdRef = useRef<number | null>(null)
    useEffect(() => {
        const id = runningGame?.id
        if (id == null) return  // the panel is hidden meanwhile
        const previous = finishGameIdRef.current
        finishGameIdRef.current = id
        if (previous === null || previous === id || previous < 0) return
        setFinishGameOpen(false)
        setFinishPickedWinner('')
        setFinishScores({})
    }, [runningGame?.id])

    // Turn order — mode is fixed on the game, not a runtime choice
    const teams = evening?.teams ?? []
    // Players without a team assignment — a game can't start until every player is on a team
    const unassignedPlayers = teams.length > 0 ? players.filter(p => p.team_id === null) : []

    const finishWinnerPreselected = !!runningGame?.winner_from_score && !finishPickedWinner
    const finishWinnerRef = runningGame && finishWinnerPreselected
        ? scoreLeader(finishScores, manualPenaltyRefs(runningGame, evening?.players ?? [], teams), !!runningGame.lower_score_wins) ?? ''
        : finishPickedWinner
    const gameTurnMode = activeGame?.turn_mode ?? 'alternating'
    const turnOrder = useMemo(() =>
        buildTurnOrder(players, teams, gameTurnMode, blockTeamIdx),
        [players, teams, gameTurnMode, blockTeamIdx])
    const currentPlayer = turnOrder.length > 0
        ? turnOrder[currentTurnIdx % turnOrder.length]
        : null

    // Keep turnOrderRef in sync so the init effect can look up active_player_id without stale closure
    useEffect(() => { turnOrderRef.current = turnOrder }, [turnOrder])

    // Correction effect: if turnOrder was empty when the init effect ran (players still loading),
    // re-sync currentTurnIdx from active_player_id once turnOrder becomes available.
    // Only fires once per game (correctedForGameRef tracks this).
    useEffect(() => {
        const gid = activeGame?.id
        if (correctedForGameRef.current === gid) return  // already corrected for this game
        if (turnOrder.length === 0) return               // not ready yet — wait
        correctedForGameRef.current = gid
        const activePid = activeGame?.active_player_id ?? null
        if (activePid !== null) {
            const idx = turnOrder.findIndex(p => p.id === activePid)
            if (idx >= 0) setCurrentTurnIdx(idx)
        }
    }, [turnOrder, activeGame?.id, activeGame?.active_player_id])

    // Sync active player to backend whenever currentPlayer or activeGame changes
    // so the kiosk knows who is throwing without manual selection.
    // Guard: skip if turnOrder is empty (players still loading) to avoid overwriting server state.
    useEffect(() => {
        if (!activeGame || activeGame.status !== 'running' || !eveningId) return
        if (turnOrder.length === 0) return  // players not yet loaded — don't overwrite server value
        const pid = currentPlayer?.id ?? null
        api.setActivePlayer(eveningId, activeGame.id, pid).catch(() => {})
    }, [currentPlayer?.id, activeGame?.id, activeGame?.status, eveningId, turnOrder.length])

    // Auto-advance turn when a new throw arrives via SSE.
    const liveThrows = activeGame?.throws ?? []
    useEffect(() => {
        const gid = activeGame?.id
        const len = liveThrows.length

        // Uninitialized or game changed → align turn index to active_player_id (set by kiosk/camera)
        if (autoGameIdRef.current === undefined || autoGameIdRef.current !== gid) {
            autoGameIdRef.current = gid
            autoThrowsLenRef.current = len
            const activePid = activeGame?.active_player_id ?? null
            if (activePid !== null && turnOrderRef.current.length > 0) {
                const idxInOrder = turnOrderRef.current.findIndex(p => p.id === activePid)
                setCurrentTurnIdx(idxInOrder >= 0 ? idxInOrder : len)
            } else {
                setCurrentTurnIdx(len)
            }
            return
        }

        const prev = autoThrowsLenRef.current
        autoThrowsLenRef.current = len  // always update baseline (handles resets too)

        if (len > prev) {
            // One or more new throws — advance by delta
            setCurrentTurnIdx(prevIdx => prevIdx + (len - prev))
            const newThrows = liveThrows.slice(prev, len)
            if (throwTracking && newThrows.some(th => th.pins >= 9)) {
                celebrate('allnine', `🎯 ${t('celebration.allnine')}`)
            }
        }
    }, [liveThrows.length, activeGame?.id, activeGame?.active_player_id])

    function advanceTurn() {
        capture.release()  // moving on by hand ends the selection; the camera advancing does not
        setCurrentTurnIdx(prev => prev + 1)
    }

    function resetTurn() {
        setCurrentTurnIdx(0)
    }

    function switchTeam() {
        capture.release()
        setBlockTeamIdx(prev => (prev + 1) % Math.max(teams.length, 1))
        setCurrentTurnIdx(0)
    }

    /** `startedAt` backdates the start, so penalties booked before anyone pressed start count for the game. */
    async function handleStartGame(startedAt?: number) {
        if (!activeGame || activeGame.status !== 'open' || !evening) return
        if (teams.length === 0) {
            showToast(t('game.teamsRequired'), 'error')
            return
        }
        if (unassignedPlayers.length > 0) {
            showToast(t('team.cannotStartUnassigned'), 'error')
            return
        }
        try {
            await api.startGame(evening.id, activeGame.id, startedAt)
            invalidate()
            announceQuickEntryEvent({
                kind: 'game',
                icon: '🎳',
                title: activeGame.name,
                subtitle: t('game.start'),
                badge: '▶',
            })
        } catch (e: unknown) {
            toastError(e)
        }
    }

    // The island's start-game button: same as the top bar here — start the open game, else offer templates
    const gameActionRef = useRef<() => void>(() => {})
    gameActionRef.current = () => {
        if (activeGame) {
            if (activeGame.status === 'open') handleStartGame().catch(() => {})
        } else {
            setShowNewGame(true)
        }
    }
    useEffect(() => {
        const onAction = () => gameActionRef.current()
        window.addEventListener(QUICK_ENTRY_GAME_ACTION_EVENT, onAction)
        return () => window.removeEventListener(QUICK_ENTRY_GAME_ACTION_EVENT, onAction)
    }, [])

    function pickNewGameTemplate(tmpl: GameTemplate) {
        setNewGameTmpl(tmpl)
        setNewGameOpener(tmpl.winner_type === 'individual' && tmpl.is_opener && !hasOpenerGame(evening))
        setNewGamePresident(false)
    }

    function closeNewGame() {
        setShowNewGame(false)
        setNewGameStartAt(null)
        setNewGameTmpl(null)
    }

    async function handleCreateGame(tmpl: GameTemplate) {
        // King and president need a single winner: team games never decide them
        const individual = tmpl.winner_type === 'individual'
        setCreatingGame(true)
        try {
            const game = await api.addGame(eveningId, {
                name: tmpl.name,
                template_id: tmpl.id,
                is_opener: individual && newGameOpener,
                is_president_game: (individual && newGamePresident) || undefined,
                winner_type: tmpl.winner_type,
                turn_mode: tmpl.turn_mode,
                loser_penalty: tmpl.default_loser_penalty,
                per_point_penalty: tmpl.per_point_penalty,
                manual_penalties: tmpl.manual_penalties || undefined,
                winner_from_score: tmpl.winner_from_score || undefined,
                lower_score_wins: tmpl.lower_score_wins || undefined,
                client_timestamp: Date.now(),
            })
            if (teams.length === 0) {
                showToast(t('game.teamsRequired'), 'error')
            } else if (unassignedPlayers.length > 0) {
                showToast(t('team.cannotStartUnassigned'), 'error')
            } else {
                await api.startGame(eveningId, game.id, newGameStartAt ?? undefined)
            }
            invalidate()
            closeNewGame()
            announceQuickEntryEvent({
                kind: 'game',
                icon: '🎳',
                title: tmpl.name,
                subtitle: t('game.start'),
                badge: '▶',
            })
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setCreatingGame(false)
        }
    }

    function togglePlayer(id: number) {
        setSelectedPlayerIds(prev =>
            prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
        )
    }

    async function deleteRecentEvent(key: string, id: number, type: 'penalty' | 'drink') {
        const ev = recentEvents.find(e => e.key === key)
        // Pending item (id < 0) — cancel the queued operation directly (no server call)
        if (id < 0) {
            try {
                await cancelPendingItem(id, type)
            } catch (e: unknown) {
                toastError(e)
                return
            }
            announceQuickEntryEvent({
                kind: 'undo',
                icon: '↩️',
                title: ev?.label ?? t('action.delete'),
                subtitle: t('action.delete'),
                badge: '✕',
            })
            return
        }
        if (deletingKey !== null) return
        if (confirmingKey !== key) {
            setConfirmingKey(key)
            return
        }
        setDeletingKey(key)
        setConfirmingKey(null)
        try {
            if (type === 'penalty') {
                await api.deletePenalty(eveningId, id)
            } else {
                await api.deleteDrinkRound(eveningId, id)
            }
            invalidate()
            qc.invalidateQueries({queryKey: ['member-balances']})
            qc.invalidateQueries({queryKey: ['guest-balances']})
            announceQuickEntryEvent({
                kind: 'undo',
                icon: '↩️',
                title: ev?.label ?? t('action.delete'),
                subtitle: t('action.delete'),
                badge: '✕',
            })
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setDeletingKey(null)
        }
    }

    /**
     * A booking that failed is named, with its players. It is not selected again: it can fail long
     * after it was tapped, and would then ride along with whoever is being booked by that time.
     */
    function reportNotBooked(what: string, bookedIds: number[], e: unknown) {
        // A gateway timeout/error may still have been applied by the server — never claim "Not booked"
        const status = e instanceof Error && 'status' in e ? (e as {status?: unknown}).status : undefined
        if (status === 502 || status === 504) {
            toastError(new Error(`${t('sync.unanswered')} (${what} – ${playerNamesLabel(bookedIds)})`))
            return
        }
        // Signing in again and queued requests have messages of their own
        const own = !(e instanceof Error) || ['UnauthorizedError', 'OfflineQueuedError'].includes(e.name)
        toastError(own ? e : new Error(`${t('capture.lost')}: ${what} – ${playerNamesLabel(bookedIds)} (${(e as Error).message})`))
    }

    async function logPenalty(pt: PenaltyType) {
        if (selectedPlayerIds.length === 0) return
        const bookedIds = [...selectedPlayerIds]
        // Released as the booking leaves, not when it arrives: whoever is tapped next starts a new
        // selection, however slow the network is
        setSelectedPlayerIds([])
        try {
            await api.addPenalty(eveningId, {
                player_ids: bookedIds,
                penalty_type_name: pt.name,
                icon: pt.icon,
                amount: 1,
                mode: 'count',
                unit_amount: pt.default_amount,
                client_timestamp: Date.now(),
            })
            if (audioCallouts) playSound(pt.sound_key)
            invalidate()
            qc.invalidateQueries({queryKey: ['member-balances']})
            qc.invalidateQueries({queryKey: ['guest-balances']})
            flashBooked(bookedIds, `+${fe(pt.default_amount)}`)
            announceQuickEntryEvent({
                kind: 'penalty',
                icon: pt.icon,
                title: pt.name,
                subtitle: playerNamesLabel(bookedIds),
                badge: `+${fe(pt.default_amount * bookedIds.length)}`,
            })
            setFlashingPenaltyId(pt.id)
            if (flashingPenaltyTimer.current) clearTimeout(flashingPenaltyTimer.current)
            flashingPenaltyTimer.current = setTimeout(() => setFlashingPenaltyId(null), 800)
        } catch (e: unknown) {
            reportNotBooked(pt.name, bookedIds, e)
        }
    }

    async function handleCustomPenalty(payload: CustomPenaltyPayload) {
        try {
            await api.addPenalty(eveningId, {
                player_ids: payload.playerIds,
                penalty_type_name: payload.name,
                icon: payload.icon,
                amount: payload.amount,
                mode: payload.mode,
                unit_amount: payload.unitAmount,
                client_timestamp: Date.now(),
            })
        } catch (e: unknown) {
            toastError(e)
            throw e
        }
        if (payload.saveAsTemplate) {
            void saveCustomPenaltyTemplate(payload, qc)
        }
        invalidate()
        qc.invalidateQueries({queryKey: ['member-balances']})
        qc.invalidateQueries({queryKey: ['guest-balances']})
        const {title, badge, perPersonLabel} = formatCustomPenaltyReceipt(payload, fe)
        setSelectedPlayerIds([])
        flashBooked(payload.playerIds, perPersonLabel)
        announceQuickEntryEvent({
            kind: 'penalty',
            icon: payload.icon,
            title,
            subtitle: playerNamesLabel(payload.playerIds),
            badge,
        })
    }

    // Log a drink round for the currently selected players — same selection flow as penalties.
    async function logDrink(type: 'beer' | 'shots') {
        if (selectedPlayerIds.length === 0) return
        const bookedIds = [...selectedPlayerIds]
        setSelectedPlayerIds([])
        try {
            await api.addDrinkRound(eveningId, {
                drink_type: type,
                participant_ids: bookedIds,
                client_timestamp: Date.now(),
            })
            invalidate()
            qc.invalidateQueries({queryKey: ['member-balances']})
            qc.invalidateQueries({queryKey: ['guest-balances']})
            flashBooked(bookedIds, `+${type === 'beer' ? '🍺' : '🥃'}`)
            announceQuickEntryEvent({
                kind: 'drink',
                icon: type === 'beer' ? '🍺' : '🥃',
                title: type === 'beer' ? t('drinks.beer') : t('drinks.shots'),
                subtitle: playerNamesLabel(bookedIds),
                badge: `${bookedIds.length}×`,
            })
            setFlashingDrink(type)
            if (flashingDrinkTimer.current) clearTimeout(flashingDrinkTimer.current)
            flashingDrinkTimer.current = setTimeout(() => setFlashingDrink(null), 800)
        } catch (e: unknown) {
            reportNotBooked(type === 'beer' ? t('drinks.beer') : t('drinks.shots'), bookedIds, e)
        }
    }

    // Both rethrow after the toast, so the throw sheet stays open on a failure
    async function handleVoidThrow(throwId: number) {
        if (!activeGame) return
        try {
            await api.deleteCameraThrow(eveningId, activeGame.id, throwId)
            invalidate()
        } catch (e: unknown) {
            toastError(e)
            throw e
        }
    }

    async function handleSaveThrow(throwId: number, pins: number, cumulative: number | null) {
        if (!activeGame) return
        try {
            await api.updateCameraThrow(eveningId, activeGame.id, throwId, {pins, cumulative})
            invalidate()
        } catch (e: unknown) {
            toastError(e)
            throw e
        }
    }

    async function handleFinishGame() {
        if (!runningGame || !finishWinnerRef || !evening) return
        setFinishSaving(true)
        try {
            const scores: Record<string, number> = {}
            for (const [ref, val] of Object.entries(finishScores)) {
                const n = parseFloat(val)
                if (!isNaN(n)) scores[ref] = n
            }
            // Fall back to last camera-throw cumulative for winner if no manual score entered
            const lastThrow = liveThrows.slice(-1)[0]
            if (!(finishWinnerRef in scores) && lastThrow?.cumulative != null) {
                scores[finishWinnerRef] = lastThrow.cumulative
            }
            let winnerName = finishWinnerRef
            if (finishWinnerRef.startsWith('p:')) {
                const pid = parseInt(finishWinnerRef.slice(2))
                const wp = evening.players.find(p => p.id === pid)
                winnerName = wp ? dn(wp) : finishWinnerRef
            } else if (finishWinnerRef.startsWith('t:')) {
                const tid = parseInt(finishWinnerRef.slice(2))
                winnerName = evening.teams.find(t => t.id === tid)?.name ?? finishWinnerRef
            }
            await api.finishGame(evening.id, runningGame.id, {
                winner_ref: finishWinnerRef,
                winner_name: winnerName,
                scores,
                ...(runningGame.manual_penalties
                    ? {player_penalties: manualPenaltyPayload(finishPlayerPenalties)}
                    : {loser_penalty: runningGame.loser_penalty}),
            })
            if (shouldCelebrateKing(evening, runningGame, finishWinnerRef)) {
                celebrate('king', `👑 ${t('celebration.king')}`)
            }
            invalidate()
            qc.invalidateQueries({queryKey: ['member-balances']})
            qc.invalidateQueries({queryKey: ['guest-balances']})
            if (runningGame.is_president_game) {
                qc.invalidateQueries({queryKey: ['pins']})
                qc.invalidateQueries({queryKey: ['president-history']})
            }
            announceQuickEntryEvent({
                kind: 'game',
                icon: '🏁',
                title: runningGame.name,
                subtitle: winnerName,
                badge: '✓',
            })
            setFinishGameOpen(false)
            setFinishPickedWinner('')
            setFinishScores({})
            setFinishPlayerPenalties({})
            resetTurn()
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setFinishSaving(false)
        }
    }

    const noSelection = selectedPlayerIds.length === 0
    const lastThrow = liveThrows.length > 0 ? liveThrows[liveThrows.length - 1] : null
    const pickedThrow = liveThrows.find(th => th.id === pickedThrowId) ?? null
    const throwerName = (playerId: number | null) => {
        const p = playerId != null ? players.find(pl => pl.id === playerId) : null
        return p ? dn(p) : null
    }

    // Shared button style helpers
    function penaltyBtnStyle(isFlashing: boolean) {
        return {
            background: isFlashing ? 'var(--positive-tint)' : 'var(--surface-2)',
            borderColor: isFlashing ? 'var(--positive)' : 'var(--line)',
            color: isFlashing ? 'var(--positive-fg)' : 'var(--ink)',
        }
    }

    return (
        <div className="kce-kiosk" style={{
            position: 'fixed',
            inset: 0,
            zIndex: 30,
            background: 'var(--canvas)',
            display: 'flex',
            flexDirection: 'column',
        }}>
            {/* Safe-area spacer matching RootLayout so the 56px island row aligns 1:1 with <header> */}
            <div className="safe-top flex-shrink-0" style={{background: 'var(--surface)'}}/>

            {/* ── Header: the island band, then the game bar ── */}
            <header
                className="flex-shrink-0"
                style={{
                    background: 'var(--surface)',
                    borderBottom: '1px solid var(--line)',
                    paddingBottom: '8px',
                    paddingLeft: 'max(env(safe-area-inset-left), 12px)',
                    paddingRight: 'max(env(safe-area-inset-right), 12px)',
                }}
            >
                {/* 56px island band: close on the far left, the centre stays clear for the island */}
                <div className="h-14 flex-shrink-0 flex items-center justify-between gap-2">
                    <Button type="button" variant="secondary" size="sm" onClick={requestClose}
                            className="!h-11 !w-11 !p-0 justify-center" aria-label={t('action.close')}>
                        <X size={18} strokeWidth={2} aria-hidden="true"/>
                    </Button>
                    {design === 'new' && (
                        // Right of the island; the classic design shows these under its overview column
                        <dl className="hidden md:flex gap-5 text-right">
                            <div>
                                <dt className="text-xs text-muted">{t('quickEntry.totalPenalty')}</dt>
                                <dd className="font-display text-lg font-bold" data-testid="capture-total">{fe(overviewTotalEuro)}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted">{t('quickEntry.averagePenalty')}</dt>
                                <dd className="font-display text-lg font-bold">{fe(overviewAvgEuro)}</dd>
                            </div>
                        </dl>
                    )}
                </div>

                <GameBar
                    game={activeGame}
                    noTeams={teams.length === 0}
                    unassigned={unassignedPlayers.length}
                    collapsed={cockpitCollapsed}
                    onToggleCollapse={toggleCockpitCollapse}
                    onNewGame={() => setShowNewGame(true)}
                    onStart={() => { handleStartGame().catch(() => {}) }}
                    onFinish={() => setFinishGameOpen(true)}
                    turn={throwTracking && turnOrder.length > 0 ? {
                        current: dn(currentPlayer),
                        // The next three, without coming round to the current player again
                        queue: Array.from({length: Math.min(3, turnOrder.length - 1)}, (_, i) =>
                            dn(turnOrder[(currentTurnIdx + i + 1) % turnOrder.length])),
                        onAdvance: advanceTurn,
                        switchTeam: gameTurnMode === 'block' && teams.length >= 1 ? {
                            next: teams.length > 1 ? teams[(blockTeamIdx + 1) % teams.length]?.name ?? null : null,
                            onPress: switchTeam,
                        } : undefined,
                    } : undefined}
                    ribbon={throwTracking && liveThrows.length > 0 ? (
                        <ThrowRibbon
                            throws={liveThrows.map(th => ({...th, name: throwerName(th.player_id)}))}
                            onPick={setPickedThrowId}
                            onHeatmap={liveThrows.some(th => th.pin_states && th.pin_states.length === 9)
                                ? () => setShowHeatmap(true) : undefined}/>
                    ) : undefined}
                />

                {/* Mobile phone mode switcher (< lg, classic design): segmented control inside the header */}
                <div
                    className={`lg:hidden mt-2 p-0.5 rounded-xl border border-line items-center gap-1 ${design === 'new' ? 'hidden' : 'flex'}`}
                    style={{background: 'var(--surface-2)'}}
                >
                    <button
                        type="button"
                        data-testid="quick-entry-tab-book"
                        aria-pressed={mobilePane === 'book'}
                        onClick={() => setMobilePane('book')}
                        className="flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 border"
                        style={{
                            background: mobilePane === 'book' ? 'var(--accent-tint)' : 'transparent',
                            borderColor: mobilePane === 'book' ? 'var(--accent)' : 'transparent',
                            color: mobilePane === 'book' ? 'var(--accent-fg)' : 'var(--muted)',
                        }}
                    >
                        <span>{t('quickEntry.mobileBook')}</span>
                        {selectedPlayerIds.length > 0 && (
                            <span
                                className="px-1.5 rounded-full text-xs font-extrabold"
                                style={{background: 'var(--accent)', color: 'var(--on-accent)'}}
                            >
                                {selectedPlayerIds.length}
                            </span>
                        )}
                    </button>
                    <button
                        type="button"
                        data-testid="quick-entry-tab-overview"
                        aria-pressed={mobilePane === 'overview'}
                        onClick={() => setMobilePane('overview')}
                        className="flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 border"
                        style={{
                            background: mobilePane === 'overview' ? 'var(--accent-tint)' : 'transparent',
                            borderColor: mobilePane === 'overview' ? 'var(--accent)' : 'transparent',
                            color: mobilePane === 'overview' ? 'var(--accent-fg)' : 'var(--muted)',
                        }}
                    >
                        <span>{t('quickEntry.mobileOverview')}</span>
                    </button>
                </div>
            </header>

            {runningGame && evening && (
                <FinishGameSheet
                    open={finishGameOpen}
                    game={runningGame}
                    teams={evening.teams}
                    players={evening.players}
                    winnerRef={finishWinnerRef}
                    onWinner={setFinishPickedWinner}
                    winnerPreselected={finishWinnerPreselected && !!finishWinnerRef}
                    scores={finishScores}
                    onScore={(key, value) => setFinishScores(prev => ({...prev, [key]: value}))}
                    playerPenalties={finishPlayerPenalties}
                    onPlayerPenalty={(ref, value) => setFinishPlayerPenalties(prev => ({...prev, [ref]: value}))}
                    lastCumulative={lastThrow?.cumulative ?? null}
                    saving={finishSaving}
                    displayName={dn}
                    money={fe}
                    onClose={() => setFinishGameOpen(false)}
                    onSubmit={() => { handleFinishGame().catch(() => {}) }}
                />
            )}
            <Sheet open={!!unstartedPenalties && !showNewGame} onClose={settleNoGamePrompt}
                   title={t('quickEntry.noGamePrompt.title')}>
                <div className="flex flex-col gap-3" data-testid="no-game-prompt">
                    <p className="text-sm text-muted">
                        {activeGame
                            ? t('quickEntry.noGamePrompt.startMessage').replace('{name}', activeGame.name)
                            : t('quickEntry.noGamePrompt.newMessage')}
                    </p>
                    {activeGame ? (
                        <Button type="button" variant="primary" block onClick={() => {
                            const from = unstartedPenalties?.first
                            settleNoGamePrompt()
                            handleStartGame(from).catch(() => {})
                        }}>
                            <Play size={18} strokeWidth={2} aria-hidden="true"/>
                            {t('quickEntry.noGamePrompt.start').replace('{name}', activeGame.name)}
                        </Button>
                    ) : (
                        <Button type="button" variant="primary" block onClick={() => {
                            setNewGameStartAt(unstartedPenalties?.first ?? null)
                            settleNoGamePrompt()
                            setShowNewGame(true)
                        }}>
                            <Plus size={18} strokeWidth={2} aria-hidden="true"/>{t('quickEntry.newGame')}
                        </Button>
                    )}
                    <Button type="button" variant="secondary" block onClick={() => setNoGameDeclinedKey(noGameKey)}>
                        {t('quickEntry.noGamePrompt.withoutGame')}
                    </Button>
                </div>
            </Sheet>
            <Sheet open={showNewGame && !activeGame} onClose={closeNewGame} title={t('quickEntry.newGame')}
                   onSubmit={() => { if (newGameTmpl && !creatingGame) handleCreateGame(newGameTmpl).catch(() => {}) }}>
                <div className="flex flex-col gap-3">
                    <div>
                        <div className="field-label">{t('club.gameTemplates')}</div>
                        <div className="flex flex-wrap gap-2">
                            {gameTemplates.map(tmpl => (
                                <button key={tmpl.id} type="button" aria-pressed={newGameTmpl?.id === tmpl.id}
                                        className={`chip ${newGameTmpl?.id === tmpl.id ? 'active' : ''}`}
                                        disabled={creatingGame} onClick={() => pickNewGameTemplate(tmpl)}>
                                    {tmpl.is_opener ? '👑 ' : ''}{tmpl.name}
                                </button>
                            ))}
                        </div>
                    </div>
                    {newGameTmpl?.winner_type === 'individual' && (
                        <GameHonorToggles opener={newGameOpener} onOpener={setNewGameOpener}
                                          openerTaken={hasOpenerGame(evening)}
                                          president={newGamePresident} onPresident={setNewGamePresident}/>
                    )}
                    <Button type="submit" variant="primary" block disabled={!newGameTmpl || creatingGame}>
                        <Play size={18} strokeWidth={2} aria-hidden="true"/>{t('game.start')}
                    </Button>
                </div>
            </Sheet>
            <ThrowSheet throw={pickedThrow} name={pickedThrow ? throwerName(pickedThrow.player_id) : null}
                        canEdit={isAdmin(user)} onClose={() => setPickedThrowId(null)}
                        onVoid={handleVoidThrow} onSave={handleSaveThrow}/>
            <Sheet open={showHeatmap} onClose={() => setShowHeatmap(false)} title={t('quickEntry.heatmapTitle')}>
                <PinHeatmap throws={liveThrows}/>
            </Sheet>

            {design === 'new' && evening && (
                <CaptureBoard capture={capture} evening={evening} players={sortedPlayers}
                              penaltyGroups={penaltyGroups} penaltyTypes={penaltyTypes} overview={playerOverview}
                              currentPlayerId={throwTracking ? currentPlayer?.id ?? null : null}
                              isMe={p => user?.regular_member_id != null && p.regular_member_id === user.regular_member_id}
                              displayName={dn} money={fe} time={fTime}/>
            )}
            {confirmClose && (
                <ConfirmSheet open withCancel title={t('capture.discardTitle')} message={t('capture.discardMessage')}
                              confirmLabel={t('capture.discard')}
                              onClose={() => setConfirmClose(false)}
                              onConfirm={() => {
                                  capture.discard()
                                  onClose()
                              }}/>
            )}
            <CustomPenaltySheet
                open={design === 'classic' && customOpen}
                onClose={() => setCustomOpen(false)}
                players={sortedPlayers}
                initialPlayerIds={selectedPlayerIds}
                displayName={dn}
                isMe={p => user?.regular_member_id != null && p.regular_member_id === user.regular_member_id}
                onSubmit={handleCustomPenalty}
            />

            {/* ── Three-column body on wide landscape tablets (`lg`), dedicated mobile phone layout below `lg` — respects side safe areas ── */}
            {design === 'classic' && <div className="flex flex-col lg:flex-row flex-1 min-h-0 overflow-hidden" style={{
                paddingLeft: 'env(safe-area-inset-left)',
                paddingRight: 'env(safe-area-inset-right)',
            }}>

                {/* Column 1: Players — FIRST on mobile (`order-1`) in a 2-col thumb grid so you pick players before tapping penalties */}
                <div
                    className={`${mobilePane === 'overview' ? 'hidden lg:flex' : 'flex'} flex-col flex-shrink-0 min-h-0 w-full lg:w-[22%] border-b lg:border-b-0 lg:border-r border-line max-h-[32vh] lg:max-h-none order-1 lg:order-none`}
                >
                    {/* Header row: label + selection status + All/None */}
                    <div className="flex items-center gap-1 px-2.5 pt-2 pb-1.5 flex-shrink-0">
                        <span className="field-label">{t('penalty.who')}</span>
                        <span className="flex-1 text-xs text-muted text-center font-medium">
                            {noSelection
                                ? t('quickEntry.selectPlayer')
                                : `${selectedPlayerIds.length} ${t('quickEntry.selected')}`}
                        </span>
                        <Button
                            type="button"
                            variant="secondary" size="xs"
                            onClick={() => setSelectedPlayerIds(sortedPlayers.map(p => p.id))}
                        >
                            {t('action.all')}
                        </Button>
                        <Button
                            type="button"
                            variant="secondary" size="xs"
                            onClick={() => setSelectedPlayerIds([])}
                        >
                            {t('action.none')}
                        </Button>
                    </div>

                    {/* Team & active-thrower one-tap quick select */}
                    <QuickSelectStrip
                        compact
                        className="px-2.5 pb-1.5 flex-shrink-0"
                        teams={buildTeamChips(teams, sortedPlayers)}
                        currentPlayer={throwTracking && currentPlayer ? {id: currentPlayer.id, name: dn(currentPlayer)} : null}
                        selectedIds={selectedPlayerIds}
                        onTapCurrent={() => { if (currentPlayer) togglePlayer(currentPlayer.id) }}
                        onTapTeam={toggleTeam}
                    />

                    {/* ── Player list: 2-col grid on phones, 3-col on small tablets, 1-col vertical stack on lg tablets ── */}
                    <div className="flex-1 overflow-y-auto px-2.5 pb-2 grid grid-cols-2 sm:grid-cols-3 lg:flex lg:flex-col gap-1.5 content-start">
                        {sortedPlayers.map(p => {
                            const isMe = user?.regular_member_id !== null &&
                                p.regular_member_id === user?.regular_member_id
                            const isSelected = selectedPlayerIds.includes(p.id)
                            const isCurrent = throwTracking && currentPlayer?.id === p.id
                            return (
                                <button
                                    key={p.id}
                                    type="button"
                                    className={`w-full text-left px-2.5 py-2 rounded-xl border font-bold text-xs
                                        transition active:scale-95 flex items-center gap-1
                                        ${isSelected
                                            ? 'border-accent text-accent-fg'
                                            : isCurrent
                                                ? 'border-accent text-accent'
                                                : 'border-line text-ink'}
                                    `}
                                    style={{
                                        background: isSelected
                                            ? 'var(--accent-tint)'
                                            : isCurrent
                                                ? 'color-mix(in srgb, var(--accent) 12%, transparent)'
                                                : 'var(--surface-2)',
                                    }}
                                    onClick={() => togglePlayer(p.id)}
                                >
                                    {isCurrent && <span className="text-xs">🎳</span>}
                                    {p.is_king && <span className="text-sm">👑</span>}
                                    <span className="flex-1 truncate">{dn(p)}</span>
                                    {isMe && (
                                        <MeBadge/>
                                    )}
                                </button>
                            )
                        })}
                    </div>
                </div>

                {/* Column 2: Drinks + Penalties — SECOND on mobile (`order-2`), directly below the player grid */}
                <div className={`${mobilePane === 'overview' ? 'hidden lg:block' : 'block'} flex-1 min-h-0 overflow-y-auto p-3 border-b lg:border-b-0 lg:border-r border-line order-2 lg:order-none`}>
                    {/* Drinks — same multi-select flow as penalties (no separate sheet) */}
                    <div className="mb-4">
                        <div className="field-label mb-2">{t('drinks.title')}</div>
                        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
                            {(['beer', 'shots'] as const).map(dt => {
                                const isFlashing = flashingDrink === dt
                                return (
                                    <button
                                        key={dt}
                                        type="button"
                                        disabled={noSelection}
                                        className={`px-4 py-3 rounded-xl border font-bold text-sm
                                            transition active:scale-95
                                            disabled:opacity-40 disabled:cursor-not-allowed
                                        `}
                                        style={penaltyBtnStyle(isFlashing)}
                                        onClick={() => logDrink(dt)}
                                    >
                                        {isFlashing ? '✓ ' : ''}{dt === 'beer' ? '🍺' : '🥃'} {dt === 'beer' ? t('drinks.beer') : t('drinks.shots')}
                                    </button>
                                )
                            })}
                        </div>
                        {drinksTimeline && (
                            <div className="mt-2" data-testid="drink-timeline">
                                <div
                                    role="img"
                                    aria-label={t('quickEntry.drinkTimeline')
                                        .replace('{beer}', String(drinksTimeline.points.filter(p => p.type === 'beer').length))
                                        .replace('{shots}', String(drinksTimeline.points.filter(p => p.type === 'shots').length))}
                                    className="relative rounded-md"
                                    style={{height: 28, background: 'var(--surface-2)', border: '1px solid var(--line)'}}
                                >
                                    {drinksTimeline.points.map(pt => (
                                        <span
                                            key={pt.id}
                                            data-drink={pt.type}
                                            className="absolute bottom-0.5 rounded-sm"
                                            style={{
                                                left: `clamp(2px, calc(${pt.left}% - 2px), calc(100% - 6px))`,
                                                width: 4,
                                                height: `${Math.max(25, (pt.size / drinksTimeline.maxSize) * 85)}%`,
                                                background: pt.type === 'beer' ? 'var(--accent)' : 'var(--accent-2)',
                                            }}
                                        />
                                    ))}
                                </div>
                                <div className="flex justify-between text-xs text-muted mt-0.5">
                                    <span>{fTime(drinksTimeline.start)}</span>
                                    <span className="flex gap-2">
                                        <span className="flex items-center gap-1"><span aria-hidden className="inline-block w-2 h-2 rounded-full" style={{background: 'var(--accent)'}}/>{t('drinks.beer')}</span>
                                        <span className="flex items-center gap-1"><span aria-hidden className="inline-block w-2 h-2 rounded-full" style={{background: 'var(--accent-2)'}}/>{t('drinks.shots')}</span>
                                    </span>
                                    <span>{fTime(drinksTimeline.end)}</span>
                                </div>
                            </div>
                        )}
                    </div>
                    {penaltyGroups.map(([amount, types]) => (
                        <div key={amount} className="mb-4">
                            <div className="field-label mb-2">{fe(amount)}</div>
                            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
                                {types.map(pt => {
                                    const isFlashing = flashingPenaltyId === pt.id
                                    return (
                                        <PenaltyPickButton
                                            key={pt.id}
                                            type={pt}
                                            disabled={noSelection}
                                            className={`px-4 py-3 rounded-xl border font-bold text-sm
                                                transition active:scale-95
                                                disabled:opacity-40 disabled:cursor-not-allowed
                                            `}
                                            style={penaltyBtnStyle(isFlashing)}
                                            onSelect={() => logPenalty(pt)}
                                        >
                                            {isFlashing ? '✓ ' : ''}{pt.icon} {pt.name}
                                        </PenaltyPickButton>
                                    )
                                })}
                            </div>
                        </div>
                    ))}
                    <button
                        type="button"
                        onClick={() => setCustomOpen(true)}
                        className="w-full sm:w-auto px-4 py-3 rounded-xl border-2 border-dashed border-line font-bold text-sm text-muted flex items-center justify-center gap-1.5 transition active:scale-95"
                    >
                        <Plus size={18} strokeWidth={2} aria-hidden="true"/>
                        <span>{t('capture.custom')}</span>
                    </button>
                </div>

                {/* Column 3: Per-player overview — full-height when `Stand` tab is active on mobile, right column on `lg` tablets */}
                <div
                    className={`${mobilePane === 'overview' ? 'flex flex-1' : 'hidden lg:flex'} flex-col flex-shrink-0 min-h-0 p-2.5 w-full lg:w-[22%] lg:max-h-none order-3 lg:order-none`}
                >
                    <div className="field-label mb-1.5 flex-shrink-0">{t('quickEntry.overview')}</div>
                    <div className="flex flex-col gap-1.5 flex-1 min-h-0 overflow-y-auto">
                        {overviewSortedPlayers.map(p => {
                            const ov = playerOverview.get(p.id) ?? {penaltyEuro: 0, gameScore: null, beerCount: 0, shotsCount: 0}
                            const isMe = user?.regular_member_id !== null &&
                                p.regular_member_id === user?.regular_member_id
                            const justBooked = booked?.ids.includes(p.id) ?? false
                            return (
                                <div
                                    key={p.id}
                                    data-testid={`overview-row-${p.id}`}
                                    data-booked={justBooked || undefined}
                                    className={justBooked ? 'kce-booked-flash' : undefined}
                                    ref={el => {
                                        if (el) overviewRowRefs.current.set(p.id, el)
                                        else overviewRowRefs.current.delete(p.id)
                                    }}
                                    style={{
                                        position: 'relative',
                                        background: 'var(--surface-2)',
                                        border: `1px solid ${justBooked ? 'var(--accent)' : 'var(--line)'}`,
                                        borderRadius: 10,
                                        padding: '6px 8px',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: 2,
                                    }}
                                >
                                    <div className="flex items-center gap-1 min-w-0">
                                        {p.is_king && <span className="text-xs">👑</span>}
                                        <span className="text-xs font-bold text-ink flex-1 truncate">{dn(p)}</span>
                                        {isMe && (
                                            <MeBadge/>
                                        )}
                                        {justBooked && booked && (
                                            <span
                                                key={booked.key}
                                                className="kce-booked-chip text-xs font-bold px-1.5 rounded-full whitespace-nowrap"
                                                style={{background: 'var(--accent)', color: 'var(--on-accent)'}}
                                            >
                                                {booked.label}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5 text-xs font-mono text-muted">
                                        <span
                                            className="font-bold"
                                            style={{color: ov.penaltyEuro > 0 ? 'var(--accent)' : 'var(--muted)'}}
                                        >
                                            <CountUp value={ov.penaltyEuro} format={fe}/>
                                        </span>
                                        {ov.gameScore != null && (
                                            <span role="img" aria-label={t('quickEntry.gameScore')}>
                                                🎳 {ov.gameScore}
                                            </span>
                                        )}
                                    </div>
                                    <ProportionBar
                                        segments={[{key: 'penalty', value: ov.penaltyEuro, color: 'var(--accent)'}]}
                                        total={overviewMaxEuro}
                                        height={4}
                                        ariaLabel=""
                                        data-testid={`overview-bar-${p.id}`}
                                    />
                                    {(ov.beerCount > 0 || ov.shotsCount > 0) && (
                                        <div className="flex gap-1.5 text-xs text-muted">
                                            {ov.beerCount > 0 && <span>🍺 {ov.beerCount}</span>}
                                            {ov.shotsCount > 0 && <span>🥃 {ov.shotsCount}</span>}
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                    {/* Footer: grand total + average per player (pinned, never overlaps list) */}
                    <div className="mt-2 pt-2 border-t border-line text-xs text-muted flex flex-col gap-1 flex-shrink-0">
                        <div className="flex justify-between items-center">
                            <span>{t('quickEntry.totalPenalty')}</span>
                            <span className="font-mono font-bold text-accent">
                                <CountUp value={overviewTotalEuro} format={fe} data-testid="overview-total"/>
                            </span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span>{t('quickEntry.averagePenalty')}</span>
                            <span className="font-mono font-bold text-ink">
                                {fe(overviewAvgEuro)}
                            </span>
                        </div>
                    </div>
                </div>
            </div>}

            {/* ── Recent entries bar — respects bottom + side safe areas ── */}
            {design === 'classic' && recentEvents.length > 0 && (
                <div
                    className="flex-shrink-0 px-3 pt-2"
                    style={{
                        borderTop: '1px solid var(--line)',
                        background: 'var(--surface)',
                        paddingBottom: 'max(env(safe-area-inset-bottom), 8px)',
                        paddingLeft: 'max(env(safe-area-inset-left), 12px)',
                        paddingRight: 'max(env(safe-area-inset-right), 12px)',
                    }}
                >
                    <div className="field-label mb-1">{t('quickEntry.recent')}</div>
                    <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                        {recentEvents.map(ev => {
                            const isPendingItem = ev.id < 0
                            const isConfirming = !isPendingItem && confirmingKey === ev.key
                            const isDeleting = deletingKey === ev.key
                            return (
                                <button
                                    key={ev.key}
                                    type="button"
                                    data-recent-event={ev.key}
                                    disabled={isDeleting}
                                    className="flex-shrink-0 flex flex-col items-center gap-0.5 px-2.5 py-1.5 rounded-lg transition active:scale-95 disabled:opacity-40"
                                    style={{
                                        background: isConfirming ? 'var(--danger-tint)' : 'var(--surface-2)',
                                        border: `1px solid ${isConfirming ? 'var(--danger)' : isPendingItem ? 'color-mix(in srgb, var(--accent) 40%, transparent)' : 'var(--line)'}`,
                                    }}
                                    onClick={() => deleteRecentEvent(ev.key, ev.id, ev.type)}
                                    onBlur={() => { if (confirmingKey === ev.key) setConfirmingKey(null) }}
                                >
                                    <span className="text-sm leading-none">{isConfirming ? '🗑' : ev.icon}</span>
                                    <span className={`text-xs font-bold whitespace-nowrap ${isConfirming ? 'text-danger-fg' : 'text-ink'}`}>
                                        {isConfirming ? '✕ löschen?' : ev.label}
                                    </span>
                                    <span className="text-xs text-muted">{fTime(ev.time)}</span>
                                    {isPendingItem && !isConfirming && (
                                        <span className="text-xs px-1 py-0.5 rounded font-bold"
                                              style={{background: 'var(--accent-tint)', color: 'var(--accent)'}}>
                                            ⏳ {t('sync.pendingBadge')}
                                        </span>
                                    )}
                                </button>
                            )
                        })}
                    </div>
                </div>
            )}
        </div>
    )
}
