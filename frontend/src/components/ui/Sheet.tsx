import {type ReactNode, useEffect, useRef, useState} from 'react'
import {useT} from '@/i18n'
import {MORPH_NAME} from '@/lib/viewTransition'
import {DURATION, EASING} from '@/lib/motion'
import {Deco} from '@/components/ui/Deco.tsx'
import {X} from 'lucide-react'

interface SheetProps {
    open: boolean
    onClose: () => void
    /** Shown as the sheet heading, and always used as the dialog's accessible name. */
    title: string
    /** Optional decorative icon rendered before the heading text. */
    icon?: string
    /** Replaces the heading text (e.g. with a tab bar). The close button stays. */
    header?: ReactNode
    children: ReactNode
    onSubmit?: () => void
    /** Extra content rendered outside the panel, e.g. nested overlays. */
    overlays?: ReactNode
    /**
     * Make this sheet the *destination* of a shared-element view transition (#72), so the card that
     * opened it appears to grow into it. Only set this when the opener wrapped its state update in
     * `morphFrom(originElement, …)` — the effect needs both halves of the pair to carry the name.
     */
    morph?: boolean
}

export function Sheet({open, onClose, title, icon, header, children, onSubmit, overlays, morph}: SheetProps) {
    const t = useT()
    const [dragY, setDragY] = useState(0)
    const startYRef = useRef(0)
    const isDraggingRef = useRef(false)
    const dragYRef = useRef(0)
    const handleRef = useRef<HTMLDivElement>(null)
    const panelRef = useRef<HTMLDivElement>(null)
    const previouslyFocusedRef = useRef<HTMLElement | null>(null)

    useEffect(() => {
        if (!open) return
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose()
        }
        document.addEventListener('keydown', handler)
        return () => document.removeEventListener('keydown', handler)
    }, [open, onClose])

    // Move focus into the sheet on open, restore it to the trigger element on close
    useEffect(() => {
        if (open) {
            previouslyFocusedRef.current = document.activeElement as HTMLElement | null
            panelRef.current?.focus()
        } else {
            previouslyFocusedRef.current?.focus()
            previouslyFocusedRef.current = null
        }
    }, [open])

    // The on-screen keyboard shrinks the *visual* viewport but (notably on iOS) not the layout
    // viewport the fixed overlay is sized to, so a bottom-anchored sheet ends up behind the keyboard.
    // Follow the visual viewport instead.
    const [viewport, setViewport] = useState<{top: number; height: number} | null>(null)
    useEffect(() => {
        const vv = window.visualViewport
        if (!open || !vv) return
        const update = () => setViewport(
            vv.height < window.innerHeight - 80 ? {top: vv.offsetTop, height: vv.height} : null)
        update()
        vv.addEventListener('resize', update)
        vv.addEventListener('scroll', update)
        return () => {
            vv.removeEventListener('resize', update)
            vv.removeEventListener('scroll', update)
            setViewport(null)
        }
    }, [open])

    useEffect(() => {
        document.body.style.overflow = open ? 'hidden' : ''
        return () => {
            document.body.style.overflow = ''
        }
    }, [open])

    useEffect(() => {
        if (!open) {
            setDragY(0)
            dragYRef.current = 0
        }
    }, [open])

    // Attach touch listeners with { passive: false } so we can preventDefault on iOS Safari.
    // React's synthetic onTouchMove is passive and cannot prevent scroll.
    useEffect(() => {
        const el = handleRef.current
        if (!el) return

        const onStart = (e: TouchEvent) => {
            startYRef.current = e.touches[0].clientY
            isDraggingRef.current = true
        }
        const onMove = (e: TouchEvent) => {
            if (!isDraggingRef.current) return
            e.preventDefault()
            const delta = e.touches[0].clientY - startYRef.current
            if (delta > 0) {
                dragYRef.current = delta
                setDragY(delta)
            }
        }
        const onEnd = () => {
            isDraggingRef.current = false
            if (dragYRef.current > 80) {
                onClose()
            } else {
                dragYRef.current = 0
                setDragY(0)
            }
        }

        el.addEventListener('touchstart', onStart, {passive: true})
        el.addEventListener('touchmove', onMove, {passive: false})
        el.addEventListener('touchend', onEnd, {passive: true})
        return () => {
            el.removeEventListener('touchstart', onStart)
            el.removeEventListener('touchmove', onMove)
            el.removeEventListener('touchend', onEnd)
        }
    }, [open, onClose])

    if (!open) return null

    const inner = onSubmit ? (
        <form onSubmit={e => {
            e.preventDefault();
            onSubmit()
        }}>
            {children}
        </form>
    ) : children

    return (
        <div className="bottom-sheet"
             data-no-ptr
             style={viewport ? {top: viewport.top, bottom: 'auto', height: viewport.height} : undefined}
             onClick={e => {
            if (e.target === e.currentTarget) onClose()
        }}>
            <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-label={title}
                tabIndex={-1}
                className="sheet-panel safe-bottom"
                style={{
                    transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
                    transition: dragY > 0 ? 'none' : `transform ${DURATION.base}ms ${EASING.standard}`,
                    outline: 'none',
                    viewTransitionName: morph ? MORPH_NAME : undefined,
                }}
            >
                {/* Handle and title row stay put together: a long sheet never scrolls its way to close out of reach */}
                <div className="sheet-head">
                    {/* Drag handle */}
                    <div
                        ref={handleRef}
                        className="sheet-handle"
                    />
                    {/* Title row with close button */}
                    <div className="flex items-center justify-between gap-2">
                        {header ?? <div className="sheet-title mb-0">{icon && <Deco>{icon}{' '}</Deco>}<span>{title}</span></div>}
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label={t('action.close')}
                            className="w-11 h-11 rounded-full flex items-center justify-center bg-surface-2 text-muted active:opacity-60 flex-shrink-0"
                        >
                            <X size={18} strokeWidth={2} aria-hidden="true"/>
                        </button>
                    </div>
                </div>
                {inner}
            </div>
            {overlays}
        </div>
    )
}
