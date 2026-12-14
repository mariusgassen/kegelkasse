import {type KeyboardEvent, useEffect, useRef, useState} from 'react'
import {ArrowDown, Delete} from 'lucide-react'
import {useT} from '@/i18n'
import {prefersReducedMotion} from '@/lib/motion'

/** One value per row, typed on the pad. */
interface ScoreColumn {
    /** Heading of the column and name of the pad while it is filled in. */
    label: string
    values: Record<string, string>
    onChange: (key: string, value: string) => void
    /** Shows a typed value (empty until something is typed), e.g. as money. */
    format?: (value: string) => string
}

interface ScoreEntryProps {
    /** One line per player or team, in the order they are filled in. */
    rows: Array<{ key: string; label: string }>
    values: Record<string, string>
    onChange: (key: string, value: string) => void
    /** Name of the pad for screen readers; defaults to the game's scores. */
    label?: string
    /** Shows a typed value (empty until something is typed), e.g. as money; defaults to the number with a decimal comma, 0 when empty. */
    format?: (value: string) => string
    /** A second value per row on the same pad, e.g. the manual penalties: one pad for the whole result. */
    extra?: ScoreColumn
}

const MAX_LENGTH = 7  // "Hausnummer" scores run to several digits

const showScore = (value: string) => (value || '0').replace('.', ',')

/**
 * Game results with a number pad of their own (new design): no system keyboard covering half the
 * tablet, and one key moves on to the next value. A physical keyboard works too.
 */
export function ScoreEntry({rows, values, onChange, label, format, extra}: ScoreEntryProps) {
    const t = useT()
    const columns: Array<ScoreColumn & {format: (value: string) => string}> = [
        {label: label ?? t('game.scores'), values, onChange, format: format ?? showScore},
        ...(extra ? [{...extra, format: extra.format ?? showScore}] : []),
    ]
    // One cell per row and column, filled in row by row: points, then the penalty, then the next person
    const [index, setIndex] = useState(0)
    const cellCount = rows.length * columns.length
    const cell = Math.min(index, Math.max(cellCount - 1, 0))
    const rowIndex = Math.floor(cell / columns.length)
    const listRef = useRef<HTMLUListElement>(null)
    // With many players the row being filled in must not slip out of sight while the pad stays put
    useEffect(() => {
        const row = listRef.current?.children[rowIndex] as HTMLElement | undefined
        row?.scrollIntoView?.({block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth'})
    }, [rowIndex])
    /** Until the first key, typing replaces the value that is already there. */
    const [untouched, setUntouched] = useState(true)
    const current = rows[rowIndex]
    if (!current) return null
    const column = columns[cell % columns.length]

    const select = (next: number) => {
        setIndex(next)
        setUntouched(true)
    }

    function type(key: string) {
        const before = untouched ? '' : column.values[current.key] ?? ''
        if (key === ',' && (before.includes('.') || !before)) return
        const next = before + (key === ',' ? '.' : key)
        if (next.length > MAX_LENGTH) return
        column.onChange(current.key, next)
        setUntouched(false)
    }

    function erase() {
        column.onChange(current.key, untouched ? '' : (column.values[current.key] ?? '').slice(0, -1))
        setUntouched(false)
    }

    const next = () => select((cell + 1) % cellCount)

    function onKeyDown(e: KeyboardEvent) {
        if (/^[0-9]$/.test(e.key)) type(e.key)
        else if (e.key === ',' || e.key === '.') type(',')
        else if (e.key === 'Backspace') erase()
        else if (e.key === 'Enter') next()
        else return
        e.preventDefault()  // Enter must not submit the surrounding sheet
    }

    const keyClass = 'grid h-12 w-12 place-items-center rounded-xl bg-surface-2 text-lg font-extrabold transition-transform active:scale-[.97] lg:h-16 lg:w-20 lg:text-2xl'
    const cellClass = (on: boolean) => `rounded-lg border-2 ${on ? 'border-accent bg-accent-tint' : 'border-transparent'}`
    const valueClass = (value: string | undefined) => `font-display text-lg font-bold ${value ? '' : 'text-muted'}`

    return (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3" onKeyDown={onKeyDown}>
            <div>
                {extra && (
                    <div className="mb-1 grid grid-cols-2 gap-1 text-xs text-muted" aria-hidden="true">
                        {columns.map(col => <span key={col.label} className="truncate px-3 text-right">{col.label}</span>)}
                    </div>
                )}
                <ul ref={listRef} className="flex flex-col gap-1">
                    {rows.map((row, i) => extra ? (
                        <li key={row.key}>
                            <span className={`block truncate px-1 text-sm font-bold ${i === rowIndex ? 'text-accent-fg' : ''}`}>{row.label}</span>
                            <div className="grid grid-cols-2 gap-1">
                                {columns.map((col, c) => {
                                    const at = i * columns.length + c
                                    return (
                                        <button key={col.label} type="button" aria-pressed={at === cell}
                                                aria-label={`${row.label}: ${col.label}`} onClick={() => select(at)}
                                                className={`flex min-h-11 items-center justify-end px-3 ${cellClass(at === cell)}`}>
                                            <span className={valueClass(col.values[row.key])}>{col.format(col.values[row.key] ?? '')}</span>
                                        </button>
                                    )
                                })}
                            </div>
                        </li>
                    ) : (
                        <li key={row.key}>
                            <button type="button" aria-pressed={i === rowIndex} onClick={() => select(i)}
                                    className={`flex min-h-11 w-full items-center gap-2 px-3 text-left ${cellClass(i === rowIndex)}`}>
                                <span className="min-w-0 flex-1 truncate text-sm font-bold">{row.label}</span>
                                <span className={valueClass(values[row.key])}>{columns[0].format(values[row.key] ?? '')}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            </div>
            <div role="group" aria-label={column.label} className="sticky top-[calc(var(--sheet-head-h,0px)+0.25rem)] grid grid-cols-3 gap-1.5">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0'].map(k => (
                    <button key={k} type="button" className={keyClass} onClick={() => type(k)}>{k}</button>
                ))}
                <button type="button" className={keyClass} aria-label={t('score.erase')} onClick={erase}>
                    <Delete size={22} strokeWidth={2} aria-hidden="true"/>
                </button>
                <button type="button" onClick={next}
                        className="col-span-3 flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line font-extrabold transition-transform active:scale-[.97]">
                    <ArrowDown size={18} strokeWidth={2.5} aria-hidden="true"/> {t('score.next')}
                </button>
            </div>
        </div>
    )
}
