import {useState} from 'react'
import {Mic} from 'lucide-react'
import {useT} from '@/i18n'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {Switch} from '@/components/ui/Switch.tsx'
import {MeBadge} from '@/components/ui/MemberBadges.tsx'
import {useCaptureController} from '@/hooks/useCaptureController.ts'
import {useAppStore} from '@/store/app.ts'
import {sortPenaltyTypes} from '@/lib/penaltyTypes.ts'
import type {Evening, EveningPlayer} from '@/types.ts'
import {PenaltyPad} from './PenaltyPad.tsx'
import {HoldBar} from './HoldBar.tsx'
import {CaptureChips} from './CaptureChips.tsx'
import {VoicePenaltySheet} from './VoicePenaltySheet.tsx'
import {QuickSelectStrip, buildTeamChips} from './QuickSelectStrip.tsx'
import {padCounts, sessionLines, trayLines as buildTrayLines} from './captureView.ts'
import {euro as money} from '@/lib/format.ts'

interface CaptureSheetProps {
    evening: Evening
    invalidate: () => Promise<unknown> | void
    cancelPendingItem: (id: number, type: 'penalty' | 'drink') => Promise<void>
    onClose: () => void
    /** Opens the form for a penalty that is not on the list, or an amount in euros. */
    onCustom: () => void
    /** Opens straight into voice capture (app shortcut). */
    startWithVoice?: boolean
}

