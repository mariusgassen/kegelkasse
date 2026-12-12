import {useT} from '@/i18n'
import {euro as fe} from '@/lib/format.ts'
import {Field} from '@/components/ui/Field.tsx'
import type {PenaltyMode} from '@/types.ts'

/** Amount input with € or × prefix, adapts step/placeholder to mode. */
export function AmountInput({mode, value, onChange, defaultAmount}: {
    mode: PenaltyMode
    value: string
    onChange: (v: string) => void
    defaultAmount?: number
}) {
    const t = useT()
    const isEuro = mode === 'euro'
    const label = isEuro
        ? (defaultAmount !== undefined ? `${t('penalty.amount.override')} (Standard: ${fe(defaultAmount)})` : t('penalty.amount'))
        : t('penalty.count.label')
    const placeholder = isEuro
        ? (defaultAmount !== undefined ? String(defaultAmount) : '0.00')
        : '1'
    return (
        <Field label={label}>
            <div className="flex items-center gap-2">
                <span className="text-muted font-bold text-sm w-5 text-center flex-shrink-0 select-none">
                    {isEuro ? '€' : '×'}
                </span>
                <input className="kce-input flex-1"
                       type={isEuro ? 'text' : 'number'}
                       inputMode={isEuro ? 'decimal' : 'numeric'}
                       step={isEuro ? undefined : '1'}
                       min="0"
                       value={value}
                       placeholder={placeholder}
                       onChange={e => onChange(e.target.value)}/>
            </div>
        </Field>
    )
}
