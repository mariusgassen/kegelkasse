import {useEffect, useState} from 'react'
import {CircleAlert, RefreshCw, WifiOff} from 'lucide-react'
import {Button} from '@/components/ui/Button.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {useOnline} from '@/hooks/useOnline'
import {useT} from '@/i18n'
import {diagnoseLoadFailure, isLoadFailure, type PageErrorKind, reloadApp} from '@/lib/pageError'

const ICONS = {update: RefreshCw, offline: WifiOff, general: CircleAlert}

/**
 * The router's error page. It never reloads by itself, so it cannot loop. The error reaches the
 * telemetry through React's `onCaughtError` (see main.tsx), not from here.
 */
export function PageError({error}: {error: unknown}) {
    const t = useT()
    const online = useOnline()
    const loadFailure = isLoadFailure(error)
    const [diagnosis, setDiagnosis] = useState<PageErrorKind | null>(null)
    const [reloading, setReloading] = useState(false)

    useEffect(() => {
        if (!loadFailure) return
        let cancelled = false
        void diagnoseLoadFailure().then(kind => { if (!cancelled) setDiagnosis(kind) })
        return () => { cancelled = true }
    }, [error, loadFailure])

    const kind = loadFailure ? diagnosis : 'general'
    if (!kind) return <div className="px-4 py-3"><SkeletonRows rows={4}/></div>

    const Icon = ICONS[kind]
    return (
        <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 px-6 py-10 text-center">
            <Icon size={32} strokeWidth={2} className="text-muted" aria-hidden="true"/>
            <h1 className="text-lg font-bold text-ink">{t(`pageError.${kind}.title`)}</h1>
            <p className="max-w-sm text-sm text-muted">{t(`pageError.${kind}.body`)}</p>
            {(kind !== 'offline' || online) && (
                <Button variant="primary" className="mt-2 px-6" disabled={reloading} onClick={() => {
                    setReloading(true)
                    void reloadApp({activateUpdate: loadFailure})
                }}>
                    {t(reloading ? 'action.loading' : 'pageError.reload')}
                </Button>
            )}
        </div>
    )
}
