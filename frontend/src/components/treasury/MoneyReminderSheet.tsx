import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {type MoneyReminders, MoneyReminderFields} from '@/components/club/ReminderFields.tsx'
import {Button} from '@/components/ui/Button.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton'
import {showToast} from '@/components/ui/Toast.tsx'
import {useOnline} from '@/hooks/useOnline.ts'
import {useT} from '@/i18n'
import {toastError} from '@/utils/error.ts'

/** The automatic reminders about debts and reported payments. Mount it while open. */
export function MoneyReminderSheet({onClose}: { onClose: () => void }) {
    const t = useT()
    const qc = useQueryClient()
    const isOnline = useOnline()
    const {data: saved, isError} = useQuery({queryKey: ['reminder-settings'], queryFn: api.getReminderSettings})
    /** Only what was touched is sent, so nobody else's change is written back. */
    const [edited, setEdited] = useState<Partial<MoneyReminders>>({})
    const [busy, setBusy] = useState(false)

    async function save() {
        setBusy(true)
        try {
            await api.updateReminderSettings(edited)
            await qc.invalidateQueries({queryKey: ['reminder-settings']})
            showToast(t('reminders.saved'))
            onClose()
        } catch (e) {
            toastError(e)
        } finally {
            setBusy(false)
        }
    }

    return (
        <Sheet open onClose={onClose} title={t('reminders.title')}>
            {saved ? <MoneyReminderFields value={{...saved, ...edited}} onChange={c => setEdited(e => ({...e, ...c}))}/>
                : isError ? <p className="text-sm text-muted">{t('reminders.loadFailed')}</p>
                : <SkeletonRows rows={3}/>}
            <Button variant="primary" block className="mt-3" onClick={save}
                    disabled={!isOnline || busy || Object.keys(edited).length === 0}>
                {isOnline ? t('action.save') : t('offline.btnLabel')}
            </Button>
        </Sheet>
    )
}
