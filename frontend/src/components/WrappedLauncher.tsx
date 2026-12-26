import type {CSSProperties} from 'react'
import {ChevronRight} from 'lucide-react'
import {useT} from '@/i18n'
import {useWrappedDeck} from '@/hooks/useWrapped.tsx'

interface WrappedLauncherProps {
    year: number
    /** As a news item it announces itself, in the profile it is just named. */
    news?: boolean
    /** The club's review instead of the member's own. */
    club?: boolean
    style?: CSSProperties
}

/** The card that opens a year's review. */
export function WrappedLauncher({year, news, club, style}: WrappedLauncherProps) {
    const t = useT()
    const {open, loading, deck} = useWrappedDeck(club ? 'club' : 'member')
    return (
        <>
            <button
                type="button"
                disabled={loading}
                onClick={() => void open(year)}
                className="kce-card p-4 w-full flex items-center gap-3 text-left active:opacity-70 transition-opacity"
                style={{background: `linear-gradient(135deg, ${news ? 'color-mix(in srgb, var(--accent) 28%, var(--surface))' : 'var(--surface-2)'}, var(--surface))`, ...style}}
            >
                <span className="text-3xl" aria-hidden="true">🎁</span>
                <span className="flex-1">
                    <span className="block text-sm font-bold text-ink">
                        {news ? t('wrapped.news').replace('{y}', String(year)) : `${t(club ? 'wrapped.club.title' : 'wrapped.title')} ${year}`}
                    </span>
                    <span className="block text-sm text-muted">{t(club ? 'wrapped.club.launchHint' : 'wrapped.launchHint')}</span>
                </span>
                <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="text-accent-fg flex-shrink-0"/>
            </button>
            {deck}
        </>
    )
}
