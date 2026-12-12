import {useState} from 'react'
import {useT} from '@/i18n'
import {isAdmin, useAppStore} from '@/store/app.ts'
import type {CustomPenaltyPayload} from '@/lib/customPenalty.ts'
import {parseAmount} from '@/utils/parse.ts'
import {AmountInput} from '@/components/evening/AmountInput.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {ChipSelect} from '@/components/ui/ChipSelect.tsx'
import {EmojiPickerButton} from '@/components/ui/EmojiPickerButton.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {ModeToggle} from '@/components/ui/ModeToggle.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import type {EveningPlayer, PenaltyMode} from '@/types.ts'

export type {CustomPenaltyPayload} from '@/lib/customPenalty.ts'

interface CustomPenaltySheetProps {
    open: boolean
    onClose: () => void
    players: EveningPlayer[]
    initialPlayerIds: number[]
    displayName: (p: EveningPlayer) => string
    isMe: (p: EveningPlayer) => boolean
    onSubmit: (payload: CustomPenaltyPayload) => Promise<void>
}

/** Compact sheet for one-off custom or free-amount penalties right inside quick entry. */
export function CustomPenaltySheet(props: CustomPenaltySheetProps) {
    if (!props.open) return null
    return <CustomPenaltySheetBody {...props}/>
}

function CustomPenaltySheetBody({
    onClose, players, initialPlayerIds, displayName, isMe, onSubmit,
}: CustomPenaltySheetProps) {
    const t = useT()
    const user = useAppStore(s => s.user)
    const [playerIds, setPlayerIds] = useState<number[]>(initialPlayerIds)
    const [icon, setIcon] = useState('⚠️')
    const [name, setName] = useState('')
    const [mode, setMode] = useState<PenaltyMode>('euro')
    const [amount, setAmount] = useState('')
    const [unitAmount, setUnitAmount] = useState('')
    const [saveAsTemplate, setSaveAsTemplate] = useState(false)
    const [saving, setSaving] = useState(false)

    const parsedAmount = mode === 'count'
        ? (amount.trim() === '' ? 1 : Number(amount))
        : (parseAmount(amount) || 0)
    const parsedUnit = mode === 'count' ? (parseAmount(unitAmount) || undefined) : undefined
    const amountValid = mode === 'euro'
        ? parsedAmount > 0
        : Number.isInteger(parsedAmount) && parsedAmount >= 1
    const canSubmit = !saving && name.trim().length > 0 && playerIds.length > 0 && amountValid

    async function handleSubmit() {
        if (!canSubmit) return
        setSaving(true)
        try {
            await onSubmit({
                playerIds,
                name: name.trim(),
                icon,
                mode,
                amount: parsedAmount,
                unitAmount: parsedUnit,
                saveAsTemplate,
            })
            onClose()
        } catch {
            // Caller already surfaced the error; keep sheet open so typed input is preserved.
        } finally {
            setSaving(false)
        }
    }

    const playerOptions = players.map(p => ({
        id: p.id,
        label: isMe(p) ? `${displayName(p)} (${t('common.me')})` : displayName(p),
    }))

    return (
        <Sheet open onClose={onClose} title={t('capture.custom')} onSubmit={() => void handleSubmit()}>
            <div className="flex flex-col gap-3">
                <ChipSelect
                    label={t('penalty.who')}
                    options={playerOptions}
                    selected={playerIds}
                    onChange={ids => setPlayerIds(ids.map(Number))}
                    onSelectAll={() => setPlayerIds(players.map(p => p.id))}
                    onSelectNone={() => setPlayerIds([])}
                />

                <div className="flex gap-2">
                    <Field label={t('penalty.icon')}>
                        <EmojiPickerButton value={icon} onChange={setIcon}/>
                    </Field>
                    <Field label={t('penalty.name')} className="flex-1">
                        <input
                            className="kce-input"
                            value={name}
                            onChange={e => setName(e.target.value)}
                            placeholder={t('penalty.namePlaceholder')}
                            autoFocus
                        />
                    </Field>
                </div>

                <div className="border border-line rounded-xl p-3 flex flex-col gap-2">
                    <ModeToggle
                        options={[
                            {value: 'euro', label: t('penalty.mode.euro')},
                            {value: 'count', label: t('penalty.mode.count')},
                        ]}
                        value={mode}
                        onChange={v => {
                            setMode(v as PenaltyMode)
                            setAmount('')
                            setUnitAmount('')
                        }}
                    />
                    <AmountInput mode={mode} value={amount} onChange={setAmount}/>
                    {mode === 'count' && (
                        <Field label={t('penalty.unitAmount')}>
                            <div className="flex items-center gap-2">
                                <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0 select-none">€</span>
                                <input
                                    className="kce-input flex-1"
                                    type="text"
                                    inputMode="decimal"
                                    value={unitAmount}
                                    placeholder="0,50"
                                    onChange={e => setUnitAmount(e.target.value)}
                                />
                            </div>
                        </Field>
                    )}
                </div>

                {isAdmin(user) && (
                    <button
                        type="button"
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold transition border ${saveAsTemplate ? 'border-accent text-accent-fg bg-accent/10' : 'border-line text-muted'}`}
                        onClick={() => setSaveAsTemplate(v => !v)}
                    >
                        <span aria-hidden="true">{saveAsTemplate ? '✓' : '+'}</span>
                        <span>{t('penalty.saveAsTemplate')}</span>
                    </button>
                )}

                <Button type="submit" variant="primary" block disabled={!canSubmit}>
                    {saving ? t('action.saving') : t('penalty.confirm')}
                </Button>
            </div>
        </Sheet>
    )
}
