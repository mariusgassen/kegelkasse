import {useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {useOnline} from '@/hooks/useOnline.ts'
import {useWrappedReleased} from '@/hooks/useWrapped.tsx'
import type {WrappedDrafts} from '@/hooks/useWrappedDrafts.ts'
import {useI18n, useT} from '@/i18n'
import {formatDateTime, toDateTimeInput} from '@/lib/datetime.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {PublishTime, publishTimeIso, publishTimeValid} from '@/components/ui/PublishTime.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'

const TITLE_MAX = 80

/** Makes the open draft the final one: it goes out as a post, at once or at a set time. */
export function PrepPublish({year, drafts}: {year: number; drafts: WrappedDrafts}) {
    const t = useT()
    const online = useOnline()
    const qc = useQueryClient()
    const locale = useI18n(s => s.locale)
    const {post} = drafts.current
    const [open, setOpen] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    async function run(action: () => Promise<void>) {
        setBusy(true)
        setError(null)
        try {
            await action()
            setOpen(false)
            for (const key of ['committee-announcements', 'announcements', 'scheduled-announcements']) {
                void qc.invalidateQueries({queryKey: [key]})
            }
        } catch (e) {
            setError(e instanceof Error && e.message ? e.message : t('error.generic'))
        } finally {
            setBusy(false)
        }
    }

    const off = busy || !online || drafts.merging
    const when = post ? formatDateTime(post.at, locale) : ''
    return (
        <>
            {post && (
                <p className="text-sm text-ink">
                    {t(post.published ? 'wrapped.prep.published' : 'wrapped.prep.scheduled').replace('{at}', when)}
                </p>
            )}
            {error && !open && <p role="alert" className="text-sm text-danger-fg">{error}</p>}
            {!post && (
                <Button type="button" variant="primary" block disabled={off || !drafts.current.text.trim()} onClick={() => setOpen(true)}>
                    {t('wrapped.prep.publish')}
                </Button>
            )}
            {post && !post.published && (
                <div className="flex gap-2">
                    <Button type="button" className="flex-1 justify-center" disabled={off} onClick={() => void run(drafts.withdraw)}>
                        {t('wrapped.prep.withdraw')}
                    </Button>
                    <Button type="button" variant="primary" className="flex-1" disabled={off} onClick={() => setOpen(true)}>
                        {t('wrapped.prep.reschedule')}
                    </Button>
                </div>
            )}
            {open && <PublishSheet year={year} drafts={drafts} busy={off} error={error} onClose={() => setOpen(false)}
                                   onSubmit={(title, at) => void run(() => drafts.publish(title, at))}/>}
        </>
    )
}

function PublishSheet({year, drafts, busy, error, onClose, onSubmit}: {
    year: number
    drafts: WrappedDrafts
    busy: boolean
    error: string | null
    onClose: () => void
    onSubmit: (title: string, publishAt?: string) => void
}) {
    const t = useT()
    const released = useWrappedReleased()(year)
    const {current} = drafts
    const [title, setTitle] = useState(current.post?.title ?? t('wrapped.prep.postTitle').replace('{y}', String(year)))
    // Before the first evening of the new year it would spoil the presentation
    const [time, setTime] = useState({later: !!current.post || !released, at: toDateTimeInput(current.post?.at)})
    const ready = !busy && !!title.trim() && publishTimeValid(time)
    const submit = () => { if (ready) onSubmit(title.trim(), publishTimeIso(time)) }
    const replaced = drafts.drafts.find(d => d.id !== current.id && d.post && !d.post.published)

    return (
        <Sheet open onClose={onClose} title={t('wrapped.prep.publishTitle')} onSubmit={submit}>
            <div className="flex flex-col gap-3">
                <p className="text-sm text-muted">{t('wrapped.prep.publishHint')}</p>
                <Field label={t('committee.announcement.title')} htmlFor="wrapped-post-title">
                    <input id="wrapped-post-title" className="kce-input" maxLength={TITLE_MAX} value={title}
                           onChange={e => setTitle(e.target.value)}/>
                </Field>
                <PublishTime value={time} onChange={setTime}/>
                {!released && !time.later && <p className="text-sm text-danger-fg">{t('wrapped.prep.publishEarly')}</p>}
                {replaced && <p className="text-sm text-muted">{t('wrapped.prep.publishReplaces').replace('{name}', replaced.title)}</p>}
                {error && <p role="alert" className="text-sm text-danger-fg">{error}</p>}
                <Button type="submit" variant="primary" block disabled={!ready}>
                    {t(time.later ? 'publish.schedule' : 'publish.now')}
                </Button>
            </div>
        </Sheet>
    )
}
