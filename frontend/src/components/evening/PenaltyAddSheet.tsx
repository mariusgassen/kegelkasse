import {useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {isAdmin, useAppStore} from '@/store/app.ts'
import {useT} from '@/i18n'
import {api} from '@/api/client.ts'
import {AmountInput} from '@/components/evening/AmountInput.tsx'
import {PenaltyPickButton} from '@/components/evening/PenaltyPickButton'
import {Button} from '@/components/ui/Button.tsx'
import {ChipSelect} from '@/components/ui/ChipSelect.tsx'
import {EmojiPickerButton} from '@/components/ui/EmojiPickerButton.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {ModeToggle} from '@/components/ui/ModeToggle.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {useAudioCallouts} from '@/hooks/useClub.ts'
import {saveCustomPenaltyTemplate} from '@/lib/customPenalty'
import {toDateTimeInput} from '@/lib/datetime.ts'
import {lateEntryTime} from '@/lib/pastEvening.ts'
import {playSound} from '@/lib/soundboard'
import {toastError} from '@/utils/error.ts'
import {parseAmount} from '@/utils/parse.ts'
import type {Evening, PenaltyMode} from '@/types.ts'

/**
 * The full form for a penalty: a type of the club or a custom one. For an evening that has ended it books
 * into that evening's time, plays no sound and is never queued offline.
 */
export function PenaltyAddSheet({evening, onClose, onSaved}: {
    evening: Evening
    onClose: () => void
    onSaved: () => void
}) {
    const t = useT()
    const qc = useQueryClient()
    const user = useAppStore(s => s.user)
    const penaltyTypes = useAppStore(s => s.penaltyTypes)
    const audioCallouts = useAudioCallouts()
    const past = evening.is_closed
    const players = evening.players
    const playerOptions = players.map(p => ({id: p.id, label: p.nickname || p.name}))
    const [tab, setTab] = useState<'quick' | 'custom'>(past ? 'quick' : 'custom')

    // Quick form
    const [selectedType, setSelectedType] = useState<number | null>(penaltyTypes[0]?.id ?? null)
    const [playerIds, setPlayerIds] = useState<(number | string)[]>([])
    const [mode, setMode] = useState<PenaltyMode>('count')
    const [amount, setAmount] = useState('1')

    // Custom form
    const [customIcon, setCustomIcon] = useState('⚠️')
    const [customName, setCustomName] = useState('')
    const [customAmount, setCustomAmount] = useState('1')
    const [customMode, setCustomMode] = useState<PenaltyMode>('count')
    const [customUnitAmount, setCustomUnitAmount] = useState('')
    const [customPlayerIds, setCustomPlayerIds] = useState<(number | string)[]>([])
    const [saveAsTemplate, setSaveAsTemplate] = useState(false)

    const [time, setTime] = useState(() => past ? toDateTimeInput(lateEntryTime(evening)) : '')
    // The server recognises a resent booking by player, type and timestamp. Two late entries for the same
    // minute are different bookings, so each gets its own moment within it.
    const [withinMinute] = useState(() => Math.floor(Math.random() * 60_000))
    const [saving, setSaving] = useState(false)

    const selectedPenaltyType = penaltyTypes.find(pt => pt.id === selectedType)

    async function book(d: Omit<Parameters<typeof api.addPenalty>[1], 'client_timestamp'>) {
        if (!past) return api.addPenalty(evening.id, {...d, client_timestamp: Date.now()})
        const minute = time ? new Date(time).getTime() : lateEntryTime(evening)
        return api.addPenalty(evening.id, {...d, client_timestamp: minute + withinMinute}, {noQueue: true})
    }

    async function submitQuick() {
        if (saving || !selectedPenaltyType || playerIds.length === 0) return
        const effectiveAmount = mode === 'count'
            ? (parseInt(amount) || 1)
            : (parseAmount(amount) || selectedPenaltyType.default_amount)
        setSaving(true)
        try {
            await book({
                player_ids: playerIds as number[],
                penalty_type_name: selectedPenaltyType.name,
                icon: selectedPenaltyType.icon,
                amount: effectiveAmount,
                mode,
                unit_amount: mode === 'count' ? selectedPenaltyType.default_amount : undefined,
            })
            if (audioCallouts && !past) playSound(selectedPenaltyType.sound_key)
            onSaved()
            onClose()
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function submitCustom() {
        if (saving || !customName.trim() || customPlayerIds.length === 0) return
        const effectiveAmount = customMode === 'count'
            ? (parseInt(customAmount) || 1)
            : (parseAmount(customAmount) || 0)
        const effectiveUnitAmount = customMode === 'count' ? (parseAmount(customUnitAmount) || undefined) : undefined
        setSaving(true)
        try {
            await book({
                player_ids: customPlayerIds as number[],
                penalty_type_name: customName,
                icon: customIcon,
                amount: effectiveAmount,
                mode: customMode,
                unit_amount: effectiveUnitAmount,
            })
            if (saveAsTemplate) {
                await saveCustomPenaltyTemplate({
                    icon: customIcon,
                    name: customName,
                    mode: customMode,
                    amount: effectiveAmount,
                    unitAmount: effectiveUnitAmount,
                }, qc)
            }
            onSaved()
            onClose()
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    return (
        <Sheet open onClose={onClose} title={t('penalty.enter')}
               onSubmit={tab === 'quick' ? submitQuick : submitCustom}>
            <div className="kce-segment flex gap-1 mb-3">
                {([['quick', '⚡', t('penalty.quick')], ['custom', '✏️', t('penalty.custom')]] as const).map(([id, icon, label]) => (
                    <button key={id} type="button" aria-pressed={tab === id}
                            className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition ${tab === id ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'}`}
                            onClick={() => setTab(id)}><span aria-hidden="true">{icon}</span> <span>{label}</span>
                    </button>
                ))}
            </div>

            {tab === 'quick' ? (
                <div className="flex flex-col gap-3">
                    {/* 1 — Players */}
                    <ChipSelect
                        label={t('penalty.who')}
                        options={playerOptions}
                        selected={playerIds}
                        onChange={setPlayerIds}
                        onSelectAll={() => setPlayerIds(players.map(p => p.id))}
                        onSelectNone={() => setPlayerIds([])}/>

                    {/* 2 — Pick type */}
                    <div>
                        <div className="field-label">{t('penalty.type')}</div>
                        <div className="flex flex-wrap gap-1.5">
                            {penaltyTypes.map(pt => (
                                <PenaltyPickButton key={pt.id} type={pt}
                                                   className={`chip ${selectedType === pt.id ? 'active' : ''}`}
                                                   onSelect={() => {
                                                       setSelectedType(pt.id);
                                                       setAmount(mode === 'euro' ? String(pt.default_amount) : '')
                                                   }}>
                                    {pt.icon} {pt.name}
                                </PenaltyPickButton>
                            ))}
                        </div>
                    </div>

                    {/* 3 — Mode + Amount (less prominent) */}
                    <div className="border border-line rounded-xl p-3 flex flex-col gap-2">
                        <ModeToggle
                            options={[{value: 'count', label: t('penalty.mode.count')}, {
                                value: 'euro',
                                label: t('penalty.mode.euro')
                            }]}
                            value={mode} onChange={v => {
                            const m = v as PenaltyMode
                            setMode(m)
                            setAmount(m === 'euro' && selectedPenaltyType ? String(selectedPenaltyType.default_amount) : '')
                        }}/>
                        {selectedPenaltyType && (
                            <AmountInput
                                mode={mode}
                                value={amount}
                                onChange={setAmount}
                                defaultAmount={mode === 'euro' ? selectedPenaltyType.default_amount : undefined}/>
                        )}
                    </div>

                    {past && (
                        <Field label={t('penalty.date')}>
                            <input type="datetime-local" className="kce-input" value={time}
                                   onChange={e => setTime(e.target.value)}/>
                        </Field>
                    )}

                    <Button type="submit" variant="primary" block
                            disabled={saving || !selectedType || playerIds.length === 0}>
                        <span aria-hidden="true">✓</span> <span>{t('penalty.confirm')}</span>
                    </Button>
                </div>
            ) : (
                <div className="flex flex-col gap-3">
                    {/* 1 — Players */}
                    <ChipSelect
                        label={t('penalty.who')}
                        options={playerOptions}
                        selected={customPlayerIds}
                        onChange={setCustomPlayerIds}
                        onSelectAll={() => setCustomPlayerIds(players.map(p => p.id))}
                        onSelectNone={() => setCustomPlayerIds([])}/>

                    {/* 2 — Icon + Name */}
                    <div className="flex gap-2">
                        <Field label="Icon">
                            <EmojiPickerButton value={customIcon} onChange={setCustomIcon}/>
                        </Field>
                        <Field label="Name" className="flex-1">
                            <input className="kce-input" value={customName}
                                   onChange={e => setCustomName(e.target.value)}
                                   placeholder="z.B. Zu spät…"/>
                        </Field>
                    </div>

                    {/* 3 — Mode + Amount (less prominent) */}
                    <div className="border border-line rounded-xl p-3 flex flex-col gap-2">
                        <ModeToggle
                            options={[{value: 'count', label: t('penalty.mode.count')}, {
                                value: 'euro',
                                label: t('penalty.mode.euro')
                            }]}
                            value={customMode} onChange={v => {
                            setCustomMode(v as PenaltyMode);
                            setCustomAmount('');
                            setCustomUnitAmount('')
                        }}/>
                        <AmountInput mode={customMode} value={customAmount} onChange={setCustomAmount}/>
                        {customMode === 'count' && (
                            <Field label={t('penalty.unitAmount')}>
                                <div className="flex items-center gap-2">
                                    <span
                                        className="text-muted font-bold text-sm w-5 text-center flex-shrink-0 select-none">€</span>
                                    <input className="kce-input flex-1"
                                           type="text" inputMode="decimal"
                                           value={customUnitAmount}
                                           placeholder="0,50"
                                           onChange={e => setCustomUnitAmount(e.target.value)}/>
                                </div>
                            </Field>
                        )}
                    </div>

                    {/* 4 — Save as template (admin only) */}
                    {isAdmin(user) && (
                        <button type="button"
                                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold transition border ${saveAsTemplate ? 'border-accent text-accent-fg bg-accent/10' : 'border-line text-muted'}`}
                                onClick={() => setSaveAsTemplate(v => !v)}>
                            <span>{saveAsTemplate ? '✓' : '+'}</span>
                            {t('penalty.saveAsTemplate')}
                        </button>
                    )}

                    {past && (
                        <Field label={t('penalty.date')}>
                            <input type="datetime-local" className="kce-input" value={time}
                                   onChange={e => setTime(e.target.value)}/>
                        </Field>
                    )}

                    <Button type="submit" variant="primary" block
                            disabled={saving || !customName.trim() || customPlayerIds.length === 0}>
                        <span aria-hidden="true">✓</span> <span>{t('penalty.confirm')}</span>
                    </Button>
                </div>
            )}
        </Sheet>
    )
}
