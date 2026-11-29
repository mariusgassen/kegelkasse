import type {ReactNode} from 'react'
import {api} from '@/api/client'
import {useAppStore} from '@/store/app'
import {useThemeStore, type Theme} from '@/store/theme'
import {useEffectsStore} from '@/store/effects'
import {useIdleIslandStore} from '@/store/idleIsland'
import {useI18n, useT} from '@/i18n'
import {toastError} from '@/utils/error'
import {useUiDesign} from '@/lib/design'
import {Caption} from '@/components/ui/Caption.tsx'
import {Switch} from '@/components/ui/Switch.tsx'
import {SettingRow} from '@/components/profile/SettingRow.tsx'
import type {UiDesign} from '@/types'

interface Option<T> {
    value: T
    label: string
}

/** Language, colours, design and the extras. All of it applies at once. */
export function AppearanceSettings() {
    const t = useT()
    const {locale, setLocale} = useI18n()
    const {theme, setTheme} = useThemeStore()
    const design = useUiDesign()
    const isNew = design === 'new'
    const {effectsEnabled, setEffectsEnabled} = useEffectsStore()
    const idleDismissed = useIdleIslandStore(s => s.dismissed)
    const dismissIdle = useIdleIslandStore(s => s.dismiss)
    const awakenIdle = useIdleIslandStore(s => s.awaken)
    const {user, setUser} = useAppStore()

    async function chooseDesign(next: UiDesign) {
        const before = user
        if (!before || next === design) return
        setUser({...before, ui_design: next}) // switches at once
        try {
            // null: offline, the choice is queued and sent later
            if (await api.updateDesign(next)) setUser(await api.me())
        } catch (e: unknown) {
            setUser(before)
            toastError(e)
        }
    }

    function segment<T>(label: string, options: Option<T>[], value: T, onChange: (v: T) => void) {
        return (
            <div className={`kce-segment flex gap-1 flex-shrink-0 ${isNew ? 'kce-segment-raised' : ''}`}
                 role="group" aria-label={label}>
                {options.map(o => (
                    <button key={String(o.value)} type="button" aria-pressed={value === o.value}
                            onClick={() => onChange(o.value)}
                            className={`text-xs font-extrabold px-2.5 py-1 rounded-lg transition-all ${value === o.value ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'}`}>
                        {o.label}
                    </button>
                ))}
            </div>
        )
    }

    const choice = (label: string, control: ReactNode, emoji?: string, hint?: string) => isNew ? (
        <SettingRow label={label}>{control}</SettingRow>
    ) : (
        <div className="kce-card p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
                {emoji
                    ? <Caption><span aria-hidden="true">{emoji}</span> <span>{label}</span></Caption>
                    : <Caption as="span">{label}</Caption>}
                {hint && <div className="text-xs text-muted mt-0.5">{hint}</div>}
            </div>
            {control}
        </div>
    )

    /** On or off: a switch in the new look, two buttons in the classic one. */
    const toggle = (key: 'effects' | 'idleIsland', emoji: string, on: boolean, set: (v: boolean) => void) => {
        const label = t(`settings.${key}.title`)
        if (isNew) return (
            <div className="flex min-h-16 items-center border-b border-line/70">
                <Switch end label={label} checked={on} onChange={set}/>
            </div>
        )
        return choice(label, segment(label, [
            {value: true, label: t(`settings.${key}.on`)},
            {value: false, label: t(`settings.${key}.off`)},
        ], on, set), emoji, t(`settings.${key}.hint`))
    }

    return (
        <>
            {choice(t('settings.language'), segment(t('settings.language'),
                (['de', 'en'] as const).map(l => ({value: l, label: l.toUpperCase()})), locale as 'de' | 'en', l => {
                    setLocale(l)
                    api.updateLocale(l).catch(() => {})
                }))}

            {choice(t('settings.theme.title'), segment(t('settings.theme.title'),
                (['dark', 'light', 'system'] as Theme[]).map(th => ({value: th, label: t(`settings.theme.${th}`)})),
                theme, setTheme))}

            {/* New look is the default; classic legacy view stays available on demand */}
            {choice(t('settings.design.title'), segment(t('settings.design.title'),
                (['new', 'classic'] as const).map(d => ({value: d, label: t(`settings.design.${d}`)})),
                design, chooseDesign), '🎨', t('settings.design.hint'))}

            {toggle('effects', '🎉', effectsEnabled, setEffectsEnabled)}

            {toggle('idleIsland', '🏝️', !idleDismissed, v => v ? awakenIdle() : dismissIdle(null))}
        </>
    )
}
