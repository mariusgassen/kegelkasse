import type {ReactNode} from 'react'
import {api} from '@/api/client'
import {useThemeStore, type Theme} from '@/store/theme'
import {useEffectsStore} from '@/store/effects'
import {useIdleIslandStore} from '@/store/idleIsland'
import {useI18n, useT} from '@/i18n'
import {Switch} from '@/components/ui/Switch.tsx'
import {SettingRow} from '@/components/profile/SettingRow.tsx'

interface Option<T> {
    value: T
    label: string
}

/** Language, colours and the extras. All of it applies at once. */
export function AppearanceSettings() {
    const t = useT()
    const {locale, setLocale} = useI18n()
    const {theme, setTheme} = useThemeStore()
    const {effectsEnabled, setEffectsEnabled} = useEffectsStore()
    const idleDismissed = useIdleIslandStore(s => s.dismissed)
    const dismissIdle = useIdleIslandStore(s => s.dismiss)
    const awakenIdle = useIdleIslandStore(s => s.awaken)

    function segment<T>(label: string, options: Option<T>[], value: T, onChange: (v: T) => void) {
        return (
            <div className="kce-segment flex gap-1 flex-shrink-0 kce-segment-raised"
                 role="group" aria-label={label}>
                {options.map(o => (
                    <button key={String(o.value)} type="button" aria-pressed={value === o.value}
                            onClick={() => onChange(o.value)}
                            className={`text-xs font-extrabold px-2.5 py-1 rounded-lg transition ${value === o.value ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'}`}>
                        {o.label}
                    </button>
                ))}
            </div>
        )
    }

    const choice = (label: string, control: ReactNode) => <SettingRow label={label}>{control}</SettingRow>

    const toggle = (key: 'effects' | 'idleIsland', on: boolean, set: (v: boolean) => void) => {
        const label = t(`settings.${key}.title`)
        return (
            <div className="flex min-h-16 items-center border-b border-line/70">
                <Switch end label={label} checked={on} onChange={set}/>
            </div>
        )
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

            {toggle('effects', effectsEnabled, setEffectsEnabled)}

            {toggle('idleIsland', !idleDismissed, v => v ? awakenIdle() : dismissIdle(null))}
        </>
    )
}
