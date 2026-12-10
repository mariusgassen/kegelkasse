import {X} from 'lucide-react'
import {useT} from '@/i18n'
import type {CaptureLine} from './captureView.ts'

interface CaptureChipsProps {
    lines: CaptureLine[]
    multiPerson: boolean
    nameOf: (playerId: number) => string
    className?: string
}

/**
 * Compact removable chips for the active selection's bookings or the collected tray on phones.
 * One scrolling row, newest first: however many lines pile up, the row keeps its height, so the
 * penalties and buttons around it stay put.
 */
export function CaptureChips({lines, multiPerson, nameOf, className = ''}: CaptureChipsProps) {
    const t = useT()
    if (!lines.length) return null
    return (
        <ul className={`flex gap-1.5 overflow-x-auto overscroll-x-contain ${className}`}
            aria-label={t('capture.penalties')}>
            {[...lines].reverse().map(line => {
                const who = multiPerson && line.playerId != null ? nameOf(line.playerId) : null
                return (
                    <li key={line.key}
                        className="inline-flex min-h-11 flex-shrink-0 items-center gap-1 rounded-full border border-line bg-surface-2 pl-3 pr-1 text-xs font-bold">
                        <span aria-hidden="true">{line.icon}</span>
                        <span className="max-w-[9rem] truncate">
                            {line.name}{line.count > 1 ? ` ×${line.count}` : ''}
                            {who && ` · ${who}`}
                        </span>
                        {line.remove ? (
                            <button type="button" onClick={line.remove}
                                    aria-label={`${t('capture.remove')}: ${line.name}${who ? ` (${who})` : ''}`}
                                    className="grid h-11 w-11 -my-1 -mr-1 flex-shrink-0 place-items-center rounded-full text-muted active:bg-line">
                                <X size={14} strokeWidth={2.5} aria-hidden="true"/>
                            </button>
                        ) : (
                            <span className="px-2 text-xs text-muted" aria-label={t('capture.saving')}>…</span>
                        )}
                    </li>
                )
            })}
        </ul>
    )
}
