import type {CSSProperties} from 'react'
import {useT} from '@/i18n'
import {thumbUrl} from '@/lib/mediaUrl.ts'
import type {TvView} from '@/types.ts'

const MEDALS = ['🥇', '🥈', '🥉']
/** A share of the slide's own width, so that the small preview is a scale model of the big screen. */
const size = (share: number): CSSProperties => ({fontSize: `${share}cqw`})

/** A slide as everybody sees it: big on the TV board, small in the presenter's hand. */
export function SlideView({view, photoWidth = 1600}: {view: TvView; photoWidth?: 480 | 960 | 1600}) {
    const t = useT()
    const caption = view.caption && (
        <p className="kce-wrapped-line text-muted" style={size(2.6)}>{view.caption}</p>
    )
    return (
        <div className="h-full w-full overflow-hidden" style={{containerType: 'size'}}>
            <div key={`${view.slide} ${view.title}`} className="kce-wrapped-card flex h-full w-full flex-col items-center justify-center text-center"
                 style={{gap: '2.5cqh', padding: '3cqh 4cqw'}}>
                <p className="font-display font-bold leading-tight text-ink"
                   style={size(view.kind === 'title' ? 8 : view.kind === 'question' ? 5.5 : 4)}>{view.title}</p>
                {view.kind === 'number' && (
                    <p className="kce-wrapped-line font-display font-bold leading-none text-accent-fg" style={size(13)}>{view.value}</p>
                )}
                {view.kind === 'question' && (view.value
                    ? <p key="answer" className="kce-wrapped-emoji font-display font-bold leading-tight text-accent-fg" style={size(9)}>{view.value}</p>
                    : <p key="open" className="leading-none text-muted" style={size(9)} role="img" aria-label={t('presentation.covered')}>🤔</p>)}
                {view.kind === 'photo' && view.media_url && (
                    // The small copy is there at once and fills the same place until the big one has loaded
                    <img src={thumbUrl(view.media_url, photoWidth)} alt="" className="min-h-0 w-full flex-1 object-contain"
                         style={photoWidth > 480 ? {background: `url("${thumbUrl(view.media_url, 480)}") center / contain no-repeat`} : undefined}/>
                )}
                {view.kind === 'ranking' && (
                    <ol className="flex w-full flex-col" style={{maxWidth: '80cqw', gap: '1cqh'}}>
                        {view.rows.map((r, i) => (
                            <li key={`${i}-${r.name === null}`} className={`flex items-center text-left ${r.name === null ? 'text-muted' : 'kce-wrapped-line text-ink'}`}
                                style={{fontSize: `min(4cqw, ${48 / view.rows.length}cqh)`, gap: '2cqw', lineHeight: 1.2}}>
                                <span className="flex-shrink-0 text-center font-bold" style={{width: '2ch'}}>{MEDALS[i] ?? i + 1}</span>
                                <span className="min-w-0 flex-1 truncate font-bold">
                                    {r.name ?? <span role="img" aria-label={t('presentation.covered')}>• • •</span>}
                                </span>
                                <span className="flex-shrink-0 font-bold text-accent-fg">{r.value}</span>
                            </li>
                        ))}
                    </ol>
                )}
                {caption}
            </div>
        </div>
    )
}
