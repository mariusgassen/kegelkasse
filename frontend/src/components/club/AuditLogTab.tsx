import {useEffect, useState} from 'react'
import {useInfiniteQuery} from '@tanstack/react-query'
import {ChevronRight, Download} from 'lucide-react'
import {api} from '@/api/client.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Deco} from '@/components/ui/Deco.tsx'
import {Empty} from '@/components/ui/Empty.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {SearchInput} from '@/components/ui/SearchInput.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton.tsx'
import {type Locale, useI18n, useT} from '@/i18n'
import {useUiDesign} from '@/lib/design'
import type {AuditLogCategory, AuditLogEntry, AuditLogFilters} from '@/types.ts'
import {toastError} from '@/utils/error.ts'

const PAGE_SIZE = 50

const CATEGORY_OPTIONS: { id: AuditLogCategory | ''; labelKey: string; icon: string }[] = [
    {id: '', labelKey: 'auditLog.category.all', icon: '📜'},
    {id: 'treasury', labelKey: 'auditLog.category.treasury', icon: '💰'},
    {id: 'penalty', labelKey: 'auditLog.category.penalty', icon: '⚠️'},
    {id: 'settings', labelKey: 'auditLog.category.settings', icon: '⚙️'},
    {id: 'member', labelKey: 'auditLog.category.member', icon: '👥'},
]

const CATEGORY_ICON: Record<AuditLogCategory, string> = {
    treasury: '💰',
    penalty: '⚠️',
    settings: '⚙️',
    member: '👥',
}

function formatTimestamp(iso: string | null, locale: Locale): string {
    if (!iso) return '–'
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return d.toLocaleString(locale === 'en' ? 'en-GB' : 'de-DE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    })
}

function formatSnapshotVal(val: unknown): string {
    if (val === undefined || val === null) return '–'
    if (typeof val === 'boolean') return val ? '✓' : '✕'
    if (typeof val === 'object') return JSON.stringify(val)
    return String(val)
}

export function diffSnapshotKeys(
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
): { key: string; before: string; after: string; changed: boolean }[] {
    const keys = Array.from(new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]))
    return keys.map(key => {
        const bStr = formatSnapshotVal(before?.[key])
        const aStr = formatSnapshotVal(after?.[key])
        return {key, before: bStr, after: aStr, changed: bStr !== aStr}
    })
}

