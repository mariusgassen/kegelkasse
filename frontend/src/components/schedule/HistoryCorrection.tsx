import {useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {api} from '@/api/client.ts'
import {PenaltyAddSheet} from '@/components/evening/PenaltyAddSheet.tsx'
import {PenaltyEditSheet} from '@/components/evening/PenaltyEditSheet.tsx'
import {ConfirmSheet} from '@/components/ui/ConfirmSheet.tsx'
import {useT} from '@/i18n'
import {invalidatePastEvening} from '@/lib/pastEvening.ts'
import {toastError} from '@/utils/error.ts'
import type {Evening, PenaltyLogEntry} from '@/types.ts'

export type Correction = {kind: 'add'} | {kind: 'edit' | 'delete'; entry: PenaltyLogEntry}

/** The sheet that corrects one penalty of a past evening. The evening stays closed. */
export function HistoryCorrection({evening, correction, onClose}: {
    evening: Evening
    correction: Correction
    onClose: () => void
}) {
    const t = useT()
    const qc = useQueryClient()
    const [deleting, setDeleting] = useState(false)
    const onSaved = () => invalidatePastEvening(qc, evening.id)

    if (correction.kind === 'add') return <PenaltyAddSheet evening={evening} onClose={onClose} onSaved={onSaved}/>
    const {entry} = correction
    if (correction.kind === 'edit') {
        return <PenaltyEditSheet evening={evening} entry={entry} onClose={onClose} onSaved={onSaved}/>
    }

    async function remove() {
        setDeleting(true)
        try {
            await api.deletePenalty(evening.id, entry.id, {noQueue: true})
            onSaved()
            onClose()
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setDeleting(false)
        }
    }

    return (
        <ConfirmSheet open onClose={onClose} title={`${entry.icon} ${entry.penalty_type_name} · ${entry.player_name}`}
                      message={t('penalty.deleteConfirm')} busy={deleting} onConfirm={remove}/>
    )
}
