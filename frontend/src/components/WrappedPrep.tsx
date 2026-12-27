import {useEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {useQuery} from '@tanstack/react-query'
import {ChevronDown, ChevronRight, X} from 'lucide-react'
import {api} from '@/api/client.ts'
import {useAiEnabled} from '@/hooks/useAiEnabled.ts'
import {useKeyboardViewport} from '@/hooks/useKeyboardViewport.ts'
import {type SaveState, useWrappedDrafts} from '@/hooks/useWrappedDrafts.ts'
import {useT} from '@/i18n'
import type {TranslationKey} from '@/i18n/de'
import {countOutdated} from '@/lib/presentation.ts'
import type {WrappedPrep as Prep} from '@/types.ts'
import {SkeletonRows} from '@/components/ui/Skeleton.tsx'
import {PrepChat} from '@/components/wrapped/PrepChat.tsx'
import {PrepDrafts} from '@/components/wrapped/PrepDrafts.tsx'
import {PrepFigures} from '@/components/wrapped/PrepFigures.tsx'
import {PrepManuscript} from '@/components/wrapped/PrepManuscript.tsx'
import {type PresentMode, Presenter} from '@/components/wrapped/Presenter.tsx'
import {PrepSlides, type SlideTalk} from '@/components/wrapped/PrepSlides.tsx'

type Tab = 'chat' | 'manuscript' | 'slides' | 'figures'

const SAVE_LABEL: Record<SaveState, TranslationKey> = {
    saved: 'wrapped.prep.saved', saving: 'wrapped.prep.saving', failed: 'wrapped.prep.saveFailed',
}

/** Where whoever presents the year review prepares it, before the members get to see it. */
export function WrappedPrep({year}: {year: number}) {
    const t = useT()
    const [open, setOpen] = useState(false)
    return (
        <>
            <button type="button" onClick={() => setOpen(true)}
                    className="kce-card p-4 w-full flex items-center gap-3 text-left active:opacity-70 transition-opacity">
                <span className="text-3xl" aria-hidden="true">🎤</span>
                <span className="flex-1">
                    <span className="block text-sm font-bold text-ink">{t('wrapped.prep.title')} {year}</span>
                    <span className="block text-sm text-muted">{t('wrapped.prep.launchHint')}</span>
                </span>
                <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="text-accent-fg flex-shrink-0"/>
            </button>
            {open && <PrepView year={year} onClose={() => setOpen(false)}/>}
        </>
    )
}

function PrepView({year, onClose}: {year: number; onClose: () => void}) {
    const t = useT()
    const viewport = useKeyboardViewport(true)
    const closeRef = useRef<HTMLButtonElement>(null)
    // The header belongs to the open draft, once there is one
    const [head, setHead] = useState<HTMLDivElement | null>(null)
    const {data, isError} = useQuery({
        queryKey: ['wrapped-prep', year],
        queryFn: async () => {
            const prep = await api.getWrappedPrep(year)
            return prep.drafts.length ? prep : {
                ...prep, drafts: [await api.createWrappedDraft(year, {title: t('wrapped.prep.draftName').replace('{n}', '1')})],
            }
        },
        gcTime: 0, // may have changed on another device: load it anew each time
        staleTime: Infinity,
    })

    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null
        closeRef.current?.focus()
        document.body.style.overflow = 'hidden'
        return () => {
            document.body.style.overflow = ''
            opener?.focus()
        }
    }, [])

    // Same layer as the sheets, which open on top of it
    return createPortal(
        <div role="dialog" aria-modal="true" aria-label={`${t('wrapped.prep.title')} ${year}`} data-no-ptr
             className="fixed inset-x-0 top-0 z-50 flex flex-col bg-canvas animate-fade-in"
             style={{
                 top: viewport?.top ?? 0,
                 height: viewport?.height ?? '100%',
                 paddingTop: 'env(safe-area-inset-top)',
                 paddingBottom: viewport ? 0 : 'env(safe-area-inset-bottom)',
             }}>
            <header className="mx-auto flex w-full max-w-3xl items-center gap-2 py-2 pl-4 pr-2">
                <div className="min-w-0 flex-1">
                    <h2 className="truncate font-display text-lg font-bold text-ink">{t('wrapped.title')} {year}</h2>
                    <div ref={setHead}/>
                </div>
                <button ref={closeRef} type="button" onClick={onClose} aria-label={t('action.close')}
                        className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted active:opacity-60">
                    <X size={18} strokeWidth={2} aria-hidden="true"/>
                </button>
            </header>
            <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
                {data ? <Workspace prep={data} year={year} head={head}/>
                    : isError ? <p className="p-4 text-sm text-muted">{t('wrapped.prep.loadError')}</p>
                        : <div className="p-4"><SkeletonRows rows={5}/></div>}
            </div>
        </div>,
        document.body,
    )
}

