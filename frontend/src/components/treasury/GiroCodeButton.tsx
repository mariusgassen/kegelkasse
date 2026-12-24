import {useState} from 'react'
import {createPortal} from 'react-dom'
import {QRCodeSVG} from 'qrcode.react'
import {useT} from '@/i18n'
import {Button, type ButtonVariant} from '@/components/ui/Button.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {showToast} from '@/components/ui/Toast.tsx'
import {euro} from '@/lib/format.ts'
import {type BankAccount, epcPayload, formatIban, paymentReference} from '@/lib/girocode.ts'

/** Opens the GiroCode for an amount owed, plus the same details to copy when paying on this very phone. */
export function GiroCodeButton({account, amount, memberId, memberName, variant = 'primary'}: {
    account: BankAccount
    amount: number
    memberId: number
    memberName: string
    variant?: ButtonVariant
}) {
    const t = useT()
    const [open, setOpen] = useState(false)
    const reference = paymentReference(memberId, memberName)

    const rows = [
        {label: t('giro.holder'), shown: account.holder, copied: account.holder},
        {label: t('giro.iban'), shown: formatIban(account.iban), copied: account.iban},
        {label: t('giro.amount'), shown: euro(amount), copied: amount.toFixed(2).replace('.', ',')},
        {label: t('giro.reference'), shown: reference, copied: reference},
    ]

    async function copy(value: string) {
        try {
            await navigator.clipboard.writeText(value)
            showToast(t('giro.copied'))
        } catch {
            showToast(t('media.copyFailed'), 'error')
        }
    }

    return (
        <>
            <Button type="button" variant={variant} block className="text-sm" onClick={() => setOpen(true)}>
                {t('giro.pay')}
            </Button>
            {/* The profile is a sheet itself, and one sheet inside another's scrolling panel gets clipped */}
            {createPortal(
                <Sheet open={open} onClose={() => setOpen(false)} title={t('giro.title')}>
                    <p className="text-sm text-muted mb-3">{t('giro.hint')}</p>
                    {/* Always black on white with a quiet zone: scanners struggle with inverted codes */}
                    <QRCodeSVG value={epcPayload(account, amount, reference)} level="M" boostLevel={false} marginSize={4}
                               title={t('giro.title')} className="block mx-auto w-full max-w-64 h-auto rounded-lg"/>
                    <div className="mt-3">
                        {rows.map(row => (
                            <div key={row.label} className="flex items-center gap-3 py-2 border-t border-line">
                                <div className="flex-1 min-w-0">
                                    <div className="text-xs text-muted">{row.label}</div>
                                    <div className="text-sm font-bold text-ink break-words select-all">{row.shown}</div>
                                </div>
                                <Button type="button" size="sm" className="flex-shrink-0"
                                        aria-label={`${t('giro.copy')}: ${row.label}`} onClick={() => copy(row.copied)}>
                                    {t('giro.copy')}
                                </Button>
                            </div>
                        ))}
                    </div>
                    <p className="text-xs text-muted mt-3">{t('giro.reportHint')}</p>
                </Sheet>,
                document.body,
            )}
        </>
    )
}
