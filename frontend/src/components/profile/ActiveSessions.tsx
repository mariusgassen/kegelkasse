import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {LogOut, Monitor, Smartphone, Tablet} from 'lucide-react'
import {api} from '@/api/client'
import {useI18n, useT} from '@/i18n'
import {formatShortDate} from '@/lib/datetime'
import {useUiDesign} from '@/lib/design'
import {showToast} from '@/components/ui/Toast'
import {toastError} from '@/utils/error'
import {Button} from '@/components/ui/Button.tsx'
import {Caption} from '@/components/ui/Caption.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {LedgerHeading} from '@/components/ui/LedgerRow.tsx'
import type {ActiveSession} from '@/types'

function DeviceIcon({type}: { type: ActiveSession['device_type'] }) {
    if (type === 'mobile') return <Smartphone size={18} strokeWidth={2} aria-hidden="true" className="text-muted flex-shrink-0"/>
    if (type === 'tablet') return <Tablet size={18} strokeWidth={2} aria-hidden="true" className="text-muted flex-shrink-0"/>
    return <Monitor size={18} strokeWidth={2} aria-hidden="true" className="text-muted flex-shrink-0"/>
}

/** Active login sessions across devices, with single and bulk sign-out. */
export function ActiveSessions() {
    const t = useT()
    const {locale} = useI18n()
    const isNew = useUiDesign() === 'new'
    const qc = useQueryClient()

    const {data: sessions = [], isLoading, isError} = useQuery({
        queryKey: ['auth-sessions'],
        queryFn: () => api.getActiveSessions(),
        staleTime: 30_000,
    })

    const [revokingId, setRevokingId] = useState<string | null>(null)
    const [confirmOthers, setConfirmOthers] = useState(false)
    const [revokingOthers, setRevokingOthers] = useState(false)

    const otherCount = sessions.filter(s => !s.is_current).length

    function formatBrowser(b: string): string {
        if (b === 'unknown' || b === 'browser') return t('profile.sessions.browser')
        if (b === 'api_client') return t('profile.sessions.apiClient')
        return b
    }

    function sessionLabel(s: ActiveSession): string {
        const browser = formatBrowser(s.browser)
        if (s.os && s.os !== 'unknown') return `${s.os} · ${browser}`
        if (s.browser === 'unknown') return t('profile.sessions.unknownOs')
        return browser
    }

    async function handleRevoke(familyId: string) {
        setRevokingId(familyId)
        try {
            await api.revokeSession(familyId)
            await qc.invalidateQueries({queryKey: ['auth-sessions']})
            showToast(t('profile.sessions.revoked'))
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setRevokingId(null)
        }
    }

    async function handleRevokeOthers() {
        setRevokingOthers(true)
        try {
            await api.revokeOtherSessions()
            await qc.invalidateQueries({queryKey: ['auth-sessions']})
            setConfirmOthers(false)
            showToast(t('profile.sessions.revokedOthers'))
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setRevokingOthers(false)
        }
    }

    const content = (
        <>
            <p className="text-xs text-muted">{t('profile.sessions.hint')}</p>
            {isLoading ? (
                <p className="text-sm text-muted py-1">{t('action.loading')}</p>
            ) : isError ? (
                <p className="text-sm text-danger-fg py-1">{t('error.generic')}</p>
            ) : (
                <div className="flex flex-col">
                    {sessions.map(s => (
                        <div key={s.id} className="flex items-center gap-3 py-2.5 border-b border-line/70 last:border-b-0">
                            <DeviceIcon type={s.device_type}/>
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                    <span className="text-sm font-bold text-ink truncate">{sessionLabel(s)}</span>
                                    {s.is_current && (
                                        <span className="text-xs font-bold text-accent-fg flex-shrink-0">
                                            {t('profile.sessions.current')}
                                        </span>
                                    )}
                                </div>
                                <div className="text-xs text-muted truncate">
                                    {t('profile.sessions.lastActive').replace('{date}', formatShortDate(s.last_active_at, locale))}
                                    {' · '}
                                    {t('profile.sessions.started').replace('{date}', formatShortDate(s.created_at, locale))}
                                </div>
                            </div>
                            {!s.is_current && (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={revokingId === s.id}
                                    onClick={() => void handleRevoke(s.id)}
                                >
                                    <LogOut size={14} strokeWidth={2} aria-hidden="true"/>
                                    <span>{t('profile.sessions.revoke')}</span>
                                </Button>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {otherCount > 0 && (
                <Button type="button" variant="secondary" block onClick={() => setConfirmOthers(true)}>
                    <LogOut size={16} strokeWidth={2} aria-hidden="true"/>
                    <span>{t('profile.sessions.revokeOthers')}</span>
                </Button>
            )}

            <ConfirmSheet
                open={confirmOthers}
                onClose={() => setConfirmOthers(false)}
                withCancel
                warning
                title={t('profile.sessions.revokeOthers')}
                message={t('profile.sessions.revokeOthersConfirm')}
                confirmLabel={t('profile.sessions.revokeOthers')}
                busy={revokingOthers}
                onConfirm={() => void handleRevokeOthers()}
            />
        </>
    )

    if (isNew) {
        return (
            <section className="flex flex-col gap-2">
                <LedgerHeading title={t('profile.sessions.title')}/>
                {content}
            </section>
        )
    }

    return (
        <div className="kce-card p-4 flex flex-col gap-2.5">
            <Caption>{t('profile.sessions.title')}</Caption>
            {content}
        </div>
    )
}
