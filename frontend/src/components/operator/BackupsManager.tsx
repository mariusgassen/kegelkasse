import {useState} from 'react'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {DatabaseBackup, Download} from 'lucide-react'
import {api} from '@/api/client.ts'
import {useT} from '@/i18n'
import {CardActionMenu} from '@/components/ui/ActionSheet.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {LedgerHeading, LedgerRow} from '@/components/ui/LedgerRow.tsx'
import {SkeletonCard} from '@/components/ui/Skeleton'
import {showToast} from '@/components/ui/Toast.tsx'
import {toastError} from '@/utils/error.ts'
import type {PgBackrestStanza} from '@/types.ts'

function fmtBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

const fmtTs = (unix: number) => new Date(unix * 1000).toLocaleString()

const TYPE_LABEL: Record<string, string> = {full: 'Full', diff: 'Diff', incr: 'Incr'}

function Fact({label, value}: { label: string; value: string }) {
    return (
        <div className="flex min-h-11 items-center justify-between gap-3 border-b border-line/70 text-sm">
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0 truncate font-bold">{value}</dd>
        </div>
    )
}

/** One database's recovery window and its backups, newest first. */
function Stanza({stanza, onDelete}: { stanza: PgBackrestStanza; onDelete: (label: string) => void }) {
    const t = useT()
    const [confirmLabel, setConfirmLabel] = useState<string | null>(null)
    const backups = [...stanza.backup].reverse()
    // A new repo reports min/max as null until its first WAL segment arrives.
    const walFrom = stanza.archive[0]?.min
    const walTo = stanza.archive[0]?.max

    return (
        <div>
            {walFrom && walTo && (
                <>
                    <LedgerHeading title={t('backup.pitr')}/>
                    <dl>
                        <Fact label={t('backup.from')} value={`${walFrom.slice(0, 8)}…`}/>
                        <Fact label={t('backup.to')} value={`${walTo.slice(0, 8)}…`}/>
                    </dl>
                </>
            )}
            <LedgerHeading title={t('backup.tab')} aside={backups.length || undefined}/>
            {backups.length === 0 && <p className="py-3 text-sm text-muted">{t('backup.empty')}</p>}
            {backups.map(b => (
                <LedgerRow key={b.label}
                           title={<span className="truncate font-mono text-sm">{b.label}</span>}
                           subtitle={<>
                               {/* A line each: together they do not fit beside the menu on a phone */}
                               <span className="block truncate">
                                   {TYPE_LABEL[b.type] ?? b.type} · {t('backup.start')} {fmtTs(b.timestamp.start)}
                               </span>
                               <span className="block truncate">{t('backup.end')} {fmtTs(b.timestamp.stop)}</span>
                               <span className="block truncate">
                                   {t('backup.size')} {fmtBytes(b.info.size)} · {t('backup.repo')} {fmtBytes(b.info.repository.size)}
                               </span>
                               {b.error && <span className="block font-bold text-danger-fg">{t('backup.error')}</span>}
                           </>}
                           trailing={<CardActionMenu title={b.label} label={`${t('action.more')}: ${b.label}`} actions={[
                               {icon: '🗑️', label: t('backup.delete'), danger: true, onClick: () => setConfirmLabel(b.label)},
                           ]}/>}/>
            ))}
            {confirmLabel && (
                <ConfirmSheet open onClose={() => setConfirmLabel(null)} title={t('backup.delete')}
                              message={t('backup.delete.confirm')}
                              onConfirm={() => { onDelete(confirmLabel); setConfirmLabel(null) }}>
                    <p className="break-all font-mono text-sm text-ink">{confirmLabel}</p>
                </ConfirmSheet>
            )}
        </div>
    )
}

/** The database backups (pgBackRest) of this installation. */
export function BackupsManager() {
    const t = useT()
    const qc = useQueryClient()
    const {data, isLoading, error} = useQuery({queryKey: ['backups'], queryFn: api.listBackups})
    const config = data?.config

    const create = useMutation({
        mutationFn: api.createBackup,
        onSuccess: () => {
            qc.invalidateQueries({queryKey: ['backups']})
            showToast(t('backup.success'))
        },
        onError: (e: Error) => toastError(e),
    })
    const download = useMutation({
        mutationFn: api.downloadDatabase,
        onError: (e: Error) => toastError(e),
    })
    const remove = useMutation({
        mutationFn: (label: string) => api.deleteBackup(label),
        onSuccess: () => {
            qc.invalidateQueries({queryKey: ['backups']})
            showToast(t('backup.deleted'))
        },
        onError: (e: Error) => toastError(e),
    })

    return (
        <div className="pt-2">
            <Button variant="primary" block className="flex items-center justify-center gap-1.5"
                    disabled={create.isPending} onClick={() => create.mutate()}>
                <DatabaseBackup size={18} strokeWidth={2} aria-hidden="true"/>
                <span>{create.isPending ? t('backup.triggering') : t('backup.trigger')}</span>
            </Button>
            <Button block className="mt-2 flex items-center justify-center gap-1.5"
                    disabled={download.isPending} onClick={() => download.mutate()}>
                <Download size={18} strokeWidth={2} aria-hidden="true"/>
                <span>{download.isPending ? t('action.loading') : t('backup.download')}</span>
            </Button>
            <p className="mt-2 text-xs text-muted">{t('backup.download.hint')}</p>

            {error && <p className="mt-3 text-sm text-danger-fg" role="alert">{(error as Error).message}</p>}

            {config && (
                <>
                    <LedgerHeading title={t('backup.config.title')}/>
                    <dl>
                        <Fact label={t('backup.config.schedule')} value={config.schedule || '—'}/>
                        <Fact label={t('backup.config.retention')}
                              value={config.retain_days > 0
                                  ? t('backup.config.retainDays').replace('{n}', String(config.retain_days))
                                  : t('backup.config.retainFull').replace('{n}', String(config.retain_full))}/>
                        {config.repo_type && (
                            <Fact label={t('backup.config.s3')}
                                  value={config.repo_type === 's3' ? t('backup.config.s3Enabled') : t('backup.config.s3Disabled')}/>
                        )}
                        {config.repo_type === 's3' && config.s3_bucket && (
                            <Fact label={t('backup.config.s3Bucket')} value={config.s3_bucket}/>
                        )}
                    </dl>
                </>
            )}

            {isLoading && <SkeletonCard lines={3}/>}

            {(data?.info ?? []).map(s => <Stanza key={s.name} stanza={s} onDelete={label => remove.mutate(label)}/>)}
        </div>
    )
}