/** The "record penalties" sheet on phones; same model as the quick entry. */
export function CaptureSheet({evening, invalidate, cancelPendingItem, onClose, onCustom, startWithVoice = false}: CaptureSheetProps) {
    const t = useT()
    const penaltyTypes = useAppStore(s => s.penaltyTypes)
    const regularMembers = useAppStore(s => s.regularMembers)
    const myMemberId = useAppStore(s => s.user?.regular_member_id)
    const [voiceOpen, setVoiceOpen] = useState(startWithVoice)
    const [leaving, setLeaving] = useState<(() => void) | null>(null)

    const displayName = (p: EveningPlayer) =>
        p.nickname || regularMembers.find(m => m.id === p.regular_member_id)?.nickname || p.name
    const isMe = (p: EveningPlayer) => myMemberId != null && p.regular_member_id === myMemberId
    const players = [...evening.players].sort((a, b) =>
        Number(isMe(b)) - Number(isMe(a)) || displayName(a).localeCompare(displayName(b)))

    const capture = useCaptureController({
        eveningId: evening.id, evening, invalidate, cancelPendingItem, players, penaltyTypes, displayName, money,
        // The sheet covers what an opened island would show; its footer takes bookings back instead
        receiptUndo: false,
    })
    const {selected, tray, applied, multi} = capture.state
    const collecting = tray.length > 0
    const lines = sessionLines(capture, evening)
    const rows = selected.length ? lines : buildTrayLines(tray, penaltyTypes, capture.untray)
    const counts = padCounts(capture, lines, new Map(penaltyTypes.map(pt => [pt.name, pt.id])))
    const sorted = sortPenaltyTypes(penaltyTypes)
    const trayValue = tray.reduce((sum, id) => sum + (penaltyTypes.find(pt => pt.id === id)?.default_amount ?? 0), 0)
    const nameOf = (id: number) => {
        const p = players.find(pl => pl.id === id)
        return p ? displayName(p) : '?'
    }
    const namesOf = (ids: number[]) => ids.length === 1 ? nameOf(ids[0]) : `${ids.length} ${t('capture.people')}`
    const {last} = capture
    const lastText = last && `${t('capture.last')}: ${namesOf(last.playerIds)} · ${
        last.items.map(i => `${i.type.name}${i.count > 1 ? ` ×${i.count}` : ''}`).join(', ')}`
    // While a tray is being collected, discarding comes first; once handed out it can be taken back too
    const canUndo = !!last && (!collecting || applied.length > 0)
    const teamChips = buildTeamChips(evening.teams, players)

    /** Collected penalties are not saved yet: ask before throwing them away. */
    const leave = (then: () => void) => collecting && !applied.length ? setLeaving(() => then) : then()

    const title = collecting ? t('capture.whoWasIt')
        : selected.length ? namesOf(selected)
            : t('capture.nobody')
    const detail = collecting
        ? `${tray.length} ${t('capture.collected')} · ${money(trayValue)} · ${t('capture.unsaved')}`
        : lines.length
            ? `${lines.reduce((n, l) => n + l.count, 0)} ${t('capture.penalties')} · ${money(lines.reduce((s, l) => s + l.value, 0))} ${t('capture.saved')}`
            : lastText ?? t('capture.prompt')

    return (
        <>
            <Sheet open onClose={() => { if (!voiceOpen) leave(onClose) }} title={t('capture.title')}>
                <div className="flex items-center justify-between pb-2 [&>label]:min-h-11">
                    <Button type="button" className="!min-h-11" onClick={() => setVoiceOpen(true)}>
                        <Mic size={18} strokeWidth={2} aria-hidden="true"/> {t('voice.open')}
                    </Button>
                    <Switch checked={multi} onChange={capture.toggleMulti} label={t('capture.several')}/>
                </div>
                <QuickSelectStrip
                    compact
                    className="pb-2"
                    teams={teamChips}
                    selectedIds={selected}
                    appliedIds={collecting ? applied : undefined}
                    onTapTeam={capture.tapTeam}
                />
                <div role="group" aria-label={t('penalty.who')} className="grid grid-cols-3 gap-1.5 border-b border-line pb-3">
                    {players.map(p => {
                        const on = selected.includes(p.id)
                        const done = collecting && applied.includes(p.id)
                        return (
                            <button key={p.id} type="button" aria-pressed={on} onClick={() => capture.tapPlayer(p.id)}
                                    className={`relative flex min-h-11 min-w-0 items-center justify-center gap-1 overflow-hidden rounded-xl border-2 px-1 text-sm font-extrabold transition-transform active:scale-[.97] ${on ? 'border-accent bg-accent text-on-accent' : done ? 'border-accent bg-accent-tint' : collecting ? 'border-dashed border-accent' : 'border-line'}`}>
                                <span className="truncate">{displayName(p)}</span>
                                {done && <span aria-label={t('capture.delivered')}>✓</span>}
                                {isMe(p) && <MeBadge inverted={on}/>}
                            </button>
                        )
                    })}
                </div>
                <div className="py-3">
                    <PenaltyPad layout="phone" groups={[[0, sorted]]} counts={counts} money={money}
                                onTap={capture.tapPenalty} onCustom={() => leave(onCustom)}/>
                </div>
                {/* The pseudo-element covers the panel's bottom padding, where the pad would show through */}
                <div className="sticky bottom-0 -mx-4 border-t border-line bg-surface after:absolute after:inset-x-0 after:top-full after:h-12 after:bg-surface after:content-['']"
                     data-testid="capture-footer">
                    <HoldBar holdKey={capture.holdKey} durationMs={capture.holdMs} active={capture.holdActive}/>
                    <div className="flex flex-wrap items-center gap-2 px-4 py-3">
                    <p className="min-w-0 flex-1" aria-live="polite">
                        <span className="block truncate font-extrabold">{title}</span>
                        <span className="block text-xs text-muted">{detail}</span>
                    </p>
                    {canUndo && (
                        <Button type="button" disabled={capture.undoing} onClick={capture.undoLast}>
                            {t('capture.undoLast')}
                        </Button>
                    )}
                    {selected.length > 0 && (
                        <>
                            <Button type="button" disabled={capture.undoing} onClick={capture.cancel}>
                                {t('action.cancel')}
                            </Button>
                            <Button type="button" variant="primary" onClick={capture.finish}>
                                {t('action.done')}
                            </Button>
                        </>
                    )}
                    {collecting && (
                        applied.length > 0
                            ? <Button type="button" variant="primary" onClick={capture.finish}>{t('action.done')}</Button>
                            : <Button type="button" onClick={capture.discard}>{t('capture.discard')}</Button>
                    )}
                    </div>
                    <CaptureChips lines={rows} multiPerson={selected.length > 1} nameOf={nameOf} className="px-4 pb-2"/>
                </div>
            </Sheet>
            {voiceOpen && (
                <VoicePenaltySheet players={players} penaltyTypes={penaltyTypes} displayName={displayName} isMe={isMe}
                                   money={money} onClose={() => setVoiceOpen(false)} onBook={capture.bookAll}/>
            )}
            {leaving && (
                <ConfirmSheet open withCancel title={t('capture.discardTitle')} message={t('capture.discardMessage')}
                              confirmLabel={t('capture.discard')}
                              onClose={() => setLeaving(null)}
                              onConfirm={() => {
                                  capture.discard()
                                  leaving()
                              }}/>
            )}
        </>
    )
}
