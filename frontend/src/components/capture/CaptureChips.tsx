import {X} from 'lucide-react'
import {useT} from '@/i18n'
import type {CaptureLine} from './captureView.ts'

interface CaptureChipsProps {
    lines: CaptureLine[]
    multiPerson: boolean
    nameOf: (playerId: number) => string
    className?: string
}

/** Compact removable chips for the active selection's bookings or the collected tray on phones. */
export function CaptureChips({lines, multiPerson, nameOf, className = ''}: CaptureChipsProps) {
    const t = useT()
    if (!lines.length) return null
    return (
        <ul className={`flex flex-wrap gap-1.5 ${className}`} aria-label={t('capture.penalties')}>
            {lines.map(line => (
                <li key={line.key}
                    className="inline-flex min-h-9 items-center gap-1 rounded-full border border-line bg-surface-2 pl-2.5 pr-1 text-xs font-bold">
                    <span aria-hidden="true">{line.icon}</span>
                    <span className="max-w-[9rem] truncate">
                        {line.name}{line.count > 1 ? ` ×${line.count}` : ''}
                        {multiPerson && line.playerId != null && ` · ${nameOf(line.playerId)}`}
                    </span>
                    {line.remove ? (
                        <button type="button" onClick={line.remove}
                                aria-label={`${t('capture.remove')}: ${line.name}`}
                                className="grid h-7 w-7 flex-shrink-0 place-items-center rounded-full text-muted active:bg-line">
                            <X size={14} strokeWidth={2.5} aria-hidden="true"/>
                        </button>
                    ) : (
                        <span className="px-1 text-xs text-muted">…</span>
                    )}
                </li>
            ))}
        </ul>
    )
}
