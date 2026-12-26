import {useT} from '@/i18n'
import {dateTimeInputToIso, nowDateTimeInput} from '@/lib/datetime.ts'
import {Field} from './Field.tsx'
import {ModeToggle} from './ModeToggle.tsx'

export interface PublishTimeValue {
    later: boolean
    /** Value of the `datetime-local` field. */
    at: string
}

export const PUBLISH_NOW: PublishTimeValue = {later: false, at: ''}

/** At once, or a time still to come. */
export function publishTimeValid({later, at}: PublishTimeValue): boolean {
    return !later || new Date(at).getTime() > Date.now()
}

/** The time to send along; undefined for at once. */
export function publishTimeIso({later, at}: PublishTimeValue): string | undefined {
    return later ? dateTimeInputToIso(at) : undefined
}

/** Whether a post goes out at once or at a set time. */
export function PublishTime({value, onChange}: {value: PublishTimeValue; onChange: (v: PublishTimeValue) => void}) {
    const t = useT()
    return (
        <div>
            <ModeToggle value={value.later ? 'later' : 'now'} onChange={v => onChange({...value, later: v === 'later'})} options={[
                {value: 'now', label: t('publish.now')},
                {value: 'later', label: t('publish.later')},
            ]}/>
            {value.later && (
                <Field label={t('publish.at')} htmlFor="publish-at" hint={t('publish.hint')}
                       error={value.at && !publishTimeValid(value) ? t('publish.past') : undefined}>
                    <input id="publish-at" type="datetime-local" className="kce-input" min={nowDateTimeInput()} value={value.at}
                           onChange={e => onChange({...value, at: e.target.value})}/>
                </Field>
            )}
        </div>
    )
}
