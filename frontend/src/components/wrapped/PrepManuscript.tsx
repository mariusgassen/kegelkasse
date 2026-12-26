import {useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {useOnline} from '@/hooks/useOnline.ts'
import {useWrappedReleased} from '@/hooks/useWrapped.tsx'
import type {WrappedDrafts} from '@/hooks/useWrappedDrafts.ts'
import {useT} from '@/i18n'
import {Button} from '@/components/ui/Button.tsx'
import {Markdown} from '@/components/ui/Markdown.tsx'
import {ModeToggle} from '@/components/ui/ModeToggle.tsx'

const TEXT_MAX = 20000

/** The text for presenting: written here, read from here on the evening. */
export function PrepManuscript({year, drafts, ai}: {year: number; drafts: WrappedDrafts; ai: boolean}) {
    const t = useT()
    const qc = useQueryClient()
    const online = useOnline()
    const released = useWrappedReleased()(year)
    const {text} = drafts.current
    const [mode, setMode] = useState(text ? 'read' : 'write')
    const [busy, setBusy] = useState(false)
    // Shown here: the view covers the island that renders toasts
    const [note, setNote] = useState<{text: string; failed?: boolean} | null>(null)

    async function run(action: () => Promise<unknown>, done: string) {
        setBusy(true)
        setNote(null)
        try {
            await action()
            setNote({text: done})
        } catch (e) {
            setNote({text: e instanceof Error && e.message ? e.message : t('error.generic'), failed: true})
        } finally {
            setBusy(false)
        }
    }

    const post = () => run(async () => {
        await api.createAnnouncement({title: t('wrapped.prep.postTitle').replace('{y}', String(year)), text})
        await qc.invalidateQueries({queryKey: ['committee-announcements']})
    }, t('wrapped.prep.posted'))

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 pb-2 pt-3">
            <ModeToggle value={mode} onChange={v => { setMode(v); setNote(null) }} options={[
                {value: 'write', label: t('wrapped.prep.write')},
                {value: 'read', label: t('wrapped.prep.read')},
            ]}/>
            {mode === 'write' ? (
                <textarea className="kce-input min-h-0 w-full flex-1 resize-none leading-relaxed" maxLength={TEXT_MAX} value={text}
                          aria-label={t('wrapped.prep.manuscript')} placeholder={t(ai ? 'wrapped.prep.empty' : 'wrapped.prep.emptyNoAi')}
                          onChange={e => drafts.write(e.target.value)}/>
            ) : (
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain text-lg text-ink">
                    {text ? <Markdown text={text}/>
                        : <p className="text-sm text-muted">{t(ai ? 'wrapped.prep.empty' : 'wrapped.prep.emptyNoAi')}</p>}
                </div>
            )}
            <div role="status" className={`text-sm ${note?.failed ? 'text-danger-fg' : 'text-positive-fg'}`}>{note?.text}</div>
            {text && (
                <div className="flex gap-2">
                    <Button type="button" className="flex-1 justify-center" disabled={busy}
                            onClick={() => void run(() => navigator.clipboard.writeText(text), t('ai.copied'))}>
                        {t('ai.copy')}
                    </Button>
                    {released && (
                        <Button type="button" variant="primary" className="flex-1" disabled={busy || !online} onClick={() => void post()}>
                            {t('wrapped.prep.post')}
                        </Button>
                    )}
                </div>
            )}
            {text && !released && <p className="text-xs text-muted">{t('wrapped.prep.postLater')}</p>}
        </div>
    )
}