function Workspace({prep, year, head}: {prep: Prep; year: number; head: HTMLElement | null}) {
    const t = useT()
    const ai = useAiEnabled('recaps')
    const drafts = useWrappedDrafts(year, prep.drafts)
    const [picked, setPicked] = useState<Tab | null>(null)
    const [busy, setBusy] = useState(false)
    // Kept here: Claude may still be at it when the tab is left
    const [talk, setTalk] = useState<SlideTalk>({busy: false, note: null})
    /** The section to go to when the manuscript or the slides open. */
    const [goal, setGoal] = useState<number | null>(null)
    const [draftsOpen, setDraftsOpen] = useState(false)
    const [presenting, setPresenting] = useState<PresentMode | null>(null)
    const outdated = countOutdated(drafts.current.text, drafts.current.slides)
    const tab = picked ?? (ai ? 'chat' : 'manuscript')
    const tabs: Tab[] = ai ? ['chat', 'manuscript', 'slides', 'figures'] : ['manuscript', 'slides', 'figures']

    return (
        <>
            {head && createPortal(
                <div className="flex min-w-0 items-center gap-2 text-sm">
                    <button type="button" disabled={busy || talk.busy || drafts.merging} onClick={() => setDraftsOpen(true)}
                            className="flex min-w-0 items-center gap-1 font-bold text-accent-fg active:opacity-60 disabled:opacity-50">
                        <span className="truncate">{drafts.current.title}</span>
                        <ChevronDown size={16} aria-hidden="true" className="flex-shrink-0"/>
                    </button>
                    <span role="status" className={`flex-shrink-0 text-xs ${drafts.saveState === 'failed' ? 'text-danger-fg' : 'text-muted'}`}>
                        {t(SAVE_LABEL[drafts.saveState])}
                    </span>
                    {drafts.current.created_by_name && (
                        <span className="min-w-0 truncate text-xs text-muted">
                            {t('wrapped.prep.createdBy').replace('{name}', drafts.current.created_by_name)}
                        </span>
                    )}
                </div>, head)}

            <div className="flex border-b border-line px-4">
                {tabs.map(id => (
                    <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => { setPicked(id); setGoal(null) }}
                            className={`min-h-11 flex-1 border-b-2 text-sm font-bold transition-colors ${tab === id ? 'border-accent text-ink' : 'border-transparent text-muted'}`}>
                        {t(`wrapped.prep.tab.${id}`)}{id === 'slides' && outdated > 0 && ` (${outdated})`}
                    </button>
                ))}
            </div>

            {/* Stays mounted: an answer may still be on its way */}
            {ai && (
                <div className={tab === 'chat' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
                    <PrepChat key={drafts.current.id} year={year} drafts={drafts} onBusy={setBusy}/>
                </div>
            )}
            {tab === 'manuscript' && <PrepManuscript key={drafts.current.id} year={year} drafts={drafts} ai={ai} start={goal} onPresent={() => setPresenting('notes')}
                                                    onSlides={i => { setPicked('slides'); setGoal(i ?? null) }}/>}
            {tab === 'slides' && <PrepSlides key={drafts.current.id} year={year} drafts={drafts} photos={prep.photos} ai={ai} start={goal}
                                            onManuscript={i => { setPicked('manuscript'); setGoal(i) }}
                                            talk={talk} onTalk={setTalk} onPresent={setPresenting}/>}
            {tab === 'figures' && (
                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4">
                    <p className="text-sm text-muted">{t('wrapped.prep.hint')}</p>
                    <PrepFigures facts={prep.facts}/>
                </div>
            )}

            {presenting && <Presenter draft={drafts.current} year={year} start={presenting} onClose={() => setPresenting(null)}/>}
            {draftsOpen && <PrepDrafts drafts={drafts} onClose={() => setDraftsOpen(false)}/>}
        </>
    )
}