export function AuditLogTab() {
    const t = useT()
    const locale = useI18n((s) => s.locale)
    const isNew = useUiDesign() === 'new'

    const [category, setCategory] = useState<AuditLogCategory | ''>('')
    const [actorId, setActorId] = useState<number | null>(null)
    const [search, setSearch] = useState('')
    const [debouncedSearch, setDebouncedSearch] = useState('')
    const [dateFrom, setDateFrom] = useState('')
    const [dateTo, setDateTo] = useState('')
    const [exporting, setExporting] = useState(false)
    const [selected, setSelected] = useState<AuditLogEntry | null>(null)

    useEffect(() => {
        const trimmed = search.trim()
        if (!trimmed) {
            setDebouncedSearch('')
            return
        }
        const timer = window.setTimeout(() => setDebouncedSearch(trimmed), 250)
        return () => window.clearTimeout(timer)
    }, [search])

    const filterKey: AuditLogFilters = {
        ...(category ? {category} : {}),
        ...(actorId != null ? {actor_user_id: actorId} : {}),
        ...(debouncedSearch ? {search: debouncedSearch} : {}),
        ...(dateFrom ? {date_from: dateFrom} : {}),
        ...(dateTo ? {date_to: dateTo} : {}),
    }

    const {
        data,
        isLoading,
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage,
    } = useInfiniteQuery({
        queryKey: ['audit-log', filterKey],
        initialPageParam: 0,
        queryFn: ({pageParam}) => api.listAuditLog({...filterKey, limit: PAGE_SIZE, offset: pageParam}),
        getNextPageParam: (lastPage, allPages) => {
            const loaded = allPages.reduce((sum, p) => sum + p.items.length, 0)
            return loaded < lastPage.total ? loaded : undefined
        },
        staleTime: 0,
    })

    const pages = data?.pages ?? []
    const items = pages.flatMap(p => p.items)
    const total = pages[0]?.total ?? 0
    const actors = pages[0]?.actors ?? []
    const hasActiveFilters = Boolean(category || actorId != null || search.trim() || dateFrom || dateTo)

    function resetFilters() {
        setCategory('')
        setActorId(null)
        setSearch('')
        setDebouncedSearch('')
        setDateFrom('')
        setDateTo('')
    }

    async function handleExport() {
        setExporting(true)
        try {
            await api.exportAuditLog({
                ...(category ? {category} : {}),
                ...(actorId != null ? {actor_user_id: actorId} : {}),
                ...(search.trim() ? {search: search.trim()} : {}),
                ...(dateFrom ? {date_from: dateFrom} : {}),
                ...(dateTo ? {date_to: dateTo} : {}),
            })
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setExporting(false)
        }
    }

    return (
        <div className="space-y-3 pt-1">
            <div className="flex items-start justify-between gap-2">
                <div>
                    <h2 className="text-base font-bold text-ink">{t('auditLog.title')}</h2>
                    <p className="text-xs text-muted">{t('auditLog.hint')}</p>
                </div>
                <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    disabled={exporting || total === 0}
                    onClick={handleExport}
                    data-testid="audit-export-btn"
                    className="flex-shrink-0 inline-flex items-center gap-1"
                >
                    <Download size={14} aria-hidden="true"/>
                    <span>{t('auditLog.exportCsv')}</span>
                </Button>
            </div>

            <SearchInput
                value={search}
                onChange={setSearch}
                placeholder={t('auditLog.searchPlaceholder')}
            />

            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('auditLog.title')}>
                {CATEGORY_OPTIONS.map(opt => (
                    <button
                        key={opt.id || 'all'}
                        type="button"
                        aria-pressed={category === opt.id}
                        className={`chip ${category === opt.id ? 'active' : ''}`}
                        onClick={() => setCategory(opt.id)}
                    >
                        <Deco>{opt.icon} </Deco>
                        {t(opt.labelKey as Parameters<typeof t>[0])}
                    </button>
                ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Field label={t('auditLog.actor')}>
                    <select
                        className="kce-input text-xs"
                        aria-label={t('auditLog.actor')}
                        value={actorId ?? ''}
                        onChange={e => setActorId(e.target.value ? Number(e.target.value) : null)}
                    >
                        <option value="">{t('auditLog.actorAll')}</option>
                        {actors.map(a => (
                            <option key={`${a.id}-${a.name}`} value={a.id}>{a.name}</option>
                        ))}
                    </select>
                </Field>
                <Field label={t('auditLog.dateFrom')}>
                    <input
                        type="date"
                        className="kce-input text-xs"
                        aria-label={t('auditLog.dateFrom')}
                        value={dateFrom}
                        onChange={e => setDateFrom(e.target.value)}
                    />
                </Field>
                <Field label={t('auditLog.dateTo')}>
                    <input
                        type="date"
                        className="kce-input text-xs"
                        aria-label={t('auditLog.dateTo')}
                        value={dateTo}
                        onChange={e => setDateTo(e.target.value)}
                    />
                </Field>
            </div>

            <div className="flex items-center justify-between text-xs text-muted">
                <span>{t('auditLog.totalCount').replace('{n}', String(total))}</span>
                {hasActiveFilters && (
                    <button type="button" className="text-accent-fg font-bold" onClick={resetFilters}>
                        {t('auditLog.filtersReset')}
                    </button>
                )}
            </div>

            {isLoading ? (
                <SkeletonRows rows={5}/>
            ) : items.length === 0 ? (
                <Empty icon="📜" text={t('auditLog.empty')}/>
            ) : (
                <div className={isNew ? 'divide-y divide-line/70 border-t border-b border-line/70' : 'space-y-2'}>
                    {items.map(item => (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => setSelected(item)}
                            data-testid={`audit-entry-${item.id}`}
                            className={[
                                'w-full text-left flex items-center gap-2.5 transition active:opacity-80',
                                isNew ? 'py-2.5' : 'kce-card p-3',
                            ].join(' ')}
                        >
                            <Deco><span className="text-lg flex-shrink-0">{CATEGORY_ICON[item.category] ?? '📜'}</span></Deco>
                            <div className="min-w-0 flex-1">
                                <div className="text-sm font-bold text-ink truncate">{item.summary}</div>
                                <div className="text-xs text-muted flex flex-wrap items-center gap-x-2 mt-0.5">
                                    <span>{item.actor_name}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{formatTimestamp(item.created_at, locale)}</span>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono text-xs">{item.action}</span>
                                </div>
                            </div>
                            <ChevronRight size={16} aria-hidden="true" className="text-muted flex-shrink-0"/>
                        </button>
                    ))}
                </div>
            )}

            {hasNextPage && (
                <Button
                    type="button"
                    variant="secondary"
                    block
                    disabled={isFetchingNextPage}
                    onClick={() => fetchNextPage()}
                >
                    {t('auditLog.loadMore')}
                </Button>
            )}

            {selected && (
                <Sheet open onClose={() => setSelected(null)} title={t('auditLog.detailTitle')}>
                    <div className="space-y-3 text-sm">
                        <div className="kce-card p-3 space-y-1">
                            <div className="font-bold text-ink">{selected.summary}</div>
                            <div className="text-xs text-muted">
                                {t('auditLog.actor')}: <span className="text-ink font-semibold">{selected.actor_name}</span>
                            </div>
                            <div className="text-xs text-muted">
                                {t('auditLog.timestamp')}: <span className="text-ink">{formatTimestamp(selected.created_at, locale)}</span>
                            </div>
                            <div className="text-xs text-muted">
                                {t('auditLog.action')}: <span className="font-mono text-ink">{selected.action}</span>
                                {selected.entity_id != null && ` (#${selected.entity_id})`}
                            </div>
                        </div>

                        {(() => {
                            const rows = diffSnapshotKeys(selected.before_data, selected.after_data)
                            if (rows.length === 0) {
                                return <p className="text-xs text-muted">{t('auditLog.noSnapshot')}</p>
                            }
                            return (
                                <div className="border border-line rounded-lg overflow-hidden">
                                    <div className="grid grid-cols-3 gap-2 px-2.5 py-1.5 bg-surface-2 text-xs font-bold text-muted">
                                        <span>{t('auditLog.field')}</span>
                                        <span>{t('auditLog.before')}</span>
                                        <span>{t('auditLog.after')}</span>
                                    </div>
                                    <div className="divide-y divide-line/60">
                                        {rows.map(r => (
                                            <div key={r.key} className="grid grid-cols-3 gap-2 px-2.5 py-1.5 text-xs items-start">
                                                <span className="font-mono text-muted break-all">{r.key}</span>
                                                <span className={r.changed ? 'text-danger-fg break-all' : 'text-muted break-all'}>
                                                    {r.before}
                                                </span>
                                                <span className={r.changed ? 'text-positive-fg font-semibold break-all' : 'text-ink break-all'}>
                                                    {r.after}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )
                        })()}
                    </div>
                </Sheet>
            )}
        </div>
    )
}
