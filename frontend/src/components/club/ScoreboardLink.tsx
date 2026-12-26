import {useState} from 'react'
import {QRCodeSVG} from 'qrcode.react'
import {useT} from '@/i18n'
import {Button} from '@/components/ui/Button.tsx'

/** The scoreboard's public link: to scan or copy for another screen, or to open right here. */
export function ScoreboardLink({token, qr}: {token: string; qr?: boolean}) {
    const t = useT()
    const [copied, setCopied] = useState<boolean | null>(null)
    const url = `${window.location.origin}/tv/${token}`

    async function copy() {
        try {
            await navigator.clipboard.writeText(url)
            setCopied(true)
        } catch {
            setCopied(false)
        }
    }

    return (
        <div>
            {qr && (
                <div className="mx-auto mb-3 w-48 overflow-hidden rounded-lg">
                    <QRCodeSVG value={url} level="M" marginSize={4} className="h-auto w-full" role="img" aria-label={t('scoreboard.qr')}/>
                </div>
            )}
            <div className="bg-surface-2 rounded-lg p-2.5 text-sm font-mono text-ink break-all select-all">
                {url}
            </div>
            <div className="flex gap-2 mt-2">
                <Button type="button" variant="primary" className="flex-1 text-sm" onClick={() => void copy()}>
                    {t('scoreboard.copyLink')}
                </Button>
                <a href={url} target="_blank" rel="noreferrer" className="flex-1 btn-secondary justify-center text-center text-sm">
                    {t('scoreboard.open')}
                </a>
            </div>
            <p role="status" className={`mt-1 text-sm ${copied === false ? 'text-danger-fg' : 'text-positive-fg'}`}>
                {copied === null ? '' : t(copied ? 'ai.copied' : 'scoreboard.copyFailed')}
            </p>
        </div>
    )
}
