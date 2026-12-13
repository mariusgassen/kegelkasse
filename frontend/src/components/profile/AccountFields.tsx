import {useId} from 'react'
import {useT} from '@/i18n'
import {Caption} from '@/components/ui/Caption.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {LedgerHeading} from '@/components/ui/LedgerRow.tsx'
import {Switch} from '@/components/ui/Switch.tsx'
import {useUiDesign} from '@/lib/design'
import type {AccountForm} from '@/components/profile/useAccountForm.ts'

/** Name, login and password. Saved together with the shell's save button. */
export function AccountFields({form}: { form: AccountForm }) {
    const t = useT()
    const isNew = useUiDesign() === 'new'
    const baseId = useId()
    const card = isNew ? 'flex flex-col gap-3' : 'kce-card p-4 flex flex-col gap-3'
    return (
        <>
            <div className={card}>
                <Field label={t('profile.displayName')} htmlFor={`${baseId}-name`}>
                    <input id={`${baseId}-name`} className="kce-input" value={form.name}
                           onChange={e => form.setName(e.target.value)}
                           placeholder={t('profile.displayNamePlaceholder')}/>
                </Field>
                <Field label={t('auth.username')} htmlFor={`${baseId}-username`}>
                    <div className="relative">
                        <span aria-hidden="true"
                              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted text-sm">@</span>
                        <input id={`${baseId}-username`} className="kce-input pl-6" value={form.username}
                               onChange={e => form.setUsername(e.target.value.replace(/[^a-z0-9_]/gi, '').toLowerCase())}
                               placeholder={t('auth.usernamePlaceholder')}/>
                    </div>
                </Field>
                <Field label={t('profile.loginEmail')} htmlFor={`${baseId}-email`}>
                    {form.noEmail && !form.email && (
                        <p className="text-xs text-muted mb-1">{t('profile.noEmail')}</p>
                    )}
                    <input id={`${baseId}-email`} className="kce-input" type="email" value={form.email}
                           onChange={e => form.setEmail(e.target.value)} placeholder={t('profile.emailPlaceholder')}/>
                </Field>
                {form.hasMember && (
                    <>
                        <Field label={t('profile.birthDate')} hint={t('profile.birthDateHint')} htmlFor={`${baseId}-birthdate`}>
                            <input id={`${baseId}-birthdate`} className="kce-input" type="date"
                                   value={form.birthDate}
                                   onChange={e => form.setBirthDate(e.target.value)}/>
                        </Field>
                        <Switch checked={form.birthdayOptOut} onChange={form.setBirthdayOptOut}
                                label={t('profile.birthdayOptOut')} hint={t('profile.birthdayOptOutHint')}/>
                    </>
                )}
            </div>

            <div className={card}>
                {isNew
                    ? <LedgerHeading title={t('profile.changePassword')}/>
                    : <Caption>{t('profile.changePassword')}</Caption>}
                <Field label={t('profile.currentPassword')} htmlFor={`${baseId}-current-pw`}>
                    <input id={`${baseId}-current-pw`} className="kce-input" type="password" value={form.currentPw}
                           onChange={e => form.setCurrentPw(e.target.value)} placeholder="••••••••"/>
                </Field>
                <Field label={t('profile.newPassword')} htmlFor={`${baseId}-new-pw`}>
                    <input id={`${baseId}-new-pw`} className="kce-input" type="password" value={form.newPw}
                           onChange={e => form.setNewPw(e.target.value)} placeholder="••••••••"/>
                </Field>
            </div>
        </>
    )
}
