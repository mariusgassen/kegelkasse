import {useEffect, useId, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {Info} from 'lucide-react'
import {useT} from '@/i18n'

const WIDTH = 256
const MARGIN = 8
/** Room a few lines of text need above the button; with less, the box opens below it. */
const MIN_ABOVE = 140

/** A small ⓘ that explains a term in a bubble. Opens on tap, because touch has no hover. */
export function InfoTip({term, text}: { term: string; text: string }) {
    const t = useT()
    const id = useId()
    const btnRef = useRef<HTMLButtonElement>(null)
    const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null)

    function toggle() {
        if (pos || !btnRef.current) return setPos(null)
        const rect = btnRef.current.getBoundingClientRect()
        const left = Math.max(MARGIN, Math.min(rect.left - WIDTH / 2, window.innerWidth - WIDTH - MARGIN))
        setPos(rect.top < MIN_ABOVE ? {left, top: rect.bottom + 6} : {left, bottom: window.innerHeight - rect.top + 6})
    }

    useEffect(() => {
        if (!pos) return
        const close = () => setPos(null)
        const onDown = (e: Event) => {
            if (!btnRef.current?.contains(e.target as Node)) close()
        }
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') close()
        }
        document.addEventListener('pointerdown', onDown)
        document.addEventListener('keydown', onKey)
        // The bubble is fixed to the viewport, so it would drift away from its term.
        window.addEventListener('scroll', close, true)
        return () => {
            document.removeEventListener('pointerdown', onDown)
            document.removeEventListener('keydown', onKey)
            window.removeEventListener('scroll', close, true)
        }
    }, [pos])

    return (
        <>
            <button ref={btnRef} type="button" className="kce-hit flex-shrink-0 text-muted" onClick={toggle}
                    aria-label={`${t('common.explain')}: ${term}`} aria-expanded={!!pos} aria-describedby={pos ? id : undefined}>
                <Info size={14} strokeWidth={2} aria-hidden="true"/>
            </button>
            {pos && createPortal(
                <div id={id} role="tooltip" className="kce-card p-3 shadow-lg text-sm text-ink"
                     style={{position: 'fixed', zIndex: 9999, width: WIDTH, ...pos}}>
                    <p className="font-bold">{term}</p>
                    <p className="mt-0.5">{text}</p>
                </div>,
                document.body,
            )}
        </>
    )
}
