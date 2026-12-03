import {memberLabels} from '@/lib/guestNames'
import {Dices, Plus} from 'lucide-react'
import {useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {useActiveEvening} from '@/hooks/useEvening.ts'
import {useCloseReopenEvening} from '@/hooks/useCloseReopenEvening.ts'
import {useAppStore} from '@/store/app.ts'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {router} from '@/router'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {ChipSelect} from '@/components/ui/ChipSelect.tsx'
import {Empty} from '@/components/ui/Empty.tsx'
import {showToast} from '@/components/ui/Toast.tsx'
import {toastError} from '@/utils/error.ts'
import {CommentThread} from '@/components/ui/CommentThread.tsx'
import {CardActionMenu} from '@/components/ui/ActionSheet.tsx'
import {MediaUploadButton} from '@/components/ui/MediaUploadButton.tsx'
import {ZoomableImage} from '@/components/ui/ZoomableImage.tsx'
import type {ClubPin, EveningPlayer, RegularMember, Team} from '@/types.ts'
import {MeBadge, MemberBadges} from '@/components/ui/MemberBadges.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {Markdown} from '@/components/ui/Markdown.tsx'
import {MarkdownField} from '@/components/ui/MarkdownField.tsx'
import {AbsencePenalties} from '@/components/evening/AbsencePenalties.tsx'
import {useUiDesign} from '@/lib/design'
import {AddButton} from '@/components/ui/AddButton.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton.tsx'
import {Deco} from '@/components/ui/Deco.tsx'

export function EveningPage() {
    const t = useT()
    const {evening, isLoading, invalidate, activeEveningId, isPending, cancelPendingItem} = useActiveEvening()
    const isNewDesign = useUiDesign() === 'new'
    const {regularMembers, user} = useAppStore()
    const {data: club} = useQuery({queryKey: ['club'], queryFn: api.getClub, staleTime: 60000})
    const {closeConfirm, setCloseConfirm, closing, closeEndedAt, setCloseEndedAt, openCloseConfirm, confirmClose, reopen} =
        useCloseReopenEvening(evening?.id, invalidate)
    const hasRunningGame = !!evening?.games?.some(g => g.status === 'running')

    // ── Highlights ──
    const [highlightText, setHighlightText] = useState('')
    const [highlightMediaUrl, setHighlightMediaUrl] = useState<string | null>(null)
    const [addingHighlight, setAddingHighlight] = useState(false)

    // ── Edit evening sheet ──
    const [editSheet, setEditSheet] = useState(false)
    const [editDate, setEditDate] = useState('')
    const [editVenue, setEditVenue] = useState('')
    const [editNote, setEditNote] = useState('')

    // ── Add player sheet ──
    const [playerSheet, setPlayerSheet] = useState(false)
    const [guestName, setGuestName] = useState('')
    const [selectedMemberIds, setSelectedMemberIds] = useState<Set<number>>(new Set())
    const [addPlayerTeamId, setAddPlayerTeamId] = useState<number | null>(null)

    // ── Edit player sheet ──
    const [editPlayerSheet, setEditPlayerSheet] = useState(false)
    const [editingPlayer, setEditingPlayer] = useState<EveningPlayer | null>(null)
    const [editPlayerTeam, setEditPlayerTeam] = useState<number | null>(null)

    // ── Team sheet ──
    const [teamSheet, setTeamSheet] = useState(false)
    const [editingTeam, setEditingTeam] = useState<Team | null>(null)
    const [teamName, setTeamName] = useState('')
    const [teamPlayerIds, setTeamPlayerIds] = useState<(number | string)[]>([])

    const [confirmRemovePlayerId, setConfirmRemovePlayerId] = useState<number | null>(null)
    const [confirmDeleteTeamId, setConfirmDeleteTeamId] = useState<number | null>(null)
    const [confirmDeleteHighlightId, setConfirmDeleteHighlightId] = useState<number | null>(null)

    // ── Pins ──
    const {data: pins = []} = useQuery({queryKey: ['pins'], queryFn: api.listPins, staleTime: 60000})

    // ── No active evening — evenings are always started from a planned appointment ──
    if (!activeEveningId && !evening) {
        return (
            <div className="page-scroll px-3 py-3 pb-24">
                <div className="sec-heading kce-tab-title"><Deco>🎳 </Deco>{t('nav.evening')}</div>
                <div className="kce-card p-5">
                    <Empty icon="🎳" text={t('evening.noActiveHint')}/>
                    <Button variant="primary" block className="mt-2"
                            onClick={() => router.navigate({to: '/schedule'}).catch(() => {})}>
                        <Deco>📅</Deco> <span>{t('evening.goToSchedule')}</span>
                    </Button>
                </div>
            </div>
        )
    }

    if (!evening) return isLoading ? <div className="page-scroll px-3 py-3"><SkeletonRows rows={5}/></div> : null

    const players = evening.players
    const teams = evening.teams
    const playerOptions = players.map(p => ({id: p.id, label: p.nickname || p.name}))
    // For the team sheet: only players not in another team (+ current team's players)
    const availableForTeam = (currentTeamId: number | null) =>
        players.filter(p => p.team_id === null || p.team_id === currentTeamId)
            .map(p => ({id: p.id, label: p.nickname || p.name}))

    function openEditSheet() {
        setEditDate(evening!.date.slice(0, 10))
        setEditVenue(evening!.venue ?? '')
        setEditNote(evening!.note ?? '')
        setEditSheet(true)
    }

    function openEditPlayer(p: EveningPlayer) {
        setEditingPlayer(p)
        // Default to first team if player has no team yet (legacy data)
        setEditPlayerTeam(p.team_id ?? (teams.length > 0 ? teams[0].id : null))
        setEditPlayerSheet(true)
    }

    function openNewTeam() {
        setEditingTeam(null)
        setTeamName('')
        setTeamPlayerIds([])
        setTeamSheet(true)
    }

    async function saveEvening() {
        try {
            await api.updateEvening(evening!.id, {
                date: editDate, venue: editVenue || undefined, note: editNote || undefined,
            })
            invalidate();
            setEditSheet(false)
        } catch (e) { toastError(e) }
    }

    async function saveEditPlayer() {
        if (!editingPlayer) return
        try {
            await api.updatePlayer(evening!.id, editingPlayer.id, {team_id: editPlayerTeam})
            invalidate();
            setEditPlayerSheet(false)
        } catch (e) { toastError(e) }
    }

    async function saveTeam() {
        if (!teamName.trim()) return
        try {
            if (editingTeam) {
                await api.updateTeam(evening!.id, editingTeam.id, {name: teamName, player_ids: teamPlayerIds as number[]})
            } else {
                await api.createTeam(evening!.id, {name: teamName, player_ids: teamPlayerIds as number[]})
            }
            invalidate();
            setTeamSheet(false)
        } catch (e) { toastError(e) }
    }

    async function addPlayers() {
        if (selectedMemberIds.size === 0 && !guestName.trim()) return
        const adds: Promise<unknown>[] = []
        const teamPayload = addPlayerTeamId ? {team_id: addPlayerTeamId} : {}
        for (const id of selectedMemberIds) {
            const rm = regularMembers.find(r => r.id === id)!
            adds.push(api.addPlayer(evening!.id, {name: rm.nickname || rm.name, regular_member_id: rm.id, ...teamPayload}))
        }
        if (guestName.trim()) {
            const saved = await api.createRegularMember({name: guestName.trim(), is_guest: true})
            adds.push(api.addPlayer(evening!.id, {name: saved.name, regular_member_id: saved.id, ...teamPayload}))
            api.listRegularMembers().then(d => useAppStore.getState().setRegularMembers(d))
        }
        await Promise.all(adds)
        invalidate();
        setPlayerSheet(false)
    }

    function openEditTeam(team: Team) {
        setEditingTeam(team)
        setTeamName(team.name)
        setTeamPlayerIds(players.filter(p => p.team_id === team.id).map(p => p.id))
        setTeamSheet(true)
    }

    return (
        <div className="page-scroll px-3 py-3 pb-24">
            <div className="flex items-center justify-between mb-3">
                <div className="sec-heading kce-tab-title mb-0"><Deco>🎳 </Deco>{t('nav.evening')}</div>
                {!evening.is_closed && (
                    <span
                        className="text-xs font-extrabold tracking-widest text-accent-fg border border-accent rounded px-1.5 py-0.5">
                        {t('evening.active')}
                    </span>
                )}
            </div>

            {/* Pending-sync banner for offline-created evenings */}
            {isPending && (
                <div className="mb-3 p-3 rounded-lg bg-accent-tint border border-accent/30 text-xs text-accent-tint-fg flex items-center gap-2">
                    <Deco>⏳</Deco>
                    <span>{t('sync.pendingEvening')}</span>
                </div>
            )}

            {/* Evening info card */}
            <div className="kce-card p-4 mb-3">
                <div className="flex items-start justify-between gap-2">
                    <div>
                        <div className="text-sm font-bold">{formatDate(evening.date)}</div>
                        {evening.venue && <div className="text-xs text-muted mt-0.5"><Deco>📍 </Deco>{evening.venue}</div>}
                        {evening.note && <Markdown text={evening.note} className="text-xs text-muted mt-0.5 italic"/>}
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                        {!evening.is_closed ? (
                            <Button variant="danger" size="xs" onClick={() => openCloseConfirm(evening.ended_at)}>
                                {t('evening.end')}
                            </Button>
                        ) : (
                            <Button variant="secondary" size="xs" disabled={closing} onClick={reopen}>
                                {t('evening.reopen')}
                            </Button>
                        )}
                        <CardActionMenu
                            title={formatDate(evening.date)}
                            actions={[{icon: '✏️', label: t('evening.edit'), onClick: openEditSheet}]}/>
                    </div>
                </div>
            </div>

            {/* New design: kept here, out of the way of the capture buttons on the protocol */}
            {isNewDesign && (
                <div className="mb-3">
                    <AbsencePenalties evening={evening} onDone={invalidate}/>
                </div>
            )}

            {/* Close-confirm sheet */}
            {closeConfirm && (
                <Sheet
                    open
                    title={t('evening.end')}
                    onClose={() => setCloseConfirm(false)}
                >
                    <p className="text-sm text-muted mb-4">{t('evening.endConfirm')}</p>
                    {hasRunningGame && (
                        <p className="text-sm text-danger-fg mb-4" role="alert">{t('evening.endRunningGame')}</p>
                    )}
                    <Field label={t('evening.endedAt')} className="mb-4">
                        <input type="datetime-local" className="kce-input" value={closeEndedAt}
                               onChange={e => setCloseEndedAt(e.target.value)}/>
                        <p className="text-xs text-muted mt-1">{t('evening.endedAtHint')}</p>
                    </Field>
                    <div className="flex gap-2">
                        <Button type="button" variant="secondary" size="sm" className="flex-1" disabled={closing}
                                onClick={() => setCloseConfirm(false)}>
                            {t('action.cancel')}
                        </Button>
                        <Button type="button" variant="primary" size="sm" className="flex-1" disabled={closing || hasRunningGame}
                                onClick={confirmClose}>
                            {t('action.done')}
                        </Button>
                    </div>
                </Sheet>
            )}

            {/* ── Pins alert (holders present as players) ── */}
            {players.length > 0 && pins.length > 0 && !evening.is_closed && (
                <PinsAlert pins={pins} evening={evening} players={players}
                           regularMembers={regularMembers}
                           pinPenalty={club?.settings?.pin_penalty ?? 0} onPenaltyLogged={invalidate}
                           onCancelPending={logId => cancelPendingItem(logId, 'penalty')}/>
            )}

            {/* ── Teams (first, so they're set up before players are assigned) ── */}
            <div className="flex items-center justify-between mb-2">
                <div className="text-xs font-extrabold text-muted uppercase tracking-wider">
                    <Deco>🤝 </Deco>Teams ({teams.length})
                </div>
                {!evening.is_closed && (
                    <div className="flex gap-1">
                        {teams.length === 0 && (
                            <Button variant="secondary" size="xs" aria-label={t('team.fromTemplate')}
                                    onClick={async () => {
                                        try {
                                            await api.applyClubTeamsToEvening(evening.id, false)
                                            invalidate()
                                        } catch (e: unknown) {
                                            toastError(e)
                                        }
                                    }}>
                                <Deco>📋</Deco> <span>{t('team.fromTemplateBadge')}</span>
                            </Button>
                        )}
                        <Button variant="secondary" size="xs" aria-label={t('team.randomize')}
                                onClick={async () => {
                                    if (players.length === 0) {
                                        showToast(t('team.noPlayers'))
                                        return
                                    }
                                    try {
                                        if (teams.length > 0) {
                                            await api.shuffleTeamPlayers(evening.id)
                                        } else {
                                            await api.applyClubTeamsToEvening(evening.id, true)
                                        }
                                        invalidate()
                                    } catch (e: unknown) {
                                        toastError(e)
                                    }
                                }}>
                            <Dices size={14} aria-hidden="true"/>
                        </Button>
                        <AddButton label={t('team.create')} onClick={openNewTeam}/>
                    </div>
                )}
            </div>

            {teams.length === 0
                ? <Empty icon="🤝" text={t('club.teams.none')}/>
                : teams.map(team => {
                    const members = players.filter(p => p.team_id === team.id)
                    return (
                        <div key={team.id} className="kce-card p-3 mb-2">
                            <div className="flex items-center justify-between">
                                <div className="text-sm font-bold">{team.name}</div>
                                {!evening.is_closed && (
                                    <CardActionMenu
                                        title={team.name}
                                        label={`${t('action.more')}: ${team.name}`}
                                        actions={[
                                            {icon: '✏️', label: t('action.edit'), onClick: () => openEditTeam(team)},
                                            {
                                                icon: '🗑️', label: t('action.delete'), danger: true,
                                                onClick: () => setConfirmDeleteTeamId(team.id),
                                            },
                                        ]}/>
                                )}
                            </div>
                            {members.length > 0 && (
                                <div className="text-xs text-muted mt-1">
                                    {members.map(p => p.nickname || p.name).join(', ')}
                                </div>
                            )}
                        </div>
                    )
                })
            }

            {/* ── Players ── */}
            <div className="flex items-center justify-between mb-2 mt-4">
                <div className="text-xs font-extrabold text-muted uppercase tracking-wider">
                    <Deco>👤 </Deco>{t('team.members')} ({players.length})
                </div>
                {!evening.is_closed && (
                    <AddButton label={t('player.add')} onClick={() => {
                        setGuestName('')
                        setSelectedMemberIds(new Set())
                        setAddPlayerTeamId(teams.length > 0 ? teams[0].id : null)
                        setPlayerSheet(true)
                    }}/>
                )}
            </div>

            {players.length === 0
                ? <Empty icon="👤" text={t('player.noPlayers')}/>
                : [...players].sort((a, b) => {
                    if (a.regular_member_id === user?.regular_member_id) return -1
                    if (b.regular_member_id === user?.regular_member_id) return 1
                    return 0
                }).map(p => {
                    const team = teams.find(t => t.id === p.team_id)
                    const rm = regularMembers.find(r => r.id === p.regular_member_id)
                    return (
                        <div key={p.id} className="kce-card mb-2">
                            <div className="p-3 flex items-center gap-3">
                                <div
                                    className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-on-accent text-xs flex-shrink-0 overflow-hidden"
                                    style={{background: 'var(--avatar-fill)'}}>
                                    {rm?.avatar
                                        ? <img src={rm.avatar} alt="" className="w-full h-full object-cover"/>
                                        : (p.nickname || p.name)[0].toUpperCase()
                                    }
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="text-sm font-bold truncate flex items-center gap-1">
                                        <span className="truncate">{p.nickname || p.name}</span>
                                        <MemberBadges isMe={p.regular_member_id === user?.regular_member_id}
                                                      isKing={p.is_king} pins={pins} memberId={p.regular_member_id}/>
                                    </div>
                                    <div className="text-xs text-muted">{team ? team.name : t('player.noTeam')}</div>
                                </div>
                                {!evening.is_closed && (
                                    <CardActionMenu
                                        title={p.nickname || p.name}
                                        label={`${t('action.more')}: ${p.nickname || p.name}`}
                                        actions={[
                                            {icon: '✏️', label: t('action.edit'), onClick: () => openEditPlayer(p)},
                                            {
                                                icon: '🗑️', label: t('player.remove'), danger: true,
                                                onClick: () => setConfirmRemovePlayerId(p.id),
                                            },
                                        ]}/>
                                )}
                            </div>
                        </div>
                    )
                })
            }

            {/* Remove player confirm */}
            {confirmRemovePlayerId !== null && (
                <ConfirmSheet open onClose={() => setConfirmRemovePlayerId(null)} title={t('player.removeConfirm')} warning
                              message={<>⚠️ {t('player.removeWarning')}</>}
                              onConfirm={async () => {
                                  const pid = confirmRemovePlayerId
                                  setConfirmRemovePlayerId(null)
                                  try {
                                      await api.removePlayer(evening.id, pid)
                                      invalidate()
                                  } catch (e) { toastError(e) }
                              }}/>
            )}

            {/* Delete team confirm */}
            {confirmDeleteTeamId !== null && (
                <ConfirmSheet open onClose={() => setConfirmDeleteTeamId(null)} title={t('action.delete')}
                              message={t('team.deleteConfirm')}
                              onConfirm={async () => {
                                  const tid = confirmDeleteTeamId
                                  setConfirmDeleteTeamId(null)
                                  try {
                                      await api.deleteTeam(evening.id, tid)
                                      invalidate()
                                  } catch (e) { toastError(e) }
                              }}/>
            )}

            {/* ── Highlights ── */}
            <div className="flex items-center justify-between mb-2 mt-4">
                <div className="text-xs font-extrabold text-muted uppercase tracking-wider">
                    <Deco>✨ </Deco>{t('highlight.title')} ({evening.highlights.length})
                </div>
            </div>
            {evening.highlights.length === 0
                ? <Empty icon="✨" text={t('highlight.none')}/>
                : <div className="flex flex-col gap-1.5 mb-2">
                    {evening.highlights.map(h => (
                        <div key={h.id} className="kce-card p-3">
                            <div className="flex items-start gap-2">
                                <span className="text-base flex-shrink-0">✨</span>
                                <div className="flex-1 min-w-0">
                                    {h.text && <Markdown text={h.text} className="text-sm"/>}
                                    {h.media_url && (
                                        <ZoomableImage src={h.media_url} className="mt-1 rounded max-h-64 max-w-full object-contain border border-line/40"/>
                                    )}
                                </div>
                                {!evening.is_closed && (
                                    <CardActionMenu
                                        title={`✨ ${t('highlight.title')}`}
                                        label={t('highlight.delete')}
                                        actions={[{
                                            icon: '🗑️', label: t('action.delete'), danger: true,
                                            onClick: () => setConfirmDeleteHighlightId(h.id),
                                        }]}/>
                                )}
                            </div>
                            <CommentThread parentType="highlight" parentId={h.id}/>
                        </div>
                    ))}
                </div>
            }

            {/* Delete highlight confirm */}
            {confirmDeleteHighlightId !== null && (
                <ConfirmSheet open onClose={() => setConfirmDeleteHighlightId(null)} title={t('highlight.delete')}
                              message={t('highlight.deleteConfirm')}
                              onConfirm={async () => {
                                  const hid = confirmDeleteHighlightId
                                  setConfirmDeleteHighlightId(null)
                                  try {
                                      await api.deleteHighlight(evening.id, hid)
                                      invalidate()
                                  } catch (e) { toastError(e) }
                              }}/>
            )}
            {!evening.is_closed && (
                <div className="flex flex-col gap-1.5 mb-4">
                    <div className="flex gap-2">
                        <textarea
                            rows={1}
                            className="kce-input flex-1 resize-none"
                            value={highlightText}
                            onChange={e => setHighlightText(e.target.value)}
                            placeholder={t('highlight.placeholder')}
                            onKeyDown={async e => {
                                if (e.key === 'Enter' && !e.shiftKey && (highlightText.trim() || highlightMediaUrl)) {
                                    e.preventDefault()
                                    setAddingHighlight(true)
                                    try {
                                        await api.addHighlight(evening.id, {text: highlightText.trim() || undefined, media_url: highlightMediaUrl || undefined})
                                        setHighlightText('')
                                        setHighlightMediaUrl(null)
                                        invalidate()
                                    } catch (err) { toastError(err) } finally { setAddingHighlight(false) }
                                }
                            }}
                        />
                        <MediaUploadButton
                            value={highlightMediaUrl}
                            onUploaded={setHighlightMediaUrl}
                            onRemove={() => setHighlightMediaUrl(null)}
                        />
                        <Button variant="primary" size="sm" className="flex-shrink-0"
                            aria-label={t('highlight.add')}
                            disabled={(!highlightText.trim() && !highlightMediaUrl) || addingHighlight}
                            onClick={async () => {
                                if (!highlightText.trim() && !highlightMediaUrl) return
                                setAddingHighlight(true)
                                try {
                                    await api.addHighlight(evening.id, {text: highlightText.trim() || undefined, media_url: highlightMediaUrl || undefined})
                                    setHighlightText('')
                                    setHighlightMediaUrl(null)
                                    invalidate()
                                } catch (err) { toastError(err) } finally { setAddingHighlight(false) }
                            }}>
                            <Plus size={16} strokeWidth={2.5} aria-hidden="true"/>
                        </Button>
                    </div>
                    {highlightMediaUrl && <div className="pl-0">
                        <img src={highlightMediaUrl} alt="" className="rounded max-h-32 max-w-full object-contain border border-line/40"/>
                    </div>}
                </div>
            )}

            {/* ── Edit evening sheet ── */}
            <Sheet open={editSheet} onClose={() => setEditSheet(false)} title={t('evening.edit')}
                   onSubmit={saveEvening}>
                <div className="flex flex-col gap-3">
                    <Field label={t('evening.date')}>
                        <input className="kce-input" type="date" value={editDate}
                               onChange={e => setEditDate(e.target.value)}/>
                    </Field>
                    <Field label={t('evening.venue')}>
                        <input className="kce-input" value={editVenue} onChange={e => setEditVenue(e.target.value)}
                               placeholder={t('evening.venuePlaceholder')}/>
                    </Field>
                    <MarkdownField id="evening-note" label={t('evening.note')} value={editNote} onChange={setEditNote} rows={3}/>
                    <Button type="submit" variant="primary" block>{t('action.save')}</Button>
                </div>
            </Sheet>

            {/* ── Add player sheet ── */}
            <Sheet open={playerSheet} onClose={() => setPlayerSheet(false)} title={t('player.add')}
                   onSubmit={addPlayers}>
                <div className="flex flex-col gap-3">
                    {/* Team selection — required */}
                    {teams.length === 0 ? (
                        <div className="rounded-lg px-3 py-2 text-xs text-danger-tint-fg bg-danger-tint border border-danger/30">
                            ⚠️ {t('player.noTeamsYet')}
                        </div>
                    ) : (
                        <Field label={t('team.label')}>
                            <div className="flex gap-2 overflow-x-auto pb-1">
                                {teams.map(tm => (
                                    <button
                                        key={tm.id}
                                        type="button"
                                        className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold border transition ${addPlayerTeamId === tm.id ? 'bg-accent text-on-accent border-accent' : 'bg-surface-2 text-muted border-line'}`}
                                        onClick={() => setAddPlayerTeamId(tm.id)}>
                                        {tm.name}
                                    </button>
                                ))}
                            </div>
                        </Field>
                    )}
                    {(() => {
                        const stamm = regularMembers.filter(rm => !rm.is_guest && !rm.deactivated_at && !players.some(p => p.regular_member_id === rm.id))
                        const guests = regularMembers.filter(rm => (rm.is_guest || rm.deactivated_at) && !players.some(p => p.regular_member_id === rm.id))
                        const guestLabel = memberLabels(guests)
                        const toggle = (id: number) => setSelectedMemberIds(prev => {
                            const next = new Set(prev);
                            next.has(id) ? next.delete(id) : next.add(id);
                            return next
                        })
                        return (<>
                            {stamm.length > 0 && (
                                <div>
                                    <div className="flex items-center justify-between mb-1.5">
                                        <span className="field-label mb-0">{t('member.title')}</span>
                                        <div className="flex gap-1">
                                            <button type="button"
                                                    className="text-xs text-muted px-1.5 py-0.5 rounded"
                                                    onClick={() => setSelectedMemberIds(new Set(stamm.map(m => m.id)))}>{t('action.all')}
                                            </button>
                                            <button type="button"
                                                    className="text-xs text-muted px-1.5 py-0.5 rounded"
                                                    onClick={() => setSelectedMemberIds(new Set())}>{t('action.none')}
                                            </button>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                                        {stamm.map(rm => (
                                            <button key={rm.id} type="button"
                                                    className={`chip ${selectedMemberIds.has(rm.id) ? 'active' : ''}`}
                                                    onClick={() => {
                                                        toggle(rm.id);
                                                        setGuestName('')
                                                    }}>
                                                {guestLabel.get(rm.id) ?? (rm.nickname || rm.name)}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                            {guests.length > 0 && (
                                <div>
                                    <span className="field-label">{t('player.knownGuests')}</span>
                                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                                        {guests.map(rm => (
                                            <button key={rm.id} type="button"
                                                    className={`chip ${selectedMemberIds.has(rm.id) ? 'active' : ''}`}
                                                    onClick={() => {
                                                        toggle(rm.id);
                                                        setGuestName('')
                                                    }}>
                                                {rm.nickname || rm.name}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </>)
                    })()}
                    <Field label={t('player.newGuest')}>
                        <input className="kce-input" value={guestName}
                               onChange={e => {
                                   setGuestName(e.target.value);
                                   if (e.target.value) setSelectedMemberIds(new Set())
                               }}
                               placeholder={t('player.guestPlaceholder')}/>
                        {guestName.trim() && (
                            <p className="text-xs text-muted mt-1">{t('player.guestSaveHint')}</p>
                        )}
                    </Field>
                    <Button type="submit" variant="primary" block
                            disabled={(selectedMemberIds.size === 0 && !guestName.trim()) || teams.length === 0 || addPlayerTeamId === null}>
                        {selectedMemberIds.size > 1 ? `${selectedMemberIds.size} ${t('player.addMany')}` : t('action.add')}
                    </Button>
                </div>
            </Sheet>

            {/* ── Edit player sheet ── */}
            <Sheet open={editPlayerSheet} onClose={() => setEditPlayerSheet(false)} title={t('player.edit')}
                   onSubmit={saveEditPlayer}>
                {editingPlayer && (
                    <div className="flex flex-col gap-3">
                        <div className="text-sm font-bold text-ink">{editingPlayer.name}</div>
                        <Field label={t('team.label')}>
                            <select className="kce-input" value={editPlayerTeam ?? ''}
                                    onChange={e => setEditPlayerTeam(e.target.value ? Number(e.target.value) : null)}>
                                {teams.length === 0 && <option value="">{t('player.noTeam')}</option>}
                                {teams.map(tm => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
                            </select>
                        </Field>
                        <Button type="submit" variant="primary" block
                                disabled={teams.length > 0 && !editPlayerTeam}>
                            {t('action.save')}
                        </Button>
                    </div>
                )}
            </Sheet>

            {/* ── Team sheet ── */}
            <Sheet open={teamSheet} onClose={() => setTeamSheet(false)}
                   title={editingTeam ? t('team.edit') : t('team.create')} onSubmit={saveTeam}>
                <div className="flex flex-col gap-3">
                    <Field label={t('team.name')}>
                        <input className="kce-input" value={teamName} onChange={e => setTeamName(e.target.value)}
                               placeholder={t('team.namePlaceholder')}/>
                    </Field>
                    <ChipSelect
                        label={t('team.members')}
                        options={availableForTeam(editingTeam?.id ?? null)}
                        selected={teamPlayerIds}
                        onChange={setTeamPlayerIds}
                        onSelectAll={() => setTeamPlayerIds(availableForTeam(editingTeam?.id ?? null).map(o => o.id))}
                        onSelectNone={() => setTeamPlayerIds([])}/>
                    <Button type="submit" variant="primary" block
                            disabled={!teamName.trim()}>{t('action.save')}</Button>
                </div>
            </Sheet>

        </div>
    )
}

// ── Attendance + pin check for unplanned evenings ─────────────────────────────
export function UnplannedAttendanceSheet({eveningId, onDone, onCancel}: {
    eveningId: number
    onDone: () => void
    onCancel: () => void
}) {
    const t = useT()
    const {regularMembers, user} = useAppStore()
    const {data: pins = []} = useQuery({queryKey: ['pins'], queryFn: api.listPins, staleTime: 60000})
    const {data: club} = useQuery({queryKey: ['club'], queryFn: api.getClub, staleTime: 60000})
    const pinPenalty = club?.settings?.pin_penalty ?? 0
    const activeMembers = regularMembers.filter((m: RegularMember) => !m.is_guest && m.is_active && !m.deactivated_at)
    const knownGuests = regularMembers.filter((m: RegularMember) => m.is_guest || m.deactivated_at)
    const myId = user?.regular_member_id

    const [checkedIds, setCheckedIds] = useState<Set<number>>(
        () => new Set(activeMembers.map((m: RegularMember) => m.id)),
    )
    // Members who explicitly cancelled (abgesagt) — subset of unchecked members
    const [abgesagtIds, setAbgesagtIds] = useState<Set<number>>(new Set())
    // Known guests selected as players
    const [selectedGuestIds, setSelectedGuestIds] = useState<Set<number>>(new Set())
    const [missingPinIds, setMissingPinIds] = useState<Set<number>>(new Set())
    const [guestName, setGuestName] = useState('')
    const [saving, setSaving] = useState(false)

    function toggleMember(id: number) {
        setCheckedIds(prev => {
            const next = new Set(prev)
            if (next.has(id)) {
                next.delete(id)
            } else {
                next.add(id)
                // If re-checked, remove from abgesagt
                setAbgesagtIds(prev2 => {
                    const n2 = new Set(prev2)
                    n2.delete(id)
                    return n2
                })
            }
            return next
        })
    }

    function toggleAbgesagt(id: number) {
        setAbgesagtIds(prev => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }

    function toggleGuest(id: number) {
        setSelectedGuestIds(prev => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }

    function toggleMissingPin(pinId: number) {
        setMissingPinIds(prev => {
            const next = new Set(prev)
            if (next.has(pinId)) next.delete(pinId)
            else next.add(pinId)
            return next
        })
    }

    const sortedMembers = [...activeMembers].sort((a: RegularMember, b: RegularMember) => {
        if (a.id === myId) return -1
        if (b.id === myId) return 1
        return 0
    })

    async function handleDone() {
        setSaving(true)
        try {
            const adds: Promise<unknown>[] = []
            for (const id of checkedIds) {
                const rm = regularMembers.find((r: RegularMember) => r.id === id)
                if (rm) adds.push(api.addPlayer(eveningId, {name: rm.nickname || rm.name, regular_member_id: rm.id}))
            }
            for (const id of selectedGuestIds) {
                const rm = regularMembers.find((r: RegularMember) => r.id === id)
                if (rm) adds.push(api.addPlayer(eveningId, {name: rm.nickname || rm.name, regular_member_id: rm.id}))
            }
            if (guestName.trim()) {
                const saved = await api.createRegularMember({name: guestName.trim(), is_guest: true})
                adds.push(api.addPlayer(eveningId, {name: saved.name, regular_member_id: saved.id}))
            }
            await Promise.all(adds)
            // Auto-assign players to club teams (distributes randomly) — ignore if no club teams configured
            try { await api.applyClubTeamsToEvening(eveningId) } catch {}
            // Record explicitly cancelled members so absence-penalty calc can distinguish them
            if (abgesagtIds.size > 0) {
                await api.markCancelled(eveningId, Array.from(abgesagtIds))
            }
            // Pin penalties require real player IDs — skip for pending/temp evenings (id < 0)
            if (eveningId > 0 && missingPinIds.size > 0 && pinPenalty > 0) {
                const eveningData = await api.getEvening(eveningId)
                // One penalty per holder, however many pins they were meant to bring
                const missingByHolder = new Map<number, ClubPin[]>()
                for (const pinId of missingPinIds) {
                    const pin = pins.find(p => p.id === pinId)
                    if (!pin || !pin.holder_regular_member_id) continue
                    missingByHolder.set(pin.holder_regular_member_id, [...(missingByHolder.get(pin.holder_regular_member_id) ?? []), pin])
                }
                for (const [holderId, holderPins] of missingByHolder) {
                    const player = eveningData.players.find(p => p.regular_member_id === holderId)
                    if (!player) continue
                    await api.addPenalty(eveningId, {
                        player_ids: [player.id],
                        penalty_type_name: missingPinsLabel(holderPins, t('pin.missingPenalty')),
                        icon: holderPins[0].icon,
                        amount: pinPenalty,
                        mode: 'euro',
                        client_timestamp: Date.now(),
                    })
                }
            }
            onDone()
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    return (
        <Sheet open onClose={onCancel} title={t('evening.attendance')}>
            <div className="space-y-4">
                <p className="text-xs text-muted">{t('evening.attendanceHint')}</p>

                {/* Attendance checklist */}
                <div>
                    <div className="text-xs font-extrabold text-muted uppercase tracking-wider mb-2">
                        <Deco>👥 </Deco>{t('team.members')} ({checkedIds.size}/{activeMembers.length})
                    </div>
                    <div className="max-h-60 overflow-y-auto space-y-0.5 pr-1">
                        {sortedMembers.map((m: RegularMember) => {
                            const isChecked = checkedIds.has(m.id)
                            const isAbgesagt = abgesagtIds.has(m.id)
                            return (
                                <div
                                    key={m.id}
                                    className={[
                                        'w-full p-2 rounded-lg flex items-center gap-2.5 transition-colors',
                                        isChecked ? 'bg-positive/10' : isAbgesagt ? 'bg-danger/10' : 'bg-surface-2/40',
                                    ].join(' ')}
                                >
                                    <button onClick={() => toggleMember(m.id)} className="flex items-center gap-2.5 flex-1 text-left min-w-0">
                                        <span className={isChecked ? 'text-positive-fg' : 'text-muted'}>
                                            {isChecked ? '☑' : '☐'}
                                        </span>
                                        <span className={[
                                            'text-sm flex-1',
                                            isChecked ? 'text-ink' : 'text-muted line-through',
                                        ].join(' ')}>
                                            {m.nickname || m.name}
                                            {m.id === myId && (
                                                <MeBadge/>
                                            )}
                                        </span>
                                    </button>
                                    {!isChecked && (
                                        <button
                                            onClick={() => toggleAbgesagt(m.id)}
                                            className={[
                                                'text-xs font-bold px-2 py-0.5 rounded-full border flex-shrink-0 transition',
                                                isAbgesagt
                                                    ? 'bg-danger/20 text-danger-fg border-danger/40'
                                                    : 'bg-surface-2 text-muted border-line',
                                            ].join(' ')}
                                        >
                                            {isAbgesagt ? <><span aria-hidden="true">✓</span> <span>{t('rsvp.absent.active')}</span></> : t('rsvp.absent.short')}
                                        </button>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                </div>

                {/* Known guests chips */}
                {knownGuests.length > 0 && (
                    <div className="pt-2 border-t border-surface-2">
                        <div className="text-xs font-extrabold text-muted uppercase tracking-wider mb-1.5">
                            <Deco>🧑‍🤝‍🧑 </Deco>{t('player.knownGuests')}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            {knownGuests.map((m: RegularMember) => (
                                <button
                                    key={m.id}
                                    onClick={() => toggleGuest(m.id)}
                                    className={`chip ${selectedGuestIds.has(m.id) ? 'active' : ''}`}
                                >
                                    {m.nickname || m.name}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* New guest input */}
                <div className={knownGuests.length > 0 ? '' : 'pt-2 border-t border-surface-2'}>
                    <div className="text-xs font-extrabold text-muted uppercase tracking-wider mb-1.5">
                        <Deco>🧑‍🤝‍🧑 </Deco>{t('player.newGuest')}
                    </div>
                    <input
                        className="kce-input"
                        placeholder={t('player.guestName')}
                        value={guestName}
                        onChange={e => setGuestName(e.target.value)}
                    />
                </div>

                {/* Pins check — only for pins whose holder is present */}
                {pins.some((p: ClubPin) => p.holder_regular_member_id && checkedIds.has(p.holder_regular_member_id)) && (
                    <div className="pt-2 border-t border-surface-2">
                        <div className="text-xs font-extrabold text-muted uppercase tracking-wider mb-2">
                            <Deco>📌 </Deco>{t('pin.title')}
                        </div>
                        {pins.filter((p: ClubPin) => p.holder_regular_member_id && checkedIds.has(p.holder_regular_member_id)).map((pin: ClubPin) => {
                            const brought = !missingPinIds.has(pin.id)
                            return (
                                <button
                                    key={pin.id}
                                    onClick={() => toggleMissingPin(pin.id)}
                                    className={[
                                        'w-full flex items-center gap-2.5 p-2 rounded-lg mb-1 text-left transition-colors',
                                        brought ? 'bg-positive/10' : 'bg-danger/10',
                                    ].join(' ')}
                                >
                                    <span className="text-base flex-shrink-0">{pin.icon}</span>
                                    <span className="flex-1 text-sm text-ink">{pin.name}</span>
                                    <span className="text-xs text-muted flex-shrink-0">{pin.holder_name}</span>
                                    <span className={[
                                        'text-xs font-bold flex-shrink-0',
                                        brought ? 'text-positive-fg' : 'text-danger-fg',
                                    ].join(' ')}>
                                        {brought ? `✓ ${t('pin.brought')}` : `✕ ${t('pin.forgotten')}`}
                                    </span>
                                </button>
                            )
                        })}
                    </div>
                )}

                <div className="flex gap-2 pt-1">
                    <Button variant="secondary" className="flex-1" onClick={onCancel} disabled={saving}>
                        {t('action.cancel')}
                    </Button>
                    <Button variant="primary" className="flex-1" onClick={handleDone} disabled={saving}>
                        {saving ? t('action.loading') : <><Deco>🍺</Deco> <span>{t('evening.startButton')}</span></>}
                    </Button>
                </div>
            </div>
        </Sheet>
    )
}

function formatDate(iso: string) {
    return new Date(iso).toLocaleDateString('de-DE', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'})
}

// ── Pins alert component ──
/** Label of the single "pins not brought" penalty of one holder. */
function missingPinsLabel(pins: ClubPin[], text: string): string {
    return `${pins.map(p => p.icon).join('')} ${text}`
}

function PinsAlert({pins, evening, players, regularMembers, pinPenalty, onPenaltyLogged, onCancelPending}: {
    pins: ClubPin[]
    evening: { id: number; penalty_log: { id: number; player_id: number | null; penalty_type_name: string }[] }
    players: EveningPlayer[]
    regularMembers: RegularMember[]
    pinPenalty: number
    onPenaltyLogged: () => void
    /** Removes a penalty that is still waiting in the offline queue. */
    onCancelPending: (logId: number) => Promise<void>
}) {
    const t = useT()
    // Only show pins that have a holder who is playing tonight
    const activePins = pins.filter(pin =>
        pin.holder_regular_member_id !== null &&
        players.some(p => p.regular_member_id === pin.holder_regular_member_id)
    )
    if (activePins.length === 0) return null

    // Group by holder: someone holding several pins gets ONE penalty, not one per pin
    const holders = Array.from(new Set(activePins.map(pin => pin.holder_regular_member_id as number)))

    async function logMissingPins(holderPins: ClubPin[]) {
        const player = players.find(p => p.regular_member_id === holderPins[0].holder_regular_member_id)
        if (!player) return
        try {
            await api.addPenalty(evening.id, {
                player_ids: [player.id],
                penalty_type_name: missingPinsLabel(holderPins, t('pin.missingPenalty')),
                icon: holderPins[0].icon,
                amount: pinPenalty,
                mode: 'euro',
                client_timestamp: Date.now(),
            })
            onPenaltyLogged()
            showToast(`${holderPins[0].icon} ${t('pin.missingPenalty')} → ${player.name}`)
        } catch (e) {
            toastError(e)
        }
    }

    async function undoMissingPin(pin: ClubPin, logId: number) {
        try {
            if (logId < 0) {
                await onCancelPending(logId)
                return
            }
            await api.deletePenalty(evening.id, logId)
            onPenaltyLogged()
        } catch (e) {
            toastError(e)
        }
    }

    return (
        <div className="mb-3">
            {holders.map(holderId => {
                const holderPins = activePins.filter(pin => pin.holder_regular_member_id === holderId)
                const pin = holderPins[0]
                const holderMember = regularMembers.find(m => m.id === holderId)
                const holderDisplayName = holderMember
                    ? (holderMember.nickname || holderMember.name)
                    : pin.holder_name
                const holderPlayer = players.find(p => p.regular_member_id === holderId)
                const logEntry = holderPlayer
                    ? evening.penalty_log.find(l =>
                        // By id: an entry still waiting offline carries the nickname, not the name
                        l.player_id === holderPlayer.id && (
                            l.penalty_type_name === missingPinsLabel(holderPins, t('pin.missingPenalty')) ||
                            holderPins.some(hp => l.penalty_type_name.startsWith(hp.icon) && l.penalty_type_name.includes(hp.name))
                        )
                    )
                    : undefined
                const alreadyLogged = !!logEntry
                return (
                <div key={holderId}
                     className="flex items-center gap-3 px-3 py-2 rounded-lg mb-1.5 border border-accent/30 bg-accent/5">
                    <span className="text-xl flex-shrink-0">{holderPins.map(hp => hp.icon).join('')}</span>
                    <div className="flex-1 min-w-0">
                        <div className="text-xs font-bold">{holderPins.map(hp => hp.name).join(', ')}</div>
                        <div className="text-xs text-muted">
                            {t('pin.holder')}: {holderDisplayName}
                        </div>
                    </div>
                    {alreadyLogged
                        ? <div className="flex items-center gap-1 flex-shrink-0">
                            <span className="text-xs text-positive-fg font-bold">✓ {t('pin.missingPenalty')}</span>
                            <Button variant="secondary" size="xs"
                                    onClick={() => undoMissingPin(pin, logEntry!.id)}>
                                {t('action.undo')}
                            </Button>
                          </div>
                        : <Button
                            variant="danger" size="xs" className="flex-shrink-0"
                            onClick={() => logMissingPins(holderPins)}>
                            ✕ {t('pin.missingPenalty')}
                          </Button>
                    }
                </div>
                )
            })}
        </div>
    )
}
