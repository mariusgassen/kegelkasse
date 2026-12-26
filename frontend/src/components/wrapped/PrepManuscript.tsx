import {useState} from 'react'
import type {WrappedDrafts} from '@/hooks/useWrappedDrafts.ts'
import {useT} from '@/i18n'
import {Button} from '@/components/ui/Button.tsx'
import {Markdown} from '@/components/ui/Markdown.tsx'
import {ModeToggle} from '@/components/ui/ModeToggle.tsx'
import {PrepPublish} from '@/components/wrapped/PrepPublish.tsx'

const TEXT_MAX = 20000

/** The text for presenting: written here, read from here on the evening. */
export function PrepManuscript({year, drafts, ai, onPresent}: {
    year: number
    drafts: WrappedDrafts
    ai: boolean
    onPresent: () => void
}) {
    const t = useT()
    const {text} = drafts.current
    const [mode, setMode] = useState(text ? 'read' : 'write')
    // Shown here: the view covers the island that renders toasts
    const [note, setNote] = useState<{text: string; failed?: boolean} | null>(null)

    async function copy() {
        try {
            await navigator.clipboard.writeText(text)
            setNote({text: t('ai.copied')})
        } catch (e) {
            setNote({text: e instanceof Error && e.message ? e.message : t('error.generic'), failed: true})
        }
    }

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 pb-2 pt-3">
            <ModeToggle value={mode} onChange={v => { setMode(v); setNote(null) }} options={[
                {value: 'write', label: t('wrapped.prep.write')},
                {value: 'read', label: t('wrapped.prep.read')},
            ]}/>
            {mode === 'write' ? (
                <textarea className="kce-input min-h-0 w-full flex-1 resize-none leading-relaxed" maxLength={TEXT_MAX} value={text}
                          readOnly={drafts.merging} aria-label={t('wrapped.prep.manuscript')} placeholder={t(ai ? 'wrapped.prep.empty' : 'wrapped.prep.emptyNoAi')}
                          onChange={e => drafts.write(e.target.value)}/>
            ) : (
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain text-lg text-ink">
                    {text ? <Markdown text={text}/>
                        : <p className="text-sm text-muted">{t(ai ? 'wrapped.prep.empty' : 'wrapped.prep.emptyNoAi')}</p>}
                </div>
            )}
            <div role="status" className={`text-sm ${note?.failed ? 'text-danger-fg' : 'text-positive-fg'}`}>
                {drafts.merging ? t('wrapped.prep.taking') : note?.text}
            </div>
            {text && (
                <div className="flex gap-2">
                    <Button type="button" className="flex-1 justify-center" onClick={() => void copy()}>{t('ai.copy')}</Button>
                    <Button type="button" className="flex-1 justify-center" disabled={drafts.merging || !text.trim()} onClick={onPresent}>{t('presentation.open')}</Button>
                </div>
            )}
            {(text || drafts.current.post) && <PrepPublish year={year} drafts={drafts}/>}
        </div>
    )
}
