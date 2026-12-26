import {useState} from 'react'
import {Check} from 'lucide-react'
import {useOnline} from '@/hooks/useOnline.ts'
import type {WrappedDrafts} from '@/hooks/useWrappedDrafts.ts'
import {useI18n, useT} from '@/i18n'
import {formatDateTime} from '@/lib/datetime.ts'
import {useAppStore} from '@/store/app.ts'
import {ActionItem} from '@/components/ui/ActionSheet.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {MeBadge} from '@/components/ui/MemberBadges.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'

const TITLE_MAX = 80

/** Switches between the drafts and names, copies or deletes the open one. */
export function PrepDrafts({drafts, onClose}: {drafts: WrappedDrafts; onClose: () => void}) {
    const t = useT()
    const online = useOnline()
    const {current} = drafts
    const user = useAppStore(s => s.user)
    const locale = useI18n(s => s.locale)
    const [title, setTitle] = useState(current.title)
    const [deleting, setDeleting] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    async function run(action: () => Promise<void>) {
        setBusy(true)
        setError(null)
        try {
            await action()
            onClose()
        } catch (e) {
            setDeleting(false)
            setError(e instanceof Error && e.message ? e.message : t('error.generic'))
        } finally {
            setBusy(false)
        }
    }

    if (deleting) return (
        <ConfirmSheet open onClose={() => setDeleting(false)} title={t('wrapped.prep.deleteDraft')} busy={busy} withCancel
                      message={t(current.post && !current.post.published ? 'wrapped.prep.deleteScheduledText' : 'wrapped.prep.deleteDraftText')
                          .replace('{name}', current.title)}
                      onConfirm={() => void run(drafts.remove)}/>
    )

    const off = busy || !online
    return (
        <Sheet open onClose={onClose} title={t('wrapped.prep.drafts')}>
            <div className="flex flex-col gap-4">
                {error && <p role="alert" className="text-sm text-danger-fg">{error}</p>}
                <ul>
                    {drafts.drafts.map(d => (
                        <li key={d.id}>
                            <button type="button" disabled={busy} aria-current={d.id === current.id || undefined}
                                    onClick={() => void run(() => drafts.open(d.id))}
                                    className="flex min-h-14 w-full items-center gap-3 border-b border-line/70 py-2 text-left active:opacity-70">
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-base font-bold text-ink">{d.title}</span>
                                    {d.created_by_name && (
                                        <span className="flex gap-1.5 text-sm text-muted">
                                            <span className="truncate">{t('wrapped.prep.createdBy').replace('{name}', d.created_by_name)}</span>
                                            {d.created_by === user?.id && <MeBadge/>}
                                        </span>
                                    )}
                                    {d.post && (
                                        <span className="block text-sm font-bold text-positive-fg">
                                            {t(d.post.published ? 'wrapped.prep.published' : 'wrapped.prep.scheduledShort')
                                                .replace('{at}', formatDateTime(d.post.at, locale))}
                                        </span>
                                    )}
                                    <span className="block truncate text-sm text-muted">
                                        {d.text.replace(/[#*_`]/g, '').trim() || d.messages[0]?.text || '–'}
                                    </span>
                                </span>
                                {d.id === current.id && <Check size={18} aria-hidden="true" className="text-accent-fg"/>}
                            </button>
                        </li>
                    ))}
                </ul>
                <Button type="button" variant="primary" block disabled={off}
                        onClick={() => void run(() => drafts.create(nextDraftName(drafts.drafts.map(d => d.title), t('wrapped.prep.draftName'))))}>
                    {t('wrapped.prep.newDraft')}
                </Button>
                <form onSubmit={e => { e.preventDefault(); void run(() => drafts.rename(title.trim())) }}>
                    <Field label={t('wrapped.prep.rename')} htmlFor="wrapped-draft-title">
                        <div className="flex gap-2">
                            <input id="wrapped-draft-title" className="kce-input min-w-0 flex-1" maxLength={TITLE_MAX} value={title}
                                   onChange={e => setTitle(e.target.value)}/>
                            <Button type="submit" disabled={off || !title.trim() || title.trim() === current.title}>{t('action.save')}</Button>
                        </div>
                    </Field>
                </form>
                <div>
                    <ActionItem icon="📄" label={t('wrapped.prep.duplicate')} disabled={off}
                                onClick={() => void run(() => drafts.create(
                                    t('wrapped.prep.copyName').replace('{name}', current.title).slice(0, TITLE_MAX), current.text, current.slides))}/>
                    {drafts.drafts.length > 1 && (
                        <ActionItem icon="🗑️" label={t('wrapped.prep.deleteDraft')} danger disabled={off} onClick={() => setDeleting(true)}/>
                    )}
                </div>
            </div>
        </Sheet>
    )
}

/** The first "Draft n" that is still free. */
export function nextDraftName(titles: string[], pattern: string): string {
    let n = 1
    while (titles.includes(pattern.replace('{n}', String(n)))) n++
    return pattern.replace('{n}', String(n))
}
