import {useT} from '@/i18n'
import {heldPeriod} from '@/lib/pins.ts'
import type {ClubPin} from '@/types.ts'
import {ExpandableCard} from '@/components/ui/ExpandableCard.tsx'
import {MeBadge} from '@/components/ui/MemberBadges.tsx'

/** The club's pins for everybody: what each is for, who has it and who had it before. */
export function PinHistory({pins, myMemberId}: {pins: ClubPin[]; myMemberId?: number | null}) {
    const t = useT()
    const isMe = (id: number | null) => id !== null && id === myMemberId
    return (
        <div className="mt-4" data-testid="pin-history">
            <div className="text-xs font-extrabold text-muted uppercase mb-2">{t('pin.title')}</div>
            <div className="space-y-1.5">
                {pins.map(pin => (
                    <ExpandableCard key={pin.id} title={
                        <span className="flex items-center gap-3">
                            <span className="text-2xl flex-shrink-0" aria-hidden="true">{pin.icon}</span>
                            <span className="min-w-0">
                                <span className="block text-sm font-bold text-ink">{pin.name}</span>
                                <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                                    {pin.holder_nickname || pin.holder_name || t('pin.noHolder')}
                                    {isMe(pin.holder_regular_member_id) && <MeBadge/>}
                                    {pin.assigned_at && heldPeriod({from: pin.assigned_at.slice(0, 10), to: null}, t)}
                                </span>
                            </span>
                        </span>
                    }>
                        {pin.description && <p className="mb-3 whitespace-pre-wrap text-sm text-ink">{pin.description}</p>}
                        <p className="text-xs font-bold text-muted">{t('pin.pastHolders')}</p>
                        {pin.past_holders?.length ? (
                            <ul>
                                {pin.past_holders.map((h, i) => (
                                    <li key={i} className="flex items-center gap-1.5 py-1 text-sm text-ink">
                                        <span className="min-w-0 truncate">{h.name}</span>
                                        {isMe(h.regular_member_id) && <MeBadge/>}
                                        <span className="ml-auto flex-shrink-0 text-xs text-muted">{heldPeriod(h, t)}</span>
                                    </li>
                                ))}
                            </ul>
                        ) : <p className="py-1 text-sm text-muted">{t('pin.noPastHolders')}</p>}
                    </ExpandableCard>
                ))}
            </div>
        </div>
    )
}
