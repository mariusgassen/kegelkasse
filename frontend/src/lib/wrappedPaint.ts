/**
 * Colours of the year review's artwork. The cards are pictures, not UI chrome: they look the same in
 * the light and the dark theme and on the shared images, and only the club's two colours vary.
 */
import {hexToHsl, hslToHex} from '@/lib/color'
import {ensureContrast, readableOn} from '@/lib/contrast'
import {DEFAULT_DARK_BG, DEFAULT_PRIMARY, DEFAULT_SECONDARY} from '@/lib/tokens'

export type WrappedTone = 'accent' | 'dark' | 'cloth' | 'cream'

/** Things that have their own colour, whatever the club's are. */
export const MATERIAL = {
    cream: '#f3ead9', pinShade: '#d6c4a2', foam: '#fbf5e8', bubble: '#e2d2ae', beer: '#c98512', glass: '#dfe3d2',
    wood: '#8a5a24', woodLight: '#a56d2e', woodDark: '#6f4619', slate: '#2b2c28', red: '#a33a2c', pencil: '#2b2520',
} as const

export interface WrappedPaint {
    accent: string
    /** The lane's lit boards and their joints. */
    accentHi: string
    accentLo: string
    onAccent: string
    /** The accent, readable as chalk on the slate. */
    chalk: string
    dark: string
    /** The second club colour, dark enough for cream text. */
    cloth: string
    clothLo: string
    tones: Record<WrappedTone, {bg: string; ink: string}>
}

function shade(hex: string, by: number): string {
    const [h, s, l] = hexToHsl(hex)
    return hslToHex(h, s, Math.max(0, Math.min(100, l + by)))
}

export function wrappedPaint(settings: {primary_color?: string | null; secondary_color?: string | null} | null | undefined): WrappedPaint {
    const accent = settings?.primary_color || DEFAULT_PRIMARY
    const dark = DEFAULT_DARK_BG
    const {cream} = MATERIAL
    const onAccent = readableOn(accent, dark, cream)
    // Away from the text on it, so that it stays at least as readable
    const lit = onAccent === dark ? 6 : -6
    const cloth = ensureContrast(settings?.secondary_color || DEFAULT_SECONDARY, cream, 6)
    return {
        accent, accentHi: shade(accent, lit), accentLo: shade(accent, -10), onAccent,
        chalk: ensureContrast(accent, MATERIAL.slate), dark, cloth, clothLo: shade(cloth, -6),
        tones: {
            accent: {bg: accent, ink: onAccent}, dark: {bg: dark, ink: cream},
            cloth: {bg: cloth, ink: cream}, cream: {bg: cream, ink: dark},
        },
    }
}
