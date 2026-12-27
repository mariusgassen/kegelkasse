import {type RefObject, useEffect, useRef} from 'react'
import {Send} from 'lucide-react'
import {useMediaQuery} from '@/hooks/useMediaQuery.ts'
import {useT} from '@/i18n'

const MESSAGE_MAX = 1500

/** Where a question or wish to Claude is typed and sent. */
export function PromptForm({value, onChange, onSend, disabled, label, inputRef}: {
    value: string
    onChange: (value: string) => void
    onSend: () => void
    disabled: boolean
    label: string
    /** To put the cursor there. */
    inputRef?: RefObject<HTMLTextAreaElement | null>
}) {
    const t = useT()
    const mouse = useMediaQuery('(pointer: fine)')
    const own = useRef<HTMLTextAreaElement>(null)
    const ref = inputRef ?? own

    // The field grows with its text
    useEffect(() => {
        const el = ref.current
        if (!el) return
        el.style.height = 'auto'
        el.style.height = `${Math.min(el.scrollHeight, 140)}px`
    }, [ref, value])

    return (
        <form className="flex items-end gap-2 px-4" onSubmit={e => { e.preventDefault(); onSend() }}>
            <textarea ref={ref} rows={1} maxLength={MESSAGE_MAX} value={value}
                      className="kce-input min-h-11 flex-1 resize-none" aria-label={label}
                      placeholder={label} onChange={e => onChange(e.target.value)}
                      onKeyDown={e => {
                          // On a phone, Enter starts a new line
                          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || !mouse) return
                          e.preventDefault()
                          onSend()
                      }}/>
            <button type="submit" aria-label={t('wrapped.prep.send')} disabled={disabled || !value.trim()}
                    className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition-opacity active:opacity-70 disabled:opacity-40">
                <Send size={18} aria-hidden="true"/>
            </button>
        </form>
    )
}
